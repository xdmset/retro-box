//! BIOS de PS1 y PS2: identificación del archivo, guardado con el nombre que espera cada emulador
//! y entrega al emulador al abrir un juego.
//!
//! Las BIOS se guardan en `<datos>/bios/ps1/` y `<datos>/bios/ps2/`.
//! - PS1 (RetroArch + Beetle PSX): necesita `scph5500.bin` (Japón), `scph5501.bin` (EE. UU.) y
//!   `scph5502.bin` (Europa). Si solo hay una región, se copia también con los nombres que faltan
//!   como respaldo (funciona con la mayoría de los juegos). Se le indica a RetroArch con `--appendconfig`.
//! - PS2 (PCSX2): se copia a la carpeta `bios` de PCSX2 y se elige en su configuración si no hay otra.

use serde::Serialize;
use std::path::{Path, PathBuf};

const PS1_SIZE: usize = 512 * 1024;
const PS2_MIN: usize = 4 * 1024 * 1024;
const PS2_MAX: usize = 8 * 1024 * 1024;

/// Ranuras de BIOS de PS1 que busca Beetle PSX, con la letra de región que trae la BIOS por dentro.
pub const PS1_SLOTS: &[(&str, char, &str)] = &[
    ("scph5500.bin", 'J', "Japón"),
    ("scph5501.bin", 'A', "EE. UU."),
    ("scph5502.bin", 'E', "Europa"),
];

#[derive(Debug, Clone, PartialEq)]
pub enum Kind {
    /// Región: 'J', 'A' o 'E' (None si la BIOS no la indica, como las versiones 1.x y 2.x).
    Ps1 { region: Option<char>, version: String },
    /// Región del ROMVER: J, A, E, H (Asia), C (China)…
    Ps2 { region: Option<char>, version: String },
}

fn find(hay: &[u8], needle: &[u8]) -> Option<usize> {
    hay.windows(needle.len()).position(|w| w == needle)
}

fn rfind(hay: &[u8], needle: &[u8]) -> Option<usize> {
    hay.windows(needle.len()).rposition(|w| w == needle)
}

fn region_name(c: char) -> &'static str {
    match c {
        'J' => "Japón",
        'A' => "EE. UU.",
        'E' => "Europa",
        'H' => "Asia",
        'C' => "China",
        'T' => "Taiwán",
        _ => "región desconocida",
    }
}

/// Reconoce una BIOS de PS1 o PS2 por su contenido (tamaño y cadenas internas), no por el nombre del archivo.
pub fn identify(bytes: &[u8]) -> Result<Kind, String> {
    if bytes.len() == PS1_SIZE {
        if find(bytes, b"Sony Computer Entertainment").is_none() {
            return Err("Mide lo mismo que una BIOS de PS1, pero no lo es (no tiene la firma de Sony).".into());
        }
        // "System ROM Version 4.1 12/16/97 A" (al final del archivo): la última letra es la región.
        // Antes aparece otro "System ROM Version 1.0" del shell, que no indica región; por eso se busca el último.
        let (region, version) = match rfind(bytes, b"System ROM Version ") {
            Some(i) => {
                let rest = &bytes[i + 19..(i + 60).min(bytes.len())];
                let end = rest.iter().position(|&b| b == 0 || b == b'\n').unwrap_or(rest.len());
                let s = String::from_utf8_lossy(&rest[..end]).trim().to_string();
                let region = s.chars().last().filter(|c| matches!(c, 'J' | 'A' | 'E'));
                let version = s.split_whitespace().next().unwrap_or("").to_string();
                (region, version)
            }
            None => (None, String::new()),
        };
        return Ok(Kind::Ps1 { region, version });
    }
    if (PS2_MIN..=PS2_MAX).contains(&bytes.len()) {
        if let Some(v) = ps2_romver(bytes) {
            let region = v.chars().nth(4).filter(|c| c.is_ascii_uppercase());
            let version = match (v.get(0..2), v.get(2..4)) {
                (Some(a), Some(b)) => format!("{}.{}", a.trim_start_matches('0'), b),
                _ => String::new(),
            };
            return Ok(Kind::Ps2 { region, version });
        }
        return Err("Mide lo mismo que una BIOS de PS2, pero no lo es (no tiene su directorio interno).".into());
    }
    Err(format!(
        "No es una BIOS de PS1 (512 KB) ni de PS2 (4 MB): el archivo mide {} KB. Si viene en un .zip, descomprímelo primero.",
        bytes.len() / 1024
    ))
}

/// Lee el archivo ROMVER del directorio interno (ROMDIR) de una BIOS de PS2. Ej.: "0230AC20080220".
fn ps2_romver(bytes: &[u8]) -> Option<String> {
    // Cada entrada mide 16 bytes: nombre (10), tamaño extra (2), tamaño del archivo (4). La primera es RESET.
    let start = find(&bytes[..bytes.len().min(0x10000)], b"RESET\0")?;
    let mut offset = 0usize;
    let mut i = start;
    while i + 16 <= bytes.len() {
        let name = &bytes[i..i + 10];
        if name[0] == 0 {
            break;
        }
        let size = u32::from_le_bytes(bytes[i + 12..i + 16].try_into().ok()?) as usize;
        if name.starts_with(b"ROMVER\0") {
            let data = bytes.get(offset..offset + size.min(16))?;
            let s: String = data.iter().take_while(|b| b.is_ascii_alphanumeric()).map(|&b| b as char).collect();
            return (s.len() >= 5).then_some(s);
        }
        offset += (size + 15) & !15;
        i += 16;
    }
    None
}

pub fn dir(data_dir: &Path, system: &str) -> PathBuf {
    data_dir.join("bios").join(system)
}

/// Guarda una BIOS en la carpeta de datos. Devuelve un mensaje para el usuario.
pub fn import(data_dir: &Path, src: &Path) -> Result<String, String> {
    let bytes = std::fs::read(src).map_err(|e| format!("No se pudo leer el archivo: {e}"))?;
    let file = src.file_name().and_then(|n| n.to_str()).unwrap_or("bios.bin").to_string();
    match identify(&bytes).map_err(|e| format!("{file}: {e}"))? {
        Kind::Ps1 { region, version } => {
            let d = dir(data_dir, "ps1");
            std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
            let mut installed = vec![];
            for (name, slot, label) in PS1_SLOTS {
                let target = d.join(name);
                let own = region == Some(*slot);
                // Se escribe si es la región de la ranura, o si la ranura está vacía (respaldo).
                // Un respaldo nunca reemplaza a la BIOS de su propia región.
                if own || !target.is_file() {
                    std::fs::write(&target, &bytes).map_err(|e| format!("No se pudo guardar la BIOS: {e}"))?;
                    if own {
                        installed.push(label.to_string());
                    }
                }
            }
            let v = if version.is_empty() { String::new() } else { format!(" v{version}") };
            Ok(match region {
                Some(_) => format!("BIOS de PS1{v} ({}) lista.", installed.join(", ")),
                None => format!("BIOS de PS1{v} lista (no indica su región; se usará para todas)."),
            })
        }
        Kind::Ps2 { region, version } => {
            let d = dir(data_dir, "ps2");
            std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
            let name = if file.to_ascii_lowercase().ends_with(".bin") { file.clone() } else { format!("{file}.bin") };
            std::fs::write(d.join(&name), &bytes).map_err(|e| format!("No se pudo guardar la BIOS: {e}"))?;
            let r = region.map(region_name).unwrap_or("región desconocida");
            let v = if version.is_empty() { String::new() } else { format!(" v{version}") };
            Ok(format!("BIOS de PS2{v} ({r}) lista."))
        }
    }
}

#[derive(Serialize, Clone)]
pub struct Slot {
    pub label: String,
    /// "ok" (BIOS de esa región), "respaldo" (BIOS de otra región) o "falta".
    pub status: &'static str,
    pub detail: String,
}

#[derive(Serialize, Clone)]
pub struct Status {
    pub ps1: Vec<Slot>,
    pub ps2: Vec<Slot>,
}

pub fn status(data_dir: &Path) -> Status {
    let d1 = dir(data_dir, "ps1");
    let ps1 = PS1_SLOTS
        .iter()
        .map(|(name, slot, label)| {
            let p = d1.join(name);
            let (status, detail) = match std::fs::read(&p).ok().and_then(|b| identify(&b).ok()) {
                Some(Kind::Ps1 { region, version }) => {
                    let v = if version.is_empty() { String::new() } else { format!("v{version} · ") };
                    if region == Some(*slot) {
                        ("ok", format!("{v}{name}"))
                    } else {
                        ("respaldo", format!("{v}usa la BIOS de {}", region.map(region_name).unwrap_or("otra región")))
                    }
                }
                _ => ("falta", name.to_string()),
            };
            Slot { label: label.to_string(), status, detail }
        })
        .collect();
    let mut ps2: Vec<Slot> = ps2_files(data_dir)
        .into_iter()
        .filter_map(|p| {
            let name = p.file_name()?.to_str()?.to_string();
            match identify(&std::fs::read(&p).ok()?).ok()? {
                Kind::Ps2 { region, version } => Some(Slot {
                    label: region.map(region_name).unwrap_or("región desconocida").to_string(),
                    status: "ok",
                    detail: if version.is_empty() { name } else { format!("v{version} · {name}") },
                }),
                _ => None,
            }
        })
        .collect();
    if ps2.is_empty() {
        ps2.push(Slot { label: "Cualquier región".into(), status: "falta", detail: "scph…bin".into() });
    }
    Status { ps1, ps2 }
}

fn ps2_files(data_dir: &Path) -> Vec<PathBuf> {
    let mut v: Vec<PathBuf> = std::fs::read_dir(dir(data_dir, "ps2"))
        .map(|rd| rd.filter_map(Result::ok).map(|e| e.path()).filter(|p| p.is_file()).collect())
        .unwrap_or_default();
    v.sort();
    v
}

pub fn has_ps1(data_dir: &Path) -> bool {
    PS1_SLOTS.iter().any(|(n, _, _)| dir(data_dir, "ps1").join(n).is_file())
}

/// Archivo de configuración extra para RetroArch: dónde están las BIOS de PS1 (si se agregaron en Retro Box)
/// y los perfiles de control incluidos junto al ejecutable (Linux los necesita para reconocer el mando).
/// Devuelve `None` si no hay nada que indicar.
pub fn retroarch_append_cfg(data_dir: &Path, exe_dir: Option<&Path>, extra: &[String]) -> Result<Option<PathBuf>, String> {
    let mut lines: Vec<String> = extra.to_vec();
    if has_ps1(data_dir) {
        lines.push(format!("system_directory = \"{}\"", dir(data_dir, "ps1").display().to_string().replace('\\', "/")));
    }
    if let Some(auto) = exe_dir.map(|d| d.join("autoconfig")).filter(|d| d.is_dir()) {
        lines.push(format!("joypad_autoconfig_dir = \"{}\"", auto.display().to_string().replace('\\', "/")));
        lines.push("input_autodetect_enable = \"true\"".into());
    }
    if lines.is_empty() {
        return Ok(None);
    }
    let p = data_dir.join("retroarch-retrobox.cfg");
    std::fs::write(&p, lines.join("\n") + "\n").map_err(|e| e.to_string())?;
    Ok(Some(p))
}

/// ¿Hay alguna BIOS de PS1 en las carpetas de RetroArch (por si la pusiste a mano)?
pub fn retroarch_has_ps1(emu_dir: Option<&Path>) -> bool {
    let mut dirs: Vec<PathBuf> = vec![];
    let mut cfgs: Vec<PathBuf> = vec![];
    if let Some(d) = emu_dir {
        dirs.push(d.join("system"));
        cfgs.push(d.join("retroarch.cfg"));
    }
    let home = std::env::var("HOME").or_else(|_| std::env::var("USERPROFILE")).map(PathBuf::from).ok();
    if let Some(h) = &home {
        for base in [h.join(".config/retroarch"), h.join(".var/app/org.libretro.RetroArch/config/retroarch")] {
            dirs.push(base.join("system"));
            cfgs.push(base.join("retroarch.cfg"));
        }
    }
    if let Ok(appdata) = std::env::var("APPDATA") {
        dirs.push(Path::new(&appdata).join("RetroArch/system"));
        cfgs.push(Path::new(&appdata).join("RetroArch/retroarch.cfg"));
    }
    // La carpeta "system_directory" configurada en RetroArch.
    for cfg in cfgs {
        if let Some(v) = std::fs::read_to_string(&cfg).ok().and_then(|t| ini_value(&t, None, "system_directory")) {
            let v = v.trim_matches('"');
            if v.is_empty() || v == "default" {
                continue;
            }
            let p = match (v.strip_prefix("~/"), &home) {
                (Some(rest), Some(h)) => h.join(rest),
                _ => PathBuf::from(v),
            };
            let p = if p.is_relative() { cfg.parent().map(|c| c.join(&p)).unwrap_or(p) } else { p };
            dirs.push(p);
        }
    }
    dirs.iter().any(|d| PS1_SLOTS.iter().any(|(n, _, _)| d.join(n).is_file()))
}

/// Dónde guarda PCSX2 su configuración, según cómo esté instalado.
pub fn pcsx2_home(exe_dir: Option<&Path>, flatpak: bool) -> Option<PathBuf> {
    if let Some(d) = exe_dir {
        if !flatpak && (d.join("portable.ini").is_file() || d.join("portable.txt").is_file()) {
            return Some(d.to_path_buf());
        }
    }
    if flatpak {
        let home = std::env::var("HOME").ok()?;
        return Some(Path::new(&home).join(".var/app/net.pcsx2.PCSX2/config/PCSX2"));
    }
    if cfg!(windows) {
        let profile = std::env::var("USERPROFILE").ok()?;
        return Some(Path::new(&profile).join("Documents").join("PCSX2"));
    }
    let cfg = std::env::var("XDG_CONFIG_HOME").map(PathBuf::from).or_else(|_| std::env::var("HOME").map(|h| Path::new(&h).join(".config"))).ok()?;
    Some(cfg.join("PCSX2"))
}

/// Copia las BIOS de PS2 a la carpeta de PCSX2 y la elige en su configuración si no tiene una.
/// Si no importaste ninguna, revisa que PCSX2 ya tenga una propia.
pub fn prepare_pcsx2(data_dir: &Path, pcsx2: &Path) -> Result<(), String> {
    let ini_path = pcsx2.join("inis").join("PCSX2.ini");
    let ini = std::fs::read_to_string(&ini_path).unwrap_or_default();
    let bios_dir = match ini_value(&ini, Some("Folders"), "Bios") {
        Some(v) if !v.is_empty() => {
            let p = PathBuf::from(&v);
            if p.is_relative() { pcsx2.join(p) } else { p }
        }
        _ => pcsx2.join("bios"),
    };
    let ours = ps2_files(data_dir);
    if ours.is_empty() {
        let has_any = std::fs::read_dir(&bios_dir).map(|rd| rd.filter_map(Result::ok).any(|e| e.path().is_file())).unwrap_or(false);
        if has_any {
            return Ok(());
        }
        return Err("Falta la BIOS de PS2. Agrégala en Ajustes → BIOS (ahí mismo hay una guía).".into());
    }
    std::fs::create_dir_all(&bios_dir).map_err(|e| format!("No se pudo crear la carpeta de BIOS de PCSX2: {e}"))?;
    for f in &ours {
        let dst = bios_dir.join(f.file_name().unwrap());
        if !dst.is_file() {
            std::fs::copy(f, &dst).map_err(|e| format!("No se pudo copiar la BIOS a PCSX2: {e}"))?;
        }
    }
    let current = ini_value(&ini, Some("Filenames"), "BIOS").unwrap_or_default();
    if current.is_empty() || !bios_dir.join(&current).is_file() {
        let name = ours[0].file_name().unwrap().to_string_lossy().to_string();
        let mut text = set_ini_value(&ini, "Filenames", "BIOS", &name);
        // Sin esto, PCSX2 abre su asistente de primera vez en lugar del juego.
        if ini_value(&text, Some("UI"), "SetupWizardIncomplete").is_none() {
            text = set_ini_value(&text, "UI", "SetupWizardIncomplete", "false");
        }
        std::fs::create_dir_all(ini_path.parent().unwrap()).map_err(|e| e.to_string())?;
        std::fs::write(&ini_path, text).map_err(|e| format!("No se pudo guardar la configuración de PCSX2: {e}"))?;
    }
    Ok(())
}

/// Lee `clave = valor` de un INI. `section = None` busca en todo el archivo (como retroarch.cfg).
pub(crate) fn ini_value(text: &str, section: Option<&str>, key: &str) -> Option<String> {
    let mut current = String::new();
    for line in text.lines() {
        let t = line.trim();
        if t.starts_with('[') && t.ends_with(']') {
            current = t[1..t.len() - 1].to_string();
            continue;
        }
        if section.map(|s| s == current).unwrap_or(true) {
            if let Some((k, v)) = t.split_once('=') {
                if k.trim() == key {
                    return Some(v.trim().to_string());
                }
            }
        }
    }
    None
}

/// Pone `clave = valor` en una sección del INI (la crea si no existe) sin tocar lo demás.
pub(crate) fn set_ini_value(text: &str, section: &str, key: &str, value: &str) -> String {
    let mut out: Vec<String> = vec![];
    let mut current = String::new();
    let mut done = false;
    let mut in_target_seen = false;
    for line in text.lines() {
        let t = line.trim();
        if t.starts_with('[') && t.ends_with(']') {
            if current == section && !done {
                out.push(format!("{key} = {value}"));
                done = true;
            }
            current = t[1..t.len() - 1].to_string();
            in_target_seen |= current == section;
        } else if current == section && !done {
            if let Some((k, _)) = t.split_once('=') {
                if k.trim() == key {
                    out.push(format!("{key} = {value}"));
                    done = true;
                    continue;
                }
            }
        }
        out.push(line.to_string());
    }
    if !done {
        if !in_target_seen {
            if out.last().map(|l| !l.trim().is_empty()).unwrap_or(false) {
                out.push(String::new());
            }
            out.push(format!("[{section}]"));
        }
        out.push(format!("{key} = {value}"));
    }
    out.join("\n") + "\n"
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ps1(version_line: Option<&str>) -> Vec<u8> {
        let mut b = vec![0u8; PS1_SIZE];
        b[0x108..0x108 + 27].copy_from_slice(b"Sony Computer Entertainment");
        // Igual que en las BIOS reales: una cadena del shell sin región antes de la versión verdadera.
        b[0x42EA4..0x42EA4 + 24].copy_from_slice(b"System ROM Version 1.0\n\0");
        if let Some(v) = version_line {
            let s = format!("System ROM Version {v}\0");
            b[0x7FF32..0x7FF32 + s.len()].copy_from_slice(s.as_bytes());
        }
        b
    }

    fn ps2(romver: &str) -> Vec<u8> {
        let mut b = vec![0u8; PS2_MIN];
        // ROMDIR en 0x2700: RESET (0x2700 bytes, incluye el propio directorio), ROMDIR (0x60), EXTINFO (0x10), ROMVER (0x10).
        let entries: [(&[u8], u32); 4] = [(b"RESET", 0x2700), (b"ROMDIR", 0x60), (b"EXTINFO", 0x10), (b"ROMVER", 0x10)];
        for (i, (name, size)) in entries.iter().enumerate() {
            let at = 0x2700 + i * 16;
            b[at..at + name.len()].copy_from_slice(name);
            b[at + 12..at + 16].copy_from_slice(&size.to_le_bytes());
        }
        let romver_at = 0x2700 + 0x60 + 0x10;
        b[romver_at..romver_at + romver.len()].copy_from_slice(romver.as_bytes());
        b
    }

    #[test]
    fn identifies_bios() {
        assert_eq!(identify(&ps1(Some("3.0 11/18/96 A"))).unwrap(), Kind::Ps1 { region: Some('A'), version: "3.0".into() });
        assert_eq!(identify(&ps1(Some("4.1 12/16/97 E"))).unwrap(), Kind::Ps1 { region: Some('E'), version: "4.1".into() });
        assert_eq!(identify(&ps1(None)).unwrap(), Kind::Ps1 { region: None, version: "1.0".into() });
        assert_eq!(identify(&ps2("0230AC20080220\n")).unwrap(), Kind::Ps2 { region: Some('A'), version: "2.30".into() });
        assert!(identify(&vec![0u8; PS1_SIZE]).is_err());
        assert!(identify(&vec![0u8; PS2_MIN]).is_err());
        assert!(identify(b"hola").is_err());
    }

    #[test]
    fn ps1_fallback_slots() {
        let tmp = std::env::temp_dir().join(format!("retrobox-bios-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&tmp);
        std::fs::create_dir_all(&tmp).unwrap();
        let na = tmp.join("SCPH7003.bin");
        std::fs::write(&na, ps1(Some("3.0 11/18/96 A"))).unwrap();
        import(&tmp, &na).unwrap();
        let st = status(&tmp);
        assert_eq!(st.ps1.iter().map(|s| s.status).collect::<Vec<_>>(), vec!["respaldo", "ok", "respaldo"]);
        // Una BIOS europea reemplaza el respaldo de Europa, pero no la de EE. UU.
        let eu = tmp.join("eu.bin");
        std::fs::write(&eu, ps1(Some("4.1 12/16/97 E"))).unwrap();
        import(&tmp, &eu).unwrap();
        let st = status(&tmp);
        assert_eq!(st.ps1.iter().map(|s| s.status).collect::<Vec<_>>(), vec!["respaldo", "ok", "ok"]);
        assert!(retroarch_append_cfg(&tmp, None, &[]).unwrap().is_some());
        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn ini_edit() {
        let t = "[UI]\nTheme = dark\n\n[Filenames]\nBIOS = \n\n[Folders]\nBios = bios\n";
        assert_eq!(ini_value(t, Some("Filenames"), "BIOS").as_deref(), Some(""));
        let t2 = set_ini_value(t, "Filenames", "BIOS", "scph39001.bin");
        assert_eq!(ini_value(&t2, Some("Filenames"), "BIOS").as_deref(), Some("scph39001.bin"));
        assert_eq!(ini_value(&t2, Some("Folders"), "Bios").as_deref(), Some("bios"));
        let t3 = set_ini_value("", "Filenames", "BIOS", "a.bin");
        assert_eq!(t3, "[Filenames]\nBIOS = a.bin\n");
        let t4 = set_ini_value("[UI]\nTheme = dark\n", "Filenames", "BIOS", "a.bin");
        assert_eq!(t4, "[UI]\nTheme = dark\n\n[Filenames]\nBIOS = a.bin\n");
        assert_eq!(ini_value("system_directory = \"~/sys\"\n", None, "system_directory").as_deref(), Some("\"~/sys\""));
    }
}
