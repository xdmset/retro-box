//! Emuladores de código abierto, cómo encontrarlos en Windows y Linux, y cómo armar su línea de comandos.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::collections::HashSet;
use std::process::Command;
use std::sync::Mutex;
use std::time::{Duration, Instant};

pub struct EmuDef {
    pub key: &'static str,
    pub name: &'static str,
    pub license: &'static str,
    pub consoles: &'static str,
    /// Ejecutables posibles en Windows.
    pub win_bins: &'static [&'static str],
    /// Ejecutables posibles en Linux.
    pub linux_bins: &'static [&'static str],
    /// ID de Flatpak en Linux, si existe.
    pub flatpak: Option<&'static str>,
    /// Plantilla de argumentos. Fichas: {rom}, {fs}, {core}, {ares_system}.
    pub args: &'static str,
    /// Lo que se pone en {fs} cuando se pide pantalla completa.
    pub fullscreen: &'static str,
    /// Núcleo de libretro (solo las variantes de RetroArch).
    pub core: &'static str,
    /// Nombre del núcleo para mensajes ("Sony - PlayStation (Beetle PSX HW)").
    pub core_label: &'static str,
}

/// Todas las variantes de RetroArch comparten el mismo programa, que vive en emulators/retroarch_psx/.
pub const RETROARCH_DIR: &str = "retroarch_psx";

impl EmuDef {
    pub fn is_retroarch(&self) -> bool {
        !self.core.is_empty()
    }
    /// Carpeta dentro de "emulators/" donde se busca.
    pub fn dir(&self) -> &'static str {
        if self.is_retroarch() { RETROARCH_DIR } else { self.key }
    }
}

pub const EMULATORS: &[EmuDef] = &[
    EmuDef { key: "mesen", name: "Mesen 2", license: "GPL-3.0", consoles: "NES · SNES · Game Boy", win_bins: &["Mesen.exe"], linux_bins: &["Mesen", "mesen"], flatpak: None, args: "{rom} {fs}", fullscreen: "--fullscreen", core: "", core_label: "" },
    EmuDef { key: "mgba", name: "mGBA", license: "MPL-2.0", consoles: "Game Boy Advance", win_bins: &["mGBA.exe"], linux_bins: &["mgba-qt", "mgba"], flatpak: Some("io.mgba.mGBA"), args: "{fs} {rom}", fullscreen: "-f", core: "", core_label: "" },
    EmuDef { key: "ares", name: "ares", license: "ISC", consoles: "Mega Drive · N64", win_bins: &["ares.exe"], linux_bins: &["ares"], flatpak: Some("dev.ares.ares"), args: "{fs} --system {ares_system} {rom}", fullscreen: "--fullscreen", core: "", core_label: "" },
    EmuDef { key: "retroarch_psx", name: "RetroArch + Beetle PSX", license: "GPL", consoles: "PlayStation", win_bins: &["retroarch.exe"], linux_bins: &["retroarch"], flatpak: Some("org.libretro.RetroArch"), args: "{fs} -L {core} {rom}", fullscreen: "-f", core: "mednafen_psx_hw_libretro", core_label: "Sony - PlayStation (Beetle PSX HW)" },
    EmuDef { key: "pcsx2", name: "PCSX2", license: "GPL-3.0", consoles: "PlayStation 2", win_bins: &["pcsx2-qt.exe", "pcsx2.exe"], linux_bins: &["pcsx2-qt", "pcsx2"], flatpak: Some("net.pcsx2.PCSX2"), args: "{fs} -batch -- {rom}", fullscreen: "-fullscreen", core: "", core_label: "" },
    EmuDef { key: "dolphin", name: "Dolphin", license: "GPL-2.0+", consoles: "GameCube · Wii", win_bins: &["Dolphin.exe"], linux_bins: &["dolphin-emu"], flatpak: Some("org.DolphinEmu.dolphin-emu"), args: "-b {fs} -e {rom}", fullscreen: "-C Dolphin.Display.Fullscreen=True", core: "", core_label: "" },
    EmuDef { key: "ppsspp", name: "PPSSPP", license: "GPL-2.0+", consoles: "PSP", win_bins: &["PPSSPPWindows64.exe", "PPSSPPWindows.exe"], linux_bins: &["PPSSPPSDL", "ppsspp", "PPSSPPQt"], flatpak: Some("org.ppsspp.PPSSPP"), args: "{fs} {rom}", fullscreen: "--fullscreen", core: "", core_label: "" },
    EmuDef { key: "retroarch_saturn", name: "RetroArch + Beetle Saturn", license: "GPL-2.0", consoles: "Saturn", win_bins: &["retroarch.exe"], linux_bins: &["retroarch"], flatpak: Some("org.libretro.RetroArch"), args: "{fs} -L {core} {rom}", fullscreen: "-f", core: "mednafen_saturn_libretro", core_label: "Sega - Saturn (Beetle Saturn)" },
    EmuDef { key: "retroarch_dc", name: "RetroArch + Flycast", license: "GPL-2.0", consoles: "Dreamcast · Naomi", win_bins: &["retroarch.exe"], linux_bins: &["retroarch"], flatpak: Some("org.libretro.RetroArch"), args: "{fs} -L {core} {rom}", fullscreen: "-f", core: "flycast_libretro", core_label: "Sega - Dreamcast/NAOMI (Flycast)" },
    EmuDef { key: "retroarch_mame", name: "RetroArch + MAME", license: "GPL-2.0+", consoles: "Neo Geo · CPS-1 · CPS-2 · CPS-3", win_bins: &["retroarch.exe"], linux_bins: &["retroarch"], flatpak: Some("org.libretro.RetroArch"), args: "{fs} -L {core} {rom}", fullscreen: "-f", core: "mame_libretro", core_label: "Arcade (MAME - Current)" },
    EmuDef { key: "xemu", name: "xemu", license: "GPL-2.0", consoles: "Xbox", win_bins: &["xemu.exe"], linux_bins: &["xemu", "xemu.AppImage"], flatpak: Some("app.xemu.xemu"), args: "{fs} -dvd_path {rom}", fullscreen: "-full-screen", core: "", core_label: "" },
    EmuDef { key: "xenia", name: "Xenia Canary", license: "BSD-3-Clause", consoles: "Xbox 360", win_bins: &["xenia_canary.exe"], linux_bins: &["xenia_canary", "xenia_canary.AppImage"], flatpak: None, args: "{rom} {fs}", fullscreen: "--fullscreen", core: "", core_label: "" },
    EmuDef { key: "rpcs3", name: "RPCS3", license: "GPL-2.0", consoles: "PlayStation 3", win_bins: &["rpcs3.exe"], linux_bins: &["rpcs3", "rpcs3.AppImage"], flatpak: Some("net.rpcs3.RPCS3"), args: "--no-gui {fs} {rom}", fullscreen: "--fullscreen", core: "", core_label: "" },
    EmuDef { key: "azahar", name: "Azahar", license: "GPL-2.0+", consoles: "Nintendo 3DS", win_bins: &["azahar.exe"], linux_bins: &["azahar", "azahar.AppImage"], flatpak: Some("org.azahar_emu.Azahar"), args: "{fs} {rom}", fullscreen: "-f", core: "", core_label: "" },
    EmuDef { key: "cemu", name: "Cemu", license: "MPL-2.0", consoles: "Wii U", win_bins: &["Cemu.exe"], linux_bins: &["Cemu", "cemu", "Cemu.AppImage"], flatpak: Some("info.cemu.Cemu"), args: "{fs} -g {rom}", fullscreen: "-f", core: "", core_label: "" },
    EmuDef { key: "melonds", name: "melonDS", license: "GPL-3.0", consoles: "Nintendo DS", win_bins: &["melonDS.exe"], linux_bins: &["melonDS", "melonds"], flatpak: Some("net.kuribo64.melonDS"), args: "{fs} {rom}", fullscreen: "-f", core: "", core_label: "" },
];

pub fn by_key(key: &str) -> Option<&'static EmuDef> {
    EMULATORS.iter().find(|e| e.key == key)
}

/// Configuración de un emulador que el usuario puede cambiar en Ajustes.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EmuConfig {
    pub enabled: bool,
    /// Ruta al ejecutable. Vacío = buscar automáticamente. "flatpak:<id>" = usar Flatpak.
    #[serde(default)]
    pub path: String,
    /// Plantilla de argumentos. Vacío = la de fábrica.
    #[serde(default)]
    pub args: String,
}

impl Default for EmuConfig {
    fn default() -> Self {
        Self { enabled: true, path: String::new(), args: String::new() }
    }
}

/// Programa listo para ejecutarse.
#[derive(Debug, Clone)]
pub struct Resolved {
    pub program: PathBuf,
    /// Argumentos que van antes de los del emulador (para "flatpak run <id>").
    pub prefix: Vec<String>,
    /// Carpeta de trabajo: la del ejecutable (importante para emuladores portables en Windows).
    pub cwd: Option<PathBuf>,
    pub label: String,
}

fn bins(def: &EmuDef) -> &'static [&'static str] {
    if cfg!(windows) { def.win_bins } else { def.linux_bins }
}

/// Busca un ejecutable dentro de una carpeta, hasta 3 niveles de profundidad.
fn find_in_dir(dir: &Path, names: &[&str]) -> Option<PathBuf> {
    if !dir.is_dir() {
        return None;
    }
    walkdir::WalkDir::new(dir)
        .max_depth(3)
        .into_iter()
        .filter_map(Result::ok)
        .find(|e| {
            e.file_type().is_file()
                && e.file_name().to_str().map(|n| names.iter().any(|b| b.eq_ignore_ascii_case(n))).unwrap_or(false)
        })
        .map(|e| e.into_path())
}

/// Programas de Flatpak instalados (y cuándo se preguntó).
static FLATPAK: Mutex<Option<(Instant, HashSet<String>)>> = Mutex::new(None);

/// ¿Está instalado con Flatpak? La lista se pide una vez para todos los emuladores y se recuerda unos
/// segundos: preguntar uno por uno abría 16 procesos cada vez que se guardaba un ajuste.
fn flatpak_installed(id: &str) -> bool {
    if cfg!(windows) {
        return false;
    }
    let mut cache = FLATPAK.lock().unwrap();
    if let Some((t, apps)) = cache.as_ref() {
        if t.elapsed() < Duration::from_secs(10) {
            return apps.contains(id);
        }
    }
    let apps: HashSet<String> = Command::new("flatpak")
        .args(["list", "--app", "--columns=application"])
        .output()
        .map(|o| String::from_utf8_lossy(&o.stdout).lines().map(|l| l.trim().to_string()).filter(|l| !l.is_empty()).collect())
        .unwrap_or_default();
    let found = apps.contains(id);
    *cache = Some((Instant::now(), apps));
    found
}

/// Olvida la lista de Flatpak (después de instalar algo).
pub fn forget_flatpak() {
    *FLATPAK.lock().unwrap() = None;
}

fn from_program(p: PathBuf, label: String) -> Resolved {
    let cwd = p.parent().map(Path::to_path_buf);
    Resolved { program: p, prefix: vec![], cwd, label }
}

/// Encuentra el emulador: ruta elegida por el usuario, carpeta "emulators", PATH, rutas típicas o Flatpak.
pub fn resolve(def: &EmuDef, cfg: &EmuConfig, search_dirs: &[PathBuf]) -> Option<Resolved> {
    let custom = cfg.path.trim();
    if let Some(id) = custom.strip_prefix("flatpak:") {
        return Some(Resolved { program: "flatpak".into(), prefix: vec!["run".into(), id.to_string()], cwd: None, label: format!("Flatpak {id}") });
    }
    if !custom.is_empty() {
        let p = PathBuf::from(custom);
        if p.is_file() {
            return Some(from_program(p, custom.to_string()));
        }
        if p.is_dir() {
            if let Some(found) = find_in_dir(&p, bins(def)) {
                let l = found.display().to_string();
                return Some(from_program(found, l));
            }
        }
        return None;
    }
    // 1) Carpeta de emuladores portables: <base>/emulators/<clave>/...
    for base in search_dirs {
        if let Some(found) = find_in_dir(&base.join(def.dir()), bins(def)) {
            let l = found.display().to_string();
            return Some(from_program(found, l));
        }
    }
    // 2) PATH del sistema.
    for b in bins(def) {
        if let Ok(p) = which::which(b) {
            let l = p.display().to_string();
            return Some(from_program(p, l));
        }
    }
    // 3) Rutas típicas de instalación en Windows.
    if cfg!(windows) {
        for var in ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"] {
            if let Ok(base) = std::env::var(var) {
                for folder in [def.name, def.key] {
                    if let Some(found) = find_in_dir(&Path::new(&base).join(folder), bins(def)) {
                        let l = found.display().to_string();
                        return Some(from_program(found, l));
                    }
                }
            }
        }
    }
    // 4) Flatpak en Linux.
    if let Some(id) = def.flatpak {
        if flatpak_installed(id) {
            return Some(Resolved { program: "flatpak".into(), prefix: vec!["run".into(), id.to_string()], cwd: None, label: format!("Flatpak {id}") });
        }
    }
    None
}

/// Busca el núcleo de libretro junto al ejecutable de RetroArch o en las rutas habituales.
/// `emu_dirs`: carpetas "emulators" de Retro Box; los núcleos descargados desde Ajustes van en `<emulators>/cores/`.
fn core_path(core: &str, res: &Resolved, emu_dirs: &[PathBuf]) -> String {
    let file = if cfg!(windows) { format!("{core}.dll") } else { format!("{core}.so") };
    let mut dirs: Vec<PathBuf> = vec![];
    if let Some(cwd) = &res.cwd {
        dirs.push(cwd.join("cores"));
    }
    dirs.extend(emu_dirs.iter().map(|d| d.join("cores")));
    if !cfg!(windows) {
        if let Ok(home) = std::env::var("HOME") {
            dirs.push(PathBuf::from(&home).join(".config/retroarch/cores"));
            dirs.push(PathBuf::from(&home).join(".var/app/org.libretro.RetroArch/config/retroarch/cores"));
        }
        dirs.push("/usr/lib/x86_64-linux-gnu/libretro".into());
        dirs.push("/usr/lib/libretro".into());
    }
    for d in dirs {
        let p = d.join(&file);
        if p.is_file() {
            return p.display().to_string();
        }
    }
    // RetroArch también acepta el nombre corto del núcleo si está en su carpeta de núcleos.
    core.to_string()
}

/// Comprueba que el núcleo esté descargado y da un mensaje claro si falta.
pub fn check_core(def: &EmuDef, res: &Resolved, emu_dirs: &[PathBuf]) -> Result<(), String> {
    if res.prefix.first().map(|s| s == "run").unwrap_or(false) {
        return Ok(()); // Flatpak: los núcleos viven dentro del sandbox; no se pueden revisar desde aquí.
    }
    if !def.is_retroarch() {
        return Ok(());
    }
    let core = core_path(def.core, res, emu_dirs);
    if Path::new(&core).is_file() {
        Ok(())
    } else {
        Err(format!("Falta el núcleo de RetroArch \"{}\". Descárgalo en Ajustes → Emuladores.", def.core_label))
    }
}

/// Divide una plantilla en argumentos respetando comillas dobles.
pub fn split_args(s: &str) -> Vec<String> {
    let mut out = vec![];
    let mut cur = String::new();
    let mut quoted = false;
    let mut has = false;
    for c in s.chars() {
        match c {
            '"' => { quoted = !quoted; has = true; }
            c if c.is_whitespace() && !quoted => {
                if has { out.push(std::mem::take(&mut cur)); has = false; }
            }
            c => { cur.push(c); has = true; }
        }
    }
    if has { out.push(cur); }
    out
}

/// Arma los argumentos finales. Cada ficha se sustituye dentro de un solo argumento,
/// así las rutas con espacios no se rompen.
#[allow(clippy::too_many_arguments)]
pub fn build_args(def: &EmuDef, cfg: &EmuConfig, res: &Resolved, rom: &Path, ares_system: &str, fullscreen: bool, extra: &str, emu_dirs: &[PathBuf]) -> Vec<String> {
    let template = if cfg.args.trim().is_empty() { def.args } else { cfg.args.as_str() };
    let mut args = res.prefix.clone();
    let core = if def.is_retroarch() { core_path(def.core, res, emu_dirs) } else { String::new() };
    for a in split_args(template) {
        if a == "{fs}" {
            if fullscreen {
                args.extend(split_args(def.fullscreen));
            }
            continue;
        }
        let v = a
            .replace("{rom}", &rom.display().to_string())
            .replace("{core}", &core)
            .replace("{ares_system}", ares_system)
            .replace("{fs}", "");
        if !v.is_empty() {
            args.push(v);
        }
    }
    args.extend(split_args(extra));
    args
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn args_keep_spaces() {
        let def = by_key("pcsx2").unwrap();
        let res = Resolved { program: "pcsx2-qt".into(), prefix: vec![], cwd: None, label: String::new() };
        let a = build_args(def, &EmuConfig::default(), &res, Path::new("/mis juegos/Juego (USA).iso"), "", true, "", &[]);
        assert_eq!(a, vec!["-fullscreen", "-batch", "--", "/mis juegos/Juego (USA).iso"]);
        let a = build_args(def, &EmuConfig::default(), &res, Path::new("/x.iso"), "", false, "-nogui", &[]);
        assert_eq!(a, vec!["-batch", "--", "/x.iso", "-nogui"]);
    }

    #[test]
    fn ares_system_is_one_arg() {
        let def = by_key("ares").unwrap();
        let res = Resolved { program: "ares".into(), prefix: vec!["run".into(), "dev.ares.ares".into()], cwd: None, label: String::new() };
        let a = build_args(def, &EmuConfig::default(), &res, Path::new("/r/g.z64"), "Nintendo 64", true, "", &[]);
        assert_eq!(a, vec!["run", "dev.ares.ares", "--fullscreen", "--system", "Nintendo 64", "/r/g.z64"]);
    }

    #[test]
    fn split_quotes() {
        assert_eq!(split_args(r#"-a "b c" d"#), vec!["-a", "b c", "d"]);
    }
}
