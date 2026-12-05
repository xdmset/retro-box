//! Escaneo de las carpetas de juegos y búsqueda de portadas locales.

use crate::store::{game_id, now, Game};
use crate::systems::{self, SystemDef};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

const IMG_EXTS: &[&str] = &["png", "jpg", "jpeg", "webp"];

/// Carpetas que nunca son juegos.
fn skip_dir(name: &str) -> bool {
    let n = name.to_ascii_lowercase();
    n.starts_with('.') || matches!(n.as_str(), "covers" | "portadas" | "saves" | "states" | "screenshots" | "bios" | "manuals" | "media")
}

/// Busca una imagen con alguno de los nombres dados en las carpetas dadas.
fn find_image(dirs: &[PathBuf], names: &[String]) -> Option<String> {
    for d in dirs {
        for n in names {
            for ext in IMG_EXTS {
                let p = d.join(format!("{n}.{ext}"));
                if p.is_file() {
                    return Some(p.display().to_string());
                }
            }
        }
    }
    None
}

/// Nombre de archivo que usa libretro-thumbnails (reemplaza caracteres no válidos por "_").
pub fn thumb_name(stem: &str) -> String {
    stem.chars().map(|c| if "&*/:`<>?\\|\"".contains(c) { '_' } else { c }).collect()
}

/// Carpeta de caché de portadas descargadas para una consola.
pub fn cache_dir(data_dir: &Path, system: &str) -> PathBuf {
    data_dir.join("covers").join(system)
}

/// Terminaciones que se reconocen para la portada y la contraportada.
const FRONT_SUFFIXES: &[&str] = &["", "-front", "_front", " (front)", "-portada", " (portada)"];
const BACK_SUFFIXES: &[&str] = &["-back", "_back", " back", " (back)", "-contraportada", "_contraportada", " (contraportada)", "-full", "_full", " (full)", "-wrap", " (wrap)"];
/// Subcarpetas donde también se buscan contraportadas.
const BACK_SUBDIRS: &[&str] = &["back", "backs", "contraportadas", "contraportada", "full", "wraps"];

/// Nombres base de un juego: el archivo, su versión libretro, el nombre sin la etiqueta de disco y el título limpio.
fn base_names(game: &Game) -> Vec<String> {
    let mut out = vec![game.stem.clone(), thumb_name(&game.stem)];
    if let Some((base, _)) = systems::disc_info(&game.stem) {
        out.push(base);
    }
    out.push(game.title.clone());
    out.dedup();
    out
}

fn with_suffixes(bases: &[String], suffixes: &[&str]) -> Vec<String> {
    suffixes.iter().flat_map(|suf| bases.iter().map(move |b| format!("{b}{suf}"))).collect()
}

/// Nombre con el que se guardan las imágenes elegidas a mano ("front" o "back").
pub fn manual_name(game: &Game, kind: &str) -> String {
    format!("{}-{kind}", thumb_name(&game.stem))
}

/// Asigna portada y contraportada a un juego, mirando (en orden):
/// 1) la imagen que elegiste a mano en Retro Box, 2) tu carpeta de escaneos, 3) carpetas "covers"/"portadas"
/// y la carpeta de la ROM (con subcarpetas "back"/"contraportadas" para la contraportada), 4) la caché de descargas.
pub fn attach_covers(game: &mut Game, data_dir: &Path, own_dir: Option<&str>, use_own: bool) {
    let cache = cache_dir(data_dir, &game.system);
    let rom_dir = Path::new(&game.path).parent().map(Path::to_path_buf).unwrap_or_default();
    let mut dirs: Vec<PathBuf> = vec![];
    if use_own {
        if let Some(own) = own_dir {
            let own = PathBuf::from(own);
            dirs.push(own.join(&game.system));
            dirs.push(own.clone());
        }
        dirs.push(rom_dir.join("covers"));
        dirs.push(rom_dir.join("portadas"));
        dirs.push(rom_dir.clone());
    }
    let mut back_dirs = dirs.clone();
    for d in &dirs {
        for sub in BACK_SUBDIRS {
            back_dirs.push(d.join(sub));
        }
    }
    let bases = base_names(game);

    game.cover = find_image(&[cache.clone()], &[manual_name(game, "front")])
        .or_else(|| find_image(&dirs, &with_suffixes(&bases, FRONT_SUFFIXES)))
        .or_else(|| find_image(&[cache.clone()], &[thumb_name(&game.stem)]));
    game.back = find_image(&[cache.clone()], &[manual_name(game, "back")])
        .or_else(|| find_image(&back_dirs, &with_suffixes(&bases, BACK_SUFFIXES)))
        // Una imagen sin sufijo dentro de una subcarpeta "back"/"contraportadas" también cuenta.
        .or_else(|| find_image(&back_dirs[dirs.len()..], &bases));
}

/// Guarda una imagen elegida a mano como portada o contraportada (o la quita si `src` es `None`).
pub fn set_manual_image(game: &Game, data_dir: &Path, kind: &str, src: Option<&str>) -> Result<(), String> {
    let dir = cache_dir(data_dir, &game.system);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let name = manual_name(game, kind);
    for ext in IMG_EXTS {
        let _ = std::fs::remove_file(dir.join(format!("{name}.{ext}")));
    }
    if let Some(src) = src {
        let ext = Path::new(src).extension().and_then(|e| e.to_str()).unwrap_or("png").to_ascii_lowercase();
        if !IMG_EXTS.contains(&ext.as_str()) {
            return Err("Elige una imagen PNG, JPG o WEBP.".into());
        }
        std::fs::copy(src, dir.join(format!("{name}.{ext}"))).map_err(|e| format!("No se pudo copiar la imagen: {e}"))?;
    }
    Ok(())
}

/// Guarda bytes de imagen (PNG) como portada elegida a mano.
pub fn set_manual_bytes(game: &Game, data_dir: &Path, kind: &str, bytes: &[u8]) -> Result<(), String> {
    let dir = cache_dir(data_dir, &game.system);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let name = manual_name(game, kind);
    for ext in IMG_EXTS {
        let _ = std::fs::remove_file(dir.join(format!("{name}.{ext}")));
    }
    std::fs::write(dir.join(format!("{name}.png")), bytes).map_err(|e| format!("No se pudo guardar la portada: {e}"))
}

/// Juegos que son una carpeta completa (no un archivo): PS3 (disco o PSN) y Wii U sin empaquetar.
/// Devuelve (consola, archivo que se abre, título).
pub fn folder_game(dir: &Path) -> Option<(&'static str, PathBuf, String)> {
    let name = dir.file_name()?.to_str()?.to_string();
    // PS3 en disco: <juego>/PS3_GAME/USRDIR/EBOOT.BIN (+ PS3_GAME/PARAM.SFO).
    let eboot = dir.join("PS3_GAME").join("USRDIR").join("EBOOT.BIN");
    if eboot.is_file() {
        let title = sfo_title(&dir.join("PS3_GAME").join("PARAM.SFO")).unwrap_or_else(|| systems::clean_title(&name));
        return Some(("ps3", eboot, title));
    }
    // PS3 de PSN: <juego>/USRDIR/EBOOT.BIN + <juego>/PARAM.SFO.
    let eboot = dir.join("USRDIR").join("EBOOT.BIN");
    if eboot.is_file() && dir.join("PARAM.SFO").is_file() {
        let title = sfo_title(&dir.join("PARAM.SFO")).unwrap_or_else(|| systems::clean_title(&name));
        return Some(("ps3", eboot, title));
    }
    // Wii U sin empaquetar: <juego>/code/*.rpx + content/ + meta/meta.xml.
    let code = dir.join("code");
    if code.is_dir() && dir.join("content").is_dir() {
        let rpx = std::fs::read_dir(&code).ok()?.filter_map(Result::ok).map(|e| e.path()).find(|p| {
            p.extension().map(|e| e.eq_ignore_ascii_case("rpx")).unwrap_or(false)
        })?;
        let title = wiiu_title(&dir.join("meta").join("meta.xml")).unwrap_or_else(|| systems::clean_title(&name));
        return Some(("wiiu", rpx, title));
    }
    None
}

/// Lee el campo TITLE de un PARAM.SFO de PS3.
pub fn sfo_title(path: &Path) -> Option<String> {
    let b = std::fs::read(path).ok()?;
    if b.get(0..4)? != b"\0PSF" {
        return None;
    }
    let u32_at = |o: usize| b.get(o..o + 4).map(|x| u32::from_le_bytes(x.try_into().unwrap()) as usize);
    let u16_at = |o: usize| b.get(o..o + 2).map(|x| u16::from_le_bytes(x.try_into().unwrap()) as usize);
    let (keys, data, n) = (u32_at(8)?, u32_at(12)?, u32_at(16)?);
    for i in 0..n.min(256) {
        let e = 0x14 + i * 16;
        let key_off = keys + u16_at(e)?;
        let key_end = b[key_off..].iter().position(|&c| c == 0)? + key_off;
        if &b[key_off..key_end] == b"TITLE" {
            let len = u32_at(e + 4)?;
            let off = data + u32_at(e + 12)?;
            let raw = b.get(off..off + len)?;
            let s = String::from_utf8_lossy(raw).trim_end_matches('\0').replace('\n', " ").trim().to_string();
            return (!s.is_empty()).then_some(s);
        }
    }
    None
}

/// Nombre en inglés del juego de Wii U (meta/meta.xml, <longname_en>).
fn wiiu_title(path: &Path) -> Option<String> {
    let t = std::fs::read_to_string(path).ok()?;
    let start = t.find("<longname_en")?;
    let open_end = t[start..].find('>')? + start + 1;
    let end = t[open_end..].find("</longname_en>")? + open_end;
    let s = t[open_end..end].replace('\n', " ").trim().to_string();
    (!s.is_empty()).then_some(s)
}

/// Recorre las carpetas y devuelve los juegos encontrados. Conserva la fecha en que se agregó cada juego.
pub fn scan(roots: &[String], previous: &[Game], data_dir: &Path, own_dir: Option<&str>, use_own: bool) -> Vec<Game> {
    let added: HashMap<&str, u64> = previous.iter().map(|g| (g.id.as_str(), g.added_at)).collect();
    let mut seen = HashSet::new();
    let mut out = vec![];
    let t = now();
    for root in roots {
        let root_path = PathBuf::from(root);
        if !root_path.is_dir() {
            continue;
        }
        // Las carpetas que son un juego completo (PS3, Wii U) se apartan y no se recorren por dentro.
        let mut folders: Vec<(PathBuf, (&'static str, PathBuf, String))> = vec![];
        let walker = walkdir::WalkDir::new(&root_path)
            .max_depth(6)
            .follow_links(true)
            .into_iter()
            .filter_entry(|e| {
                if e.depth() == 0 || !e.file_type().is_dir() {
                    return true;
                }
                if e.file_name().to_str().map(skip_dir).unwrap_or(false) {
                    return false;
                }
                if let Some(found) = folder_game(e.path()) {
                    folders.push((e.path().to_path_buf(), found));
                    return false;
                }
                true
            });
        let mut files = vec![];
        for entry in walker.filter_map(Result::ok) {
            if entry.file_type().is_file() {
                files.push(entry);
            }
        }
        for (dir, (sys, exe, title)) in folders {
            let path_s = exe.display().to_string();
            let id = game_id(&path_s);
            if !seen.insert(id.clone()) {
                continue;
            }
            let stem = dir.file_name().and_then(|s| s.to_str()).unwrap_or("").to_string();
            let size = walkdir::WalkDir::new(&dir).into_iter().filter_map(Result::ok).filter_map(|e| e.metadata().ok()).filter(|m| m.is_file()).map(|m| m.len()).sum();
            let mut g = Game { region: systems::region(&stem), added_at: *added.get(id.as_str()).unwrap_or(&t), id, title, stem, system: sys.to_string(), path: path_s, size, cover: None, back: None, discs: vec![] };
            attach_covers(&mut g, data_dir, own_dir, use_own);
            out.push(g);
        }
        for entry in files {
            if !entry.file_type().is_file() {
                continue;
            }
            let path = entry.path();
            let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
            // Las pistas .bin se cargan desde su .cue; se omiten si hay un .cue en la misma carpeta.
            if ext == "bin" {
                let has_cue = path.parent().and_then(|d| std::fs::read_dir(d).ok()).map(|mut it| {
                    it.any(|e| e.ok().and_then(|e| e.path().extension().map(|x| x.eq_ignore_ascii_case("cue"))).unwrap_or(false))
                }).unwrap_or(false);
                if has_cue {
                    continue;
                }
            }
            let size = entry.metadata().map(|m| m.len()).unwrap_or(0);
            let Some(sys): Option<&SystemDef> = systems::detect(path, &root_path, size) else { continue };
            let path_s = path.display().to_string();
            let id = game_id(&path_s);
            if !seen.insert(id.clone()) {
                continue;
            }
            let mut stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or("").to_string();
            // Xbox 360 sin empaquetar: el juego es "default.xex"; el nombre está en su carpeta.
            if stem.eq_ignore_ascii_case("default") {
                if let Some(p) = path.parent().and_then(|p| p.file_name()).and_then(|n| n.to_str()) {
                    stem = p.to_string();
                }
            }
            // Arcade: el .zip se llama como el set de MAME ("sf2"); el título real viene de la lista de MAME.
            let title = match systems::arcade_set(&stem) {
                // Los nombres de MAME a veces traen dos títulos ("X / Y"): se usa el primero.
                Some((_, t)) if ext == "zip" || ext == "7z" => systems::clean_title(t.split(" / ").next().unwrap_or(t)),
                _ => systems::clean_title(&stem),
            };
            let mut g = Game {
                title,
                region: systems::region(&stem),
                added_at: *added.get(id.as_str()).unwrap_or(&t),
                id,
                stem,
                system: sys.id.to_string(),
                path: path_s,
                size,
                cover: None,
                back: None,
                discs: vec![],
            };
            attach_covers(&mut g, data_dir, own_dir, use_own);
            out.push(g);
        }
    }
    let mut out = group_discs(out);
    out.sort_by(|a, b| a.title.to_lowercase().cmp(&b.title.to_lowercase()));
    out
}

/// Junta los discos de un mismo juego (misma carpeta, consola, título y región) en una sola entrada.
/// La entrada conserva el id del disco 1, así no se pierde el tiempo jugado.
pub fn group_discs(games: Vec<Game>) -> Vec<Game> {
    let mut groups: HashMap<(String, String, String), Vec<(u32, Game)>> = HashMap::new();
    let mut singles = vec![];
    for g in games {
        match systems::disc_info(&g.stem) {
            Some((base, n)) => {
                let dir = Path::new(&g.path).parent().map(|p| p.display().to_string()).unwrap_or_default();
                let key = (g.system.clone(), dir, systems::clean_title(&base).to_lowercase());
                groups.entry(key).or_default().push((n, g));
            }
            None => singles.push(g),
        }
    }
    for (_, mut discs) in groups {
        discs.sort_by_key(|(n, _)| *n);
        if discs.len() == 1 {
            singles.push(discs.remove(0).1);
            continue;
        }
        let paths: Vec<String> = discs.iter().map(|(_, g)| g.path.clone()).collect();
        let size = discs.iter().map(|(_, g)| g.size).sum();
        // Usa la portada de cualquier disco que la tenga.
        let cover = discs.iter().find_map(|(_, g)| g.cover.clone());
        let back = discs.iter().find_map(|(_, g)| g.back.clone());
        let mut first = discs.remove(0).1;
        first.discs = paths;
        first.size = size;
        first.cover = cover;
        first.back = back;
        singles.push(first);
    }
    singles
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scans_a_folder() {
        let dir = std::env::temp_dir().join(format!("rb-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("PS1/Juego")).unwrap();
        std::fs::create_dir_all(dir.join("covers")).unwrap();
        std::fs::write(dir.join("Pixel Quest (USA).nes"), b"NES\x1a").unwrap();
        std::fs::write(dir.join("PS1/Juego/Juego (USA).cue"), b"FILE").unwrap();
        std::fs::write(dir.join("PS1/Juego/Juego (USA).bin"), b"x").unwrap();
        std::fs::write(dir.join("notas.txt"), b"x").unwrap();
        std::fs::write(dir.join("Pixel Quest (USA).png"), b"img").unwrap();
        let roots = vec![dir.display().to_string()];
        let games = scan(&roots, &[], &dir, None, true);
        assert_eq!(games.len(), 2, "{games:?}");
        let nes = games.iter().find(|g| g.system == "nes").unwrap();
        assert_eq!(nes.title, "Pixel Quest");
        assert_eq!(nes.region.as_deref(), Some("USA"));
        assert!(nes.cover.as_deref().unwrap_or("").ends_with("Pixel Quest (USA).png"));
        assert!(nes.back.is_none());
        assert!(games.iter().any(|g| g.system == "ps1" && g.path.ends_with(".cue")));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn finds_back_covers_and_manual_images() {
        let dir = std::env::temp_dir().join(format!("rb-back-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let pe = dir.join("roms/(PS1) Parasite Eve [NTSC-U]");
        std::fs::create_dir_all(pe.join("contraportadas")).unwrap();
        std::fs::write(pe.join("(PS1) Parasite Eve [NTSC-U] [SLUS-00662] [CD1].cue"), b"FILE").unwrap();
        // Contraportada con el título limpio dentro de una subcarpeta.
        std::fs::write(pe.join("contraportadas/Parasite Eve.jpg"), b"img").unwrap();
        let data = dir.join("datos");
        let mut games = scan(&[dir.join("roms").display().to_string()], &[], &data, None, true);
        let g = &mut games[0];
        assert!(g.back.as_deref().unwrap_or("").ends_with("Parasite Eve.jpg"), "{g:?}");
        // Imagen elegida a mano: tiene prioridad.
        let src = dir.join("mi-contraportada.png");
        std::fs::write(&src, b"img").unwrap();
        set_manual_image(g, &data, "back", Some(src.to_str().unwrap())).unwrap();
        attach_covers(g, &data, None, true);
        assert!(g.back.as_deref().unwrap_or("").contains("-back.png"), "{g:?}");
        set_manual_image(g, &data, "back", None).unwrap();
        attach_covers(g, &data, None, true);
        assert!(g.back.as_deref().unwrap_or("").ends_with("Parasite Eve.jpg"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn groups_multi_disc() {
        let dir = std::env::temp_dir().join(format!("rb-discs-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let pe = dir.join("PS1/(PS1) Parasite Eve [NTSC-U]");
        std::fs::create_dir_all(&pe).unwrap();
        for n in [1, 2] {
            std::fs::write(pe.join(format!("(PS1) Parasite Eve [NTSC-U] [SLUS-0066{n}] [CD{n}].cue")), b"FILE").unwrap();
            std::fs::write(pe.join(format!("(PS1) Parasite Eve [NTSC-U] [SLUS-0066{n}] [CD{n}].bin")), b"x").unwrap();
        }
        std::fs::write(dir.join("PS1/Otro (USA).cue"), b"FILE").unwrap();
        let games = scan(&[dir.display().to_string()], &[], &dir, None, true);
        assert_eq!(games.len(), 2, "{games:?}");
        let pe = games.iter().find(|g| g.title == "Parasite Eve").unwrap();
        assert_eq!(pe.discs.len(), 2);
        assert!(pe.discs[0].contains("[CD1]") && pe.discs[1].contains("[CD2]"));
        assert!(pe.path.contains("[CD1]"));
        assert_eq!(pe.region.as_deref(), Some("USA"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn new_consoles() {
        let dir = std::env::temp_dir().join(format!("rb-nuevas-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        // PS3 en disco con su PARAM.SFO.
        let ps3 = dir.join("Juegos/Demon's Souls (USA)");
        std::fs::create_dir_all(ps3.join("PS3_GAME/USRDIR")).unwrap();
        std::fs::write(ps3.join("PS3_GAME/USRDIR/EBOOT.BIN"), b"x").unwrap();
        std::fs::write(ps3.join("PS3_GAME/USRDIR/data.bin"), b"x").unwrap();
        std::fs::write(ps3.join("PS3_GAME/PARAM.SFO"), sfo("Demon's Souls")).unwrap();
        // Wii U sin empaquetar.
        let wiiu = dir.join("Juegos/Mario Kart 8");
        for d in ["code", "content", "meta"] {
            std::fs::create_dir_all(wiiu.join(d)).unwrap();
        }
        std::fs::write(wiiu.join("code/Turbo.rpx"), b"x").unwrap();
        std::fs::write(wiiu.join("meta/meta.xml"), "<menu><longname_en type=\"string\">Mario Kart 8</longname_en></menu>").unwrap();
        // Arcade: sets de MAME y su BIOS (que no es un juego).
        std::fs::write(dir.join("Juegos/sf2.zip"), b"PK").unwrap();
        std::fs::write(dir.join("Juegos/kof98.zip"), b"PK").unwrap();
        std::fs::write(dir.join("Juegos/neogeo.zip"), b"PK").unwrap();
        std::fs::write(dir.join("Juegos/cualquiera.zip"), b"PK").unwrap();
        // Saturn: .cue cuya pista empieza con "SEGA SEGASATURN".
        let mut track = vec![0u8; 0x40];
        track[0x10..0x20].copy_from_slice(b"SEGA SEGASATURN ");
        std::fs::write(dir.join("Juegos/Nights (USA).bin"), &track).unwrap();
        std::fs::write(dir.join("Juegos/Nights (USA).cue"), "FILE \"Nights (USA).bin\" BINARY\n  TRACK 01 MODE1/2352\n").unwrap();
        // Dreamcast y Xbox 360.
        std::fs::write(dir.join("Juegos/Shenmue (USA).gdi"), b"3").unwrap();
        std::fs::create_dir_all(dir.join("Juegos/Halo 3")).unwrap();
        std::fs::write(dir.join("Juegos/Halo 3/default.xex"), b"XEX2").unwrap();

        let games = scan(&[dir.display().to_string()], &[], &dir, None, true);
        let find = |t: &str| games.iter().find(|g| g.title == t).map(|g| g.system.as_str());
        assert_eq!(find("Demon's Souls"), Some("ps3"), "{games:#?}");
        assert_eq!(find("Mario Kart 8"), Some("wiiu"));
        assert_eq!(find("Street Fighter II: The World Warrior"), Some("cps1"));
        assert_eq!(find("The King of Fighters '98 - The Slugfest"), Some("neogeo"));
        assert_eq!(find("Nights"), Some("saturn"));
        assert_eq!(find("Shenmue"), Some("dc"));
        assert_eq!(find("Halo 3"), Some("x360"));
        assert_eq!(games.len(), 7, "ni la BIOS, ni el .zip desconocido, ni los archivos internos del juego de PS3: {games:#?}");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// PARAM.SFO mínimo con un solo campo TITLE.
    fn sfo(title: &str) -> Vec<u8> {
        let mut b = vec![0u8; 0x14 + 16];
        b[0..4].copy_from_slice(b"\0PSF");
        let keys = b.len();
        b.extend_from_slice(b"TITLE\0\0\0");
        let data = b.len();
        let mut v = title.as_bytes().to_vec();
        v.push(0);
        b.extend_from_slice(&v);
        b[8..12].copy_from_slice(&(keys as u32).to_le_bytes());
        b[12..16].copy_from_slice(&(data as u32).to_le_bytes());
        b[16..20].copy_from_slice(&1u32.to_le_bytes());
        b[0x14 + 4..0x14 + 8].copy_from_slice(&(v.len() as u32).to_le_bytes());
        b
    }
}
