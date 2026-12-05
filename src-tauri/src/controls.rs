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
        "mesen" | "ppsspp" | "xemu" | "xenia" => "auto",
        "retroarch_psx" | "retroarch_saturn" | "retroarch_dc" | "retroarch_mame" => if cfg!(windows) { "auto" } else { "retrobox" },
        "pcsx2" => "retrobox",
        "dolphin" => if cfg!(windows) { "retrobox" } else { "manual" },
        _ => "manual",
    }
}

// ---------- Asignación de botones hecha por el usuario ----------
//
// Los botones físicos se nombran como en un control de Xbox ("A", "B", "LB", "LT", "LS", "Back", "Up"…).
// Cada emulador que se puede configurar tiene su lista de botones de consola con su valor por defecto.

/// Botones de la consola que se pueden asignar en cada emulador, con su botón físico por defecto.
pub fn targets(emu: &str) -> &'static [(&'static str, &'static str)] {
    match emu {
        "pcsx2" => &[
            ("Cross", "A"), ("Circle", "B"), ("Square", "X"), ("Triangle", "Y"),
            ("L1", "LB"), ("R1", "RB"), ("L2", "LT"), ("R2", "RT"), ("L3", "LS"), ("R3", "RS"),
            ("Select", "Back"), ("Start", "Start"), ("Analog", "Guide"),
            ("Up", "Up"), ("Down", "Down"), ("Left", "Left"), ("Right", "Right"),
        ],
        // PS1 en RetroArch (Beetle PSX HW).
        "retroarch_psx" => &[
            ("Cross", "A"), ("Circle", "B"), ("Square", "X"), ("Triangle", "Y"),
            ("L1", "LB"), ("R1", "RB"), ("L2", "LT"), ("R2", "RT"), ("L3", "LS"), ("R3", "RS"),
            ("Select", "Back"), ("Start", "Start"),
            ("Up", "Up"), ("Down", "Down"), ("Left", "Left"), ("Right", "Right"),
        ],
        "dolphin" => &[
            ("A", "A"), ("B", "B"), ("X", "X"), ("Y", "Y"), ("Z", "RB"), ("Start", "Start"),
            ("L", "LT"), ("R", "RT"), ("Up", "Up"), ("Down", "Down"), ("Left", "Left"), ("Right", "Right"),
        ],
        _ => &[],
    }
}

/// Botón físico → nombre de PCSX2 (SDL).
fn pcsx2_name(raw: &str) -> Option<&'static str> {
    Some(match raw {
        "A" => "FaceSouth", "B" => "FaceEast", "X" => "FaceWest", "Y" => "FaceNorth",
        "LB" => "LeftShoulder", "RB" => "RightShoulder", "LT" => "+LeftTrigger", "RT" => "+RightTrigger",
        "LS" => "LeftStick", "RS" => "RightStick", "Back" => "Back", "Start" => "Start", "Guide" => "Guide",
        "Up" => "DPadUp", "Down" => "DPadDown", "Left" => "DPadLeft", "Right" => "DPadRight",
        _ => return None,
    })
}

/// Botón físico → nombre de Dolphin para un mando XInput.
fn dolphin_name(raw: &str) -> Option<&'static str> {
    Some(match raw {
        "A" => "Button A", "B" => "Button B", "X" => "Button X", "Y" => "Button Y",
        "LB" => "Shoulder L", "RB" => "Shoulder R", "LT" => "Trigger L", "RT" => "Trigger R",
        "LS" => "Thumb L", "RS" => "Thumb R", "Back" => "Back", "Start" => "Start", "Guide" => "Guide",
        "Up" => "Pad N", "Down" => "Pad S", "Left" => "Pad W", "Right" => "Pad E",
        _ => return None,
    })
}

// RetroArch no asigna botones físicos: remapea su control virtual (RetroPad). Los perfiles de control
// (autoconfig) ya ponen cada botón físico en su lugar del RetroPad; el archivo de remapeo (.rmp) dice
// qué botón del RetroPad recibe el núcleo cuando se presiona cada uno: `input_player1_btn_<origen> = "<destino>"`.

/// Botones del RetroPad en el orden de RetroArch (sus números son la posición en esta lista).
const RETROPAD: [&str; 16] = ["b", "y", "select", "start", "up", "down", "left", "right", "a", "x", "l", "r", "l2", "r2", "l3", "r3"];

/// Botón físico (estilo Xbox) → botón del RetroPad donde lo pone el perfil de control.
fn retropad_of_raw(raw: &str) -> Option<usize> {
    Some(match raw {
        "A" => 0, "X" => 1, "Back" => 2, "Start" => 3, "Up" => 4, "Down" => 5, "Left" => 6, "Right" => 7,
        "B" => 8, "Y" => 9, "LB" => 10, "RB" => 11, "LT" => 12, "RT" => 13, "LS" => 14, "RS" => 15,
        _ => return None,
    })
}

/// Botón de PS1 → botón del RetroPad que espera Beetle PSX (✕ = B, ○ = A, □ = Y, △ = X).
fn retropad_of_psx(target: &str) -> Option<usize> {
    Some(match target {
        "Cross" => 0, "Square" => 1, "Select" => 2, "Start" => 3, "Up" => 4, "Down" => 5, "Left" => 6, "Right" => 7,
        "Circle" => 8, "Triangle" => 9, "L1" => 10, "R1" => 11, "L2" => 12, "R2" => 13, "L3" => 14, "R3" => 15,
        _ => return None,
    })
}

/// Contenido del archivo de remapeo de RetroArch para el jugador 1.
pub fn retroarch_rmp(map: &[(String, String)]) -> String {
    // Se empieza sin cambios (cada botón a sí mismo) y se aplica lo asignado.
    let mut ids: [usize; 16] = std::array::from_fn(|i| i);
    for (target, raw) in map {
        if let (Some(src), Some(dst)) = (retropad_of_raw(raw), retropad_of_psx(target)) {
            ids[src] = dst;
        }
    }
    RETROPAD.iter().enumerate().map(|(i, name)| format!("input_player1_btn_{name} = \"{}\"\n", ids[i])).collect()
}

/// Carpeta de remapeos de RetroArch que maneja Retro Box.
pub fn retroarch_remap_dir(data_dir: &Path) -> PathBuf {
    data_dir.join("retroarch-remaps")
}

/// Nombre del núcleo de PS1 tal como RetroArch nombra su carpeta y archivo de remapeo.
const PSX_CORE_NAME: &str = "Beetle PSX HW";

pub fn retroarch_remap_file(data_dir: &Path) -> PathBuf {
    retroarch_remap_dir(data_dir).join(PSX_CORE_NAME).join(format!("{PSX_CORE_NAME}.rmp"))
}

/// La asignación completa (la del usuario encima de la de fábrica).
pub fn full_map(emu: &str, user: Option<&std::collections::BTreeMap<String, String>>) -> Vec<(String, String)> {
    targets(emu)
        .iter()
        .map(|(t, def)| (t.to_string(), user.and_then(|m| m.get(*t)).cloned().unwrap_or_else(|| def.to_string())))
        .collect()
}

/// PCSX2.ini con la asignación dada: se quitan las líneas SDL de [Pad1] (las de teclado se quedan) y se escriben las nuevas.
pub fn pcsx2_ini_mapped(text: &str, map: &[(String, String)]) -> String {
    let mut out: Vec<String> = vec![];
    let mut current = String::new();
    for line in text.lines() {
        let t = line.trim();
        if t.starts_with('[') && t.ends_with(']') {
            current = t[1..t.len() - 1].to_string();
        } else if current == "Pad1" {
            if let Some((_, v)) = t.split_once('=') {
                if v.trim().starts_with("SDL-") {
                    continue;
                }
            }
        }
        out.push(line.to_string());
    }
    let mut text = out.join("\n") + "\n";
    text = set_ini_value(&text, "InputSources", "SDL", "true");
    if ini_value(&text, Some("Pad1"), "Type").map(|v| v.is_empty()).unwrap_or(true) {
        text = set_ini_value(&text, "Pad1", "Type", "DualShock2");
    }
    if ini_value(&text, Some("UI"), "SetupWizardIncomplete").is_none() {
        text = set_ini_value(&text, "UI", "SetupWizardIncomplete", "false");
    }
    // Botones asignados + sticks y vibración de siempre.
    let mut lines: Vec<String> = map.iter().filter_map(|(k, raw)| pcsx2_name(raw).map(|n| format!("{k} = SDL-0/{n}"))).collect();
    const FIXED: &[&str] = &["LUp", "LDown", "LLeft", "LRight", "RUp", "RDown", "RLeft", "RRight", "LargeMotor", "SmallMotor"];
    for (k, v) in PCSX2_SDL.iter().filter(|(k, _)| FIXED.contains(k)) {
        lines.push(format!("{k} = SDL-0/{v}"));
    }
    append_to_section(&text, "Pad1", &lines)
}

/// GCPadNew.ini con la asignación dada (mando XInput 1); se conservan los sticks y la vibración.
pub fn dolphin_ini_mapped(text: &str, map: &[(String, String)]) -> String {
    let get = |k: &str| map.iter().find(|(t, _)| t == k).and_then(|(_, raw)| dolphin_name(raw)).unwrap_or("");
    let block = format!(
        "[GCPad1]\nDevice = XInput/0/Gamepad\nButtons/A = `{}`\nButtons/B = `{}`\nButtons/X = `{}`\nButtons/Y = `{}`\nButtons/Z = `{}`\nButtons/Start = `{}`\n\
Main Stick/Up = `Left Y+`\nMain Stick/Down = `Left Y-`\nMain Stick/Left = `Left X-`\nMain Stick/Right = `Left X+`\n\
C-Stick/Up = `Right Y+`\nC-Stick/Down = `Right Y-`\nC-Stick/Left = `Right X-`\nC-Stick/Right = `Right X+`\n\
Triggers/L = `{l}`\nTriggers/R = `{r}`\nTriggers/L-Analog = `{l}`\nTriggers/R-Analog = `{r}`\n\
D-Pad/Up = `{}`\nD-Pad/Down = `{}`\nD-Pad/Left = `{}`\nD-Pad/Right = `{}`\nRumble/Motor = `Motor L`\n",
        get("A"), get("B"), get("X"), get("Y"), get("Z"), get("Start"), get("Up"), get("Down"), get("Left"), get("Right"),
        l = get("L"), r = get("R"),
    );
    // Se reemplaza solo [GCPad1].
    let mut rest = String::new();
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
            rest.push_str(line);
            rest.push('\n');
        }
    }
    format!("{block}{}{}", if rest.trim().is_empty() { "" } else { "\n" }, rest.trim_start())
}

/// Escribe la asignación del usuario en el emulador. `home`: carpeta de PCSX2; `exe_dir`: la de Dolphin.
pub fn apply_map(emu: &str, map: &[(String, String)], pcsx2_home: Option<&Path>, exe_dir: Option<&Path>, data_dir: &Path) -> Result<(), String> {
    match emu {
        "retroarch_psx" => {
            let f = retroarch_remap_file(data_dir);
            std::fs::create_dir_all(f.parent().unwrap()).map_err(|e| e.to_string())?;
            std::fs::write(&f, retroarch_rmp(map)).map_err(|e| format!("No se pudo guardar el remapeo de RetroArch: {e}"))
        }
        "pcsx2" => {
            let Some(home) = pcsx2_home else { return Ok(()) };
            let ini = home.join("inis").join("PCSX2.ini");
            let text = std::fs::read_to_string(&ini).unwrap_or_default();
            std::fs::create_dir_all(ini.parent().unwrap()).map_err(|e| e.to_string())?;
            std::fs::write(&ini, pcsx2_ini_mapped(&text, map)).map_err(|e| format!("No se pudo configurar el control en PCSX2: {e}"))
        }
        "dolphin" => {
            let Some(dir) = dolphin_config_dir(exe_dir) else { return Ok(()) };
            let ini = dir.join("GCPadNew.ini");
            let text = std::fs::read_to_string(&ini).unwrap_or_default();
            std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
            std::fs::write(&ini, dolphin_ini_mapped(&text, map)).map_err(|e| format!("No se pudo configurar el control en Dolphin: {e}"))
        }
        _ => Ok(()),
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
    fn user_mapping() {
        let mut user = std::collections::BTreeMap::new();
        user.insert("Cross".to_string(), "B".to_string());
        user.insert("Circle".to_string(), "A".to_string());
        let map = full_map("pcsx2", Some(&user));
        let t = "[Pad1]\nType = DualShock2\nCross = Keyboard/X\nCross = SDL-0/FaceSouth\nLUp = SDL-0/-LeftY\n";
        let n = pcsx2_ini_mapped(t, &map);
        assert!(n.contains("Cross = Keyboard/X"));
        assert!(n.contains("Cross = SDL-0/FaceEast"));
        assert!(n.contains("Circle = SDL-0/FaceSouth"));
        assert!(!n.contains("Cross = SDL-0/FaceSouth"));
        assert_eq!(n.matches("LUp = SDL-0/-LeftY").count(), 1, "los sticks no se duplican");
        assert!(n.contains("SmallMotor = SDL-0/SmallMotor"));
        // Volver a aplicar da lo mismo.
        assert_eq!(pcsx2_ini_mapped(&n, &map), n);

        let mut user = std::collections::BTreeMap::new();
        user.insert("Z".to_string(), "LB".to_string());
        let d = dolphin_ini_mapped("[GCPad2]\nDevice = XInput/1/Gamepad\n", &full_map("dolphin", Some(&user)));
        assert!(d.starts_with("[GCPad1]\nDevice = XInput/0/Gamepad"));
        assert!(d.contains("Buttons/Z = `Shoulder L`"));
        assert!(d.contains("Triggers/L-Analog = `Trigger L`"));
        assert!(d.contains("[GCPad2]"));
    }

    #[test]
    fn retroarch_remap() {
        // De fábrica: cada botón a sí mismo.
        let def = retroarch_rmp(&full_map("retroarch_psx", None));
        assert!(def.contains("input_player1_btn_b = \"0\""));
        assert!(def.contains("input_player1_btn_a = \"8\""));
        assert_eq!(def.lines().count(), 16);
        // ✕ en el botón B (este) y ○ en el A (sur): se intercambian.
        let mut user = std::collections::BTreeMap::new();
        user.insert("Cross".to_string(), "B".to_string());
        user.insert("Circle".to_string(), "A".to_string());
        let r = retroarch_rmp(&full_map("retroarch_psx", Some(&user)));
        assert!(r.contains("input_player1_btn_a = \"0\""), "{r}");
        assert!(r.contains("input_player1_btn_b = \"8\""), "{r}");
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
