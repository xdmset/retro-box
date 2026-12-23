//! Datos guardados en la PC: ajustes, biblioteca, tiempo jugado, favoritos y perfil.

use crate::emulators::{EmuConfig, EMULATORS};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

pub fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct Game {
    pub id: String,
    pub title: String,
    /// Nombre del archivo sin extensión (sirve para buscar portadas).
    pub stem: String,
    pub system: String,
    pub path: String,
    pub size: u64,
    pub region: Option<String>,
    pub added_at: u64,
    /// Portada frontal (ruta local), si hay.
    pub cover: Option<String>,
    /// Contraportada o portada completa desplegada, si hay.
    pub back: Option<String>,
    /// Todos los discos del juego, en orden (vacío si es de un solo disco).
    #[serde(default)]
    pub discs: Vec<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct Stat {
    pub play_secs: u64,
    pub last_played: u64,
    pub launches: u32,
}

/// Lo que el jugador decide de cada juego.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct UserGame {
    /// Calificación personal de 0 a 5, de media en media estrella (0 = sin calificar).
    #[serde(default)]
    pub rating: f32,
    /// "", "pendiente", "jugando", "completado", "en_espera" o "abandonado".
    #[serde(default)]
    pub status: String,
}

pub const STATUSES: &[&str] = &["", "pendiente", "jugando", "completado", "en_espera", "abandonado"];

/// Una sesión de juego (para el historial del Diario).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Session {
    pub id: String,
    /// Inicio (segundos desde 1970).
    pub start: u64,
    pub secs: u64,
}

/// Sesiones que se conservan (las más recientes).
pub const MAX_SESSIONS: usize = 5000;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GameOpts {
    pub fullscreen: bool,
    #[serde(default)]
    pub extra_args: String,
}

impl Default for GameOpts {
    fn default() -> Self {
        Self { fullscreen: true, extra_args: String::new() }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CoverSources {
    pub libretro: bool,
    pub own: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    pub rom_dirs: Vec<String>,
    pub theme: String,
    pub scanlines: bool,
    pub sounds: bool,
    pub start_fullscreen: bool,
    pub covers: CoverSources,
    /// Carpeta con tus propios escaneos de portadas.
    pub own_covers_dir: Option<String>,
    /// Carpeta de capturas para el Diario.
    pub screenshots_dir: Option<String>,
    pub emulators: BTreeMap<String, EmuConfig>,
    /// Idioma de la interfaz: "es" o "en".
    pub lang: String,
    /// Última versión de Retro Box que abriste (para avisar "se actualizó" con sus novedades).
    pub last_version: String,
    /// Botones asignados a mano por emulador: emulador → botón de la consola → botón físico ("A", "LB"…).
    pub pad_map: BTreeMap<String, BTreeMap<String, String>>,
    /// Cómo se ve la caja en la ficha del juego: "3d" (a medida real, se abre) o "2d" (se gira con un botón).
    pub box_view: String,
    /// Página de descargas que el usuario elige (se abre en el navegador). Vacío = sin botón.
    pub downloads_url: String,
    /// Descomprimir los .zip/.7z de juegos de consola al escanear (y borrar el comprimido).
    pub auto_extract: bool,
    /// Al encontrar juegos nuevos, bajar sus metadatos, portadas y contraportadas.
    pub auto_fetch: bool,
    /// Minutos sin usarse para que empiece la vitrina (0 = nunca).
    pub showcase: u32,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            rom_dirs: vec![],
            theme: "dark".into(),
            scanlines: true,
            sounds: true,
            start_fullscreen: false,
            covers: CoverSources { libretro: true, own: true },
            own_covers_dir: None,
            screenshots_dir: None,
            emulators: EMULATORS.iter().map(|e| (e.key.to_string(), EmuConfig::default())).collect(),
            lang: "es".into(),
            last_version: String::new(),
            pad_map: BTreeMap::new(),
            box_view: "3d".into(),
            downloads_url: String::new(),
            auto_extract: true,
            auto_fetch: true,
            showcase: 5,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Profile {
    pub name: String,
    pub color: u8,
    pub photo: Option<String>,
}

impl Default for Profile {
    fn default() -> Self {
        Self { name: "Jugador 1".into(), color: 0, photo: None }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Data {
    pub settings: Settings,
    pub library: Vec<Game>,
    pub stats: BTreeMap<String, Stat>,
    pub favorites: BTreeSet<String>,
    pub profile: Profile,
    pub game_opts: BTreeMap<String, GameOpts>,
    /// Descripción, ESRB, fecha… de LaunchBox Games DB, por id de juego.
    #[serde(default)]
    pub meta: BTreeMap<String, crate::metadata::GameMeta>,
    /// Descripciones traducidas al español (id del juego → texto), hechas con el traductor sin internet.
    #[serde(default)]
    pub meta_es: BTreeMap<String, String>,
    /// Juegos cuyos metadatos escribió el usuario a mano: las descargas no los cambian.
    #[serde(default)]
    pub meta_manual: BTreeSet<String>,
    /// Calificación y estado de cada juego (id → datos).
    #[serde(default)]
    pub user: BTreeMap<String, UserGame>,
    /// Historial de sesiones de juego, de la más vieja a la más nueva.
    #[serde(default)]
    pub sessions: Vec<Session>,
}

impl Data {
    pub fn file(dir: &Path) -> PathBuf {
        dir.join("retrobox.json")
    }

    /// Carga los datos; si el archivo no existe o está dañado, empieza de cero (y guarda copia del dañado).
    pub fn load(dir: &Path) -> Self {
        let f = Self::file(dir);
        let mut data: Data = match std::fs::read_to_string(&f) {
            Ok(s) => serde_json::from_str(&s).unwrap_or_else(|_| {
                let _ = std::fs::copy(&f, dir.join("retrobox.dañado.json"));
                Data::default()
            }),
            Err(_) => Data::default(),
        };
        // Agrega emuladores nuevos que no estuvieran en un archivo viejo.
        for e in EMULATORS {
            data.settings.emulators.entry(e.key.to_string()).or_default();
        }
        data
    }

    /// Guarda de forma segura: escribe un temporal y lo renombra.
    pub fn save(&self, dir: &Path) -> Result<(), String> {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        let tmp = dir.join("retrobox.json.tmp");
        let s = serde_json::to_string_pretty(self).map_err(|e| e.to_string())?;
        std::fs::write(&tmp, s).map_err(|e| format!("No se pudo guardar: {e}"))?;
        std::fs::rename(&tmp, Self::file(dir)).map_err(|e| format!("No se pudo guardar: {e}"))
    }
}

/// Identificador estable de un juego a partir de su ruta (FNV-1a de 64 bits).
pub fn game_id(path: &str) -> String {
    let mut h: u64 = 0xcbf29ce484222325;
    for b in path.replace('\\', "/").to_lowercase().bytes() {
        h ^= b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    format!("{h:016x}")
}
