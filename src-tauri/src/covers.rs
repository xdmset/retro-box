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

pub fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent("RetroBox/0.1 (launcher personal; https://github.com)")
        .connect_timeout(Duration::from_secs(8))
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|e| e.to_string())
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

/// Elige el mejor nombre de la lista para un juego. Devuelve `None` si ninguno coincide.
pub fn best_match<'a>(game: &Game, names: &'a [String]) -> Option<&'a String> {
    // 1) Si el archivo ya tiene el nombre exacto de libretro, se usa directo.
    let exact = thumb_name(&game.stem);
    if let Some(n) = names.iter().find(|n| **n == exact) {
        return Some(n);
    }
    // 2) Mismo título; se puntúa por región, disco y versiones raras.
    let want = key(&game.title);
    if want.is_empty() {
        return None;
    }
    let mut best: Option<(&String, i32)> = None;
    for n in names {
        if key(n) != want {
            continue;
        }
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
    best.map(|(n, _)| n)
}

pub struct CoverResult {
    pub found: usize,
    pub total: usize,
    pub errors: Vec<String>,
}

/// Descarga los frentes que falten. `progress(hechos, total, encontrados)` se llama después de cada juego.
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
        for g in list {
            if let Some(name) = best_match(g, &names) {
                // Si la fuente principal falla con esta imagen, se intenta la otra.
                let other = if source == Source::Libretro { Source::GitHub } else { Source::Libretro };
                let mut bytes = fetch_image(&client, source, sys, name).await;
                if bytes.is_none() {
                    bytes = fetch_image(&client, other, sys, name).await;
                }
                if let Some(bytes) = bytes {
                    let dir = cache_dir(data_dir, &g.system);
                    // Se guarda con el nombre del archivo del usuario para que la búsqueda local lo encuentre.
                    if std::fs::create_dir_all(&dir).is_ok() && std::fs::write(dir.join(format!("{}.png", thumb_name(&g.stem))), &bytes).is_ok() {
                        found += 1;
                    }
                }
                tokio::time::sleep(Duration::from_millis(120)).await;
            }
            done += 1;
            progress(done, total, found);
        }
    }
    Ok(CoverResult { found, total, errors })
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
                    if std::fs::write(dir.join(format!("{id}.{ext}")), &bytes).is_ok() {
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
        assert_eq!(best_match(&g, &names).map(String::as_str), Some("Parasite Eve (USA)"));
        let g = game("Parasite Eve (Japan) (Disc 2)");
        assert_eq!(best_match(&g, &names).map(String::as_str), Some("Parasite Eve (Japan)"));
        let names: Vec<String> = vec!["Legend of Dragoon, The (USA) (Disc 1)".into()];
        assert!(best_match(&game("The Legend of Dragoon [NTSC-U] [CD1]"), &names).is_some());
        assert!(best_match(&game("Otro Juego (USA)"), &names).is_none());
    }
}
