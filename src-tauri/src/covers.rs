//! Descarga de portadas desde libretro-thumbnails y de fotos de consolas desde Wikipedia.
//!
//! libretro nombra sus imágenes con el formato No-Intro/Redump ("Parasite Eve (USA) (Disc 1).png"),
//! que casi nunca coincide con el nombre de tus archivos. Por eso primero se baja la lista de
//! imágenes de cada consola y luego se elige la que mejor coincide por título y región.

use crate::library::{cache_dir, thumb_name};
use crate::store::Game;
use crate::systems;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

const BASE: &str = "https://thumbnails.libretro.com";
/// La lista de imágenes se vuelve a bajar si tiene más de 14 días.
const INDEX_MAX_AGE: Duration = Duration::from_secs(14 * 24 * 3600);

/// Un solo cliente para toda la app: así se reutilizan las conexiones ya abiertas.
pub fn client() -> Result<reqwest::Client, String> {
    static CLIENT: std::sync::OnceLock<reqwest::Client> = std::sync::OnceLock::new();
    if let Some(c) = CLIENT.get() {
        return Ok(c.clone());
    }
    let c = reqwest::Client::builder()
        .user_agent("RetroBox/0.1 (launcher personal; https://github.com)")
        .connect_timeout(Duration::from_secs(8))
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|e| e.to_string())?;
    Ok(CLIENT.get_or_init(|| c).clone())
}

/// Saca los nombres de archivo .png de una página "Index of" de Apache.
pub fn parse_index(html: &str) -> Vec<String> {
    let mut out = vec![];
    for part in html.split("href=\"").skip(1) {
        let Some(end) = part.find('"') else { continue };
        let href = &part[..end];
        if !href.to_ascii_lowercase().ends_with(".png") || href.contains('/') {
            continue;
        }
        if let Ok(name) = urlencoding::decode(href) {
            out.push(name.trim_end_matches(".png").trim_end_matches(".PNG").to_string());
        }
    }
    out
}

fn index_file(data_dir: &Path, system: &str) -> PathBuf {
    data_dir.join("covers").join("_listas").join(format!("{system}.txt"))
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum Source {
    Libretro,
    GitHub,
}

/// Nombre del repositorio de GitHub de una consola ("Sony - PlayStation" -> "Sony_-_PlayStation").
fn repo(sys: &systems::SystemDef) -> String {
    sys.libretro.replace(' ', "_")
}

fn image_url(source: Source, sys: &systems::SystemDef, name: &str) -> String {
    match source {
        Source::Libretro => format!("{BASE}/{}/Named_Boxarts/{}.png", urlencoding::encode(sys.libretro), urlencoding::encode(name)),
        Source::GitHub => format!("https://raw.githubusercontent.com/libretro-thumbnails/{}/HEAD/Named_Boxarts/{}.png", repo(sys), urlencoding::encode(name)),
    }
}

/// Lista desde el servidor de libretro (página "Index of").
async fn libretro_index(client: &reqwest::Client, sys: &systems::SystemDef) -> Result<Vec<String>, String> {
    let url = format!("{BASE}/{}/Named_Boxarts/", urlencoding::encode(sys.libretro));
    let resp = client.get(&url).send().await.map_err(|_| "Sin conexión con libretro-thumbnails. Revisa tu internet.".to_string())?;
    if !resp.status().is_success() {
        return Err(format!("libretro-thumbnails respondió {}", resp.status()));
    }
    let names = parse_index(&resp.text().await.map_err(|e| e.to_string())?);
    if names.is_empty() {
        return Err("libretro-thumbnails no devolvió la lista de portadas".into());
    }
    Ok(names)
}

async fn gh_json(client: &reqwest::Client, url: &str) -> Result<serde_json::Value, String> {
    let resp = client
        .get(url)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|_| "Sin conexión con GitHub. Revisa tu internet.".to_string())?;
    if !resp.status().is_success() {
        return Err(format!("GitHub respondió {}", resp.status()));
    }
    resp.json().await.map_err(|e| e.to_string())
}

/// Lista desde el repositorio de GitHub de libretro-thumbnails (dos consultas a la API).
async fn github_index(client: &reqwest::Client, sys: &systems::SystemDef) -> Result<Vec<String>, String> {
    let base = format!("https://api.github.com/repos/libretro-thumbnails/{}/git/trees", repo(sys));
    // La rama principal suele ser "master"; si no existe, se intenta "main".
    let root = match gh_json(client, &format!("{base}/master")).await {
        Ok(r) => r,
        Err(e) if e.starts_with("Sin conexión") => return Err(e),
        Err(_) => gh_json(client, &format!("{base}/main")).await?,
    };
    let sha = root
        .pointer("/tree")
        .and_then(|t| t.as_array())
        .and_then(|t| t.iter().find(|e| e.get("path").and_then(|p| p.as_str()) == Some("Named_Boxarts")))
        .and_then(|e| e.get("sha").and_then(|s| s.as_str()))
        .ok_or("El repositorio no tiene carpeta Named_Boxarts")?
        .to_string();
    let folder = gh_json(client, &format!("{base}/{sha}")).await?;
    Ok(parse_github_tree(&folder))
}

/// Nombres de imagen de un árbol de la API de GitHub.
pub fn parse_github_tree(json: &serde_json::Value) -> Vec<String> {
    json.pointer("/tree")
        .and_then(|t| t.as_array())
        .map(|t| {
            t.iter()
                .filter_map(|e| e.get("path").and_then(|p| p.as_str()))
                .filter(|p| p.to_ascii_lowercase().ends_with(".png"))
                .map(|p| p[..p.len() - 4].to_string())
                .collect()
        })
        .unwrap_or_default()
}

/// Lista de nombres disponibles para una consola: caché reciente, servidor de libretro o GitHub.
async fn index(client: &reqwest::Client, data_dir: &Path, sys: &systems::SystemDef) -> Result<(Vec<String>, Source), String> {
    let f = index_file(data_dir, sys.id);
    if let Ok(meta) = std::fs::metadata(&f) {
        let fresh = meta.modified().ok().and_then(|m| SystemTime::now().duration_since(m).ok()).map(|age| age < INDEX_MAX_AGE).unwrap_or(false);
        if fresh {
            if let Ok(s) = std::fs::read_to_string(&f) {
                let mut lines = s.lines();
                let src = if lines.next() == Some("#github") { Source::GitHub } else { Source::Libretro };
                let names: Vec<String> = lines.map(str::to_string).collect();
                if !names.is_empty() {
                    return Ok((names, src));
                }
            }
        }
    }
    let (names, src) = match libretro_index(client, sys).await {
        Ok(n) => (n, Source::Libretro),
        Err(first) => match github_index(client, sys).await {
            Ok(n) if !n.is_empty() => (n, Source::GitHub),
            Ok(_) => return Err(first),
            Err(second) => return Err(if first.starts_with("Sin conexión") && second.starts_with("Sin conexión") { first } else { format!("{first}; {second}") }),
        },
    };
    if let Some(dir) = f.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    let header = if src == Source::GitHub { "#github" } else { "#libretro" };
    let _ = std::fs::write(&f, format!("{header}\n{}", names.join("\n")));
    Ok((names, src))
}

/// Descarga una imagen. En GitHub algunas portadas son enlaces simbólicos: el archivo trae
/// solo el nombre de la imagen real, y se sigue ese enlace.
async fn fetch_image(client: &reqwest::Client, source: Source, sys: &systems::SystemDef, name: &str) -> Option<Vec<u8>> {
    let mut current = name.to_string();
    for _ in 0..3 {
        let resp = client.get(image_url(source, sys, &current)).send().await.ok()?;
        if !resp.status().is_success() {
            return None;
        }
        let bytes = resp.bytes().await.ok()?.to_vec();
        if bytes.starts_with(&[0x89, b'P', b'N', b'G']) || bytes.starts_with(&[0xFF, 0xD8]) {
            return Some(bytes);
        }
        // Enlace simbólico: el contenido es la ruta relativa de la imagen real.
        let target = String::from_utf8(bytes).ok()?;
        let target = target.trim().rsplit('/').next()?.trim_end_matches(".png").to_string();
        if target.is_empty() || target.len() > 300 {
            return None;
        }
        current = target;
    }
    None
}

/// Clave de comparación: título limpio, en minúsculas, solo letras y números.
fn key(title: &str) -> String {
    let t = systems::clean_title(title).to_lowercase().replace('&', "and");
    t.chars().filter(|c| c.is_alphanumeric()).collect()
}

/// Lista de una consola ya preparada para buscar: calcular la clave de miles de nombres por cada juego
/// tardaba varios segundos en bibliotecas grandes.
pub struct Names<'a> {
    exact: std::collections::HashSet<&'a str>,
    by_key: HashMap<String, Vec<&'a String>>,
}

impl<'a> Names<'a> {
    pub fn new(names: &'a [String]) -> Self {
        let mut by_key: HashMap<String, Vec<&'a String>> = HashMap::new();
        for n in names {
            by_key.entry(key(n)).or_default().push(n);
        }
        Self { exact: names.iter().map(String::as_str).collect(), by_key }
    }
}

/// Elige el mejor nombre de la lista para un juego. Devuelve `None` si ninguno coincide.
pub fn best_match(game: &Game, names: &Names) -> Option<String> {
    // 1) Si el archivo ya tiene el nombre exacto de libretro, se usa directo.
    let exact = thumb_name(&game.stem);
    if names.exact.contains(exact.as_str()) {
        return Some(exact);
    }
    // 2) Mismo título; se puntúa por región, disco y versiones raras.
    let want = key(&game.title);
    if want.is_empty() {
        return None;
    }
    let mut best: Option<(&String, i32)> = None;
    for n in names.by_key.get(&want)?.iter().copied() {
        let low = n.to_lowercase();
        let mut score = 0;
        match (&game.region, systems::region(n)) {
            (Some(a), Some(b)) if *a == b => score += 10,
            (None, Some(b)) if b == "USA" => score += 4,
            _ => {}
        }
        match systems::disc_info(n) {
            None => score += 3,
            Some((_, 1)) => score += 2,
            Some(_) => score -= 4,
        }
        for bad in ["(demo", "(beta", "(proto", "(sample", "(kiosk", "(rev"] {
            if low.contains(bad) {
                score -= 6;
            }
        }
        if best.map(|(_, s)| score > s).unwrap_or(true) {
            best = Some((n, score));
        }
    }
    best.map(|(n, _)| n.clone())
}

pub struct CoverResult {
    pub found: usize,
    pub total: usize,
    pub errors: Vec<String>,
}

/// Portadas que se bajan a la vez.
const PARALLEL: usize = 4;

/// Descarga los frentes que falten. `progress(hechos, total, encontrados)` se llama conforme avanza.
pub async fn download_missing(data_dir: &Path, games: &[Game], mut progress: impl FnMut(usize, usize, usize)) -> Result<CoverResult, String> {
    let client = client()?;
    let mut by_system: HashMap<&str, Vec<&Game>> = HashMap::new();
    for g in games.iter().filter(|g| g.cover.is_none()) {
        by_system.entry(g.system.as_str()).or_default().push(g);
    }
    let total: usize = by_system.values().map(Vec::len).sum();
    let (mut done, mut found) = (0, 0);
    let mut errors = vec![];
    for (sys_id, list) in by_system {
        let Some(sys) = systems::by_id(sys_id) else { continue };
        let (names, source) = match index(&client, data_dir, sys).await {
            Ok(n) => n,
            Err(e) => {
                let offline = e.starts_with("Sin conexión");
                errors.push(if offline { e } else { format!("{}: {e}", sys.label) });
                done += list.len();
                progress(done, total, found);
                // Sin internet no tiene caso intentar con las demás consolas.
                if offline {
                    break;
                }
                continue;
            }
        };
        let ready = Names::new(&names);
        let dir = cache_dir(data_dir, sys_id);
        let _ = std::fs::create_dir_all(&dir);
        // Los que no tienen portada en la lista se cuentan de una vez.
        let wanted: Vec<(String, PathBuf)> = list
            .iter()
            // Se guarda con el nombre del archivo del usuario para que la búsqueda local la encuentre.
            .filter_map(|g| Some((best_match(g, &ready)?, dir.join(format!("{}.png", thumb_name(&g.stem))))))
            .collect();
        done += list.len() - wanted.len();
        progress(done, total, found);
        for group in wanted.chunks(PARALLEL) {
            let tasks: Vec<_> = group
                .iter()
                .cloned()
                .map(|(name, file)| {
                    let client = client.clone();
                    tauri::async_runtime::spawn(async move {
                        // Si la fuente principal falla con esta imagen, se intenta la otra.
                        let other = if source == Source::Libretro { Source::GitHub } else { Source::Libretro };
                        let mut bytes = fetch_image(&client, source, sys, &name).await;
                        if bytes.is_none() {
                            bytes = fetch_image(&client, other, sys, &name).await;
                        }
                        bytes.map(|b| std::fs::write(file, b).is_ok()).unwrap_or(false)
                    })
                })
                .collect();
            for t in tasks {
                if t.await.unwrap_or(false) {
                    found += 1;
                }
                done += 1;
                progress(done, total, found);
            }
        }
    }
    Ok(CoverResult { found, total, errors })
}

/// Portada candidata para elegir a mano.
#[derive(serde::Serialize)]
pub struct Candidate {
    pub name: String,
    /// Vista previa (raw.githubusercontent.com).
    pub url: String,
}

/// Palabras de un título para comparar (minúsculas, sin signos).
fn words(s: &str) -> Vec<String> {
    s.to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty() && *w != "the")
        .map(str::to_string)
        .collect()
}

/// Ordena los nombres por parecido con lo buscado: cuántas palabras coinciden, y si el nombre limpio es igual.
pub fn rank<'a>(query: &str, names: &'a [String], limit: usize) -> Vec<&'a String> {
    let q = words(query);
    let qk = key(query);
    if q.is_empty() {
        return vec![];
    }
    let mut scored: Vec<(i64, &String)> = names
        .iter()
        .filter_map(|n| {
            let w = words(n);
            let hits = q.iter().filter(|x| w.iter().any(|y| y == *x || (x.len() >= 4 && y.starts_with(x.as_str())))).count() as i64;
            if hits == 0 {
                return None;
            }
            let exact = if key(n) == qk { 100 } else { 0 };
            // Más palabras en común, primero; a igualdad, el nombre más corto (menos extras).
            Some((exact + hits * 10 - (w.len() as i64 - hits).max(0), n))
        })
        .collect();
    scored.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.len().cmp(&b.1.len())));
    scored.into_iter().take(limit).map(|(_, n)| n).collect()
}

/// Busca portadas en libretro-thumbnails para una consola, ordenadas por parecido con `query`.
pub async fn candidates(data_dir: &Path, system: &str, query: &str) -> Result<Vec<Candidate>, String> {
    let sys = systems::by_id(system).ok_or("Consola desconocida.")?;
    let client = client()?;
    let (names, _) = index(&client, data_dir, sys).await?;
    // En GitHub algunas portadas son enlaces simbólicos (el archivo trae solo el nombre de la imagen real):
    // para la vista previa se resuelven en paralelo y se quitan las que terminan en la misma imagen.
    let tasks: Vec<_> = rank(query, &names, 36)
        .into_iter()
        .map(|n| {
            let (client, n) = (client.clone(), n.clone());
            let url = image_url(Source::GitHub, sys, &n);
            let dir_url = url.rsplit_once('/').map(|(d, _)| d.to_string()).unwrap_or_default();
            tauri::async_runtime::spawn(async move {
                let resp = client.get(&url).send().await.ok()?;
                if !resp.status().is_success() {
                    return None;
                }
                let is_link = resp.headers().get("content-type").and_then(|v| v.to_str().ok()).map(|t| t.starts_with("text/")).unwrap_or(false);
                if !is_link {
                    return Some(Candidate { name: n, url });
                }
                let target = resp.text().await.ok()?.trim().to_string();
                if target.is_empty() || target.contains('\n') || target.len() > 300 {
                    return None;
                }
                Some(Candidate { name: n, url: format!("{dir_url}/{}", urlencoding::encode(&target)) })
            })
        })
        .collect();
    let mut out: Vec<Candidate> = vec![];
    for t in tasks {
        if let Ok(Some(c)) = t.await {
            if !out.iter().any(|o| o.url == c.url) {
                out.push(c);
            }
        }
    }
    if out.is_empty() && names.is_empty() {
        return Err("No se pudo obtener la lista de portadas. Revisa tu conexión.".into());
    }
    Ok(out)
}

/// Descarga una portada concreta de libretro-thumbnails.
pub async fn download_one(system: &str, name: &str) -> Result<Vec<u8>, String> {
    let sys = systems::by_id(system).ok_or("Consola desconocida.")?;
    let client = client()?;
    for source in [Source::GitHub, Source::Libretro] {
        if let Some(b) = fetch_image(&client, source, sys, name).await {
            return Ok(b);
        }
    }
    Err("No se pudo descargar esa portada. Revisa tu conexión.".into())
}

/// Artículo de Wikipedia de cada consola; su imagen principal es una foto del aparato.
const CONSOLE_ARTICLES: &[(&str, &str)] = &[
    ("nes", "Nintendo_Entertainment_System"),
    ("snes", "Super_Nintendo_Entertainment_System"),
    ("n64", "Nintendo_64"),
    ("gc", "GameCube"),
    ("wii", "Wii"),
    ("gb", "Game_Boy"),
    ("gbc", "Game_Boy_Color"),
    ("gba", "Game_Boy_Advance"),
    ("nds", "Nintendo_DS"),
    ("md", "Sega_Genesis"),
    ("ps1", "PlayStation_(console)"),
    ("ps2", "PlayStation_2"),
    ("psp", "PlayStation_Portable"),
    ("ps3", "PlayStation_3"),
    ("n3ds", "Nintendo_3DS"),
    ("wiiu", "Wii_U"),
    ("dc", "Dreamcast"),
    ("saturn", "Sega_Saturn"),
    ("naomi", "Sega_NAOMI"),
    ("neogeo", "Neo_Geo_(system)"),
    ("cps1", "CP_System"),
    ("cps2", "CP_System_II"),
    ("cps3", "CP_System_III"),
    ("xbox", "Xbox_(console)"),
    ("x360", "Xbox_360"),
];

pub fn consoles_dir(data_dir: &Path) -> PathBuf {
    data_dir.join("consoles")
}

/// Imágenes de consola disponibles en la carpeta local (descargadas o puestas por ti).
pub fn console_images(data_dir: &Path) -> HashMap<String, String> {
    let dir = consoles_dir(data_dir);
    let mut out = HashMap::new();
    for (id, _) in CONSOLE_ARTICLES {
        for ext in ["png", "jpg", "jpeg", "webp"] {
            let p = dir.join(format!("{id}.{ext}"));
            if p.is_file() {
                out.insert(id.to_string(), p.display().to_string());
                break;
            }
        }
    }
    out
}

/// Distancia de color (mayor diferencia entre canales).
fn color_dist(p: &image::Rgba<u8>, bg: [u8; 3]) -> u8 {
    (0..3).map(|i| p[i].abs_diff(bg[i])).max().unwrap_or(0)
}

/// Quita el fondo liso (blanco o de un solo color) de una foto: se rellena desde los bordes todo lo
/// que se parezca al color del borde, se suavizan las orillas y se recorta al contorno del aparato.
/// Devuelve `None` si la imagen ya tiene transparencia o si su fondo no es liso (foto con escenario).
pub fn remove_background(img: &image::RgbaImage) -> Option<image::RgbaImage> {
    // Diferencias de color: hasta SOFT es fondo puro; de SOFT a HARD, fondo con artefactos (semitransparente);
    // en la orilla del aparato, de SOFT a EDGE se mezcla para no dejar un halo blanco.
    const SOFT: u8 = 10;
    const HARD: u8 = 26;
    const EDGE: u8 = 70;
    let (w, h) = img.dimensions();
    if w < 3 || h < 3 {
        return None;
    }
    let border: Vec<(u32, u32)> = (0..w).flat_map(|x| [(x, 0), (x, h - 1)]).chain((1..h - 1).flat_map(|y| [(0, y), (w - 1, y)])).collect();
    let transparent = border.iter().filter(|&&(x, y)| img.get_pixel(x, y)[3] < 250).count();
    if transparent * 4 > border.len() {
        return None;
    }
    // Color de fondo: mediana de cada canal en el borde.
    let mut bg = [0u8; 3];
    for (c, v) in bg.iter_mut().enumerate() {
        let mut vals: Vec<u8> = border.iter().map(|&(x, y)| img.get_pixel(x, y)[c]).collect();
        vals.sort_unstable();
        *v = vals[vals.len() / 2];
    }
    let near = border.iter().filter(|&&(x, y)| color_dist(img.get_pixel(x, y), bg) <= HARD).count();
    if near * 10 < border.len() * 7 {
        return None;
    }

    // Relleno por inundación desde los bordes.
    let idx = |x: u32, y: u32| (y * w + x) as usize;
    let mut is_bg = vec![false; (w * h) as usize];
    let mut stack: Vec<(u32, u32)> = Vec::new();
    for &(x, y) in &border {
        if color_dist(img.get_pixel(x, y), bg) <= HARD && !is_bg[idx(x, y)] {
            is_bg[idx(x, y)] = true;
            stack.push((x, y));
        }
    }
    while let Some((x, y)) = stack.pop() {
        let around = [(x.wrapping_sub(1), y), (x + 1, y), (x, y.wrapping_sub(1)), (x, y + 1)];
        for (nx, ny) in around {
            if nx < w && ny < h && !is_bg[idx(nx, ny)] && color_dist(img.get_pixel(nx, ny), bg) <= HARD {
                is_bg[idx(nx, ny)] = true;
                stack.push((nx, ny));
            }
        }
    }

    // Huecos cerrados (entre el cable y el control, por ejemplo): zonas grandes de fondo puro que el
    // relleno desde los bordes no alcanza. Los brillos del plástico son pequeños y se quedan.
    let min_hole = ((w * h) as usize / 1000).max(64);
    let mut seen = is_bg.clone();
    for y in 0..h {
        for x in 0..w {
            if seen[idx(x, y)] || color_dist(img.get_pixel(x, y), bg) > SOFT {
                continue;
            }
            let mut region = vec![(x, y)];
            seen[idx(x, y)] = true;
            let mut i = 0;
            while i < region.len() {
                let (cx, cy) = region[i];
                i += 1;
                for (nx, ny) in [(cx.wrapping_sub(1), cy), (cx + 1, cy), (cx, cy.wrapping_sub(1)), (cx, cy + 1)] {
                    if nx < w && ny < h && !seen[idx(nx, ny)] && color_dist(img.get_pixel(nx, ny), bg) <= HARD {
                        seen[idx(nx, ny)] = true;
                        region.push((nx, ny));
                    }
                }
            }
            if region.len() >= min_hole {
                for (rx, ry) in region {
                    is_bg[idx(rx, ry)] = true;
                }
            }
        }
    }

    // Transparencia: el fondo desaparece; las orillas se mezclan quitando el color del fondo.
    let mut out = img.clone();
    for y in 0..h {
        for x in 0..w {
            let p = *img.get_pixel(x, y);
            let d = color_dist(&p, bg);
            let alpha = if is_bg[idx(x, y)] {
                (d.saturating_sub(SOFT) as f32 / (HARD - SOFT) as f32).min(1.0) * 0.5
            } else {
                let touches = [(x.wrapping_sub(1), y), (x + 1, y), (x, y.wrapping_sub(1)), (x, y + 1)]
                    .iter()
                    .any(|&(nx, ny)| nx < w && ny < h && is_bg[idx(nx, ny)]);
                if touches { (d.saturating_sub(SOFT) as f32 / (EDGE - SOFT) as f32).clamp(0.5, 1.0) } else { 1.0 }
            };
            let q = out.get_pixel_mut(x, y);
            if alpha <= 0.0 {
                *q = image::Rgba([0, 0, 0, 0]);
            } else if alpha < 1.0 {
                for c in 0..3 {
                    let v = (p[c] as f32 - bg[c] as f32 * (1.0 - alpha)) / alpha;
                    q[c] = v.round().clamp(0.0, 255.0) as u8;
                }
                q[3] = (p[3] as f32 * alpha).round() as u8;
            }
        }
    }

    // Recorte al contorno visible.
    let (mut x0, mut y0, mut x1, mut y1) = (w, h, 0, 0);
    for (x, y, p) in out.enumerate_pixels() {
        if p[3] > 8 {
            x0 = x0.min(x);
            y0 = y0.min(y);
            x1 = x1.max(x);
            y1 = y1.max(y);
        }
    }
    if x1 < x0 || y1 < y0 {
        return None;
    }
    Some(image::imageops::crop_imm(&out, x0, y0, x1 - x0 + 1, y1 - y0 + 1).to_image())
}

/// Guarda la foto de una consola sin fondo como `<id>.png`; si no se puede limpiar, la guarda tal cual.
fn save_console_image(dir: &Path, id: &str, bytes: &[u8], ext: &str) -> bool {
    if let Ok(img) = image::load_from_memory(bytes) {
        if let Some(clean) = remove_background(&img.to_rgba8()) {
            return clean.save_with_format(dir.join(format!("{id}.png")), image::ImageFormat::Png).is_ok();
        }
    }
    std::fs::write(dir.join(format!("{id}.{ext}")), bytes).is_ok()
}

/// Quita el fondo a las fotos de consolas descargadas antes de que existiera esta limpieza (una sola vez).
pub fn clean_console_images(data_dir: &Path) {
    let dir = consoles_dir(data_dir);
    let mark = dir.join(".sin-fondo");
    if !dir.is_dir() || mark.exists() {
        return;
    }
    for (id, path) in console_images(data_dir) {
        let path = PathBuf::from(path);
        let Ok(bytes) = std::fs::read(&path) else { continue };
        let Ok(img) = image::load_from_memory(&bytes) else { continue };
        let Some(clean) = remove_background(&img.to_rgba8()) else { continue };
        let target = dir.join(format!("{id}.png"));
        if clean.save_with_format(&target, image::ImageFormat::Png).is_ok() && path != target {
            let _ = std::fs::remove_file(&path);
        }
    }
    let _ = std::fs::write(mark, "");
}

/// URL de la imagen principal de un artículo (API de MediaWiki; si falla, la API REST).
async fn wiki_image(client: &reqwest::Client, article: &str) -> Option<String> {
    let api = format!(
        "https://en.wikipedia.org/w/api.php?action=query&prop=pageimages&piprop=thumbnail&pithumbsize=500&redirects=1&format=json&titles={}",
        urlencoding::encode(article)
    );
    if let Ok(resp) = client.get(&api).send().await {
        if let Ok(json) = resp.json::<serde_json::Value>().await {
            if let Some(pages) = json.pointer("/query/pages").and_then(|p| p.as_object()) {
                if let Some(src) = pages.values().find_map(|p| p.pointer("/thumbnail/source").and_then(|v| v.as_str())) {
                    return Some(src.to_string());
                }
            }
        }
    }
    let rest = format!("https://en.wikipedia.org/api/rest_v1/page/summary/{article}");
    let json = client.get(&rest).send().await.ok()?.json::<serde_json::Value>().await.ok()?;
    json.pointer("/thumbnail/source").and_then(|v| v.as_str()).map(str::to_string)
}

/// Descarga la foto principal del artículo de Wikipedia de cada consola que no tenga imagen.
pub async fn download_console_images(data_dir: &Path) -> Result<(usize, usize), String> {
    let client = client()?;
    let dir = consoles_dir(data_dir);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let have = console_images(data_dir);
    let (mut ok, mut total) = (0, 0);
    for (id, article) in CONSOLE_ARTICLES {
        if have.contains_key(*id) {
            continue;
        }
        total += 1;
        let Some(src) = wiki_image(&client, article).await else { continue };
        let src = src.as_str();
        let ext = if src.to_lowercase().contains(".jpg") || src.to_lowercase().contains(".jpeg") { "jpg" } else { "png" };
        if let Ok(img) = client.get(src).send().await {
            if img.status().is_success() {
                if let Ok(bytes) = img.bytes().await {
                    if save_console_image(&dir, id, &bytes, ext) {
                        ok += 1;
                    }
                }
            }
        }
        tokio::time::sleep(Duration::from_millis(200)).await;
    }
    Ok((ok, total))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn game(stem: &str) -> Game {
        Game {
            id: "x".into(),
            title: systems::clean_title(stem),
            stem: stem.into(),
            system: "ps1".into(),
            path: String::new(),
            size: 0,
            region: systems::region(stem),
            added_at: 0,
            cover: None,
            back: None,
            discs: vec![],
        }
    }

    #[test]
    fn removes_plain_background() {
        // Fondo blanco con ruido leve, un aparato gris claro con orilla oscura y un hueco blanco dentro.
        let mut img = image::RgbaImage::from_fn(60, 40, |x, y| {
            let n = ((x * 7 + y * 3) % 5) as u8;
            image::Rgba([253 - n, 254 - n, 255 - n, 255])
        });
        for y in 10..30 {
            for x in 10..50 {
                let edge = x == 10 || x == 49 || y == 10 || y == 29;
                let hole = (20..32).contains(&x) && (15..25).contains(&y);
                if !hole {
                    let v = if edge { 40 } else { 215 };
                    img.put_pixel(x, y, image::Rgba([v, v, v, 255]));
                }
            }
        }
        let out = remove_background(&img).expect("debe limpiar");
        assert_eq!(out.dimensions(), (40, 20), "recorta al aparato");
        assert_eq!(out.get_pixel(5, 5)[3], 255, "el gris claro se conserva");
        assert_eq!(out.get_pixel(15, 10)[3], 0, "el hueco cerrado se vuelve transparente");
        // Una imagen que ya es transparente no se toca.
        assert!(remove_background(&image::RgbaImage::new(20, 20)).is_none());
        // Una foto sin fondo liso tampoco.
        let busy = image::RgbaImage::from_fn(30, 30, |x, y| image::Rgba([(x * 8) as u8, (y * 8) as u8, 90, 255]));
        assert!(remove_background(&busy).is_none());
    }

    #[test]
    fn ranks_candidates() {
        let names: Vec<String> = ["Parasite Eve II (USA) (Disc 1)", "Parasite Eve (USA) (Disc 1)", "Parasite Eve (Japan) (Disc 1)", "Eve Online", "Final Fantasy VII (USA) (Disc 1)"]
            .iter().map(|s| s.to_string()).collect();
        let r = rank("Parasite Eve", &names, 10);
        assert_eq!(r[0], "Parasite Eve (USA) (Disc 1)");
        assert!(!r.iter().any(|n| n.starts_with("Final")));
        assert!(rank("", &names, 10).is_empty());
    }

    #[test]
    fn parses_apache_index() {
        let html = r#"<tr><td><a href="?C=N;O=D">Name</a></td></tr>
<a href="../">Parent</a>
<a href="Parasite%20Eve%20%28USA%29%20%28Disc%201%29.png">Parasite Eve (USA) (Disc 1).png</a>
<a href="Legend%20of%20Dragoon%2C%20The%20%28USA%29.png">Legend of Dragoon, The (USA).png</a>"#;
        assert_eq!(parse_index(html), vec!["Parasite Eve (USA) (Disc 1)", "Legend of Dragoon, The (USA)"]);
    }

    #[test]
    fn parses_github_tree() {
        let json: serde_json::Value = serde_json::from_str(r#"{"tree":[{"path":"Parasite Eve (USA).png","mode":"100644"},{"path":"readme.txt"},{"path":"Parasite Eve (USA) (Disc 1).png","mode":"120000"}]}"#).unwrap();
        assert_eq!(parse_github_tree(&json), vec!["Parasite Eve (USA)", "Parasite Eve (USA) (Disc 1)"]);
        let sys = systems::by_id("ps1").unwrap();
        assert_eq!(repo(sys), "Sony_-_PlayStation");
        assert_eq!(
            image_url(Source::GitHub, sys, "Parasite Eve (USA)"),
            "https://raw.githubusercontent.com/libretro-thumbnails/Sony_-_PlayStation/HEAD/Named_Boxarts/Parasite%20Eve%20%28USA%29.png"
        );
    }

    #[test]
    fn matches_by_title_and_region() {
        let names: Vec<String> = [
            "Parasite Eve (Japan) (Disc 1)", "Parasite Eve (Japan)", "Parasite Eve (USA) (Disc 1)",
            "Parasite Eve (USA) (Disc 2)", "Parasite Eve (USA)", "Parasite Eve II (USA)", "Parasite Eve - Special CD-ROM (Japan)",
        ].iter().map(|s| s.to_string()).collect();
        let g = game("(PS1) Parasite Eve [NTSC-U] [SLUS-00662] [CD1]");
        let names = Names::new(&names);
        assert_eq!(best_match(&g, &names).as_deref(), Some("Parasite Eve (USA)"));
        let g = game("Parasite Eve (Japan) (Disc 2)");
        assert_eq!(best_match(&g, &names).as_deref(), Some("Parasite Eve (Japan)"));
        let names: Vec<String> = vec!["Legend of Dragoon, The (USA) (Disc 1)".into()];
        let names = Names::new(&names);
        assert!(best_match(&game("The Legend of Dragoon [NTSC-U] [CD1]"), &names).is_some());
        assert!(best_match(&game("Otro Juego (USA)"), &names).is_none());
    }
}
