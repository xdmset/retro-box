//! Lo que necesitan los emuladores nuevos fuera de la línea de comandos:
//! - Descargar desde Ajustes los emuladores que no van en el instalador por su tamaño (núcleo de MAME,
//!   RPCS3, Azahar, Cemu…). Se guardan en `<datos>/emulators/<clave>/` (los núcleos en `<datos>/emulators/cores/`),
//!   que es una de las carpetas donde `emulators::resolve` ya busca.
//! - xemu (Xbox): su configuración propia en `<datos>/xemu/xemu.toml` con las BIOS y el disco duro.
//! - RPCS3 (PS3): revisar que el firmware oficial esté instalado e instalarlo desde un archivo PS3UPDAT.PUP.

use crate::bios::{self, set_ini_value};
use serde::Serialize;
use std::io::Write;
use std::path::{Path, PathBuf};

// ---------- descargas de emuladores ----------

/// De dónde se baja cada emulador. `asset` decide qué archivo de la versión de GitHub sirve.
enum Source {
    /// Núcleo de libretro del buildbot nocturno (archivo .zip con el .dll/.so dentro).
    Core(&'static str),
    /// Última versión de un repositorio de GitHub.
    Github { repo: &'static str, asset: fn(&str) -> bool },
}

struct Download {
    key: &'static str,
    windows: Option<Source>,
    linux: Option<Source>,
    /// En Linux el archivo es un AppImage: se guarda con este nombre (el que busca `emulators.rs`).
    linux_name: &'static str,
}

const DOWNLOADS: &[Download] = &[
    Download { key: "retroarch_mame", windows: Some(Source::Core("mame_libretro")), linux: Some(Source::Core("mame_libretro")), linux_name: "" },
    Download { key: "retroarch_dc", windows: Some(Source::Core("flycast_libretro")), linux: Some(Source::Core("flycast_libretro")), linux_name: "" },
    Download { key: "retroarch_saturn", windows: Some(Source::Core("mednafen_saturn_libretro")), linux: Some(Source::Core("mednafen_saturn_libretro")), linux_name: "" },
    Download { key: "retroarch_psx", windows: Some(Source::Core("mednafen_psx_hw_libretro")), linux: Some(Source::Core("mednafen_psx_hw_libretro")), linux_name: "" },
    Download {
        key: "rpcs3",
        windows: Some(Source::Github { repo: "RPCS3/rpcs3-binaries-win", asset: |n| n.ends_with("_win64_msvc.7z") }),
        linux: Some(Source::Github { repo: "RPCS3/rpcs3-binaries-linux", asset: |n| n.ends_with("_linux64.AppImage") }),
        linux_name: "rpcs3",
    },
    Download {
        key: "azahar",
        windows: Some(Source::Github { repo: "azahar-emu/azahar", asset: |n| n.starts_with("azahar-windows-msvc-") && n.ends_with(".zip") }),
        linux: Some(Source::Github { repo: "azahar-emu/azahar", asset: |n| n == "azahar.AppImage" }),
        linux_name: "azahar",
    },
    Download {
        key: "cemu",
        windows: Some(Source::Github { repo: "cemu-project/Cemu", asset: |n| n.starts_with("cemu-") && n.ends_with("-windows-x64.zip") }),
        linux: Some(Source::Github { repo: "cemu-project/Cemu", asset: |n| n.starts_with("Cemu-") && n.ends_with("-x86_64.AppImage") }),
        linux_name: "Cemu",
    },
    Download {
        key: "xemu",
        windows: Some(Source::Github { repo: "xemu-project/xemu", asset: |n| n.starts_with("xemu-") && n.ends_with("-windows-x86_64.zip") && !n.contains("dbg") }),
        linux: Some(Source::Github { repo: "xemu-project/xemu", asset: |n| n.starts_with("xemu-") && n.ends_with("-x86_64.AppImage") && !n.contains("dbg") }),
        linux_name: "xemu",
    },
    Download {
        key: "xenia",
        windows: Some(Source::Github { repo: "xenia-canary/xenia-canary", asset: |n| n == "xenia_canary_windows.7z" }),
        linux: Some(Source::Github { repo: "xenia-canary/xenia-canary", asset: |n| n == "xenia_canary_linux.AppImage" }),
        linux_name: "xenia_canary",
    },
];

fn source(key: &str) -> Option<(&'static Download, &'static Source)> {
    let d = DOWNLOADS.iter().find(|d| d.key == key)?;
    let s = if cfg!(windows) { d.windows.as_ref() } else { d.linux.as_ref() }?;
    Some((d, s))
}

/// ¿Retro Box puede descargar este emulador en este sistema?
pub fn downloadable(key: &str) -> bool {
    source(key).is_some()
}

/// Dirección del archivo a bajar y su nombre.
async fn resolve_url(client: &reqwest::Client, src: &Source) -> Result<(String, String), String> {
    match src {
        Source::Core(core) => {
            let (os, ext) = if cfg!(windows) { ("windows", "dll") } else { ("linux", "so") };
            Ok((format!("https://buildbot.libretro.com/nightly/{os}/x86_64/latest/{core}.{ext}.zip"), format!("{core}.{ext}.zip")))
        }
        Source::Github { repo, asset } => {
            let url = format!("https://api.github.com/repos/{repo}/releases/latest");
            let rel: serde_json::Value = client
                .get(&url)
                .header("Accept", "application/vnd.github+json")
                .send()
                .await
                .map_err(|_| "Sin conexión con GitHub. Revisa tu internet.".to_string())?
                .json()
                .await
                .map_err(|e| e.to_string())?;
            let a = rel["assets"]
                .as_array()
                .and_then(|l| l.iter().find(|a| a["name"].as_str().map(asset).unwrap_or(false)))
                .ok_or_else(|| format!("La última versión de {repo} no trae un archivo para este sistema."))?;
            Ok((a["browser_download_url"].as_str().unwrap_or_default().to_string(), a["name"].as_str().unwrap_or_default().to_string()))
        }
    }
}

fn extract_to(archive: &Path, dest: &Path) -> Result<(), String> {
    let name = archive.to_string_lossy().to_ascii_lowercase();
    if name.ends_with(".zip") {
        crate::extract::extract_zip(archive, dest)
    } else if name.ends_with(".7z") {
        sevenz_rust2::decompress_file(archive, dest).map_err(|e| e.to_string())
    } else {
        Err("Formato no soportado".into())
    }
}

/// Descarga e instala un emulador en `<emu_root>/<clave>/` (o el núcleo en `<emu_root>/cores/`).
pub async fn download(key: &str, emu_root: &Path, progress: impl Fn(u64, u64)) -> Result<(), String> {
    let (d, src) = source(key).ok_or("Retro Box no puede descargar este emulador; instálalo a mano.")?;
    let client = crate::covers::client()?;
    let (url, file) = resolve_url(&client, src).await?;
    let tmp_dir = emu_root.join(".descargas");
    std::fs::create_dir_all(&tmp_dir).map_err(|e| e.to_string())?;
    let tmp = tmp_dir.join(&file);
    let mut resp = client.get(&url).send().await.map_err(|e| format!("No se pudo descargar el emulador: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("No se pudo descargar el emulador: {}", resp.status()));
    }
    let total = resp.content_length().unwrap_or(0);
    {
        let mut f = std::fs::File::create(&tmp).map_err(|e| e.to_string())?;
        let mut done = 0u64;
        while let Some(chunk) = resp.chunk().await.map_err(|e| format!("No se pudo descargar el emulador: {e}"))? {
            f.write_all(&chunk).map_err(|e| e.to_string())?;
            done += chunk.len() as u64;
            progress(done, total);
        }
    }
    let r = (|| -> Result<(), String> {
        if let Source::Core(_) = src {
            let cores = emu_root.join("cores");
            std::fs::create_dir_all(&cores).map_err(|e| e.to_string())?;
            return extract_to(&tmp, &cores);
        }
        let dest = emu_root.join(d.key);
        let _ = std::fs::remove_dir_all(&dest);
        std::fs::create_dir_all(&dest).map_err(|e| e.to_string())?;
        if file.ends_with(".AppImage") {
            let exe = dest.join(d.linux_name);
            std::fs::copy(&tmp, &exe).map_err(|e| e.to_string())?;
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                std::fs::set_permissions(&exe, std::fs::Permissions::from_mode(0o755)).map_err(|e| e.to_string())?;
            }
            // Xenia en Linux guarda su configuración junto al programa solo si existe portable.txt.
            if d.key == "xenia" {
                let _ = std::fs::write(dest.join("portable.txt"), "");
            }
            Ok(())
        } else {
            extract_to(&tmp, &dest)
        }
    })();
    let _ = std::fs::remove_dir_all(&tmp_dir);
    r
}

// ---------- xemu (Xbox) ----------

const XBOX_HDD_URL: &str = "https://github.com/xemu-project/xemu-dashboard/releases/latest/download/xbox_hdd.qcow2";

fn xbox_dir(data_dir: &Path) -> PathBuf {
    bios::dir(data_dir, "xbox")
}

pub fn xbox_hdd(data_dir: &Path) -> PathBuf {
    xbox_dir(data_dir).join("xbox_hdd.qcow2")
}

/// Baja el disco duro vacío y legal que publica el propio proyecto xemu (1.6 MB, una sola vez).
pub async fn ensure_xbox_hdd(data_dir: &Path) -> Result<(), String> {
    let hdd = xbox_hdd(data_dir);
    if hdd.is_file() {
        return Ok(());
    }
    let client = crate::covers::client()?;
    let r = client.get(XBOX_HDD_URL).send().await.map_err(|_| "No se pudo descargar el disco duro de Xbox. Revisa tu conexión.".to_string())?;
    if !r.status().is_success() {
        return Err("No se pudo descargar el disco duro de Xbox. Revisa tu conexión.".into());
    }
    let bytes = r.bytes().await.map_err(|_| "No se pudo descargar el disco duro de Xbox. Revisa tu conexión.".to_string())?;
    std::fs::create_dir_all(xbox_dir(data_dir)).map_err(|e| e.to_string())?;
    std::fs::write(&hdd, &bytes).map_err(|e| e.to_string())
}

/// TOML: cadena literal (comillas simples) para que las rutas de Windows no necesiten escapes.
fn toml_path(p: &Path) -> String {
    format!("'{}'", p.display())
}

/// Escribe la configuración de xemu de Retro Box (conserva lo que el usuario cambie dentro de xemu)
/// y devuelve su ruta para `-config_path`.
pub fn xemu_config(data_dir: &Path) -> Result<PathBuf, String> {
    if !bios::has_extra(data_dir, "xbox_mcpx") || !bios::has_extra(data_dir, "xbox_flash") {
        return Err("Falta la BIOS de Xbox. Agrégala en Ajustes → BIOS (ahí mismo hay una guía).".into());
    }
    let dir = xbox_dir(data_dir);
    let cfg_dir = data_dir.join("xemu");
    std::fs::create_dir_all(&cfg_dir).map_err(|e| e.to_string())?;
    let cfg = cfg_dir.join("xemu.toml");
    let mut text = std::fs::read_to_string(&cfg).unwrap_or_default();
    // Sin esto xemu muestra su bienvenida y no arranca el juego la primera vez.
    text = set_ini_value(&text, "general", "show_welcome", "false");
    text = set_ini_value(&text, "sys.files", "bootrom_path", &toml_path(&dir.join("mcpx_1.0.bin")));
    text = set_ini_value(&text, "sys.files", "flashrom_path", &toml_path(&dir.join("flash.bin")));
    text = set_ini_value(&text, "sys.files", "hdd_path", &toml_path(&xbox_hdd(data_dir)));
    text = set_ini_value(&text, "sys.files", "eeprom_path", &toml_path(&dir.join("eeprom.bin")));
    std::fs::write(&cfg, text).map_err(|e| format!("No se pudo guardar: {e}"))?;
    Ok(cfg)
}

// ---------- RPCS3 (PS3) ----------

/// Carpetas donde RPCS3 guarda su "dev_flash" (el firmware instalado), según cómo esté instalado.
fn rpcs3_homes(exe_dir: Option<&Path>, flatpak: bool) -> Vec<PathBuf> {
    let mut v = vec![];
    if let Some(d) = exe_dir {
        v.push(d.to_path_buf()); // Windows: todo vive junto al programa.
    }
    if let Ok(home) = std::env::var("HOME") {
        let home = PathBuf::from(home);
        if flatpak {
            v.push(home.join(".var/app/net.rpcs3.RPCS3/config/rpcs3"));
        }
        let cfg = std::env::var("XDG_CONFIG_HOME").map(PathBuf::from).unwrap_or_else(|_| home.join(".config"));
        v.push(cfg.join("rpcs3"));
    }
    if let Ok(appdata) = std::env::var("APPDATA") {
        v.push(Path::new(&appdata).join("rpcs3"));
    }
    v
}

pub fn rpcs3_has_firmware(exe_dir: Option<&Path>, flatpak: bool) -> bool {
    rpcs3_homes(exe_dir, flatpak).iter().any(|h| h.join("dev_flash/vsh/module/vsh.self").is_file())
}

#[derive(Serialize)]
pub struct Ps3Status {
    pub found: bool,
    pub firmware: bool,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn xemu_config_keeps_user_settings() {
        let tmp = std::env::temp_dir().join(format!("retrobox-xemu-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&tmp);
        std::fs::create_dir_all(tmp.join("bios/xbox")).unwrap();
        assert!(xemu_config(&tmp).is_err(), "sin BIOS no arranca");
        std::fs::write(tmp.join("bios/xbox/mcpx_1.0.bin"), [0u8; 512]).unwrap();
        std::fs::write(tmp.join("bios/xbox/flash.bin"), [0u8; 16]).unwrap();
        std::fs::create_dir_all(tmp.join("xemu")).unwrap();
        std::fs::write(tmp.join("xemu/xemu.toml"), "[display.window]\nfullscreen_on_startup = true\n").unwrap();
        let cfg = xemu_config(&tmp).unwrap();
        let t = std::fs::read_to_string(cfg).unwrap();
        assert!(t.contains("fullscreen_on_startup = true"));
        assert!(t.contains("[general]\nshow_welcome = false"));
        assert!(t.contains("bootrom_path = '"));
        let _ = std::fs::remove_dir_all(&tmp);
    }

    /// Los .7z de Windows (RPCS3, Xenia) se abren con la misma librería que usa la app:
    /// `RETROBOX_7Z_DIR=~/.cache/retrobox-dev/win7z cargo test windows_7z -- --ignored`
    #[test]
    #[ignore]
    fn windows_7z() {
        let dir = PathBuf::from(std::env::var("RETROBOX_7Z_DIR").expect("RETROBOX_7Z_DIR"));
        for e in std::fs::read_dir(&dir).unwrap().filter_map(Result::ok).filter(|e| e.path().extension().map(|x| x == "7z").unwrap_or(false)) {
            let out = std::env::temp_dir().join(format!("retrobox-7z-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&out);
            extract_to(&e.path(), &out).unwrap();
            let exes: Vec<String> = walkdir::WalkDir::new(&out).max_depth(3).into_iter().filter_map(Result::ok).filter(|f| f.path().extension().map(|x| x == "exe").unwrap_or(false)).map(|f| f.file_name().to_string_lossy().to_string()).collect();
            println!("{} → {:?}", e.file_name().to_string_lossy(), exes);
            assert!(!exes.is_empty());
            let _ = std::fs::remove_dir_all(&out);
        }
    }

    /// Descarga real: `cargo test real_download -- --ignored` (baja el núcleo de Flycast, ~6 MB).
    #[test]
    #[ignore]
    fn real_download() {
        let root = std::env::temp_dir().join(format!("retrobox-dl-{}", std::process::id()));
        let last = std::sync::atomic::AtomicU64::new(0);
        tauri::async_runtime::block_on(download("retroarch_dc", &root, |d, _| last.store(d, std::sync::atomic::Ordering::Relaxed))).unwrap();
        let ext = if cfg!(windows) { "dll" } else { "so" };
        assert!(root.join("cores").join(format!("flycast_libretro.{ext}")).is_file());
        assert!(last.load(std::sync::atomic::Ordering::Relaxed) > 1_000_000);
        assert!(!root.join(".descargas").exists());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn every_download_has_a_source() {
        for key in ["retroarch_mame", "rpcs3", "azahar", "cemu", "xemu", "xenia"] {
            assert!(downloadable(key), "{key}");
        }
        assert!(!downloadable("dolphin"));
    }
}
