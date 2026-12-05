//! Descompresión automática de juegos que llegan en .zip o .7z a las carpetas de la biblioteca.
//!
//! Antes de escanear, cada .zip/.7z que contenga un juego de consola reconocible se extrae en una carpeta
//! con su nombre, junto al archivo, y luego se borra el comprimido (solo si la extracción salió bien).
//! Los juegos de arcade (Neo Geo, CPS, Naomi…) se juegan COMPRIMIDOS: si el archivo está en una carpeta de
//! arcade o no trae ningún archivo de consola, se deja tal cual.

use std::fs::File;
use std::io;
use std::path::{Path, PathBuf};

/// Extensiones de juegos de consola: si el comprimido trae alguna, se extrae. (".bin" solo no cuenta:
/// también lo usan los juegos de arcade; los de PS1/Saturn traen su ".cue".)
const ROM_EXTS: &[&str] = &[
    "cue", "chd", "gdi", "cdi", "iso", "cso", "pbp", "m3u", "nes", "fds", "unf", "sfc", "smc", "n64", "z64", "v64", "gb", "gbc", "gba",
    "nds", "md", "gen", "smd", "sms", "gg", "32x", "wbfs", "rvz", "gcm", "gcz", "wad", "3ds", "cci", "cia", "cxi", "xiso", "wua", "wux",
    "rpx", "xex", "pkg",
];

/// Carpetas cuyos comprimidos son juegos de arcade y no se tocan.
const ARCADE_DIRS: &[&str] = &["arcade", "neogeo", "fbneo", "finalburn", "finalburnneo", "mame", "cps", "cps1", "cps2", "cps3", "naomi", "atomiswave"];

fn norm(s: &str) -> String {
    s.chars().filter(|c| c.is_alphanumeric()).collect::<String>().to_lowercase()
}

/// ¿El archivo está dentro de una carpeta de arcade?
pub fn in_arcade_dir(path: &Path, root: &Path) -> bool {
    path.strip_prefix(root)
        .unwrap_or(path)
        .parent()
        .map(|p| p.components().any(|c| ARCADE_DIRS.contains(&norm(&c.as_os_str().to_string_lossy()).as_str())))
        .unwrap_or(false)
}

fn has_rom(names: &[String]) -> bool {
    names.iter().any(|n| {
        Path::new(n).extension().and_then(|e| e.to_str()).map(|e| ROM_EXTS.contains(&e.to_ascii_lowercase().as_str())).unwrap_or(false)
    })
}

fn zip_names(path: &Path) -> Option<Vec<String>> {
    let z = zip::ZipArchive::new(File::open(path).ok()?).ok()?;
    Some(z.file_names().filter_map(Result::ok).map(|n| n.to_string()).collect())
}

fn sevenz_names(path: &Path) -> Option<Vec<String>> {
    let a = sevenz_rust2::Archive::open(path).ok()?;
    Some(a.files.iter().filter(|f| !f.is_directory()).map(|f| f.name().to_string()).collect())
}

fn kind(path: &Path) -> Option<&'static str> {
    match path.extension()?.to_str()?.to_ascii_lowercase().as_str() {
        "zip" => Some("zip"),
        "7z" => Some("7z"),
        _ => None,
    }
}

/// ¿Hay que descomprimir este archivo?
pub fn should_extract(path: &Path, root: &Path) -> bool {
    let Some(k) = kind(path) else { return false };
    if in_arcade_dir(path, root) {
        return false;
    }
    // Sets de MAME conocidos (sf2.zip, kof98.zip…) y sus BIOS: se juegan comprimidos.
    if let Some(stem) = path.file_stem().and_then(|s| s.to_str()) {
        if crate::systems::arcade_set(stem).is_some() || crate::systems::is_arcade_bios(stem) {
            return false;
        }
    }
    let names = if k == "zip" { zip_names(path) } else { sevenz_names(path) };
    names.map(|n| has_rom(&n)).unwrap_or(false)
}

/// Carpeta de destino libre junto al comprimido: "<nombre>", o "<nombre> (2)"…
fn dest_for(path: &Path) -> PathBuf {
    let parent = path.parent().unwrap_or(Path::new("."));
    let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or("juego");
    let mut d = parent.join(stem);
    let mut n = 2;
    while d.exists() {
        d = parent.join(format!("{stem} ({n})"));
        n += 1;
    }
    d
}

pub(crate) fn extract_zip(path: &Path, dest: &Path) -> Result<(), String> {
    let mut z = zip::ZipArchive::new(File::open(path).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    for i in 0..z.len() {
        let mut f = z.by_index(i).map_err(|e| e.to_string())?;
        // enclosed_name evita rutas que se salgan de la carpeta ("../", rutas absolutas).
        let Some(rel) = f.enclosed_name() else { continue };
        let out = dest.join(rel);
        if f.is_dir() {
            std::fs::create_dir_all(&out).map_err(|e| e.to_string())?;
            continue;
        }
        if let Some(p) = out.parent() {
            std::fs::create_dir_all(p).map_err(|e| e.to_string())?;
        }
        let mut w = File::create(&out).map_err(|e| e.to_string())?;
        io::copy(&mut f, &mut w).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Extrae un comprimido en su carpeta y lo borra. Si algo falla, borra lo extraído y deja el original.
pub fn extract(path: &Path) -> Result<PathBuf, String> {
    let dest = dest_for(path);
    std::fs::create_dir_all(&dest).map_err(|e| e.to_string())?;
    let r = match kind(path) {
        Some("zip") => extract_zip(path, &dest),
        Some("7z") => sevenz_rust2::decompress_file(path, &dest).map_err(|e| e.to_string()),
        _ => Err("Formato no soportado".into()),
    };
    match r {
        Ok(()) => {
            std::fs::remove_file(path).map_err(|e| format!("Se descomprimió, pero no se pudo borrar el archivo: {e}"))?;
            Ok(dest)
        }
        Err(e) => {
            let _ = std::fs::remove_dir_all(&dest);
            Err(e)
        }
    }
}

/// Comprimidos con juegos de consola en las carpetas de la biblioteca.
pub fn find_archives(roots: &[String]) -> Vec<PathBuf> {
    let mut out = vec![];
    for root in roots {
        let root = Path::new(root);
        for e in walkdir::WalkDir::new(root).max_depth(6).into_iter().filter_map(Result::ok) {
            if e.file_type().is_file() && should_extract(e.path(), root) {
                out.push(e.into_path());
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn make_zip(path: &Path, files: &[(&str, &[u8])]) {
        let mut z = zip::ZipWriter::new(File::create(path).unwrap());
        for (n, b) in files {
            z.start_file(*n, zip::write::SimpleFileOptions::default()).unwrap();
            z.write_all(b).unwrap();
        }
        z.finish().unwrap();
    }

    #[test]
    fn extracts_console_games_only() {
        let tmp = std::env::temp_dir().join(format!("retrobox-extract-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&tmp);
        std::fs::create_dir_all(tmp.join("PS1")).unwrap();
        std::fs::create_dir_all(tmp.join("Arcade")).unwrap();
        let ps1 = tmp.join("PS1").join("Crash (USA).zip");
        make_zip(&ps1, &[("Crash (USA).cue", b"FILE \"Crash (USA).bin\" BINARY"), ("Crash (USA).bin", b"datos")]);
        let arcade = tmp.join("Arcade").join("sf2.zip");
        make_zip(&arcade, &[("sf2_30a.bin", b"x"), ("sf2.cue", b"x")]);
        let mame = tmp.join("kof98.zip");
        make_zip(&mame, &[("242-p1.p1", b"x"), ("242-p2.sp2", b"x")]);
        let malo = tmp.join("PS1").join("malo.zip");
        make_zip(&malo, &[("../fuera.cue", b"x")]);

        let roots = vec![tmp.display().to_string()];
        let found = find_archives(&roots);
        assert!(found.contains(&ps1));
        assert!(!found.contains(&arcade), "los de la carpeta de arcade no se tocan");
        assert!(!found.contains(&mame), "los sets de arcade (sin archivos de consola) no se tocan");

        let dest = extract(&ps1).unwrap();
        assert!(dest.join("Crash (USA).cue").is_file());
        assert!(!ps1.exists(), "el comprimido se borra");
        // Una ruta que intenta salirse de la carpeta se ignora.
        extract(&malo).unwrap();
        assert!(!tmp.join("fuera.cue").exists());

        // .7z: se arma con la propia librería a partir de una carpeta.
        let src = tmp.join("fuente");
        std::fs::create_dir_all(&src).unwrap();
        std::fs::write(src.join("Zelda (USA).gba"), b"rom").unwrap();
        let sz = tmp.join("Zelda (USA).7z");
        sevenz_rust2::compress_to_path(&src, &sz).unwrap();
        assert!(should_extract(&sz, &tmp));
        let d = extract(&sz).unwrap();
        assert!(d.join("Zelda (USA).gba").is_file());
        assert!(!sz.exists());
        let _ = std::fs::remove_dir_all(&tmp);
    }
}
