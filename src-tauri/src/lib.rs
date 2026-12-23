//! Retro Box: comandos que usa la interfaz.

mod bios;
mod controls;
mod covers;
mod extract;
mod emulators;
mod gamepad;
mod library;
mod netplay;
mod metadata;
mod standalone;
mod store;
mod systems;
mod thumbs;
mod translator;

use emulators::{EmuConfig, EMULATORS};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Instant;
use store::{Data, Game, GameOpts, Settings};
use tauri::{AppHandle, Emitter, Manager, State};

pub struct AppState {
    data: Mutex<Data>,
    dir: PathBuf,
    /// Hay un juego abierto: se ignoran los controles en la interfaz.
    playing: Arc<AtomicBool>,
    /// Carpetas donde se buscan emuladores portables.
    emu_dirs: Vec<PathBuf>,
    /// Controles conectados (los actualiza el hilo de gamepad.rs).
    pads: gamepad::Pads,
}

impl AppState {
    fn save(&self, d: &Data) -> Result<(), String> {
        d.save(&self.dir)
    }
}

#[derive(Serialize)]
struct EmuInfo {
    key: String,
    name: String,
    license: String,
    consoles: String,
    default_args: String,
    config: EmuConfig,
    /// Dónde se encontró el ejecutable (si se encontró).
    found: Option<String>,
    /// ID de Flatpak (solo Linux), para ofrecer instalarlo si falta.
    flatpak: Option<String>,
    /// Retro Box puede descargarlo desde Ajustes.
    downloadable: bool,
    /// Variante de RetroArch: comparte el programa y solo cambia el núcleo.
    core: String,
    /// El núcleo está descargado (o no se puede saber, en Flatpak).
    core_ok: bool,
}

#[derive(Serialize)]
struct Snapshot {
    data: Data,
    systems: &'static [systems::SystemDef],
    emulators: Vec<EmuInfo>,
    data_dir: String,
    platform: &'static str,
    console_images: std::collections::HashMap<String, String>,
    bios: bios::Status,
    /// Base de metadatos: "no", "vieja" (sin discos, cartuchos ni logotipos) o "lista".
    meta_base: &'static str,
}

fn emu_infos(settings: &Settings, dirs: &[PathBuf]) -> Vec<EmuInfo> {
    EMULATORS
        .iter()
        .map(|e| {
            let cfg = settings.emulators.get(e.key).cloned().unwrap_or_default();
            let res = emulators::resolve(e, &cfg, dirs);
            let core_ok = res.as_ref().map(|r| emulators::check_core(e, r, dirs).is_ok()).unwrap_or(false);
            let found = res.map(|r| r.label);
            EmuInfo {
                key: e.key.into(),
                name: e.name.into(),
                license: e.license.into(),
                consoles: e.consoles.into(),
                default_args: e.args.into(),
                config: cfg,
                found,
                flatpak: if cfg!(windows) { None } else { e.flatpak.map(str::to_string) },
                downloadable: standalone::downloadable(e.key),
                core: e.core.into(),
                core_ok,
            }
        })
        .collect()
}

/// Permite que la interfaz muestre imágenes de estas carpetas (portadas, capturas, foto de perfil).
fn allow_dirs(app: &AppHandle, s: &Settings, dir: &Path) {
    let scope = app.asset_protocol_scope();
    let _ = scope.allow_directory(dir, true);
    for d in s.rom_dirs.iter().chain(s.own_covers_dir.iter()).chain(s.screenshots_dir.iter()) {
        let _ = scope.allow_directory(d, true);
    }
}

/// `async`: corre fuera del hilo de la ventana, porque busca los emuladores en el disco.
#[tauri::command(async)]
fn get_state(state: State<AppState>) -> Snapshot {
    let data = state.data.lock().unwrap().clone();
    let emulators = emu_infos(&data.settings, &state.emu_dirs);
    Snapshot {
        data,
        systems: systems::SYSTEMS,
        emulators,
        data_dir: state.dir.display().to_string(),
        console_images: covers::console_images(&state.dir),
        bios: bios::status(&state.dir),
        meta_base: metadata::base_state(&state.dir),
        platform: if cfg!(windows) { "windows" } else if cfg!(target_os = "macos") { "macos" } else { "linux" },
    }
}

/// Pone los metadatos encontrados sin tocar los que el usuario escribió a mano (esos solo toman las imágenes).
fn merge_meta(d: &mut Data, found: std::collections::HashMap<String, metadata::GameMeta>) {
    let manual: Vec<(String, metadata::GameMeta)> = d
        .meta_manual
        .iter()
        .filter_map(|id| {
            let mut m = d.meta.get(id)?.clone();
            if let Some(f) = found.get(id) {
                m.take_images(f);
            }
            Some((id.clone(), m))
        })
        .collect();
    d.meta = found.into_iter().collect();
    d.meta.extend(manual);
}

#[derive(Clone, Serialize)]
struct ExtractProgress {
    done: usize,
    total: usize,
    name: String,
}

#[tauri::command]
async fn scan_library(app: AppHandle, state: State<'_, AppState>) -> Result<Vec<Game>, String> {
    let (roots, prev, own, use_own) = {
        let d = state.data.lock().unwrap();
        (d.settings.rom_dirs.clone(), d.library.clone(), d.settings.own_covers_dir.clone(), d.settings.covers.own)
    };
    // Primero se descomprimen los juegos que llegaron en .zip/.7z (si está activado).
    if state.data.lock().unwrap().settings.auto_extract {
        let (roots2, app2) = (roots.clone(), app.clone());
        tauri::async_runtime::spawn_blocking(move || {
            let list = extract::find_archives(&roots2);
            let total = list.len();
            for (k, a) in list.iter().enumerate() {
                let name = a.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
                let _ = app2.emit("extract-progress", ExtractProgress { done: k, total, name });
                if let Err(e) = extract::extract(a) {
                    eprintln!("No se pudo descomprimir {}: {e}", a.display());
                }
            }
            if total > 0 {
                let _ = app2.emit("extract-progress", ExtractProgress { done: total, total, name: String::new() });
            }
        })
        .await
        .map_err(|e| e.to_string())?;
    }
    let dir = state.dir.clone();
    let games = tauri::async_runtime::spawn_blocking(move || library::scan(&roots, &prev, &dir, own.as_deref(), use_own))
        .await
        .map_err(|e| e.to_string())?;
    // Si la base de metadatos ya está descargada, los juegos nuevos toman los suyos sin pedirlo.
    let meta = if !metadata::has_index(&state.dir) {
        None
    } else {
        let (dir, g) = (state.dir.clone(), games.clone());
        tauri::async_runtime::spawn_blocking(move || metadata::match_games(&dir, &g).ok()).await.ok().flatten()
    };
    let mut d = state.data.lock().unwrap();
    d.library = games.clone();
    if let Some(m) = meta {
        merge_meta(&mut d, m);
    }
    allow_dirs(&app, &d.settings, &state.dir);
    state.save(&d)?;
    Ok(games)
}

#[tauri::command(async)]
fn save_settings(app: AppHandle, state: State<AppState>, settings: Settings) -> Result<Vec<EmuInfo>, String> {
    {
        let mut d = state.data.lock().unwrap();
        d.settings = settings.clone();
        allow_dirs(&app, &d.settings, &state.dir);
        state.save(&d)?;
    }
    // Fuera del candado: buscar los emuladores no detiene a los demás comandos.
    Ok(emu_infos(&settings, &state.emu_dirs))
}

#[tauri::command]
fn toggle_favorite(state: State<AppState>, id: String) -> Result<bool, String> {
    let mut d = state.data.lock().unwrap();
    let fav = if d.favorites.remove(&id) { false } else { d.favorites.insert(id); true };
    state.save(&d)?;
    Ok(fav)
}

#[tauri::command]
fn set_profile(state: State<AppState>, name: String, color: u8) -> Result<(), String> {
    let mut d = state.data.lock().unwrap();
    d.profile.name = name.chars().take(24).collect();
    d.profile.color = color;
    state.save(&d)
}

/// Copia la imagen elegida a la carpeta de datos y la usa como foto de perfil.
#[tauri::command]
fn set_profile_photo(state: State<AppState>, src: Option<String>) -> Result<Option<String>, String> {
    let mut d = state.data.lock().unwrap();
    if let Some(old) = d.profile.photo.take() {
        let _ = std::fs::remove_file(old);
    }
    if let Some(src) = src {
        let ext = Path::new(&src).extension().and_then(|e| e.to_str()).unwrap_or("png").to_ascii_lowercase();
        // Nombre nuevo cada vez para que la interfaz no muestre la versión vieja en caché.
        let dst = state.dir.join(format!("perfil-{}.{ext}", store::now()));
        std::fs::copy(&src, &dst).map_err(|e| format!("No se pudo copiar la imagen: {e}"))?;
        d.profile.photo = Some(dst.display().to_string());
    }
    state.save(&d)?;
    Ok(d.profile.photo.clone())
}

/// Portada ("front") o contraportada ("back") elegida a mano. `src = None` la quita.
#[tauri::command]
fn set_game_image(state: State<AppState>, id: String, kind: String, src: Option<String>) -> Result<Game, String> {
    if kind != "front" && kind != "back" {
        return Err("Tipo de imagen no válido".into());
    }
    let mut d = state.data.lock().unwrap();
    let own = d.settings.own_covers_dir.clone();
    let use_own = d.settings.covers.own;
    let g = d.library.iter_mut().find(|g| g.id == id).ok_or("No se encontró el juego.")?;
    library::set_manual_image(g, &state.dir, &kind, src.as_deref())?;
    library::attach_covers(g, &state.dir, own.as_deref(), use_own);
    let updated = g.clone();
    state.save(&d)?;
    Ok(updated)
}

#[tauri::command]
fn set_game_opts(state: State<AppState>, id: String, opts: GameOpts) -> Result<(), String> {
    let mut d = state.data.lock().unwrap();
    d.game_opts.insert(id, opts);
    state.save(&d)
}

#[derive(Clone, Serialize)]
struct GameEnded {
    id: String,
    secs: u64,
    error: Option<String>,
}

/// Abre el juego con su emulador y cuenta el tiempo jugado hasta que el emulador se cierra.
#[tauri::command]
async fn launch_game(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<String, String> {
    prepare_download(&state, &id).await?;
    start_game(&app, &state, id, &netplay::Online::None)
}

/// Lo que hay que bajar de internet antes de abrir algunos juegos (por ahora, el disco duro vacío de Xbox).
async fn prepare_download(state: &AppState, id: &str) -> Result<(), String> {
    let system = state.data.lock().unwrap().library.iter().find(|g| g.id == id).map(|g| g.system.clone()).unwrap_or_default();
    if system == "xbox" && bios::has_extra(&state.dir, "xbox_mcpx") {
        standalone::ensure_xbox_hdd(&state.dir).await?;
    }
    Ok(())
}

/// Juego en línea: abre el juego como anfitrión con el código dado (solo juegos de RetroArch).
#[tauri::command]
async fn netplay_host(app: AppHandle, state: State<'_, AppState>, id: String, code: String) -> Result<String, String> {
    let code = netplay::clean_code(&code);
    start_game(&app, &state, id, &netplay::Online::Host { code })
}

/// Juego en línea: busca la partida del código en el lobby y se une a ella. Devuelve el nombre del juego del anfitrión.
#[tauri::command]
async fn netplay_join(app: AppHandle, state: State<'_, AppState>, id: String, code: String) -> Result<String, String> {
    let found = netplay::find(&netplay::clean_code(&code)).await?;
    start_game(&app, &state, id, &found.online)?;
    Ok(found.game_name)
}

/// Nuevo código para una partida en línea.
#[tauri::command]
fn netplay_code() -> String {
    netplay::new_code()
}

fn start_game(app: &AppHandle, state: &AppState, id: String, online: &netplay::Online) -> Result<String, String> {
    // Se aparta el lugar de una vez: dos peticiones casi juntas (doble clic) no deben abrir dos emuladores.
    if state.playing.swap(true, Ordering::SeqCst) {
        return Err("Ya hay un juego abierto.".into());
    }
    let started = spawn_game(app, state, id, online);
    if started.is_err() {
        state.playing.store(false, Ordering::SeqCst);
    }
    started
}

fn spawn_game(app: &AppHandle, state: &AppState, id: String, online: &netplay::Online) -> Result<String, String> {
    let (program, args, cwd, emu_name) = {
        let d = state.data.lock().unwrap();
        let game = d.library.iter().find(|g| g.id == id).ok_or("No se encontró el juego. Vuelve a escanear la biblioteca.")?;
        if !Path::new(&game.path).exists() {
            return Err("El archivo del juego ya no está en su carpeta. Vuelve a escanear la biblioteca.".into());
        }
        let sys = systems::by_id(&game.system).ok_or("Consola desconocida.")?;
        let def = emulators::by_key(sys.emulator).ok_or("Emulador desconocido.")?;
        let cfg = d.settings.emulators.get(def.key).cloned().unwrap_or_default();
        if !cfg.enabled {
            return Err(format!("{} está desactivado. Actívalo en Ajustes.", def.name));
        }
        let res = emulators::resolve(def, &cfg, &state.emu_dirs).ok_or_else(|| {
            if standalone::downloadable(def.key) {
                format!("No se encontró {}. Descárgalo en Ajustes → Emuladores.", def.name)
            } else {
                format!("No se encontró {}. Ponlo en la carpeta \"emulators/{}\" o indica su ruta en Ajustes.", def.name, def.dir())
            }
        })?;
        let opts = d.game_opts.get(&id).cloned().unwrap_or_default();
        // Juegos de varios discos: RetroArch recibe una lista .m3u para poder cambiar de disco.
        // Los demás emuladores abren el disco 1 y cambian de disco desde su propio menú.
        let mut rom = PathBuf::from(&game.path);
        if game.discs.len() > 1 && def.is_retroarch() {
            let m3u_dir = state.dir.join("m3u");
            std::fs::create_dir_all(&m3u_dir).map_err(|e| e.to_string())?;
            let m3u = m3u_dir.join(format!("{}.m3u", game.id));
            std::fs::write(&m3u, game.discs.join("\n")).map_err(|e| format!("No se pudo crear la lista de discos: {e}"))?;
            rom = m3u;
        }
        emulators::check_core(def, &res, &state.emu_dirs)?;
        let flatpak = res.prefix.first().map(|s| s == "run").unwrap_or(false);
        let mut args = emulators::build_args(def, &cfg, &res, &rom, sys.ares_system, opts.fullscreen, &opts.extra_args, &state.emu_dirs);
        // BIOS: RetroArch la toma de la carpeta de Retro Box; a PCSX2 se le copia a su carpeta.
        let exe_dir = if flatpak { None } else { res.cwd.as_deref() };
        let has_pad = !state.pads.lock().unwrap().is_empty();
        if def.key == "retroarch_saturn" && !bios::has_extra(&state.dir, "saturn_jp") && !bios::has_extra(&state.dir, "saturn_us") && !bios::retroarch_has(res.cwd.as_deref(), &["sega_101.bin", "mpr-17933.bin"]) {
            return Err("Falta la BIOS de Saturn. Agrégala en Ajustes → BIOS (ahí mismo hay una guía).".into());
        }
        if def.is_retroarch() && def.key != "retroarch_psx" && !matches!(online, netplay::Online::None) {
            return Err("El juego en línea con código solo funciona por ahora con juegos de PS1 (RetroArch). Para otras consolas mira la guía de juego en línea.".into());
        }
        if def.is_retroarch() && def.key != "retroarch_psx" {
            if let Some(cfg_file) = bios::retroarch_append_cfg(&state.dir, exe_dir, &[])? {
                args.insert(res.prefix.len(), format!("--appendconfig={}", cfg_file.display()));
            }
        } else if def.key == "retroarch_psx" {
            if !bios::has_ps1(&state.dir) && !bios::retroarch_has_ps1(res.cwd.as_deref()) {
                return Err("Falta la BIOS de PS1. Agrégala en Ajustes → BIOS (ahí mismo hay una guía).".into());
            }
            let mut extra = netplay::cfg_lines(online);
            if let Some(m) = d.settings.pad_map.get("retroarch_psx") {
                controls::apply_map("retroarch_psx", &controls::full_map("retroarch_psx", Some(m)), None, None, &state.dir)?;
                let dir = controls::retroarch_remap_dir(&state.dir).display().to_string().replace('\\', "/");
                extra.push(format!("input_remapping_directory = \"{dir}\""));
                extra.push("auto_remaps_enable = \"true\"".into());
            }
            if let Some(cfg_file) = bios::retroarch_append_cfg(&state.dir, exe_dir, &extra)? {
                args.insert(res.prefix.len(), format!("--appendconfig={}", cfg_file.display()));
            }
            // Las opciones de red van antes de la ruta del juego.
            let net = netplay::args(online);
            let at = res.prefix.len() + 1;
            for (k, a) in net.into_iter().enumerate() {
                args.insert((at + k).min(args.len()), a);
            }
        } else if !matches!(online, netplay::Online::None) {
            return Err("El juego en línea con código solo funciona por ahora con juegos de PS1 (RetroArch). Para otras consolas mira la guía de juego en línea.".into());
        }
        if def.key == "xemu" {
            let cfg_file = standalone::xemu_config(&state.dir)?;
            args.insert(res.prefix.len(), "-config_path".into());
            args.insert(res.prefix.len() + 1, cfg_file.display().to_string());
        }
        if def.key == "rpcs3" && !standalone::rpcs3_has_firmware(exe_dir, flatpak) {
            return Err("Falta el firmware de PS3. Instálalo en Ajustes → BIOS (ahí mismo hay una guía).".into());
        }
        let user_map = d.settings.pad_map.get(def.key);
        if def.key == "pcsx2" {
            if let Some(home) = bios::pcsx2_home(exe_dir, flatpak) {
                bios::prepare_pcsx2(&state.dir, &home)?;
                if user_map.is_some() {
                    controls::apply_map("pcsx2", &controls::full_map("pcsx2", user_map), Some(&home), None, &state.dir)?;
                } else if has_pad {
                    controls::pcsx2(&home)?;
                }
            }
        }
        if def.key == "dolphin" {
            if user_map.is_some() {
                controls::apply_map("dolphin", &controls::full_map("dolphin", user_map), None, exe_dir, &state.dir)?;
            } else if has_pad {
                controls::dolphin(exe_dir)?;
            }
        }
        (res.program, args, res.cwd, def.name)
    };

    let mut cmd = Command::new(&program);
    cmd.args(&args);
    if let Some(c) = &cwd {
        cmd.current_dir(c);
    }
    let mut child = cmd.spawn().map_err(|e| format!("No se pudo abrir {emu_name}: {e}"))?;

    let _ = app.emit("game-started", &id);
    let playing = state.playing.clone();
    let app2 = app.clone();
    std::thread::spawn(move || {
        let start = Instant::now();
        let status = child.wait();
        let secs = start.elapsed().as_secs();
        // Si el emulador se cierra en menos de 3 s casi siempre es un error de arranque.
        let error = match &status {
            Ok(s) if !s.success() && secs < 3 => Some(format!("{emu_name} se cerró al iniciar (código {}). Revisa la ROM, el BIOS o los argumentos en Ajustes.", s.code().unwrap_or(-1))),
            Err(e) => Some(e.to_string()),
            _ => None,
        };
        let st = app2.state::<AppState>();
        {
            let mut d = st.data.lock().unwrap();
            let s = d.stats.entry(id.clone()).or_default();
            s.launches += 1;
            s.last_played = store::now();
            if error.is_none() {
                s.play_secs += secs;
                d.sessions.push(store::Session { id: id.clone(), start: store::now().saturating_sub(secs), secs });
                let extra = d.sessions.len().saturating_sub(store::MAX_SESSIONS);
                d.sessions.drain(..extra);
                // Si el juego estaba sin empezar, ahora queda "Jugando".
                let u = d.user.entry(id.clone()).or_default();
                if u.status.is_empty() || u.status == "pendiente" {
                    u.status = "jugando".into();
                }
            }
            let _ = st.save(&d);
        }
        playing.store(false, Ordering::SeqCst);
        let _ = app2.emit("game-ended", GameEnded { id, secs, error });
        if let Some(w) = app2.get_webview_window("main") {
            let _ = w.unminimize();
            let _ = w.set_focus();
        }
    });
    Ok(emu_name.to_string())
}

#[derive(Clone, Serialize)]
struct CoverProgress {
    done: usize,
    total: usize,
    found: usize,
}

#[derive(Serialize)]
struct CoverSummary {
    done: usize,
    total: usize,
    found: usize,
    errors: Vec<String>,
}

/// Busca y descarga los frentes que falten desde libretro-thumbnails (una sola vez; quedan en caché).
#[tauri::command]
async fn download_covers(app: AppHandle, state: State<'_, AppState>) -> Result<CoverSummary, String> {
    let (games, enabled) = {
        let d = state.data.lock().unwrap();
        (d.library.clone(), d.settings.covers.libretro)
    };
    if !enabled {
        return Err("La descarga de portadas está desactivada en Ajustes.".into());
    }
    let _end = EndOf(app.clone(), "covers-progress");
    let app2 = app.clone();
    let r = covers::download_missing(&state.dir, &games, move |done, total, found| {
        let _ = app2.emit("covers-progress", CoverProgress { done, total, found });
    })
    .await?;
    // Vuelve a asignar portadas con lo descargado.
    {
        let mut d = state.data.lock().unwrap();
        let own = d.settings.own_covers_dir.clone();
        let use_own = d.settings.covers.own;
        for g in d.library.iter_mut() {
            library::attach_covers(g, &state.dir, own.as_deref(), use_own);
        }
        state.save(&d)?;
    }
    Ok(CoverSummary { done: r.total, total: r.total, found: r.found, errors: r.errors })
}

/// Guarda la calificación (0 a 5, de media en media) y el estado de un juego.
#[tauri::command]
fn set_game_user(state: State<AppState>, id: String, rating: f32, status: String) -> Result<store::UserGame, String> {
    if !store::STATUSES.contains(&status.as_str()) {
        return Err("Estado no válido.".into());
    }
    let mut d = state.data.lock().unwrap();
    let u = store::UserGame { rating: ((rating.clamp(0.0, 5.0)) * 2.0).round() / 2.0, status };
    if u == store::UserGame::default() {
        d.user.remove(&id);
    } else {
        d.user.insert(id, u.clone());
    }
    state.save(&d)?;
    Ok(u)
}

/// Metadatos escritos a mano (`None` = volver a los de LaunchBox).
#[tauri::command]
fn set_game_meta(state: State<AppState>, id: String, meta: Option<metadata::GameMeta>) -> Result<(), String> {
    let mut d = state.data.lock().unwrap();
    match meta {
        Some(m) => {
            d.meta.insert(id.clone(), m);
            d.meta_manual.insert(id.clone());
            d.meta_es.remove(&id);
        }
        None => {
            d.meta_manual.remove(&id);
            d.meta.remove(&id);
        }
    }
    state.save(&d)
}

/// Imágenes sueltas del juego (lomo, disco, cartucho, logotipo, marquesina, fondo) como rutas locales.
/// Las que faltan se descargan de LaunchBox la primera vez; las que no existan no vienen en la respuesta.
#[tauri::command]
async fn game_art(state: State<'_, AppState>, id: String, kinds: Vec<String>) -> Result<std::collections::HashMap<String, String>, String> {
    let files: Vec<(String, String, u32)> = {
        let d = state.data.lock().unwrap();
        let Some(m) = d.meta.get(&id) else { return Ok(Default::default()) };
        metadata::ART_KINDS.iter().filter(|(k, _)| kinds.iter().any(|w| w == k)).filter_map(|(k, max)| Some((k.to_string(), m.art(k)?, *max))).collect()
    };
    let tasks: Vec<_> = files
        .into_iter()
        .map(|(kind, file, max)| {
            let dir = state.dir.clone();
            (kind, tauri::async_runtime::spawn(async move { metadata::local_image(&dir, &file, max).await }))
        })
        .collect();
    let mut out = std::collections::HashMap::new();
    for (kind, t) in tasks {
        if let Ok(Some(p)) = t.await {
            out.insert(kind, p.display().to_string());
        }
    }
    Ok(out)
}

/// Lomos que ya están descargados, de todos los juegos (para armar el estante sin esperar).
#[tauri::command(async)]
fn local_spines(state: State<AppState>) -> std::collections::HashMap<String, String> {
    let files: Vec<(String, String)> = state.data.lock().unwrap().meta.iter().filter_map(|(id, m)| Some((id.clone(), m.art("spine")?))).collect();
    let dir = metadata::images_dir(&state.dir);
    files.into_iter().map(|(id, f)| (id, dir.join(f))).filter(|(_, p)| p.is_file()).map(|(id, p)| (id, p.display().to_string())).collect()
}

/// Abre un enlace en el navegador. En Windows no se usa `cmd /C start`, que corta los enlaces con "&".
fn open_in_browser(url: &str) -> Result<(), String> {
    let r = if cfg!(windows) { Command::new("rundll32").args(["url.dll,FileProtocolHandler", url]).spawn() } else { Command::new("xdg-open").arg(url).spawn() };
    r.map(|_| ()).map_err(|e| format!("No se pudo abrir el navegador: {e}"))
}

/// Abre en el navegador la página de descargas que el usuario guardó en Ajustes.
#[tauri::command]
fn open_downloads(state: State<AppState>) -> Result<(), String> {
    let url = state.data.lock().unwrap().settings.downloads_url.trim().to_string();
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("Primero escribe el enlace de tu página de descargas en Ajustes.".into());
    }
    open_in_browser(&url)
}

/// Imágenes del juego (capturas, título, fondo) como rutas locales; descarga las que falten.
#[tauri::command]
async fn game_images(state: State<'_, AppState>, id: String) -> Result<Vec<String>, String> {
    let files = state.data.lock().unwrap().meta.get(&id).map(metadata::shot_files).unwrap_or_default();
    Ok(metadata::local_images(&state.dir, &files).await)
}

/// Se asegura de tener los metadatos de LaunchBox para estos juegos: si falta la base, la descarga
/// (avisando el avance con "meta-progress") y asigna los metadatos a los juegos que no los tengan.
async fn ensure_meta(app: &AppHandle, state: &AppState, ids: &[String]) -> Result<(), String> {
    let missing: Vec<Game> = {
        let d = state.data.lock().unwrap();
        d.library.iter().filter(|g| ids.contains(&g.id) && !d.meta.contains_key(&g.id)).cloned().collect()
    };
    if missing.is_empty() {
        return Ok(());
    }
    if !metadata::has_index(&state.dir) {
        let _end = EndOf(app.clone(), "meta-progress");
        let app2 = app.clone();
        metadata::update(&state.dir, false, move |stage, done, total| {
            let _ = app2.emit("meta-progress", MetaProgress { stage: stage.into(), done, total });
        })
        .await?;
    }
    let dir = state.dir.clone();
    let all = state.data.lock().unwrap().library.clone();
    let found = tauri::async_runtime::spawn_blocking(move || metadata::match_games(&dir, &all)).await.map_err(|e| e.to_string())??;
    let mut d = state.data.lock().unwrap();
    merge_meta(&mut d, found);
    state.save(&d)
}

/// Descarga la contraportada de LaunchBox de un juego (bajando los metadatos antes si hacen falta).
async fn fetch_back(state: &AppState, id: &str) -> Result<Game, String> {
    let bytes = back_bytes(state, id).await?;
    let mut d = state.data.lock().unwrap();
    let updated = put_back(&mut d, &state.dir, id, &bytes)?;
    state.save(&d)?;
    Ok(updated)
}

/// Baja la contraportada (o la toma de la carpeta de imágenes si ya se había bajado).
async fn back_bytes(state: &AppState, id: &str) -> Result<Vec<u8>, String> {
    let file = state.data.lock().unwrap().meta.get(id).and_then(|m| m.art("back")).ok_or("No hay contraportada en LaunchBox para este juego.")?;
    let local = metadata::local_images(&state.dir, &[file]).await;
    let path = local.first().ok_or("No se pudo descargar la contraportada. Revisa tu conexión.")?;
    std::fs::read(path).map_err(|e| e.to_string())
}

/// Pone una contraportada ya descargada en el juego (sin guardar los datos).
fn put_back(d: &mut Data, dir: &Path, id: &str, bytes: &[u8]) -> Result<Game, String> {
    let own = d.settings.own_covers_dir.clone();
    let use_own = d.settings.covers.own;
    let game = d.library.iter_mut().find(|x| x.id == id).ok_or("No se encontró el juego.")?;
    library::set_manual_bytes(game, dir, "back", bytes)?;
    library::attach_covers(game, dir, own.as_deref(), use_own);
    Ok(game.clone())
}

/// Descarga la contraportada de LaunchBox y la usa como contraportada del juego.
#[tauri::command]
async fn download_back(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<Game, String> {
    ensure_meta(&app, &state, std::slice::from_ref(&id)).await?;
    fetch_back(&state, &id).await
}

/// Contraportadas que falten (de LaunchBox). `covers-progress` informa el avance.
#[tauri::command]
async fn download_missing_backs(app: AppHandle, state: State<'_, AppState>) -> Result<CoverSummary, String> {
    let ids: Vec<String> = state.data.lock().unwrap().library.iter().filter(|g| g.back.is_none()).map(|g| g.id.clone()).collect();
    if ids.is_empty() {
        return Ok(CoverSummary { done: 0, total: 0, found: 0, errors: vec![] });
    }
    let _end = EndOf(app.clone(), "covers-progress");
    ensure_meta(&app, &state, &ids).await?;
    let with_back: Vec<String> = {
        let d = state.data.lock().unwrap();
        ids.iter().filter(|id| d.meta.get(*id).and_then(|m| m.art("back")).is_some()).cloned().collect()
    };
    let total = ids.len();
    let (mut found, mut done) = (0, 0);
    // De cinco en cinco, y los datos se guardan una vez por grupo.
    for group in with_back.chunks(5) {
        let files: Vec<String> = {
            let d = state.data.lock().unwrap();
            group.iter().filter_map(|id| d.meta.get(id).and_then(|m| m.art("back"))).collect()
        };
        metadata::local_images(&state.dir, &files).await;
        for id in group {
            if let Ok(bytes) = back_bytes(&state, id).await {
                if put_back(&mut state.data.lock().unwrap(), &state.dir, id, &bytes).is_ok() {
                    found += 1;
                }
            }
            done += 1;
            let _ = app.emit("covers-progress", CoverProgress { done, total: with_back.len(), found });
        }
        state.save(&state.data.lock().unwrap())?;
    }
    Ok(CoverSummary { done: total, total, found, errors: vec![] })
}

/// Carpeta de datos de PCSX2 y carpeta del ejecutable (None si es Flatpak), según dónde se encontró.
fn emu_dirs_of(res: &emulators::Resolved) -> (bool, Option<PathBuf>) {
    let flatpak = res.prefix.first().map(|s| s == "run").unwrap_or(false);
    (flatpak, if flatpak { None } else { res.cwd.clone() })
}

/// Estado del control en cada emulador (pantalla Jugadores y controles).
#[tauri::command]
fn controls_status(state: State<AppState>) -> Vec<controls::EmuControl> {
    let d = state.data.lock().unwrap();
    EMULATORS
        .iter()
        .map(|e| {
            let cfg = d.settings.emulators.get(e.key).cloned().unwrap_or_default();
            let res = emulators::resolve(e, &cfg, &state.emu_dirs);
            let mode = controls::mode_of(e.key);
            let ready = match (e.key, &res) {
                ("pcsx2", Some(r)) => {
                    let (fp, dir) = emu_dirs_of(r);
                    Some(bios::pcsx2_home(dir.as_deref(), fp).map(|h| controls::pcsx2_ready(&h)).unwrap_or(false))
                }
                ("dolphin", Some(r)) if mode == "retrobox" => Some(controls::dolphin_ready(emu_dirs_of(r).1.as_deref())),
                (_, Some(r)) if e.is_retroarch() && mode == "retrobox" => Some(emu_dirs_of(r).1.map(|d| d.join("autoconfig").is_dir()).unwrap_or(true)),
                _ => None,
            };
            controls::EmuControl { key: e.key.into(), name: e.name.into(), consoles: e.consoles.into(), mode, ready, found: res.is_some() }
        })
        .collect()
}

/// Botones de la consola y el botón físico asignado a cada uno (el del usuario o el de fábrica).
#[tauri::command]
fn pad_map_get(state: State<AppState>, emu: String) -> Vec<(String, String)> {
    let d = state.data.lock().unwrap();
    controls::full_map(&emu, d.settings.pad_map.get(&emu))
}

/// Guarda la asignación de botones de un emulador y la escribe ya en su configuración.
/// Con `map` vacío vuelve a la de fábrica.
#[tauri::command]
fn pad_map_set(state: State<AppState>, emu: String, map: std::collections::BTreeMap<String, String>) -> Result<(), String> {
    if controls::targets(&emu).is_empty() {
        return Err("Este emulador no permite asignar botones desde Retro Box.".into());
    }
    let mut d = state.data.lock().unwrap();
    if map.is_empty() {
        d.settings.pad_map.remove(&emu);
        if emu == "retroarch_psx" {
            let _ = std::fs::remove_file(controls::retroarch_remap_file(&state.dir));
            return state.save(&d);
        }
    } else {
        d.settings.pad_map.insert(emu.clone(), map);
    }
    let full = controls::full_map(&emu, d.settings.pad_map.get(&emu));
    if let (Some(def), cfg) = (emulators::by_key(&emu), d.settings.emulators.get(&emu).cloned().unwrap_or_default()) {
        if let Some(res) = emulators::resolve(def, &cfg, &state.emu_dirs) {
            let (fp, dir) = emu_dirs_of(&res);
            let home = if emu == "pcsx2" { bios::pcsx2_home(dir.as_deref(), fp) } else { None };
            controls::apply_map(&emu, &full, home.as_deref(), dir.as_deref(), &state.dir)?;
        }
    }
    state.save(&d)
}

/// Configura ya el control en los emuladores que Retro Box sabe configurar (PCSX2 y Dolphin en Windows).
#[tauri::command]
fn configure_controls(state: State<AppState>) -> Result<Vec<controls::EmuControl>, String> {
    {
        let d = state.data.lock().unwrap();
        for key in ["pcsx2", "dolphin"] {
            let Some(def) = emulators::by_key(key) else { continue };
            let cfg = d.settings.emulators.get(key).cloned().unwrap_or_default();
            let Some(res) = emulators::resolve(def, &cfg, &state.emu_dirs) else { continue };
            let (fp, dir) = emu_dirs_of(&res);
            if key == "pcsx2" {
                if let Some(h) = bios::pcsx2_home(dir.as_deref(), fp) {
                    controls::pcsx2(&h)?;
                }
            } else {
                controls::dolphin(dir.as_deref())?;
            }
        }
    }
    Ok(controls_status(state))
}

/// Abre un emulador sin juego, para asignar el control desde su propio menú.
#[tauri::command]
fn open_emulator(state: State<AppState>, key: String) -> Result<(), String> {
    let def = emulators::by_key(&key).ok_or("Emulador desconocido.")?;
    let cfg = state.data.lock().unwrap().settings.emulators.get(&key).cloned().unwrap_or_default();
    let res = emulators::resolve(def, &cfg, &state.emu_dirs).ok_or_else(|| format!("No se encontró {}.", def.name))?;
    let mut cmd = Command::new(&res.program);
    cmd.args(&res.prefix);
    if let Some(c) = &res.cwd {
        cmd.current_dir(c);
    }
    cmd.spawn().map(|_| ()).map_err(|e| format!("No se pudo abrir {}: {e}", def.name))
}

/// ¿Está descargado el traductor sin internet?
#[tauri::command]
fn translator_status(state: State<AppState>) -> translator::Status {
    translator::status(&state.dir)
}

#[derive(Clone, Serialize)]
struct Progress {
    done: u64,
    total: u64,
}

/// Descarga el modelo de traducción inglés → español (~37 MB, una sola vez).
#[tauri::command]
async fn download_translator(app: AppHandle, state: State<'_, AppState>) -> Result<translator::Status, String> {
    let app2 = app.clone();
    let last = std::sync::atomic::AtomicU64::new(0);
    translator::download(&state.dir, move |done, total| {
        // Avisa cada ~256 KB para no saturar la interfaz.
        if done - last.load(Ordering::Relaxed) > 256 * 1024 || done == total {
            last.store(done, Ordering::Relaxed);
            let _ = app2.emit("translator-progress", Progress { done, total });
        }
    })
    .await?;
    Ok(translator::status(&state.dir))
}

/// Un archivo del modelo, como bytes crudos (para el Web Worker de traducción).
#[tauri::command]
fn translator_file(state: State<AppState>, name: String) -> Result<tauri::ipc::Response, String> {
    translator::read_file(&state.dir, &name).map(tauri::ipc::Response::new)
}

/// Guarda descripciones traducidas (id del juego → texto en español).
#[tauri::command]
fn save_translations(state: State<AppState>, items: std::collections::HashMap<String, String>) -> Result<(), String> {
    let mut d = state.data.lock().unwrap();
    d.meta_es.extend(items);
    state.save(&d)
}

/// Portadas de libretro-thumbnails que se parecen a `query` (por defecto, el título del juego).
#[tauri::command]
async fn cover_candidates(state: State<'_, AppState>, id: String, query: Option<String>) -> Result<Vec<covers::Candidate>, String> {
    let g = state.data.lock().unwrap().library.iter().find(|g| g.id == id).cloned().ok_or("No se encontró el juego.")?;
    let q = query.filter(|q| !q.trim().is_empty()).unwrap_or_else(|| g.title.clone());
    covers::candidates(&state.dir, &g.system, &q).await
}

/// Usa como portada la imagen elegida de libretro-thumbnails.
#[tauri::command]
async fn set_cover_from_libretro(state: State<'_, AppState>, id: String, name: String) -> Result<Game, String> {
    let g = state.data.lock().unwrap().library.iter().find(|g| g.id == id).cloned().ok_or("No se encontró el juego.")?;
    let bytes = covers::download_one(&g.system, &name).await?;
    let mut d = state.data.lock().unwrap();
    let own = d.settings.own_covers_dir.clone();
    let use_own = d.settings.covers.own;
    let game = d.library.iter_mut().find(|x| x.id == id).ok_or("No se encontró el juego.")?;
    library::set_manual_bytes(game, &state.dir, "front", &bytes)?;
    library::attach_covers(game, &state.dir, own.as_deref(), use_own);
    let updated = game.clone();
    state.save(&d)?;
    Ok(updated)
}

/// Al soltarse (el comando terminó, bien o mal) manda `null` en su evento de avance: así la interfaz lo quita
/// aunque la descarga la haya empezado otra parte de la app.
struct EndOf(AppHandle, &'static str);
impl Drop for EndOf {
    fn drop(&mut self) {
        let _ = self.0.emit(self.1, ());
    }
}

#[derive(Clone, Serialize)]
struct MetaProgress {
    stage: String,
    done: u64,
    total: u64,
}

#[derive(Serialize)]
struct MetaSummary {
    found: usize,
    total: usize,
    /// Por qué no se pudo renovar la base, si se usó la que ya se tenía.
    warning: Option<String>,
}

/// Descarga la base de LaunchBox (si no está o tiene más de 30 días) y asigna descripción, ESRB, fecha… a cada juego.
#[tauri::command]
async fn download_metadata(app: AppHandle, state: State<'_, AppState>, force: Option<bool>) -> Result<MetaSummary, String> {
    let _end = EndOf(app.clone(), "meta-progress");
    let app2 = app.clone();
    let force = force.unwrap_or(false);
    let updated = metadata::update(&state.dir, force, move |stage, done, total| {
        let _ = app2.emit("meta-progress", MetaProgress { stage: stage.into(), done, total });
    })
    .await;
    // Sin internet se sigue con la base que ya se tenía, aunque esté vieja.
    let warning = match updated {
        Ok(()) => None,
        Err(e) if !force && metadata::has_index(&state.dir) => Some(e),
        Err(e) => return Err(e),
    };
    let _ = app.emit("meta-progress", MetaProgress { stage: "asignando".into(), done: 0, total: 0 });
    let games = state.data.lock().unwrap().library.clone();
    let dir = state.dir.clone();
    let found = tauri::async_runtime::spawn_blocking(move || metadata::match_games(&dir, &games))
        .await
        .map_err(|e| e.to_string())??;
    let mut d = state.data.lock().unwrap();
    let total = d.library.len();
    let n = found.len();
    merge_meta(&mut d, found);
    state.save(&d)?;
    Ok(MetaSummary { found: n, total, warning })
}

/// Instala un emulador con Flatpak (Linux), desde Flathub y solo para el usuario actual.
#[tauri::command]
async fn install_flatpak(state: State<'_, AppState>, key: String) -> Result<Vec<EmuInfo>, String> {
    let def = emulators::by_key(&key).ok_or("Emulador desconocido.")?;
    let id = def.flatpak.ok_or("Este emulador no está en Flatpak.")?;
    tauri::async_runtime::spawn_blocking(move || -> Result<(), String> {
        let run = |args: &[&str]| -> Result<(), String> {
            let out = Command::new("flatpak").args(args).output().map_err(|_| "Flatpak no está instalado en este equipo.".to_string())?;
            if out.status.success() {
                Ok(())
            } else {
                let err = String::from_utf8_lossy(&out.stderr);
                Err(format!("Flatpak no pudo instalar {id}: {}", err.lines().last().unwrap_or("error desconocido")))
            }
        };
        run(&["remote-add", "--user", "--if-not-exists", "flathub", "https://dl.flathub.org/repo/flathub.flatpakrepo"])?;
        run(&["install", "--user", "-y", "--noninteractive", "flathub", id])
    })
    .await
    .map_err(|e| e.to_string())??;
    emulators::forget_flatpak();
    let d = state.data.lock().unwrap();
    Ok(emu_infos(&d.settings, &state.emu_dirs))
}

#[derive(Serialize)]
struct BiosImport {
    messages: Vec<String>,
    errors: Vec<String>,
    status: bios::Status,
}

/// Agrega una o varias BIOS elegidas por el usuario (se validan por su contenido).
#[tauri::command]
fn import_bios(state: State<AppState>, paths: Vec<String>) -> BiosImport {
    let (mut messages, mut errors) = (vec![], vec![]);
    for p in paths {
        match bios::import(&state.dir, Path::new(&p)) {
            Ok(m) => messages.push(m),
            Err(e) => errors.push(e),
        }
    }
    BiosImport { messages, errors, status: bios::status(&state.dir) }
}

/// Borra las BIOS guardadas de una consola ("ps1" o "ps2").
#[tauri::command]
fn remove_bios(state: State<AppState>, system: String) -> Result<bios::Status, String> {
    if bios::EXTRAS.iter().any(|e| e.group == system) {
        bios::remove_group(&state.dir, &system)?;
        return Ok(bios::status(&state.dir));
    }
    if system != "ps1" && system != "ps2" {
        return Err("Consola no válida.".into());
    }
    let d = bios::dir(&state.dir, &system);
    if d.is_dir() {
        std::fs::remove_dir_all(&d).map_err(|e| e.to_string())?;
    }
    Ok(bios::status(&state.dir))
}

#[derive(Clone, Serialize)]
struct EmuProgress {
    key: String,
    done: u64,
    total: u64,
}

/// Descarga un emulador (o núcleo de RetroArch) a la carpeta de datos de Retro Box.
#[tauri::command]
async fn download_emulator(app: AppHandle, state: State<'_, AppState>, key: String) -> Result<Vec<EmuInfo>, String> {
    let root = state.dir.join("emulators");
    let app2 = app.clone();
    let last = std::sync::atomic::AtomicU64::new(0);
    let k2 = key.clone();
    standalone::download(&key, &root, move |done, total| {
        if done - last.load(Ordering::Relaxed) > 512 * 1024 || done == total {
            last.store(done, Ordering::Relaxed);
            let _ = app2.emit("emu-progress", EmuProgress { key: k2.clone(), done, total });
        }
    })
    .await?;
    let d = state.data.lock().unwrap();
    Ok(emu_infos(&d.settings, &state.emu_dirs))
}

/// ¿RPCS3 está y tiene el firmware de PS3 instalado?
#[tauri::command]
fn ps3_status(state: State<AppState>) -> standalone::Ps3Status {
    let cfg = state.data.lock().unwrap().settings.emulators.get("rpcs3").cloned().unwrap_or_default();
    let res = emulators::by_key("rpcs3").and_then(|def| emulators::resolve(def, &cfg, &state.emu_dirs));
    match res {
        Some(r) => {
            let (fp, dir) = emu_dirs_of(&r);
            standalone::Ps3Status { found: true, firmware: standalone::rpcs3_has_firmware(dir.as_deref(), fp) }
        }
        None => standalone::Ps3Status { found: false, firmware: false },
    }
}

/// Abre RPCS3 para que instale el firmware desde el archivo PS3UPDAT.PUP (muestra su propio avance).
#[tauri::command]
fn ps3_install_firmware(state: State<AppState>, pup: String) -> Result<(), String> {
    let def = emulators::by_key("rpcs3").ok_or("Emulador desconocido.")?;
    let cfg = state.data.lock().unwrap().settings.emulators.get("rpcs3").cloned().unwrap_or_default();
    let res = emulators::resolve(def, &cfg, &state.emu_dirs).ok_or("No se encontró RPCS3. Descárgalo en Ajustes → Emuladores.")?;
    let mut cmd = Command::new(&res.program);
    cmd.args(&res.prefix).arg("--installfw").arg(&pup);
    if let Some(c) = &res.cwd {
        cmd.current_dir(c);
    }
    cmd.spawn().map(|_| ()).map_err(|e| format!("No se pudo abrir RPCS3: {e}"))
}

/// Descarga una foto de cada consola desde Wikipedia (una sola vez).
#[tauri::command]
async fn download_console_images(state: State<'_, AppState>) -> Result<std::collections::HashMap<String, String>, String> {
    let (ok, total) = covers::download_console_images(&state.dir).await?;
    if total > 0 && ok == 0 {
        return Err("No se pudieron descargar las imágenes. Revisa tu conexión a internet.".into());
    }
    Ok(covers::console_images(&state.dir))
}

#[derive(Serialize)]
struct Shot {
    path: String,
    modified: u64,
    name: String,
}

/// Últimas capturas de pantalla de la carpeta configurada.
#[tauri::command]
fn list_screenshots(state: State<AppState>) -> Vec<Shot> {
    let dir = state.data.lock().unwrap().settings.screenshots_dir.clone();
    let Some(dir) = dir else { return vec![] };
    let mut shots: Vec<Shot> = walkdir::WalkDir::new(dir)
        .max_depth(4)
        .into_iter()
        .filter_map(Result::ok)
        .filter(|e| e.file_type().is_file())
        .filter(|e| e.path().extension().and_then(|x| x.to_str()).map(|x| matches!(x.to_ascii_lowercase().as_str(), "png" | "jpg" | "jpeg" | "webp" | "bmp")).unwrap_or(false))
        .map(|e| {
            let modified = e.metadata().ok().and_then(|m| m.modified().ok()).and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_secs()).unwrap_or(0);
            let name = e.path().file_stem().and_then(|s| s.to_str()).unwrap_or("").to_string();
            Shot { path: e.path().display().to_string(), modified, name }
        })
        .collect();
    shots.sort_by(|a, b| b.modified.cmp(&a.modified));
    shots.truncate(12);
    shots
}

/// Cómo se instaló la app: decide si la actualización se instala sola o se abre la página de descarga.
/// El actualizador de Tauri solo sabe reemplazar el instalador de Windows y el AppImage de Linux.
#[tauri::command]
fn install_kind() -> &'static str {
    if cfg!(windows) {
        "windows"
    } else if std::env::var_os("APPIMAGE").is_some() {
        "appimage"
    } else {
        "paquete"
    }
}

/// Abre un enlace en el navegador del sistema.
#[tauri::command]
fn open_url(url: String) -> Result<(), String> {
    // Solo páginas propias y la página oficial de Sony con el firmware de PS3.
    const ALLOWED: &[&str] = &["https://github.com/xdmset/retro-box/", "https://www.playstation.com/"];
    if !ALLOWED.iter().any(|a| url.starts_with(a)) {
        return Err("Enlace no permitido.".into());
    }
    open_in_browser(&url)
}

/// Controles conectados ahora (la interfaz lo pide al arrancar; luego escucha el evento "pads").
#[tauri::command]
fn get_pads(state: State<AppState>) -> Vec<gamepad::PadInfo> {
    state.pads.lock().unwrap().clone()
}

#[tauri::command]
fn is_playing(state: State<AppState>) -> bool {
    state.playing.load(Ordering::Relaxed)
}

#[tauri::command]
fn quit_app(app: AppHandle) {
    app.exit(0);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .register_asynchronous_uri_scheme_protocol(thumbs::SCHEME, |ctx, req, responder| {
            let app = ctx.app_handle().clone();
            tauri::async_runtime::spawn(async move {
                let _slot = thumbs::slots().acquire().await;
                let done = tauri::async_runtime::spawn_blocking(move || match app.try_state::<AppState>().map(|s| s.dir.clone()) {
                    Some(dir) => thumbs::respond(&app, &dir, &req),
                    None => thumbs::status(tauri::http::StatusCode::SERVICE_UNAVAILABLE),
                });
                responder.respond(done.await.unwrap_or_else(|_| thumbs::status(tauri::http::StatusCode::INTERNAL_SERVER_ERROR)));
            });
        })
        .setup(|app| {
            let dir = app.path().app_data_dir().unwrap_or_else(|_| PathBuf::from("retrobox-datos"));
            std::fs::create_dir_all(&dir).ok();
            let data = Data::load(&dir);
            // Cambia archivos de nombre, así que va antes de que la interfaz pida las rutas (solo trabaja una vez).
            covers::clean_console_images(&dir);
            let dir2 = dir.clone();
            std::thread::spawn(move || thumbs::trim(&dir2));
            // Emuladores portables: junto al ejecutable, en los recursos del instalador y en la carpeta de datos.
            let mut emu_dirs = vec![];
            if let Ok(exe) = std::env::current_exe() {
                if let Some(p) = exe.parent() {
                    emu_dirs.push(p.join("emulators"));
                }
            }
            if let Ok(res) = app.path().resource_dir() {
                emu_dirs.push(res.join("emulators"));
            }
            emu_dirs.push(dir.join("emulators"));
            allow_dirs(app.handle(), &data.settings, &dir);
            let fullscreen = data.settings.start_fullscreen;
            let playing = Arc::new(AtomicBool::new(false));
            let pads: gamepad::Pads = Default::default();
            gamepad::spawn(app.handle().clone(), playing.clone(), pads.clone());
            app.manage(AppState { data: Mutex::new(data), dir, playing, emu_dirs, pads });
            if fullscreen {
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.set_fullscreen(true);
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_state,
            scan_library,
            save_settings,
            toggle_favorite,
            set_profile,
            set_profile_photo,
            set_game_opts,
            set_game_image,
            launch_game,
            download_covers,
            list_screenshots,
            download_console_images,
            import_bios,
            download_emulator,
            ps3_status,
            ps3_install_firmware,
            install_flatpak,
            download_metadata,
            cover_candidates,
            controls_status,
            netplay_host,
            netplay_join,
            netplay_code,
            pad_map_get,
            pad_map_set,
            set_game_user,
            set_game_meta,
            game_art,
            local_spines,
            open_downloads,
            game_images,
            download_back,
            download_missing_backs,
            translator_status,
            download_translator,
            translator_file,
            save_translations,
            configure_controls,
            open_emulator,
            set_cover_from_libretro,
            remove_bios,
            is_playing,
            get_pads,
            install_kind,
            open_url,
            quit_app
        ])
        .run(tauri::generate_context!())
        .expect("error al iniciar Retro Box");
}
