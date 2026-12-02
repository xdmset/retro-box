//! Configura el control en los emuladores que no lo toman solos, antes de abrir el juego.
//! Solo se escribe si hay un control conectado y el usuario no tiene ya un control asignado ahí.
//!
//! Verificado contra el código de cada emulador (versiones incluidas en el instalador):
//! - PCSX2: de fábrica el jugador 1 usa solo teclado (`Pad::SetDefaultControllerConfig`). Se agregan
//!   las asignaciones SDL estándar en `[Pad1]` (el INI admite la misma clave varias veces: teclado y control).
//! - Dolphin: de fábrica usa teclado. En Windows el control de Xbox siempre se llama `XInput/0/Gamepad`,
//!   así que se puede asignar sin conocer el nombre exacto; en Linux el nombre depende del sistema y no se toca.
//! - RetroArch: en Windows reconoce los controles XInput solo; en Linux necesita sus perfiles `autoconfig`
//!   (se incluyen junto al ejecutable y se le indican con `--appendconfig`).
//! - Mesen 2 y PPSSPP ya traen el control asignado. mGBA, melonDS y ares usan índices o GUID de SDL que no se
//!   pueden predecir con seguridad: se configuran una vez desde el propio emulador.

use crate::bios::{ini_value, set_ini_value};
use std::path::{Path, PathBuf};

/// Asignaciones de PCSX2 para un control SDL estándar (nombres de `SDLInputSource.cpp`).
const PCSX2_SDL: &[(&str, &str)] = &[
    ("Up", "DPadUp"), ("Down", "DPadDown"), ("Left", "DPadLeft"), ("Right", "DPadRight"),
    ("Cross", "FaceSouth"), ("Circle", "FaceEast"), ("Square", "FaceWest"), ("Triangle", "FaceNorth"),
    ("Select", "Back"), ("Start", "Start"), ("L1", "LeftShoulder"), ("R1", "RightShoulder"),
    ("L2", "+LeftTrigger"), ("R2", "+RightTrigger"), ("L3", "LeftStick"), ("R3", "RightStick"), ("Analog", "Guide"),
    ("LUp", "-LeftY"), ("LDown", "+LeftY"), ("LLeft", "-LeftX"), ("LRight", "+LeftX"),
    ("RUp", "-RightY"), ("RDown", "+RightY"), ("RLeft", "-RightX"), ("RRight", "+RightX"),
    ("LargeMotor", "LargeMotor"), ("SmallMotor", "SmallMotor"),
];

/// ¿La sección ya tiene algún control (no teclado) asignado?
fn has_pad_binding(text: &str, section: &str, prefixes: &[&str]) -> bool {
    let mut current = "";
    for line in text.lines() {
        let t = line.trim();
        if t.starts_with('[') && t.ends_with(']') {
            current = &t[1..t.len() - 1];
        } else if current == section {
            if let Some((_, v)) = t.split_once('=') {
                let v = v.trim();
                if prefixes.iter().any(|p| v.starts_with(p)) {
                    return true;
                }
            }
        }
    }
    false
}

/// Agrega líneas al final de una sección (la crea si no existe), sin quitar las que ya hay.
fn append_to_section(text: &str, section: &str, lines: &[String]) -> String {
    let mut out: Vec<String> = text.lines().map(str::to_string).collect();
    let header = format!("[{section}]");
    let start = out.iter().position(|l| l.trim() == header);
    match start {
        Some(i) => {
            let mut end = out[i + 1..].iter().position(|l| l.trim().starts_with('[')).map(|p| i + 1 + p).unwrap_or(out.len());
            while end > i + 1 && out[end - 1].trim().is_empty() {
                end -= 1;
            }
            for (k, l) in lines.iter().enumerate() {
                out.insert(end + k, l.clone());
            }
        }
        None => {
            if out.last().map(|l| !l.trim().is_empty()).unwrap_or(false) {
                out.push(String::new());
            }
            out.push(header);
            out.extend(lines.iter().cloned());
        }
    }
    out.join("\n") + "\n"
}

/// Texto nuevo del PCSX2.ini con el control asignado al jugador 1, o `None` si no hace falta cambiar nada.
pub fn pcsx2_ini(text: &str) -> Option<String> {
    if has_pad_binding(text, "Pad1", &["SDL-", "XInput-", "DInput-"]) {
        return None;
    }
    let mut t = set_ini_value(text, "InputSources", "SDL", "true");
    if ini_value(&t, Some("Pad1"), "Type").map(|v| v.is_empty()).unwrap_or(true) {
        t = set_ini_value(&t, "Pad1", "Type", "DualShock2");
    }
    if ini_value(&t, Some("UI"), "SetupWizardIncomplete").is_none() {
        t = set_ini_value(&t, "UI", "SetupWizardIncomplete", "false");
    }
    let lines: Vec<String> = PCSX2_SDL.iter().map(|(k, v)| format!("{k} = SDL-0/{v}")).collect();
    Some(append_to_section(&t, "Pad1", &lines))
}

/// Asigna el control en PCSX2 (carpeta de datos `home`, la de `bios::pcsx2_home`).
pub fn pcsx2(home: &Path) -> Result<(), String> {
    let ini = home.join("inis").join("PCSX2.ini");
    let text = std::fs::read_to_string(&ini).unwrap_or_default();
    if let Some(new) = pcsx2_ini(&text) {
        std::fs::create_dir_all(ini.parent().unwrap()).map_err(|e| e.to_string())?;
        std::fs::write(&ini, new).map_err(|e| format!("No se pudo configurar el control en PCSX2: {e}"))?;
    }
    Ok(())
}

/// Control de GameCube con el mando XInput 1 (nombres de controles de Dolphin para XInput).
const DOLPHIN_XINPUT: &str = "[GCPad1]
Device = XInput/0/Gamepad
Buttons/A = `Button A`
Buttons/B = `Button B`
Buttons/X = `Button X`
Buttons/Y = `Button Y`
Buttons/Z = `Shoulder R`
Buttons/Start = `Start`
Main Stick/Up = `Left Y+`
Main Stick/Down = `Left Y-`
Main Stick/Left = `Left X-`
Main Stick/Right = `Left X+`
C-Stick/Up = `Right Y+`
C-Stick/Down = `Right Y-`
C-Stick/Left = `Right X-`
C-Stick/Right = `Right X+`
Triggers/L = `Trigger L`
Triggers/R = `Trigger R`
Triggers/L-Analog = `Trigger L`
Triggers/R-Analog = `Trigger R`
D-Pad/Up = `Pad N`
D-Pad/Down = `Pad S`
D-Pad/Left = `Pad W`
D-Pad/Right = `Pad E`
Rumble/Motor = `Motor L`
";

/// Carpeta de configuración de Dolphin en Windows (portable, Documentos o AppData, en ese orden).
pub fn dolphin_config_dir(exe_dir: Option<&Path>) -> Option<PathBuf> {
    if let Some(d) = exe_dir {
        if d.join("portable.txt").is_file() {
            return Some(d.join("User").join("Config"));
        }
    }
    if let Ok(profile) = std::env::var("USERPROFILE") {
        let docs = Path::new(&profile).join("Documents").join("Dolphin Emulator");
        if docs.is_dir() {
            return Some(docs.join("Config"));
        }
    }
    std::env::var("APPDATA").ok().map(|a| Path::new(&a).join("Dolphin Emulator").join("Config"))
}

/// Texto nuevo de GCPadNew.ini con el mando XInput, o `None` si ya hay un control asignado.
pub fn dolphin_ini(text: &str) -> Option<String> {
    match ini_value(text, Some("GCPad1"), "Device") {
        // Teclado (el valor de fábrica) o sin configurar: se asigna el mando.
        Some(d) if !d.is_empty() && !d.starts_with("DInput/0/Keyboard") => return None,
        _ => {}
    }
    // Se reemplaza solo la sección [GCPad1]; las de los otros jugadores se quedan como estén.
    let mut out = String::new();
    let mut skipping = false;
    for line in text.lines() {
        let t = line.trim();
        if t.starts_with('[') && t.ends_with(']') {
            skipping = t == "[GCPad1]";
            if skipping {
                continue;
            }
        }
        if !skipping {
            out.push_str(line);
            out.push('\n');
        }
    }
    Some(format!("{DOLPHIN_XINPUT}{}{}", if out.trim().is_empty() { "" } else { "\n" }, out.trim_start()))
}

/// Asigna el mando XInput en Dolphin (solo Windows).
pub fn dolphin(exe_dir: Option<&Path>) -> Result<(), String> {
    if !cfg!(windows) {
        return Ok(());
    }
    let Some(dir) = dolphin_config_dir(exe_dir) else { return Ok(()) };
    let ini = dir.join("GCPadNew.ini");
    let text = std::fs::read_to_string(&ini).unwrap_or_default();
    if let Some(new) = dolphin_ini(&text) {
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        std::fs::write(&ini, new).map_err(|e| format!("No se pudo configurar el control en Dolphin: {e}"))?;
    }
    Ok(())
}

/// ¿PCSX2 ya tiene un control asignado al jugador 1?
pub fn pcsx2_ready(home: &Path) -> bool {
    std::fs::read_to_string(home.join("inis").join("PCSX2.ini"))
        .map(|t| has_pad_binding(&t, "Pad1", &["SDL-", "XInput-", "DInput-"]))
        .unwrap_or(false)
}

/// ¿Dolphin (Windows) ya tiene un mando en el jugador 1?
pub fn dolphin_ready(exe_dir: Option<&Path>) -> bool {
    dolphin_config_dir(exe_dir)
        .and_then(|d| std::fs::read_to_string(d.join("GCPadNew.ini")).ok())
        .map(|t| dolphin_ini(&t).is_none())
        .unwrap_or(false)
}

/// Cómo recibe el control cada emulador, para la pantalla de Jugadores.
#[derive(serde::Serialize)]
pub struct EmuControl {
    pub key: String,
    pub name: String,
    pub consoles: String,
    /// "auto": lo detecta solo · "retrobox": Retro Box lo configura · "manual": se asigna en el emulador.
    pub mode: &'static str,
    /// Solo para "retrobox": si ya quedó configurado.
    pub ready: Option<bool>,
    pub found: bool,
}

pub fn mode_of(key: &str) -> &'static str {
    match key {
        "mesen" | "ppsspp" => "auto",
        "retroarch_psx" => if cfg!(windows) { "auto" } else { "retrobox" },
        "pcsx2" => "retrobox",
        "dolphin" => if cfg!(windows) { "retrobox" } else { "manual" },
        _ => "manual",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pcsx2_adds_sdl_keeping_keyboard() {
        let t = "[UI]\nSetupWizardIncomplete = false\n\n[Pad1]\nType = DualShock2\nCross = Keyboard/X\n\n[Pad2]\nType = None\n";
        let n = pcsx2_ini(t).unwrap();
        assert!(n.contains("Cross = Keyboard/X\nUp = SDL-0/DPadUp"));
        assert!(n.contains("R2 = SDL-0/+RightTrigger"));
        assert!(n.contains("[InputSources]\nSDL = true"));
        // Pad2 queda igual y después de Pad1.
        assert!(n.find("SmallMotor").unwrap() < n.find("[Pad2]").unwrap());
        // Una segunda vez no cambia nada.
        assert!(pcsx2_ini(&n).is_none());
        // Ini vacío (PCSX2 nunca abierto): se crea lo necesario sin asistente.
        let e = pcsx2_ini("").unwrap();
        assert_eq!(ini_value(&e, Some("Pad1"), "Type").as_deref(), Some("DualShock2"));
        assert_eq!(ini_value(&e, Some("UI"), "SetupWizardIncomplete").as_deref(), Some("false"));
    }

    #[test]
    fn dolphin_only_replaces_keyboard() {
        let kb = "[GCPad1]\nDevice = DInput/0/Keyboard Mouse\nButtons/A = `X`\n[GCPad2]\nDevice = XInput/1/Gamepad\n";
        let n = dolphin_ini(kb).unwrap();
        assert!(n.starts_with("[GCPad1]\nDevice = XInput/0/Gamepad"));
        assert!(n.contains("[GCPad2]\nDevice = XInput/1/Gamepad"));
        assert!(!n.contains("`X`"));
        assert!(dolphin_ini(&n).is_none());
        assert!(dolphin_ini("[GCPad1]\nDevice = SDL/0/Xbox Series X Controller\n").is_none());
        assert!(dolphin_ini("").unwrap().starts_with("[GCPad1]"));
    }
}
