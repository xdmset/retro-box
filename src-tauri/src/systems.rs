//! Consolas soportadas y detección de consola a partir de un archivo.

use serde::Serialize;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;

#[derive(Debug, Clone, Copy, Serialize)]
pub struct SystemDef {
    /// Identificador interno estable.
    pub id: &'static str,
    /// Nombre corto que se muestra en la interfaz.
    pub label: &'static str,
    /// Familia para agrupar (Nintendo, PlayStation, SEGA).
    pub family: &'static str,
    /// Portátil o de sobremesa.
    pub handheld: bool,
    /// Estilo de caja que dibuja la interfaz.
    pub fmt: &'static str,
    /// Extensiones que identifican esta consola sin ambigüedad.
    #[serde(skip)]
    pub exts: &'static [&'static str],
    /// Nombres de carpeta que identifican esta consola.
    #[serde(skip)]
    pub folders: &'static [&'static str],
    /// Nombre de la carpeta en libretro-thumbnails.
    pub libretro: &'static str,
    /// Emulador que usa por defecto.
    pub emulator: &'static str,
    /// Nombre de sistema para ares (solo cuando el emulador es ares).
    #[serde(skip)]
    pub ares_system: &'static str,
}

pub const SYSTEMS: &[SystemDef] = &[
    SystemDef { id: "nes", label: "NES", family: "Nintendo", handheld: false, fmt: "nes", exts: &["nes", "fds", "unf"], folders: &["nes", "famicom", "nintendoentertainmentsystem", "fc"], libretro: "Nintendo - Nintendo Entertainment System", emulator: "mesen", ares_system: "Famicom" },
    SystemDef { id: "snes", label: "SNES", family: "Nintendo", handheld: false, fmt: "snes", exts: &["sfc", "smc"], folders: &["snes", "supernintendo", "superfamicom", "sfc", "supernes"], libretro: "Nintendo - Super Nintendo Entertainment System", emulator: "mesen", ares_system: "Super Famicom" },
    SystemDef { id: "n64", label: "N64", family: "Nintendo", handheld: false, fmt: "n64", exts: &["n64", "z64", "v64"], folders: &["n64", "nintendo64"], libretro: "Nintendo - Nintendo 64", emulator: "ares", ares_system: "Nintendo 64" },
    SystemDef { id: "gc", label: "GAMECUBE", family: "Nintendo", handheld: false, fmt: "gc", exts: &["gcm", "gcz"], folders: &["gc", "gamecube", "ngc", "nintendogamecube"], libretro: "Nintendo - GameCube", emulator: "dolphin", ares_system: "" },
    SystemDef { id: "wii", label: "WII", family: "Nintendo", handheld: false, fmt: "wii", exts: &["wbfs", "wad"], folders: &["wii", "nintendowii"], libretro: "Nintendo - Wii", emulator: "dolphin", ares_system: "" },
    SystemDef { id: "gb", label: "GAME BOY", family: "Nintendo", handheld: true, fmt: "gba", exts: &["gb"], folders: &["gb", "gameboy"], libretro: "Nintendo - Game Boy", emulator: "mesen", ares_system: "Game Boy" },
    SystemDef { id: "gbc", label: "GB COLOR", family: "Nintendo", handheld: true, fmt: "gba", exts: &["gbc"], folders: &["gbc", "gameboycolor"], libretro: "Nintendo - Game Boy Color", emulator: "mesen", ares_system: "Game Boy Color" },
    SystemDef { id: "gba", label: "GBA", family: "Nintendo", handheld: true, fmt: "gba", exts: &["gba"], folders: &["gba", "gameboyadvance"], libretro: "Nintendo - Game Boy Advance", emulator: "mgba", ares_system: "Game Boy Advance" },
    SystemDef { id: "nds", label: "DS", family: "Nintendo", handheld: true, fmt: "ds", exts: &["nds"], folders: &["nds", "ds", "nintendods"], libretro: "Nintendo - Nintendo DS", emulator: "melonds", ares_system: "" },
    SystemDef { id: "md", label: "MEGA DRIVE", family: "SEGA", handheld: false, fmt: "md", exts: &["md", "gen", "smd"], folders: &["md", "megadrive", "genesis", "segagenesis", "segamegadrive"], libretro: "Sega - Mega Drive - Genesis", emulator: "ares", ares_system: "Mega Drive" },
    SystemDef { id: "ps1", label: "PS1", family: "PlayStation", handheld: false, fmt: "ps1", exts: &["cue", "m3u"], folders: &["ps1", "psx", "playstation", "playstation1", "sonyplaystation"], libretro: "Sony - PlayStation", emulator: "retroarch_psx", ares_system: "PlayStation" },
    SystemDef { id: "ps2", label: "PS2", family: "PlayStation", handheld: false, fmt: "ps2", exts: &[], folders: &["ps2", "playstation2", "sonyplaystation2"], libretro: "Sony - PlayStation 2", emulator: "pcsx2", ares_system: "" },
    SystemDef { id: "psp", label: "PSP", family: "PlayStation", handheld: true, fmt: "psp", exts: &["cso"], folders: &["psp", "playstationportable", "sonypsp"], libretro: "Sony - PlayStation Portable", emulator: "ppsspp", ares_system: "" },
    SystemDef { id: "ps3", label: "PS3", family: "PlayStation", handheld: false, fmt: "ps3", exts: &[], folders: &["ps3", "playstation3", "sonyplaystation3"], libretro: "Sony - PlayStation 3", emulator: "rpcs3", ares_system: "" },
    SystemDef { id: "n3ds", label: "3DS", family: "Nintendo", handheld: true, fmt: "n3ds", exts: &["3ds", "cci", "cxi", "cia", "3dsx", "z3ds", "zcci", "zcxi", "zcia", "z3dsx"], folders: &["3ds", "n3ds", "nintendo3ds"], libretro: "Nintendo - Nintendo 3DS", emulator: "azahar", ares_system: "" },
    SystemDef { id: "wiiu", label: "WII U", family: "Nintendo", handheld: false, fmt: "wiiu", exts: &["wua", "wux", "wud", "wuhb", "rpx"], folders: &["wiiu", "nintendowiiu"], libretro: "Nintendo - Wii U", emulator: "cemu", ares_system: "" },
    SystemDef { id: "dc", label: "DREAMCAST", family: "SEGA", handheld: false, fmt: "dc", exts: &["cdi", "gdi"], folders: &["dc", "dreamcast", "segadreamcast"], libretro: "Sega - Dreamcast", emulator: "retroarch_dc", ares_system: "" },
    SystemDef { id: "saturn", label: "SATURN", family: "SEGA", handheld: false, fmt: "saturn", exts: &[], folders: &["saturn", "segasaturn", "ss"], libretro: "Sega - Saturn", emulator: "retroarch_saturn", ares_system: "" },
    SystemDef { id: "naomi", label: "NAOMI", family: "Arcade", handheld: false, fmt: "arcade", exts: &["lst"], folders: &["naomi", "naomi2", "atomiswave"], libretro: "Sega - Naomi", emulator: "retroarch_dc", ares_system: "" },
    SystemDef { id: "neogeo", label: "NEO GEO", family: "Arcade", handheld: false, fmt: "arcade", exts: &[], folders: &["neogeo", "neogeomvs", "neogeoaes", "snkneogeo"], libretro: "SNK - Neo Geo", emulator: "retroarch_mame", ares_system: "" },
    SystemDef { id: "cps1", label: "CPS-1", family: "Arcade", handheld: false, fmt: "arcade", exts: &[], folders: &["cps1", "cps"], libretro: "MAME", emulator: "retroarch_mame", ares_system: "" },
    SystemDef { id: "cps2", label: "CPS-2", family: "Arcade", handheld: false, fmt: "arcade", exts: &[], folders: &["cps2"], libretro: "MAME", emulator: "retroarch_mame", ares_system: "" },
    SystemDef { id: "cps3", label: "CPS-3", family: "Arcade", handheld: false, fmt: "arcade", exts: &[], folders: &["cps3"], libretro: "MAME", emulator: "retroarch_mame", ares_system: "" },
    SystemDef { id: "xbox", label: "XBOX", family: "Microsoft", handheld: false, fmt: "xbox", exts: &["xiso"], folders: &["xbox", "xboxoriginal", "ogxbox", "microsoftxbox"], libretro: "Microsoft - Xbox", emulator: "xemu", ares_system: "" },
    SystemDef { id: "x360", label: "XBOX 360", family: "Microsoft", handheld: false, fmt: "x360", exts: &["xex"], folders: &["xbox360", "x360", "microsoftxbox360"], libretro: "Microsoft - Xbox 360", emulator: "xenia", ares_system: "" },
];

/// Extensiones que pueden ser de varias consolas: se decide por carpeta o leyendo el archivo.
pub const AMBIGUOUS: &[&str] = &["iso", "bin", "chd", "rvz", "img", "pbp"];

/// Juegos de arcade de MAME: nombre del set (el .zip) → [sistema, título]. Generado con scripts/arcade-sets.py.
#[derive(serde::Deserialize)]
struct ArcadeList {
    bios: Vec<String>,
    sets: std::collections::HashMap<String, (String, String)>,
}

fn arcade() -> &'static ArcadeList {
    static LIST: std::sync::OnceLock<ArcadeList> = std::sync::OnceLock::new();
    LIST.get_or_init(|| serde_json::from_str(include_str!("arcade_sets.json")).expect("arcade_sets.json válido"))
}

/// Si el nombre (sin extensión) es un set de arcade conocido: (sistema, título).
pub fn arcade_set(stem: &str) -> Option<(&'static str, &'static str)> {
    let a = arcade();
    a.sets.get(&stem.to_ascii_lowercase()).map(|(s, t)| (by_id(s).map(|d| d.id).unwrap_or("cps1"), t.as_str()))
}

/// ¿Es un BIOS de arcade (neogeo.zip, naomi.zip…)? No se muestran como juegos.
pub fn is_arcade_bios(stem: &str) -> bool {
    arcade().bios.iter().any(|b| b.eq_ignore_ascii_case(stem))
}

pub fn by_id(id: &str) -> Option<&'static SystemDef> {
    SYSTEMS.iter().find(|s| s.id == id)
}

fn norm(s: &str) -> String {
    s.chars().filter(|c| c.is_ascii_alphanumeric()).collect::<String>().to_ascii_lowercase()
}

/// Busca una consola por el nombre de las carpetas entre la raíz y el archivo.
fn from_folders(path: &Path, root: &Path) -> Option<&'static SystemDef> {
    let mut cur = path.parent();
    while let Some(dir) = cur {
        if dir == root || !dir.starts_with(root) {
            break;
        }
        if let Some(name) = dir.file_name().and_then(|n| n.to_str()) {
            let n = norm(name);
            if let Some(sys) = SYSTEMS.iter().find(|s| s.folders.contains(&n.as_str())) {
                return Some(sys);
            }
        }
        cur = dir.parent();
    }
    None
}

fn read_at(f: &mut File, offset: u64, len: usize) -> Option<Vec<u8>> {
    let mut buf = vec![0u8; len];
    f.seek(SeekFrom::Start(offset)).ok()?;
    f.read_exact(&mut buf).ok()?;
    Some(buf)
}

/// Lee la cabecera del archivo para distinguir discos de GameCube, Wii, PS1, PS2 y PSP.
fn sniff(path: &Path, ext: &str, size: u64) -> Option<&'static str> {
    let mut f = File::open(path).ok()?;
    match ext {
        "rvz" => {
            // RVZ/WIA: el tipo de disco (1 = GameCube, 2 = Wii) está al inicio de la cabecera 2 (0x48).
            let h = read_at(&mut f, 0, 0x4C)?;
            if &h[0..3] != b"RVZ" && &h[0..3] != b"WIA" {
                return None;
            }
            let t = u32::from_be_bytes([h[0x48], h[0x49], h[0x4A], h[0x4B]]);
            match t {
                1 => Some("gc"),
                2 => Some("wii"),
                _ => None,
            }
        }
        "iso" | "img" => {
            // Xbox / Xbox 360: "MICROSOFT*XBOX*MEDIA" 0x10000 bytes después del inicio de la partición del juego.
            const XMEDIA: &[u8] = b"MICROSOFT*XBOX*MEDIA";
            if read_at(&mut f, 0x10000, 20).as_deref() == Some(XMEDIA) {
                return Some("xbox");
            }
            for off in [0xFD90000u64, 0x2080000, 0x20600] {
                if read_at(&mut f, off + 0x10000, 20).as_deref() == Some(XMEDIA) {
                    return Some("x360");
                }
            }
            // Wii U (imagen .wud con otra extensión).
            if read_at(&mut f, 0x10000, 4).as_deref() == Some(&[0xCC, 0x54, 0x9E, 0xB9][..]) {
                return Some("wiiu");
            }
            if let Some(h) = read_at(&mut f, 0, 0x20) {
                if h[0x18..0x1C] == [0x5D, 0x1C, 0x9E, 0xA3] {
                    return Some("wii");
                }
                if h[0x1C..0x20] == [0xC2, 0x33, 0x9F, 0x3D] {
                    return Some("gc");
                }
            }
            // ISO 9660: el identificador de sistema está en el descriptor primario (0x8000).
            let pvd = read_at(&mut f, 0x8000, 0x28)?;
            if &pvd[1..6] != b"CD001" {
                return None;
            }
            let sys = String::from_utf8_lossy(&pvd[8..40]).to_string();
            if sys.starts_with("PSP GAME") {
                Some("psp")
            } else if sys.starts_with("PLAYSTATION") {
                // Un CD de PS1 cabe en ~700 MB; los DVD de PS2 son más grandes.
                Some(if size > 760 * 1024 * 1024 { "ps2" } else { "ps1" })
            } else {
                None
            }
        }
        "bin" => {
            // Imagen en crudo de 2352 bytes por sector: el descriptor está en el sector 16.
            let pvd = read_at(&mut f, 16 * 2352 + 24, 0x28)?;
            if &pvd[1..6] == b"CD001" && String::from_utf8_lossy(&pvd[8..40]).starts_with("PLAYSTATION") {
                Some("ps1")
            } else {
                None
            }
        }
        "chd" => {
            // CHD v5: la primera entrada de metadatos (offset en 0x30) dice el tipo de disco.
            let h = read_at(&mut f, 0, 0x38)?;
            if &h[0..8] != b"MComprHD" {
                return None;
            }
            let meta = u64::from_be_bytes(h[0x30..0x38].try_into().ok()?);
            let tag = read_at(&mut f, meta, 4).unwrap_or_default();
            match tag.as_slice() {
                b"CHGD" => Some("dc"),
                b"DVD " => Some("ps2"),
                // CD (PS1 o Saturn): sin descomprimir no se distingue; por tamaño, PS1 o PS2 como antes.
                _ => Some(if size > 1024 * 1024 * 1024 { "ps2" } else { "ps1" }),
            }
        }
        "pbp" => Some("psp"),
        _ => None,
    }
}

/// Un .cue puede ser de PS1, Saturn o Dreamcast: se lee la cabecera de su primera pista.
fn sniff_cue(path: &Path) -> &'static str {
    let Ok(text) = std::fs::read_to_string(path) else { return "ps1" };
    if text.contains("HIGH-DENSITY AREA") {
        return "dc";
    }
    let first = text.lines().find_map(|l| {
        let l = l.trim();
        l.strip_prefix("FILE ").map(|r| r.trim_start_matches('"').split('"').next().unwrap_or("").to_string())
    });
    let Some(bin) = first.map(|f| path.with_file_name(f)) else { return "ps1" };
    let Ok(mut f) = File::open(bin) else { return "ps1" };
    // Saturn: "SEGA SEGASATURN " al inicio de la pista (+0x10 en sectores de 2352 bytes).
    for off in [0x10u64, 0] {
        if let Some(h) = read_at(&mut f, off, 16) {
            if &h == b"SEGA SEGASATURN " {
                return "saturn";
            }
            if &h == b"SEGA SEGAKATANA " {
                return "dc";
            }
        }
    }
    "ps1"
}

/// Decide de qué consola es un archivo. Devuelve `None` si no es un juego reconocido.
pub fn detect(path: &Path, root: &Path, size: u64) -> Option<&'static SystemDef> {
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    let folder = from_folders(path, root);
    // Arcade: los juegos son .zip/.7z con el nombre del set de MAME (sf2.zip, kof98.zip…).
    if ext == "zip" || ext == "7z" {
        let stem = path.file_stem()?.to_str()?;
        if is_arcade_bios(stem) {
            return None;
        }
        if let Some((sys, _)) = arcade_set(stem) {
            return by_id(sys);
        }
        return folder.filter(|f| f.family == "Arcade");
    }
    if ext == "cue" && folder.is_none() {
        return by_id(sniff_cue(path));
    }
    if let Some(sys) = SYSTEMS.iter().find(|s| s.exts.contains(&ext.as_str())) {
        // La extensión manda, salvo en ".cue"/".m3u" dentro de una carpeta de otra consola de disco.
        if (ext == "cue" || ext == "m3u") && folder.is_some() {
            return folder;
        }
        return Some(sys);
    }
    if AMBIGUOUS.contains(&ext.as_str()) {
        if let Some(sys) = folder {
            return Some(sys);
        }
        return sniff(path, &ext, size).and_then(by_id);
    }
    None
}

/// Limpia el nombre del archivo para mostrarlo: quita la extensión, (USA), [!], etc.
pub fn clean_title(stem: &str) -> String {
    let mut out = String::new();
    let mut depth = 0i32;
    for c in stem.chars() {
        match c {
            '(' | '[' => depth += 1,
            ')' | ']' => depth = (depth - 1).max(0),
            _ if depth == 0 => out.push(if c == '_' { ' ' } else { c }),
            _ => {}
        }
    }
    let t = out.split_whitespace().collect::<Vec<_>>().join(" ");
    // "Legend of X, The - Subtítulo" -> "The Legend of X - Subtítulo"
    let (head, tail) = match t.find(" - ") {
        Some(i) => (&t[..i], &t[i..]),
        None => (t.as_str(), ""),
    };
    if let Some(base) = head.strip_suffix(", The") {
        return format!("The {base}{tail}");
    }
    if t.is_empty() { stem.to_string() } else { t }
}

/// Si el nombre indica un disco ("[CD1]", "(Disc 2)", "(Disc 1 of 3)", "Disco 2"…), devuelve
/// el nombre sin esa etiqueta y el número de disco.
pub fn disc_info(stem: &str) -> Option<(String, u32)> {
    let lower = stem.to_lowercase();
    let bytes: Vec<char> = lower.chars().collect();
    let orig: Vec<char> = stem.chars().collect();
    for word in ["disco", "disc", "disk", "cd"] {
        let w: Vec<char> = word.chars().collect();
        let mut i = 0;
        while i + w.len() <= bytes.len() {
            if bytes[i..i + w.len()] == w[..] {
                // Debe empezar después de "(", "[", espacio o al inicio, para no confundir "Discworld".
                let before = if i == 0 { ' ' } else { bytes[i - 1] };
                let mut j = i + w.len();
                while j < bytes.len() && (bytes[j] == ' ' || bytes[j] == '-' || bytes[j] == '_') {
                    j += 1;
                }
                let start_num = j;
                while j < bytes.len() && bytes[j].is_ascii_digit() {
                    j += 1;
                }
                if (before == '(' || before == '[' || before == ' ' || before == '-' || before == '_') && j > start_num {
                    let n: u32 = bytes[start_num..j].iter().collect::<String>().parse().ok()?;
                    // Quita todo el grupo entre paréntesis/corchetes, o solo la palabra si va suelta.
                    let (mut a, mut b) = (i, j);
                    if before == '(' || before == '[' {
                        a = i - 1;
                        let close = if before == '(' { ')' } else { ']' };
                        while b < bytes.len() && bytes[b] != close {
                            b += 1;
                        }
                        b = (b + 1).min(bytes.len());
                    }
                    let base: String = orig[..a].iter().chain(orig[b..].iter()).collect();
                    let base = base.split_whitespace().collect::<Vec<_>>().join(" ");
                    return Some((base, n));
                }
            }
            i += 1;
        }
    }
    None
}

/// Región sacada de las etiquetas del nombre No-Intro / Redump.
pub fn region(stem: &str) -> Option<String> {
    let s = stem.to_ascii_lowercase();
    for (k, v) in [
        ("(usa", "USA"), ("ntsc-u", "USA"), ("ntsc-us", "USA"), ("[us]", "USA"), ("(u)", "USA"),
        ("(europe", "Europa"), ("[pal", "Europa"), ("(pal", "Europa"), ("(e)", "Europa"),
        ("(japan", "Japón"), ("ntsc-j", "Japón"), ("(j)", "Japón"),
        ("(world", "Mundial"), ("(spain", "España"), ("(mexico", "México"),
    ] {
        if s.contains(k) {
            return Some(v.to_string());
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn titles() {
        assert_eq!(clean_title("Legend of Zelda, The - A Link to the Past (USA) [!]"), "The Legend of Zelda - A Link to the Past");
        assert_eq!(clean_title("Super_Game (Europe) (En,Fr)"), "Super Game");
        assert_eq!(region("Thing (Japan)").as_deref(), Some("Japón"));
        assert_eq!(region("(PS1) Parasite Eve [NTSC-U] [SLUS-00662] [CD1]").as_deref(), Some("USA"));
        assert_eq!(clean_title("(PS1) Parasite Eve [NTSC-U] [SLUS-00662] [CD1]"), "Parasite Eve");
    }

    #[test]
    fn discs() {
        assert_eq!(disc_info("(PS1) Parasite Eve [NTSC-U] [SLUS-00662] [CD1]"), Some(("(PS1) Parasite Eve [NTSC-U] [SLUS-00662]".to_string(), 1)));
        assert_eq!(disc_info("Final Fantasy VII (USA) (Disc 2)").map(|d| d.1), Some(2));
        assert_eq!(disc_info("Metal Gear Solid (USA) (Disc 1 of 2)").map(|d| d.1), Some(1));
        assert_eq!(disc_info("Juego Disco 3").map(|d| d.1), Some(3));
        assert_eq!(disc_info("Discworld (Europe)"), None);
        assert_eq!(disc_info("Pixel Quest (USA)"), None);
    }

    #[test]
    fn detect_by_extension_and_folder() {
        let root = Path::new("/roms");
        assert_eq!(detect(Path::new("/roms/x/Game.sfc"), root, 1).unwrap().id, "snes");
        assert_eq!(detect(Path::new("/roms/PS2/Game.iso"), root, 1).unwrap().id, "ps2");
        assert_eq!(detect(Path::new("/roms/GameCube/sub/Game.iso"), root, 1).unwrap().id, "gc");
        assert!(detect(Path::new("/roms/readme.txt"), root, 1).is_none());
    }
}
