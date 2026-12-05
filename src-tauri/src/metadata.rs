//! Metadatos de los juegos (descripción, clasificación ESRB, fecha de salida, género…) desde la base
//! pública de LaunchBox Games DB. Se descarga una vez su archivo `Metadata.zip` (~110 MB), se extrae
//! solo lo de las consolas que maneja Retro Box a `<datos>/metadatos/indice.json` (~25 MB) y luego
//! todo funciona sin internet.

use crate::store::Game;
use crate::systems;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::{BufReader, Write};
use std::path::{Path, PathBuf};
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
}

/// Índice guardado: por consola, la lista de juegos y los nombres alternos de cada uno.
#[derive(Default, Serialize, Deserialize)]
struct Index {
    games: HashMap<String, Vec<GameMeta>>,
    /// Nombre normalizado → posición en `games[consola]`.
    #[serde(default)]
    alt: HashMap<String, HashMap<String, usize>>,
}

pub fn dir(data_dir: &Path) -> PathBuf {
    data_dir.join("metadatos")
}

/// v4: incluye las consolas de 0.1.8 (Dreamcast, Saturn, arcade, Xbox, PS3, 3DS, Wii U…).
/// Los índices viejos se siguen usando mientras no se baje el nuevo, y se borran al bajarlo.
const INDEX: &str = "indice-v4.json";
const OLD_INDEXES: &[&str] = &["indice.json", "indice-v2.json", "indice-v3.json"];

fn index_path(data_dir: &Path) -> PathBuf {
    let p = dir(data_dir).join(INDEX);
    if p.is_file() {
        return p;
    }
    // El índice v3 todavía sirve para las consolas de antes.
    let v3 = dir(data_dir).join("indice-v3.json");
    if v3.is_file() { v3 } else { p }
}

pub fn has_index(data_dir: &Path) -> bool {
    index_path(data_dir).is_file()
}

/// ¿Hay que (re)descargar la base?
pub fn needs_download(data_dir: &Path) -> bool {
    std::fs::metadata(dir(data_dir).join(INDEX))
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

/// Descarga la base de LaunchBox y arma el índice. `progress(etapa, hecho, total)`.
pub async fn download(data_dir: &Path, progress: impl Fn(&str, u64, u64)) -> Result<(), String> {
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

/// Lee Metadata.xml dentro del zip sin cargarlo entero y guarda solo nuestras consolas.
fn build_index(zip_path: &Path, out: &Path) -> Result<(), String> {
    use quick_xml::events::Event;
    let f = std::fs::File::open(zip_path).map_err(|e| e.to_string())?;
    let mut zip = zip::ZipArchive::new(f).map_err(|e| format!("El archivo descargado está dañado: {e}"))?;
    let xml = zip.by_name("Metadata.xml").map_err(|_| "El archivo de LaunchBox no trae Metadata.xml".to_string())?;
    let mut reader = quick_xml::Reader::from_reader(BufReader::with_capacity(1 << 20, xml));
    // Sin recortar cada trozo: los espacios junto a "&amp;" llegan en trozos separados. Se recorta el valor completo.
    reader.config_mut().trim_text(false);

    let by_name: HashMap<&str, &str> = PLATFORMS.iter().map(|(id, p)| (*p, *id)).collect();
    let mut index = Index::default();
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
                                    shots: vec![],
                                    back: None,
                                    spine: None,
                                };
                                let list = index.games.entry(sys.to_string()).or_default();
                                let pos = list.len();
                                index.alt.entry(sys.to_string()).or_default().entry(key(&meta.name)).or_insert(pos);
                                by_db.insert(g("DatabaseID"), (sys.to_string(), pos));
                                list.push(meta);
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
                                if let Some(m) = index.games.get_mut(sys).and_then(|l| l.get_mut(*pos)) {
                                    add_image(m, kind.trim(), file.trim(), fields.get("Region").map(|r| r.trim()).unwrap_or(""));
                                }
                            }
                        }
                        "GameAlternateName" => {
                            if let (Some(alt), Some(id)) = (fields.get("AlternateName"), fields.get("DatabaseID")) {
                                if let Some((sys, pos)) = by_db.get(id.trim()) {
                                    index.alt.entry(sys.clone()).or_default().entry(key(alt)).or_insert(*pos);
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
    if index.games.is_empty() {
        return Err("La base de LaunchBox no trajo juegos de tus consolas.".into());
    }
    let tmp = out.with_extension("json.tmp");
    std::fs::write(&tmp, serde_json::to_vec(&index).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, out).map_err(|e| e.to_string())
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
        "Screenshot - Gameplay" | "Screenshot - Game Title" | "Screenshot - Game Select" | "Fanart - Background" => {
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

/// Archivo del lomo (sin la marca interna).
pub fn spine_file(m: &GameMeta) -> Option<String> {
    m.spine.as_ref().map(|f| f.trim_start_matches('~').to_string())
}

/// Archivo de la contraportada (sin la marca interna).
pub fn back_file(m: &GameMeta) -> Option<String> {
    m.back.as_ref().map(|f| f.trim_start_matches('~').to_string())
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

/// Rutas locales de las imágenes del juego; descarga las que falten (si no hay internet, devuelve las que ya estén).
pub async fn local_images(data_dir: &Path, files: &[String]) -> Vec<String> {
    let d = images_dir(data_dir);
    let _ = std::fs::create_dir_all(&d);
    let client = crate::covers::client().ok();
    let tasks: Vec<_> = files
        .iter()
        .filter(|f| !f.contains('/') && !f.contains('\\') && !f.contains(".."))
        .map(|f| {
            let (path, url, client) = (d.join(f), format!("{IMAGE_CDN}{f}"), client.clone());
            tauri::async_runtime::spawn(async move {
                if path.is_file() {
                    return Some(path);
                }
                let resp = client?.get(&url).timeout(Duration::from_secs(30)).send().await.ok()?;
                if !resp.status().is_success() {
                    return None;
                }
                let bytes = resp.bytes().await.ok()?;
                std::fs::write(&path, &bytes).ok()?;
                Some(path)
            })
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

/// Busca los metadatos de cada juego. Devuelve id del juego → metadatos (solo los que coincidieron).
pub fn match_games(data_dir: &Path, games: &[Game]) -> Result<HashMap<String, GameMeta>, String> {
    let text = std::fs::read(index_path(data_dir)).map_err(|_| "Primero descarga los metadatos.".to_string())?;
    let index: Index = serde_json::from_slice(&text).map_err(|e| format!("El índice de metadatos está dañado: {e}"))?;
    let mut out = HashMap::new();
    for g in games {
        // Los juegos de arcade se buscan en su sistema y luego en "Arcade".
        let arcade = systems::by_id(&g.system).map(|s| s.family == "Arcade").unwrap_or(false);
        let buckets: &[&str] = if arcade { &[g.system.as_str(), "arcade"] } else { &[g.system.as_str()] };
        for b in buckets {
            let (Some(list), Some(alt)) = (index.games.get(*b), index.alt.get(*b)) else { continue };
            if let Some(m) = find(&g.title, list, alt) {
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
  <GameImage><DatabaseID>590</DatabaseID><FileName>disco.png</FileName><Type>Disc</Type></GameImage>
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
        build_index(&zip_path, &index_path(&tmp)).unwrap();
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
        // Capturas antes que el fondo; la contraportada de EE. UU. gana a la de Japón; el disco no entra.
        assert_eq!(shot_files(pe), vec!["juego1.jpg", "titulo.jpg", "fondo.jpg"]);
        assert_eq!(back_file(pe).as_deref(), Some("trasera-us.jpg"));
        assert_eq!(spine_file(pe).as_deref(), Some("lomo.png"));
        assert_eq!(found["b"].name, "Pokemon Emerald Version");
        assert_eq!(found["b"].release, "2004");
        assert_eq!(found["b"].esrb, "");
        assert!(!found.contains_key("c"));
        let _ = std::fs::remove_dir_all(&tmp);
    }
}

#[cfg(test)]
mod real_tests {
    use super::*;

    /// Con la base real: `RETROBOX_LB_ZIP=~/.cache/retrobox-dev/lb/Metadata.zip cargo test real_index -- --ignored`
    #[test]
    #[ignore]
    fn real_index() {
        let zip = std::env::var("RETROBOX_LB_ZIP").expect("RETROBOX_LB_ZIP");
        let tmp = std::env::temp_dir().join(format!("retrobox-lb-{}", std::process::id()));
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
        let size = std::fs::metadata(tmp.join("metadatos").join(INDEX)).unwrap().len();
        println!("índice: {} MB", size / 1_000_000);
        let _ = std::fs::remove_dir_all(&tmp);
        assert!(found.len() >= 9);
    }
}
