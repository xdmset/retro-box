//! Miniaturas: las retículas piden las portadas ya achicadas (`mini://localhost/<ruta>?w=360`) en vez
//! de cargar la imagen completa, que a veces pesa varios MB. Se guardan en `<datos>/miniaturas/` y se
//! rehacen solas si la imagen cambia (el nombre depende de la ruta, la fecha y el tamaño del archivo).

use image::metadata::Orientation;
use image::{DynamicImage, ImageDecoder};
use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use tauri::http::{header, Request, Response, StatusCode};
use tauri::{AppHandle, Manager};

/// Nombre del protocolo (también está en la CSP de tauri.conf.json).
pub const SCHEME: &str = "mini";
/// Anchos permitidos: el que se pide se redondea al siguiente, así no se guardan decenas de tamaños.
/// El de 32 px sirve de fondo difuminado para los lomos del estante.
const WIDTHS: &[u32] = &[32, 160, 240, 360, 480, 720, 1080];
/// Al pasar de este tamaño, al arrancar se borran las más viejas.
const MAX_CACHE: u64 = 400 * 1024 * 1024;

/// Miniaturas que se hacen a la vez: la mitad de los núcleos, para no trabar la interfaz.
pub fn slots() -> &'static tokio::sync::Semaphore {
    static S: OnceLock<tokio::sync::Semaphore> = OnceLock::new();
    S.get_or_init(|| tokio::sync::Semaphore::new(std::thread::available_parallelism().map(|n| n.get() / 2).unwrap_or(2).max(2)))
}

pub fn dir(data_dir: &Path) -> PathBuf {
    data_dir.join("miniaturas")
}

pub fn status(code: StatusCode) -> Response<Vec<u8>> {
    let mut r = Response::new(vec![]);
    *r.status_mut() = code;
    r
}

/// Responde una petición del protocolo. Solo entrega imágenes de las carpetas que la interfaz ya puede ver.
pub fn respond(app: &AppHandle, data_dir: &Path, req: &Request<Vec<u8>>) -> Response<Vec<u8>> {
    let raw = req.uri().path().trim_start_matches('/');
    let Ok(path) = urlencoding::decode(raw).map(|p| PathBuf::from(p.as_ref())) else { return status(StatusCode::BAD_REQUEST) };
    if !app.asset_protocol_scope().is_allowed(&path) {
        return status(StatusCode::FORBIDDEN);
    }
    let want = req.uri().query().and_then(|q| q.split('&').find_map(|p| p.strip_prefix("w="))).and_then(|w| w.parse().ok()).unwrap_or(360);
    match thumb(data_dir, &path, want) {
        Some((bytes, mime)) => Response::builder()
            .header(header::CONTENT_TYPE, mime)
            .header(header::CACHE_CONTROL, "max-age=86400")
            .body(bytes)
            .unwrap_or_else(|_| status(StatusCode::INTERNAL_SERVER_ERROR)),
        None => status(StatusCode::NOT_FOUND),
    }
}

fn mime_of(bytes: &[u8]) -> &'static str {
    match image::guess_format(bytes) {
        Ok(image::ImageFormat::Png) => "image/png",
        Ok(image::ImageFormat::Jpeg) => "image/jpeg",
        Ok(image::ImageFormat::WebP) => "image/webp",
        // Estos no se saben achicar, pero la ventana sí los muestra: se entregan tal cual (capturas en BMP, por ejemplo).
        Ok(image::ImageFormat::Bmp) => "image/bmp",
        Ok(image::ImageFormat::Gif) => "image/gif",
        Ok(image::ImageFormat::Avif) => "image/avif",
        _ => "application/octet-stream",
    }
}

/// Miniatura de una imagen (de la caché o recién hecha). Si la original ya es chica, se entrega tal cual.
pub fn thumb(data_dir: &Path, path: &Path, want: u32) -> Option<(Vec<u8>, &'static str)> {
    let w = WIDTHS.iter().copied().find(|w| *w >= want).unwrap_or(WIDTHS[WIDTHS.len() - 1]);
    let info = std::fs::metadata(path).ok()?;
    let stamp = info.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_millis()).unwrap_or(0);
    let name = crate::store::game_id(&format!("{}|{stamp}|{}|{w}", path.display(), info.len()));
    let cached = dir(data_dir).join(&name);
    if let Ok(bytes) = std::fs::read(&cached) {
        if !bytes.is_empty() {
            let mime = mime_of(&bytes);
            return Some((bytes, mime));
        }
    }
    let bytes = std::fs::read(path).ok()?;
    let mime = mime_of(&bytes);
    if mime == "application/octet-stream" {
        return None;
    }
    let Some(small) = make(&bytes, w) else { return Some((bytes, mime)) };
    if std::fs::create_dir_all(dir(data_dir)).is_ok() {
        // Se escribe aparte y se renombra: otra petición podría estar leyéndola.
        let tmp = cached.with_extension(format!("{:?}", std::thread::current().id()).replace(['(', ')'], ""));
        if std::fs::write(&tmp, &small).is_ok() {
            let _ = std::fs::rename(&tmp, &cached);
        }
    }
    let mime = mime_of(&small);
    Some((small, mime))
}

/// Decodifica y endereza: las fotos de celular se guardan acostadas, con una marca EXIF que dice cómo girarlas.
/// Al achicarlas esa marca se pierde, así que hay que girarlas de verdad.
pub fn upright(mut dec: impl ImageDecoder) -> Option<DynamicImage> {
    let turn = dec.orientation().unwrap_or(Orientation::NoTransforms);
    let mut img = DynamicImage::from_decoder(dec).ok()?;
    img.apply_orientation(turn);
    Some(img)
}

/// Medidas de la imagen como se ve, ya enderezada.
fn seen_size(dec: &mut impl ImageDecoder) -> (u32, u32) {
    let (w, h) = dec.dimensions();
    match dec.orientation() {
        Ok(Orientation::Rotate90 | Orientation::Rotate270 | Orientation::Rotate90FlipH | Orientation::Rotate270FlipH) => (h, w),
        _ => (w, h),
    }
}

/// Achica a `w` de ancho: JPEG si es opaca, PNG si tiene transparencia. `None` = no conviene.
fn make(bytes: &[u8], w: u32) -> Option<Vec<u8>> {
    let mut dec = image::ImageReader::new(Cursor::new(bytes)).with_guessed_format().ok()?.into_decoder().ok()?;
    let (iw, ih) = seen_size(&mut dec);
    if iw <= w + w / 4 && bytes.len() < 160 * 1024 {
        return None;
    }
    let img = upright(dec)?;
    let (nw, nh) = if iw > w { (w, ((ih as f32 * w as f32 / iw as f32).round() as u32).max(1)) } else { (iw, ih) };
    // Primero un promedio rápido al doble del tamaño y luego un filtro bueno: nítida y sin tardar.
    let img = if iw > nw * 3 { img.thumbnail_exact(nw * 2, nh * 2) } else { img };
    let img = if (img.width(), img.height()) == (nw, nh) { img } else { img.resize_exact(nw, nh, image::imageops::FilterType::CatmullRom) };
    let mut out = Cursor::new(vec![]);
    let rgba = img.color().has_alpha().then(|| img.to_rgba8()).filter(|i| i.pixels().any(|p| p[3] < 250));
    match rgba {
        Some(i) => i.write_to(&mut out, image::ImageFormat::Png).ok()?,
        None => image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 88).encode_image(&img.to_rgb8()).ok()?,
    }
    let out = out.into_inner();
    (out.len() < bytes.len()).then_some(out)
}

/// Al arrancar: si la carpeta creció demasiado, borra las más viejas hasta dejarla a la mitad.
pub fn trim(data_dir: &Path) {
    let Ok(list) = std::fs::read_dir(dir(data_dir)) else { return };
    let mut files: Vec<_> = list
        .filter_map(Result::ok)
        .filter_map(|e| {
            let m = e.metadata().ok()?;
            Some((m.modified().ok()?, m.len(), e.path()))
        })
        .collect();
    let mut total: u64 = files.iter().map(|f| f.1).sum();
    if total <= MAX_CACHE {
        return;
    }
    files.sort();
    for (_, len, path) in files {
        if total <= MAX_CACHE / 2 {
            break;
        }
        if std::fs::remove_file(path).is_ok() {
            total -= len;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn png(w: u32, h: u32, alpha: u8) -> Vec<u8> {
        // Con ruido, para que pese como una portada de verdad.
        let img = image::RgbaImage::from_fn(w, h, |x, y| {
            let n = x.wrapping_mul(31).wrapping_add(y.wrapping_mul(17)).wrapping_mul(2654435761) >> 24;
            image::Rgba([n as u8, (x % 256) as u8, (y % 256) as u8, alpha])
        });
        let mut out = Cursor::new(vec![]);
        img.write_to(&mut out, image::ImageFormat::Png).unwrap();
        out.into_inner()
    }

    #[test]
    fn makes_and_reuses() {
        let tmp = std::env::temp_dir().join(format!("retrobox-mini-{}", std::process::id()));
        std::fs::create_dir_all(&tmp).unwrap();
        let src = tmp.join("portada (USA).png");
        std::fs::write(&src, png(1000, 1400, 255)).unwrap();
        let (bytes, mime) = thumb(&tmp, &src, 300).unwrap();
        assert_eq!(mime, "image/jpeg");
        let img = image::load_from_memory(&bytes).unwrap();
        // 300 se redondea a 360 y conserva la proporción.
        assert_eq!((img.width(), img.height()), (360, 504));
        assert_eq!(std::fs::read_dir(dir(&tmp)).unwrap().count(), 1);
        assert_eq!(thumb(&tmp, &src, 360).unwrap().0, bytes);
        assert_eq!(std::fs::read_dir(dir(&tmp)).unwrap().count(), 1);
        // Si la imagen cambia, la miniatura también.
        std::fs::write(&src, png(1000, 1000, 255)).unwrap();
        let img = image::load_from_memory(&thumb(&tmp, &src, 360).unwrap().0).unwrap();
        assert_eq!((img.width(), img.height()), (360, 360));
        let _ = std::fs::remove_dir_all(&tmp);
    }

    /// Una foto de celular: guardada acostada (800×500) con la marca "gírala 90°". Arriba, una franja roja.
    fn phone_photo() -> Vec<u8> {
        let img = image::RgbImage::from_fn(800, 500, |x, y| {
            let n = (x.wrapping_mul(31).wrapping_add(y.wrapping_mul(17)).wrapping_mul(2654435761) >> 24) as u8;
            // Lo de arriba de la foto ya enderezada es la orilla izquierda de la guardada.
            if x < 200 { image::Rgb([230, 20, 20]) } else { image::Rgb([20, n, 200]) }
        });
        let mut jpg = Cursor::new(vec![]);
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut jpg, 95).encode_image(&img).unwrap();
        let mut exif = b"Exif\0\0II*\0\x08\0\0\0\x01\0".to_vec();
        exif.extend([0x12, 0x01, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0, 0, 0, 0, 0]);
        let mut out = vec![0xFF, 0xD8, 0xFF, 0xE1];
        out.extend(((exif.len() + 2) as u16).to_be_bytes());
        out.extend(exif);
        out.extend(&jpg.into_inner()[2..]);
        out
    }

    #[test]
    fn phone_photos_stand_up() {
        let small = image::load_from_memory(&make(&phone_photo(), 240).unwrap()).unwrap().to_rgb8();
        // Se ve parada (500×800), como la mostraba el navegador con la foto original.
        assert_eq!((small.width(), small.height()), (240, 384));
        let (top, bottom) = (small.get_pixel(120, 20), small.get_pixel(120, 360));
        assert!(top[0] > 200 && bottom[0] < 60, "{top:?} {bottom:?}");
        // Lo mismo al achicar las imágenes de LaunchBox.
        let big = image::load_from_memory(&crate::metadata::shrink(&phone_photo(), 400).unwrap()).unwrap();
        assert_eq!((big.width(), big.height()), (250, 400));
    }

    #[test]
    fn keeps_alpha_and_small_ones() {
        let tmp = std::env::temp_dir().join(format!("retrobox-mini-a-{}", std::process::id()));
        std::fs::create_dir_all(&tmp).unwrap();
        let disc = tmp.join("disco.png");
        std::fs::write(&disc, png(900, 900, 90)).unwrap();
        let (bytes, mime) = thumb(&tmp, &disc, 240).unwrap();
        assert_eq!(mime, "image/png");
        assert!(image::load_from_memory(&bytes).unwrap().to_rgba8().pixels().all(|p| p[3] == 90));
        // Una chica se entrega igual; un archivo que no es imagen, no.
        let small = tmp.join("chica.png");
        std::fs::write(&small, png(200, 200, 255)).unwrap();
        assert_eq!(thumb(&tmp, &small, 240).unwrap().0, std::fs::read(&small).unwrap());
        let bmp = tmp.join("captura.bmp");
        std::fs::write(&bmp, [b"BM".as_slice(), &[0; 60]].concat()).unwrap();
        assert_eq!(thumb(&tmp, &bmp, 240).unwrap(), (std::fs::read(&bmp).unwrap(), "image/bmp"));
        let text = tmp.join("notas.png");
        std::fs::write(&text, "hola").unwrap();
        assert!(thumb(&tmp, &text, 240).is_none());
        let _ = std::fs::remove_dir_all(&tmp);
    }
}
