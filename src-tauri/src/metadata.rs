//! Metadatos de los juegos (descripción, clasificación ESRB, fecha de salida, género…) desde la base
//! pública de LaunchBox Games DB. Se descarga una vez su archivo `Metadata.zip` (~110 MB), se extrae
//! solo lo de las consolas que maneja Retro Box a `<datos>/metadatos/v5/<consola>.json` y luego
//! todo funciona sin internet.

use crate::store::Game;
use crate::systems;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::io::{BufReader, Cursor, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock, RwLock};
use std::time::{Duration, SystemTime};

const URL: &str = "https://gamesdb.launchbox-app.com/Metadata.zip";
/// Pasado este tiempo, "Descargar metadatos" vuelve a bajar la base para traer juegos nuevos.
const MAX_AGE: Duration = Duration::from_secs(30 * 24 * 3600);

/// Consola de Retro Box → nombre de plataforma en LaunchBox.
const PLATFORMS: &[(&str, &str)] = &[
    ("nes", "Nintendo Entertainment System"),
    ("snes", "Super Nintendo Entertainment System"),
    ("n64", "Nintendo 64"),
    ("gc", "Nintendo GameCube"),
    ("wii", "Nintendo Wii"),
    ("gb", "Nintendo Game Boy"),
    ("gbc", "Nintendo Game Boy Color"),
    ("gba", "Nintendo Game Boy Advance"),
    ("nds", "Nintendo DS"),
    ("md", "Sega Genesis"),
    ("ps1", "Sony Playstation"),
    ("ps2", "Sony Playstation 2"),
    ("psp", "Sony PSP"),
    ("ps3", "Sony Playstation 3"),
    ("n3ds", "Nintendo 3DS"),
    ("wiiu", "Nintendo Wii U"),
    ("dc", "Sega Dreamcast"),
    ("saturn", "Sega Saturn"),
    ("naomi", "Sega Naomi"),
    ("naomi", "Sega Naomi 2"),
    ("neogeo", "SNK Neo Geo AES"),
    ("neogeo", "SNK Neo Geo MVS"),
    ("xbox", "Microsoft Xbox"),
    ("x360", "Microsoft Xbox 360"),
    // Todo lo demás de arcade (CPS-1/2/3 y respaldo de Neo Geo y Naomi).
    ("arcade", "Arcade"),
];

/// Lo que se muestra en la ficha del juego.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct GameMeta {
    /// Nombre oficial en la base (sirve para confirmar que coincidió el juego correcto).
    pub name: String,
    #[serde(default)]
    pub overview: String,
    /// Clasificación ESRB tal cual viene, p. ej. "M - Mature". Vacío si no tiene.
    #[serde(default)]
    pub esrb: String,
    /// "1998-03-29" o solo "1998" si únicamente se conoce el año.
    #[serde(default)]
    pub release: String,
    #[serde(default)]
    pub genres: String,
    #[serde(default)]
    pub developer: String,
    #[serde(default)]
    pub publisher: String,
    #[serde(default)]
    pub players: Option<u32>,
    /// Calificación de la comunidad de 0 a 5.
    #[serde(default)]
    pub rating: Option<f32>,
    /// Imágenes del juego en el CDN de LaunchBox (capturas, pantalla de título, fondos): nombres de archivo.
    #[serde(default)]
    pub shots: Vec<String>,
    /// Contraportada en el CDN de LaunchBox, si hay.
    #[serde(default)]
    pub back: Option<String>,
    /// Lomo de la caja en el CDN de LaunchBox, si hay (para la caja 3D).
    #[serde(default)]
    pub spine: Option<String>,
    /// Foto del disco (para sacarlo de la caja 3D).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub disc: Option<String>,
    /// Frente del cartucho, sin fondo.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cart: Option<String>,
    /// Logotipo del juego, sin fondo.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub logo: Option<String>,
    /// Marquesina del mueble (arcade).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub marquee: Option<String>,
    /// Ilustración de fondo.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fanart: Option<String>,
}

/// Imágenes sueltas de un juego y el lado más largo con que se guardan (hay logotipos de 9600 px).
pub const ART_KINDS: &[(&str, u32)] = &[("spine", 1600), ("disc", 1024), ("cart", 1024), ("logo", 1100), ("marquee", 1400), ("fanart", 1920), ("back", MAX_SIDE)];
/// Lado más largo de las demás imágenes (capturas y contraportadas).
const MAX_SIDE: u32 = 2048;

impl GameMeta {
    /// Archivo de una de las imágenes de `ART_KINDS` (sin la marca interna "~").
    pub fn art(&self, kind: &str) -> Option<String> {
        let f = match kind {
            "spine" => &self.spine,
            "disc" => &self.disc,
            "cart" => &self.cart,
            "logo" => &self.logo,
            "marquee" => &self.marquee,
            "fanart" => &self.fanart,
            "back" => &self.back,
            _ => return None,
        };
        f.as_ref().map(|f| f.trim_start_matches('~').to_string())
    }

    /// Toma las imágenes de `other` y deja los textos como están (los escritos a mano no se pierden).
    pub fn take_images(&mut self, other: &GameMeta) {
        if !other.shots.is_empty() {
            self.shots = other.shots.clone();
        }
        let slots = [
            (&mut self.back, &other.back),
            (&mut self.spine, &other.spine),
            (&mut self.disc, &other.disc),
            (&mut self.cart, &other.cart),
            (&mut self.logo, &other.logo),
            (&mut self.marquee, &other.marquee),
            (&mut self.fanart, &other.fanart),
        ];
        for (mine, theirs) in slots {
            if theirs.is_some() {
                *mine = theirs.clone();
            }
        }
    }
}

/// Juegos de una consola, tal como se guardan en su archivo.
#[derive(Default, Serialize, Deserialize)]
struct Bucket {
    games: Vec<GameMeta>,
    /// Nombre normalizado (también los alternos) → posición en `games`.
    #[serde(default)]
    alt: HashMap<String, usize>,
}

/// Índice de las versiones anteriores: todas las consolas en un solo archivo.
#[derive(Default, Deserialize)]
struct OldIndex {
    games: HashMap<String, Vec<GameMeta>>,
    #[serde(default)]
    alt: HashMap<String, HashMap<String, usize>>,
}

pub fn dir(data_dir: &Path) -> PathBuf {
    data_dir.join("metadatos")
}

/// v5: un archivo por consola (solo se leen las que hacen falta), con discos, cartuchos, logotipos y
/// marquesinas. Los índices viejos se siguen usando mientras no se baje el nuevo, y se borran al bajarlo.
const INDEX: &str = "v5";
/// Se escribe al final: si falta, la descarga quedó a medias.
const READY: &str = "listo";
/// Del más nuevo al más viejo; solo los dos primeros sirven todavía.
const OLD_INDEXES: &[&str] = &["indice-v4.json", "indice-v3.json", "indice-v2.json", "indice.json"];

fn index_dir(data_dir: &Path) -> PathBuf {
    dir(data_dir).join(INDEX)
}

fn old_index(data_dir: &Path) -> Option<PathBuf> {
    OLD_INDEXES[..2].iter().map(|f| dir(data_dir).join(f)).find(|p| p.is_file())
}

/// Estado de la base: "no" (nunca se ha bajado), "vieja" (de una versión anterior: no trae discos, cartuchos ni
/// logotipos, y las anteriores a la v3 ya ni se leen; la interfaz la renueva sola) o "lista".
pub fn base_state(data_dir: &Path) -> &'static str {
    if index_dir(data_dir).join(READY).is_file() {
        "lista"
    } else if OLD_INDEXES.iter().any(|f| dir(data_dir).join(f).is_file()) {
        "vieja"
    } else {
        "no"
    }
}

/// ¿Hay una base que se pueda leer?
pub fn has_index(data_dir: &Path) -> bool {
    base_state(data_dir) == "lista" || old_index(data_dir).is_some()
}

/// ¿Hay que (re)descargar la base?
pub fn needs_download(data_dir: &Path) -> bool {
    std::fs::metadata(index_dir(data_dir).join(READY))
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| SystemTime::now().duration_since(t).ok())
        .map(|age| age > MAX_AGE)
        .unwrap_or(true)
}

/// Clave para comparar títulos: minúsculas, sin acentos ni signos, "The" final al principio, "&" = "and".
pub fn key(title: &str) -> String {
    let t = systems::clean_title(title).to_lowercase().replace('&', " and ");
    // "Legend of Dragoon, The" → "Legend of Dragoon" (el "the" inicial también se quita más abajo).
    let t = t.replacen(", the", "", 1);
    let t: String = t
        .chars()
        .map(|c| match c {
            'á' | 'à' | 'ä' | 'â' => 'a',
            'é' | 'è' | 'ë' | 'ê' => 'e',
            'í' | 'ì' | 'ï' | 'î' => 'i',
            'ó' | 'ò' | 'ö' | 'ô' => 'o',
            'ú' | 'ù' | 'ü' | 'û' => 'u',
            'ñ' => 'n',
            c => c,
        })
        .filter(|c| c.is_alphanumeric())
        .collect();
    t.strip_prefix("the").filter(|r| !r.is_empty()).map(str::to_string).unwrap_or(t)
}

/// Nadie lee el índice mientras se cambia por el nuevo.
static INDEX_BUSY: RwLock<()> = RwLock::new(());

/// Una descarga a la vez: la renovación automática puede coincidir con "Actualizar metadatos" o con un escaneo.
static DOWNLOADING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

/// Baja la base si falta o ya está vieja (o siempre, con `force`). Si otra petición la está bajando, espera a
/// que termine y usa esa misma.
pub async fn update(data_dir: &Path, force: bool, progress: impl Fn(&str, u64, u64)) -> Result<(), String> {
    let ready = || std::fs::metadata(index_dir(data_dir).join(READY)).and_then(|m| m.modified()).ok();
    let before = ready();
    let _turn = DOWNLOADING.lock().await;
    let just_done = ready().is_some() && ready() != before;
    if just_done || !(force || needs_download(data_dir)) {
        return Ok(());
    }
    download(data_dir, progress).await
}

/// Descarga la base de LaunchBox y arma el índice. `progress(etapa, hecho, total)`.
async fn download(data_dir: &Path, progress: impl Fn(&str, u64, u64)) -> Result<(), String> {
    let d = dir(data_dir);
    std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    let zip_path = d.join("Metadata.zip");
    let client = crate::covers::client()?;
    let mut resp = client.get(URL).timeout(Duration::from_secs(1800)).send().await.map_err(|e| format!("No se pudo conectar con LaunchBox: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("LaunchBox respondió {}", resp.status()));
    }
    let total = resp.content_length().unwrap_or(0);
    let mut file = std::fs::File::create(&zip_path).map_err(|e| e.to_string())?;
    let mut got = 0u64;
    let mut last = 0u64;
    while let Some(chunk) = resp.chunk().await.map_err(|e| format!("Se cortó la descarga: {e}"))? {
        file.write_all(&chunk).map_err(|e| e.to_string())?;
        got += chunk.len() as u64;
        if got - last > 512 * 1024 {
            progress("descarga", got, total);
            last = got;
        }
    }
    drop(file);
    progress("procesando", 0, 0);
    let dir2 = d.clone();
    let result = tauri::async_runtime::spawn_blocking(move || build_index(&dir2.join("Metadata.zip"), &dir2.join(INDEX)))
        .await
        .map_err(|e| e.to_string())?;
    let _ = std::fs::remove_file(&zip_path);
    if result.is_ok() {
        for old in OLD_INDEXES {
            let _ = std::fs::remove_file(d.join(old));
        }
    }
    result
}

/// Lee Metadata.xml dentro del zip sin cargarlo entero y guarda solo nuestras consolas en la carpeta `out`.
fn build_index(zip_path: &Path, out: &Path) -> Result<(), String> {
    use quick_xml::events::Event;
    let f = std::fs::File::open(zip_path).map_err(|e| e.to_string())?;
    let mut zip = zip::ZipArchive::new(f).map_err(|e| format!("El archivo descargado está dañado: {e}"))?;
    let xml = zip.by_name("Metadata.xml").map_err(|_| "El archivo de LaunchBox no trae Metadata.xml".to_string())?;
    let mut reader = quick_xml::Reader::from_reader(BufReader::with_capacity(1 << 20, xml));
    // Sin recortar cada trozo: los espacios junto a "&amp;" llegan en trozos separados. Se recorta el valor completo.
    reader.config_mut().trim_text(false);

    let by_name: HashMap<&str, &str> = PLATFORMS.iter().map(|(id, p)| (*p, *id)).collect();
    let mut index: HashMap<String, Bucket> = HashMap::new();
    // Posición de cada juego por su DatabaseID, para los nombres alternos que vienen al final.
    let mut by_db: HashMap<String, (String, usize)> = HashMap::new();

    let mut buf = Vec::new();
    let mut path: Vec<String> = Vec::new();
    let mut fields: HashMap<String, String> = HashMap::new();
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(e)) => {
                path.push(e.name().as_ref().to_string());
                if path.len() == 2 {
                    fields.clear();
                }
            }
            Ok(Event::Text(t)) if path.len() == 3 => {
                // Las entidades (&amp;…) llegan aparte, como GeneralRef.
                fields.entry(path[2].clone()).or_default().push_str(&t.xml10_content());
            }
            Ok(Event::GeneralRef(r)) if path.len() == 3 => {
                // Entidades como &amp; vienen aparte del texto.
                let name = r.borrow().into_inner().to_string();
                let ch = match name.as_str() {
                    "amp" => "&",
                    "lt" => "<",
                    "gt" => ">",
                    "quot" => "\"",
                    "apos" => "'",
                    _ => "",
                };
                let ch = if ch.is_empty() {
                    r.resolve_char_ref().ok().flatten().map(|c| c.to_string()).unwrap_or_default()
                } else {
                    ch.to_string()
                };
                fields.entry(path[2].clone()).or_default().push_str(&ch);
            }
            Ok(Event::End(_)) => {
                if path.len() == 2 {
                    match path[1].as_str() {
                        "Game" => {
                            if let Some(sys) = fields.get("Platform").and_then(|p| by_name.get(p.trim())) {
                                let g = |k: &str| fields.get(k).map(|v| v.trim().to_string()).unwrap_or_default();
                                let esrb = g("ESRB");
                                let meta = GameMeta {
                                    name: g("Name"),
                                    overview: g("Overview"),
                                    esrb: if esrb == "Not Rated" { String::new() } else { esrb },
                                    release: fields.get("ReleaseDate").map(|d| d.trim().chars().take(10).collect()).unwrap_or_else(|| g("ReleaseYear")),
                                    genres: g("Genres").replace(';', ","),
                                    developer: g("Developer"),
                                    publisher: g("Publisher"),
                                    players: g("MaxPlayers").parse().ok(),
                                    rating: g("CommunityRating").parse::<f32>().ok().map(|r| (r * 10.0).round() / 10.0),
                                    ..Default::default()
                                };
                                let bucket = index.entry(sys.to_string()).or_default();
                                let pos = bucket.games.len();
                                bucket.alt.entry(key(&meta.name)).or_insert(pos);
                                by_db.insert(g("DatabaseID"), (sys.to_string(), pos));
                                bucket.games.push(meta);
                            }
                        }
                        "GameImage" => {
                            // Vienen al final del archivo, cuando ya se leyeron todos los juegos.
                            let (Some(id), Some(file), Some(kind)) = (fields.get("DatabaseID"), fields.get("FileName"), fields.get("Type")) else {
                                path.pop();
                                buf.clear();
                                continue;
                            };
                            if let Some((sys, pos)) = by_db.get(id.trim()) {
                                if let Some(m) = index.get_mut(sys).and_then(|b| b.games.get_mut(*pos)) {
                                    add_image(m, kind.trim(), file.trim(), fields.get("Region").map(|r| r.trim()).unwrap_or(""));
                                }
                            }
                        }
                        "GameAlternateName" => {
                            if let (Some(alt), Some(id)) = (fields.get("AlternateName"), fields.get("DatabaseID")) {
                                if let Some((sys, pos)) = by_db.get(id.trim()) {
                                    index.entry(sys.clone()).or_default().alt.entry(key(alt)).or_insert(*pos);
                                }
                            }
                        }
                        _ => {}
                    }
                }
                path.pop();
            }
            Ok(Event::Eof) => break,
            Err(e) => return Err(format!("No se pudo leer la base de LaunchBox: {e}")),
            _ => {}
        }
        buf.clear();
    }
    if index.is_empty() {
        return Err("La base de LaunchBox no trajo juegos de tus consolas.".into());
    }
    // Se arma en una carpeta aparte y se cambia al final: si algo falla, la anterior sigue sirviendo.
    let tmp = out.with_extension("tmp");
    let _ = std::fs::remove_dir_all(&tmp);
    std::fs::create_dir_all(&tmp).map_err(|e| e.to_string())?;
    for (sys, bucket) in &index {
        std::fs::write(tmp.join(format!("{sys}.json")), serde_json::to_vec(bucket).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    }
    std::fs::write(tmp.join(READY), "").map_err(|e| e.to_string())?;
    let _alone = INDEX_BUSY.write().unwrap_or_else(|e| e.into_inner());
    swap_dir(&tmp, out).map_err(|e| format!("No se pudo guardar la base de metadatos: {e}"))
}

/// Pone la carpeta `new` en el lugar de `out`. La anterior se aparta y se borra hasta el final: si algo falla
/// (en Windows no se puede mover una carpeta con un archivo abierto), regresa a su lugar.
fn swap_dir(new: &Path, out: &Path) -> std::io::Result<()> {
    // Un antivirus o una lectura en curso la sueltan enseguida: se insiste un par de segundos.
    let rename = |from: &Path, to: &Path| {
        let mut tries = 0;
        loop {
            match std::fs::rename(from, to) {
                Err(e) if tries < 10 && e.kind() != std::io::ErrorKind::NotFound => {
                    tries += 1;
                    std::thread::sleep(Duration::from_millis(200));
                }
                r => return r,
            }
        }
    };
    let old = out.with_extension("anterior");
    let _ = std::fs::remove_dir_all(&old);
    if out.exists() {
        rename(out, &old)?;
    }
    if let Err(e) = rename(new, out) {
        let _ = std::fs::rename(&old, out);
        return Err(e);
    }
    let _ = std::fs::remove_dir_all(&old);
    Ok(())
}

/// Máximo de imágenes por juego para el carrusel.
const MAX_SHOTS: usize = 6;

/// Agrega una imagen de LaunchBox al juego: capturas primero (hasta 4), luego título y un fondo.
fn add_image(m: &mut GameMeta, kind: &str, file: &str, region: &str) {
    let us = matches!(region, "North America" | "United States" | "World" | "");
    match kind {
        // Se prefiere la de Norteamérica o mundial; las de otras regiones se marcan con "~" y una de EE. UU. las reemplaza.
        "Box - Back" => prefer_us(&mut m.back, file, us),
        "Box - Spine" => prefer_us(&mut m.spine, file, us),
        "Disc" => prefer_us(&mut m.disc, file, us),
        "Cart - Front" => prefer_us(&mut m.cart, file, us),
        "Clear Logo" => prefer_us(&mut m.logo, file, us),
        "Arcade - Marquee" => prefer_us(&mut m.marquee, file, us),
        "Screenshot - Gameplay" | "Screenshot - Game Title" | "Screenshot - Game Select" | "Fanart - Background" => {
            if kind == "Fanart - Background" {
                prefer_us(&mut m.fanart, file, us);
            }
            if m.shots.len() >= MAX_SHOTS || m.shots.iter().any(|f| f == file) {
                return;
            }
            let shots_now = m.shots.iter().filter(|f| !f.starts_with('~')).count();
            let is_shot = kind.starts_with("Screenshot");
            // Los fondos se guardan marcados con "~" y van al final; como mucho uno.
            if is_shot && shots_now < MAX_SHOTS - 1 {
                let fanart_at = m.shots.iter().position(|f| f.starts_with('~')).unwrap_or(m.shots.len());
                m.shots.insert(fanart_at, file.to_string());
            } else if !is_shot && !m.shots.iter().any(|f| f.starts_with('~')) {
                m.shots.push(format!("~{file}"));
            }
        }
        _ => {}
    }
}

/// Guarda la imagen si no hay otra, o si la que hay es de otra región y esta es de EE. UU./mundial.
fn prefer_us(slot: &mut Option<String>, file: &str, us: bool) {
    match slot {
        None => *slot = Some(if us { file.to_string() } else { format!("~{file}") }),
        Some(cur) if cur.starts_with('~') && us => *slot = Some(file.to_string()),
        _ => {}
    }
}

/// Nombres de archivo de las imágenes de un juego (sin las marcas internas).
pub fn shot_files(m: &GameMeta) -> Vec<String> {
    m.shots.iter().map(|f| f.trim_start_matches('~').to_string()).collect()
}

pub const IMAGE_CDN: &str = "https://images.launchbox-app.com/";

/// Carpeta donde se guardan las imágenes ya vistas (para tenerlas sin internet).
pub fn images_dir(data_dir: &Path) -> PathBuf {
    dir(data_dir).join("imagenes")
}

/// Descargas de imágenes a la vez (para no saturar el servidor de LaunchBox).
static SLOTS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(5);

/// Un candado por archivo: la ficha pide el fondo y el carrusel esa misma imagen, y solo se baja una vez.
fn file_lock(file: &str) -> Arc<tokio::sync::Mutex<()>> {
    static LOCKS: OnceLock<Mutex<HashMap<String, Arc<tokio::sync::Mutex<()>>>>> = OnceLock::new();
    let mut locks = LOCKS.get_or_init(Default::default).lock().unwrap();
    // Los que ya nadie usa se olvidan.
    locks.retain(|_, l| Arc::strong_count(l) > 1);
    locks.entry(file.to_string()).or_default().clone()
}

/// Ruta local de una imagen; si falta, la descarga (y la achica a `max` si es enorme).
pub async fn local_image(data_dir: &Path, file: &str, max: u32) -> Option<PathBuf> {
    if file.is_empty() || file.contains('/') || file.contains('\\') || file.contains("..") {
        return None;
    }
    let d = images_dir(data_dir);
    let path = d.join(file);
    if path.is_file() {
        return Some(path);
    }
    let lock = file_lock(file);
    let _mine = lock.lock().await;
    // Pudo bajarla otra petición mientras se esperaba.
    if path.is_file() {
        return Some(path);
    }
    let _slot = SLOTS.acquire().await.ok()?;
    let resp = crate::covers::client().ok()?.get(format!("{IMAGE_CDN}{file}")).timeout(Duration::from_secs(40)).send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let bytes = resp.bytes().await.ok()?;
    let tmp = d.join(format!("{file}.parte"));
    tauri::async_runtime::spawn_blocking(move || {
        std::fs::create_dir_all(&d).ok()?;
        let small = shrink(&bytes, max);
        // Se escribe aparte y se renombra: así nadie lee una imagen a medias.
        std::fs::write(&tmp, small.as_deref().unwrap_or(&bytes)).ok()?;
        std::fs::rename(&tmp, &path).ok()?;
        Some(path)
    })
    .await
    .ok()
    .flatten()
}

/// Achica una imagen cuyo lado más largo pasa de `max`. `None` = se queda como está.
pub fn shrink(bytes: &[u8], max: u32) -> Option<Vec<u8>> {
    let open = || image::ImageReader::new(Cursor::new(bytes)).with_guessed_format().ok();
    let format = open()?.format()?;
    let (w, h) = open()?.into_dimensions().ok()?;
    if w.max(h) <= max {
        return None;
    }
    let img = crate::thumbs::upright(open()?.into_decoder().ok()?)?.resize(max, max, image::imageops::FilterType::CatmullRom);
    let mut out = Cursor::new(vec![]);
    if format == image::ImageFormat::Jpeg {
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 90).encode_image(&img.to_rgb8()).ok()?;
    } else {
        img.write_to(&mut out, format).ok()?;
    }
    Some(out.into_inner())
}

/// Rutas locales de varias imágenes; descarga las que falten (si no hay internet, devuelve las que ya estén).
pub async fn local_images(data_dir: &Path, files: &[String]) -> Vec<String> {
    let tasks: Vec<_> = files
        .iter()
        .map(|f| {
            let (d, f) = (data_dir.to_path_buf(), f.clone());
            tauri::async_runtime::spawn(async move { local_image(&d, &f, MAX_SIDE).await })
        })
        .collect();
    let mut out = vec![];
    for t in tasks {
        if let Ok(Some(p)) = t.await {
            out.push(p.display().to_string());
        }
    }
    out
}

/// Lee las consolas pedidas del índice (o del índice viejo, si todavía no se baja el nuevo).
fn load(data_dir: &Path, wanted: &HashSet<&str>) -> Result<HashMap<String, Bucket>, String> {
    let bad = |e: serde_json::Error| format!("El índice de metadatos está dañado: {e}");
    let _reading = INDEX_BUSY.read().unwrap_or_else(|e| e.into_inner());
    let mut out = HashMap::new();
    if base_state(data_dir) == "lista" {
        for sys in wanted {
            let text = match std::fs::read(index_dir(data_dir).join(format!("{sys}.json"))) {
                Ok(text) => text,
                // LaunchBox no tiene juegos de esa consola.
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
                // Cualquier otra cosa es un error: seguir dejaría sin datos a todos los juegos de esa consola.
                Err(e) => return Err(format!("No se pudo leer el índice de metadatos: {e}")),
            };
            out.insert(sys.to_string(), serde_json::from_slice(&text).map_err(bad)?);
        }
        return Ok(out);
    }
    let text = old_index(data_dir).and_then(|p| std::fs::read(p).ok()).ok_or("Primero descarga los metadatos.")?;
    let mut old: OldIndex = serde_json::from_slice(&text).map_err(bad)?;
    for sys in wanted {
        if let (Some(games), Some(alt)) = (old.games.remove(*sys), old.alt.remove(*sys)) {
            out.insert(sys.to_string(), Bucket { games, alt });
        }
    }
    Ok(out)
}

/// Busca los metadatos de cada juego. Devuelve id del juego → metadatos (solo los que coincidieron).
pub fn match_games(data_dir: &Path, games: &[Game]) -> Result<HashMap<String, GameMeta>, String> {
    // Los juegos de arcade se buscan en su sistema y luego en "Arcade".
    let is_arcade = |g: &Game| systems::by_id(&g.system).map(|s| s.family == "Arcade").unwrap_or(false);
    let mut wanted: HashSet<&str> = games.iter().map(|g| g.system.as_str()).collect();
    if games.iter().any(is_arcade) {
        wanted.insert("arcade");
    }
    let index = load(data_dir, &wanted)?;
    let mut out = HashMap::new();
    for g in games {
        let buckets: &[&str] = if is_arcade(g) { &[g.system.as_str(), "arcade"] } else { &[g.system.as_str()] };
        for b in buckets {
            let Some(bucket) = index.get(*b) else { continue };
            if let Some(m) = find(&g.title, &bucket.games, &bucket.alt) {
                out.insert(g.id.clone(), m.clone());
                break;
            }
        }
    }
    Ok(out)
}

fn find<'a>(title: &str, list: &'a [GameMeta], alt: &HashMap<String, usize>) -> Option<&'a GameMeta> {
    let k = key(title);
    if k.is_empty() {
        return None;
    }
    if let Some(&i) = alt.get(&k) {
        return list.get(i);
    }
    // Sin subtítulo ("Zelda: Ocarina of Time" ↔ "Zelda - Ocarina of Time" ya coinciden por la clave;
    // aquí se prueba quitar lo que va después de " - " o ":" en el nombre del archivo).
    for sep in [" - ", ": "] {
        if let Some((head, _)) = title.split_once(sep) {
            let hk = key(head);
            if hk.len() >= 4 {
                if let Some(&i) = alt.get(&hk) {
                    return list.get(i);
                }
            }
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keys() {
        assert_eq!(key("Legend of Dragoon, The"), key("The Legend of Dragoon"));
        assert_eq!(key("Pokémon Edición Esmeralda"), "pokemonedicionesmeralda");
        assert_eq!(key("Ratchet & Clank"), key("Ratchet and Clank"));
        assert_eq!(key("The Legend of Zelda: Ocarina of Time"), key("Legend of Zelda - Ocarina of Time, The"));
        assert_eq!(key("Parasite Eve (USA) (Disc 1)"), "parasiteeve");
    }

    #[test]
    fn index_from_xml() {
        let xml = r#"<?xml version="1.0" standalone="yes"?>
<LaunchBox>
  <Game>
    <Name>Parasite Eve</Name>
    <ReleaseDate>1998-03-29T00:00:00</ReleaseDate>
    <Overview>Aya Brea &amp; la ópera.</Overview>
    <DatabaseID>590</DatabaseID>
    <Platform>Sony Playstation</Platform>
    <ESRB>M - Mature</ESRB>
    <Genres>Horror; Role-Playing</Genres>
    <MaxPlayers>1</MaxPlayers>
    <CommunityRating>4.32554945054945</CommunityRating>
  </Game>
  <Game>
    <Name>Halo</Name>
    <DatabaseID>1</DatabaseID>
    <Platform>Microsoft Xbox</Platform>
  </Game>
  <Game>
    <Name>Pokemon Emerald Version</Name>
    <ReleaseYear>2004</ReleaseYear>
    <DatabaseID>77</DatabaseID>
    <Platform>Nintendo Game Boy Advance</Platform>
    <ESRB>Not Rated</ESRB>
  </Game>
  <GameAlternateName>
    <AlternateName>Pokémon Edición Esmeralda</AlternateName>
    <DatabaseID>77</DatabaseID>
  </GameAlternateName>
  <GameImage><DatabaseID>590</DatabaseID><FileName>trasera-jp.jpg</FileName><Type>Box - Back</Type><Region>Japan</Region></GameImage>
  <GameImage><DatabaseID>590</DatabaseID><FileName>fondo.jpg</FileName><Type>Fanart - Background</Type><Region>World</Region></GameImage>
  <GameImage><DatabaseID>590</DatabaseID><FileName>trasera-us.jpg</FileName><Type>Box - Back</Type><Region>North America</Region></GameImage>
  <GameImage><DatabaseID>590</DatabaseID><FileName>juego1.jpg</FileName><Type>Screenshot - Gameplay</Type><Region>North America</Region></GameImage>
  <GameImage><DatabaseID>590</DatabaseID><FileName>titulo.jpg</FileName><Type>Screenshot - Game Title</Type></GameImage>
  <GameImage><DatabaseID>590</DatabaseID><FileName>disco-jp.png</FileName><Type>Disc</Type><Region>Japan</Region></GameImage>
  <GameImage><DatabaseID>590</DatabaseID><FileName>disco.png</FileName><Type>Disc</Type></GameImage>
  <GameImage><DatabaseID>590</DatabaseID><FileName>logo.png</FileName><Type>Clear Logo</Type><Region>Japan</Region></GameImage>
  <GameImage><DatabaseID>77</DatabaseID><FileName>cartucho.png</FileName><Type>Cart - Front</Type></GameImage>
  <GameImage><DatabaseID>590</DatabaseID><FileName>lomo.png</FileName><Type>Box - Spine</Type><Region>North America</Region></GameImage>
  <GameImage><DatabaseID>1</DatabaseID><FileName>halo.jpg</FileName><Type>Screenshot - Gameplay</Type></GameImage>
</LaunchBox>"#;
        let tmp = std::env::temp_dir().join(format!("retrobox-meta-{}", std::process::id()));
        std::fs::create_dir_all(dir(&tmp)).unwrap();
        let zip_path = tmp.join("m.zip");
        {
            let mut z = zip::ZipWriter::new(std::fs::File::create(&zip_path).unwrap());
            z.start_file("Metadata.xml", zip::write::SimpleFileOptions::default()).unwrap();
            z.write_all(xml.as_bytes()).unwrap();
            z.finish().unwrap();
        }
        assert_eq!(base_state(&tmp), "no");
        build_index(&zip_path, &index_dir(&tmp)).unwrap();
        assert_eq!(base_state(&tmp), "lista");
        assert!(!needs_download(&tmp));
        // Un archivo por consola: solo se leen las de la biblioteca.
        assert!(index_dir(&tmp).join("ps1.json").is_file() && index_dir(&tmp).join("xbox.json").is_file());
        let game = |id: &str, title: &str, system: &str| Game {
            id: id.into(), title: title.into(), stem: title.into(), system: system.into(), path: String::new(), size: 0,
            region: None, added_at: 0, cover: None, back: None, discs: vec![],
        };
        let found = match_games(&tmp, &[game("a", "Parasite Eve", "ps1"), game("b", "Pokémon Edición Esmeralda", "gba"), game("c", "Halo", "ps2")]).unwrap();
        let pe = &found["a"];
        assert_eq!(pe.overview, "Aya Brea & la ópera.");
        assert_eq!(pe.release, "1998-03-29");
        assert_eq!(pe.esrb, "M - Mature");
        assert_eq!(pe.genres, "Horror, Role-Playing");
        assert_eq!(pe.rating, Some(4.3));
        // Capturas antes que el fondo; las imágenes de EE. UU. ganan a las de Japón.
        assert_eq!(shot_files(pe), vec!["juego1.jpg", "titulo.jpg", "fondo.jpg"]);
        assert_eq!(pe.art("back").as_deref(), Some("trasera-us.jpg"));
        assert_eq!(pe.art("spine").as_deref(), Some("lomo.png"));
        assert_eq!(pe.art("disc").as_deref(), Some("disco.png"));
        assert_eq!(pe.art("logo").as_deref(), Some("logo.png"));
        assert_eq!(pe.art("fanart").as_deref(), Some("fondo.jpg"));
        assert_eq!(pe.art("cart"), None);
        assert_eq!(found["b"].art("cart").as_deref(), Some("cartucho.png"));
        assert_eq!(found["b"].name, "Pokemon Emerald Version");
        assert_eq!(found["b"].release, "2004");
        assert_eq!(found["b"].esrb, "");
        assert!(!found.contains_key("c"));
        let _ = std::fs::remove_dir_all(&tmp);
    }

    /// Con el índice de una versión anterior todo sigue funcionando hasta que se baje el nuevo.
    #[test]
    fn old_index_still_works() {
        let tmp = std::env::temp_dir().join(format!("retrobox-meta-v4-{}", std::process::id()));
        std::fs::create_dir_all(dir(&tmp)).unwrap();
        std::fs::write(
            dir(&tmp).join("indice-v4.json"),
            r#"{"games":{"ps1":[{"name":"Crash Bandicoot","spine":"~lomo.png"}]},"alt":{"ps1":{"crashbandicoot":0}}}"#,
        )
        .unwrap();
        assert_eq!(base_state(&tmp), "vieja");
        assert!(needs_download(&tmp));
        let g = Game { id: "x".into(), title: "Crash Bandicoot".into(), system: "ps1".into(), ..Default::default() };
        let found = match_games(&tmp, &[g]).unwrap();
        assert_eq!(found["x"].art("spine").as_deref(), Some("lomo.png"));
        assert_eq!(found["x"].disc, None);
        let _ = std::fs::remove_dir_all(&tmp);
    }

    /// Quien viene de la 0.1.7 trae un índice que ya no se lee: no sirve para buscar, pero sí para saber que hay que renovarlo.
    #[test]
    fn very_old_index_is_renewed() {
        let tmp = std::env::temp_dir().join(format!("retrobox-meta-v2-{}", std::process::id()));
        std::fs::create_dir_all(dir(&tmp)).unwrap();
        assert_eq!(base_state(&tmp), "no");
        std::fs::write(dir(&tmp).join("indice-v2.json"), "{}").unwrap();
        assert_eq!(base_state(&tmp), "vieja");
        assert!(!has_index(&tmp));
        assert!(needs_download(&tmp));
        let g = Game { id: "x".into(), title: "Crash Bandicoot".into(), system: "ps1".into(), ..Default::default() };
        assert!(match_games(&tmp, &[g]).is_err());
        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn swap_keeps_the_old_one_on_error() {
        let tmp = std::env::temp_dir().join(format!("retrobox-cambio-{}", std::process::id()));
        let (new, out) = (tmp.join("v5.tmp"), tmp.join("v5"));
        let put = |d: &Path, text: &str| {
            std::fs::create_dir_all(d).unwrap();
            std::fs::write(d.join("ps1.json"), text).unwrap();
        };
        let read = || std::fs::read_to_string(out.join("ps1.json")).unwrap();
        // La primera vez no hay nada que apartar.
        put(&new, "uno");
        swap_dir(&new, &out).unwrap();
        assert_eq!(read(), "uno");
        put(&new, "dos");
        swap_dir(&new, &out).unwrap();
        assert_eq!(read(), "dos");
        // La nueva no está: se queda la que había.
        assert!(swap_dir(&new, &out).is_err());
        assert_eq!(read(), "dos");
        assert_eq!(std::fs::read_dir(&tmp).unwrap().count(), 1);
        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn one_lock_per_file() {
        let a = file_lock("candado-a.jpg");
        assert!(Arc::ptr_eq(&a, &file_lock("candado-a.jpg")));
        assert!(!Arc::ptr_eq(&a, &file_lock("candado-b.jpg")));
        let held = a.try_lock().unwrap();
        assert!(file_lock("candado-a.jpg").try_lock().is_err());
        drop(held);
        assert!(file_lock("candado-a.jpg").try_lock().is_ok());
    }

    #[test]
    fn manual_text_keeps_new_images() {
        let mut mine = GameMeta { name: "Mi nombre".into(), overview: "Mi texto".into(), back: Some("vieja.jpg".into()), ..Default::default() };
        mine.take_images(&GameMeta { name: "Otro".into(), disc: Some("disco.png".into()), shots: vec!["a.jpg".into()], ..Default::default() });
        assert_eq!((mine.name.as_str(), mine.overview.as_str()), ("Mi nombre", "Mi texto"));
        assert_eq!(mine.back.as_deref(), Some("vieja.jpg"));
        assert_eq!(mine.disc.as_deref(), Some("disco.png"));
        assert_eq!(mine.shots, vec!["a.jpg"]);
    }

    #[test]
    fn shrink_only_when_huge() {
        let png = |w, h| {
            let mut out = Cursor::new(vec![]);
            image::RgbaImage::from_pixel(w, h, image::Rgba([200, 40, 40, 128])).write_to(&mut out, image::ImageFormat::Png).unwrap();
            out.into_inner()
        };
        assert!(shrink(&png(300, 200), 400).is_none());
        let small = image::load_from_memory(&shrink(&png(900, 300), 300).unwrap()).unwrap();
        assert_eq!((small.width(), small.height()), (300, 100));
        // Conserva la transparencia (discos, cartuchos y logotipos no tienen fondo).
        assert_eq!(small.to_rgba8().get_pixel(10, 10)[3], 128);
        assert!(shrink(b"esto no es una imagen", 100).is_none());
    }
}

#[cfg(test)]
mod real_tests {
    use super::*;

    /// Con la base real: `RETROBOX_LB_ZIP=~/.cache/retrobox-dev/lb/Metadata.zip cargo test real_index -- --ignored`
    /// `RETROBOX_LB_SALIDA=<carpeta de datos>` conserva el índice (para probar la app sin volver a bajar la base).
    #[test]
    #[ignore]
    fn real_index() {
        let zip = std::env::var("RETROBOX_LB_ZIP").expect("RETROBOX_LB_ZIP");
        let keep = std::env::var("RETROBOX_LB_SALIDA").ok().map(PathBuf::from);
        let tmp = keep.clone().unwrap_or_else(|| std::env::temp_dir().join(format!("retrobox-lb-{}", std::process::id())));
        std::fs::create_dir_all(tmp.join("metadatos")).unwrap();
        build_index(Path::new(&zip), &tmp.join("metadatos").join(INDEX)).unwrap();
        let game = |system: &str, title: &str| Game { id: format!("{system}-{title}"), title: title.into(), system: system.into(), ..Default::default() };
        let games = vec![
            game("cps1", "Street Fighter II: The World Warrior"),
            game("cps3", "Street Fighter III 3rd Strike: Fight for the Future"),
            game("neogeo", "The King of Fighters '98 - The Slugfest"),
            game("naomi", "Marvel vs. Capcom 2: New Age of Heroes"),
            game("dc", "Shenmue"),
            game("saturn", "Nights into Dreams..."),
            game("xbox", "Halo: Combat Evolved"),
            game("x360", "Halo 3"),
            game("ps3", "Demon's Souls"),
            game("n3ds", "Super Mario 3D Land"),
            game("wiiu", "Mario Kart 8"),
        ];
        let found = match_games(&tmp, &games).unwrap();
        for g in &games {
            println!("{:<8} {:<55} → {}", g.system, g.title, found.get(&g.id).map(|m| m.name.as_str()).unwrap_or("—"));
        }
        let size: u64 = std::fs::read_dir(index_dir(&tmp)).unwrap().filter_map(|e| e.ok()?.metadata().ok()).map(|m| m.len()).sum();
        println!("índice: {} MB", size / 1_000_000);
        let t = std::time::Instant::now();
        let art = match_games(&tmp, &games).unwrap();
        println!("asignar: {} ms · con disco: {} · con logotipo: {}", t.elapsed().as_millis(), art.values().filter(|m| m.disc.is_some()).count(), art.values().filter(|m| m.logo.is_some()).count());
        if keep.is_none() {
            let _ = std::fs::remove_dir_all(&tmp);
        }
        assert!(found.len() >= 9);
    }
}
