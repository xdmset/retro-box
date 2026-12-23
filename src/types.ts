// Tipos que comparten la interfaz y el backend (ver src-tauri/src/store.rs).

export interface Game {
  id: string;
  title: string;
  stem: string;
  system: string;
  path: string;
  size: number;
  region: string | null;
  added_at: number;
  cover: string | null;
  back: string | null;
  /** Todos los discos (vacío si es de un solo disco). */
  discs: string[];
}

export interface Stat {
  play_secs: number;
  last_played: number;
  launches: number;
}

export interface GameOpts {
  fullscreen: boolean;
  extra_args: string;
}

export interface EmuConfig {
  enabled: boolean;
  path: string;
  args: string;
}

export interface Settings {
  rom_dirs: string[];
  theme: "dark" | "light";
  scanlines: boolean;
  sounds: boolean;
  start_fullscreen: boolean;
  covers: { libretro: boolean; own: boolean };
  own_covers_dir: string | null;
  screenshots_dir: string | null;
  emulators: Record<string, EmuConfig>;
  /** Idioma de la interfaz. */
  lang: "es" | "en";
  /** Última versión abierta (para el aviso de novedades). */
  last_version: string;
  pad_map: Record<string, Record<string, string>>;
  /** Caja en la ficha del juego: "2d" (se gira con un botón) o "3d" (gira sola). */
  box_view: "2d" | "3d";
  /** Página de descargas que eligió el usuario. */
  downloads_url: string;
  /** Descomprimir .zip/.7z de juegos al escanear. */
  auto_extract: boolean;
  /** Bajar metadatos, portadas y contraportadas al encontrar juegos nuevos. */
  auto_fetch: boolean;
  /** Minutos sin usarse para que empiece la vitrina (0 = nunca). */
  showcase: number;
}

export interface Profile {
  name: string;
  color: number;
  photo: string | null;
}

export interface Data {
  settings: Settings;
  library: Game[];
  stats: Record<string, Stat>;
  favorites: string[];
  profile: Profile;
  game_opts: Record<string, GameOpts>;
  /** Metadatos de LaunchBox Games DB por id de juego. */
  meta: Record<string, GameMeta>;
  /** Descripciones traducidas al español (id del juego → texto). */
  meta_es: Record<string, string>;
  /** Juegos con metadatos escritos a mano. */
  meta_manual: string[];
  /** Calificación y estado de cada juego. */
  user: Record<string, UserGame>;
  /** Historial de sesiones (de la más vieja a la más nueva). */
  sessions: Session[];
}

export type GameStatus = "" | "pendiente" | "jugando" | "completado" | "en_espera" | "abandonado";

export interface UserGame {
  /** 0 a 5, de media en media estrella (0 = sin calificar). */
  rating: number;
  status: GameStatus;
}

export interface Session {
  id: string;
  /** Inicio (segundos desde 1970). */
  start: number;
  secs: number;
}

export interface GameMeta {
  name: string;
  overview: string;
  /** "M - Mature", "T - Teen"… vacío si no tiene. */
  esrb: string;
  /** "1998-03-29" o solo "1998". */
  release: string;
  genres: string;
  developer: string;
  publisher: string;
  players: number | null;
  rating: number | null;
  /** Imágenes en el CDN de LaunchBox (internas; la interfaz las pide con api.gameImages). */
  shots?: string[];
  back?: string | null;
  spine?: string | null;
  disc?: string | null;
  cart?: string | null;
  logo?: string | null;
  marquee?: string | null;
  fanart?: string | null;
}

/** Imágenes sueltas de un juego que se piden con `api.gameArt`. */
export type ArtKind = "spine" | "disc" | "cart" | "logo" | "marquee" | "fanart";

export interface SystemDef {
  id: string;
  label: string;
  family: string;
  handheld: boolean;
  fmt: string;
  libretro: string;
  emulator: string;
}

export interface EmuInfo {
  key: string;
  name: string;
  license: string;
  consoles: string;
  default_args: string;
  config: EmuConfig;
  found: string | null;
  /** ID de Flatpak (solo Linux), para ofrecer instalarlo si falta. */
  flatpak: string | null;
  /** Retro Box puede descargarlo desde Ajustes. */
  downloadable: boolean;
  /** Núcleo de libretro (variantes de RetroArch); vacío en los demás. */
  core: string;
  /** El núcleo está descargado. */
  core_ok: boolean;
}

export interface Snapshot {
  data: Data;
  systems: SystemDef[];
  emulators: EmuInfo[];
  data_dir: string;
  platform: "windows" | "linux" | "macos";
  console_images: Record<string, string>;
  bios: BiosStatus;
  /** Base de metadatos: sin bajar, de una versión anterior (sin discos, cartuchos ni logotipos) o al día. */
  meta_base: "no" | "vieja" | "lista";
}

export interface BiosSlot {
  label: string;
  /** "ok": BIOS de esa región · "respaldo": usa la de otra región · "falta" · "opcional": falta, pero no es obligatoria */
  status: "ok" | "respaldo" | "falta" | "opcional";
  detail: string;
}

export interface BiosStatus {
  ps1: BiosSlot[];
  ps2: BiosSlot[];
  /** Saturn, Dreamcast, Naomi, Neo Geo y Xbox. */
  others: { id: string; name: string; slots: BiosSlot[] }[];
}

export interface Shot {
  path: string;
  modified: number;
  name: string;
}

export type Screen = "library" | "journal" | "game" | "settings" | "profile" | "players" | "consoles";

/** Cómo recibe el control cada emulador. */
export interface EmuControl {
  key: string;
  name: string;
  consoles: string;
  /** "auto": lo detecta solo · "retrobox": Retro Box lo configura · "manual": se asigna en el emulador. */
  mode: "auto" | "retrobox" | "manual";
  ready: boolean | null;
  found: boolean;
}
