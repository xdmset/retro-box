import { convertFileSrc, invoke as rawInvoke, type InvokeArgs } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { locale, t } from "./i18n";
import { tb } from "./i18n/backend";
import type { ArtKind, BiosStatus, EmuControl, EmuInfo, Game, GameMeta, GameOpts, GameStatus, UserGame, Settings, Shot, Snapshot } from "./types";

/** Llama al backend; sus errores (en español) llegan traducidos al idioma de la interfaz. */
function invoke<T>(cmd: string, args?: InvokeArgs): Promise<T> {
  return rawInvoke<T>(cmd, args).catch((e) => { throw tb(String(e)); });
}

/** Llamadas al backend de Rust. */
export const api = {
  getState: () => invoke<Snapshot>("get_state"),
  scan: () => invoke<Game[]>("scan_library"),
  saveSettings: (settings: Settings) => invoke<EmuInfo[]>("save_settings", { settings }),
  toggleFavorite: (id: string) => invoke<boolean>("toggle_favorite", { id }),
  setProfile: (name: string, color: number) => invoke<void>("set_profile", { name, color }),
  setProfilePhoto: (src: string | null) => invoke<string | null>("set_profile_photo", { src }),
  setGameOpts: (id: string, opts: GameOpts) => invoke<void>("set_game_opts", { id, opts }),
  setGameImage: (id: string, kind: "front" | "back", src: string | null) => invoke<Game>("set_game_image", { id, kind, src }),
  launch: (id: string) => invoke<string>("launch_game", { id }),
  downloadCovers: () => invoke<{ done: number; total: number; found: number; errors: string[] }>("download_covers"),
  downloadConsoleImages: () => invoke<Record<string, string>>("download_console_images"),
  installFlatpak: (key: string) => invoke<EmuInfo[]>("install_flatpak", { key }),
  importBios: (paths: string[]) => invoke<{ messages: string[]; errors: string[]; status: BiosStatus }>("import_bios", { paths }),
  removeBios: (system: string) => invoke<BiosStatus>("remove_bios", { system }),
  downloadEmulator: (key: string) => invoke<EmuInfo[]>("download_emulator", { key }),
  openUrl: (url: string) => invoke<void>("open_url", { url }),
  ps3Status: () => invoke<{ found: boolean; firmware: boolean }>("ps3_status"),
  ps3InstallFirmware: (pup: string) => invoke<void>("ps3_install_firmware", { pup }),
  screenshots: () => invoke<Shot[]>("list_screenshots"),
  /** `warning`: no se pudo renovar la base y se usó la que ya se tenía. */
  downloadMetadata: (force = false) => invoke<{ found: number; total: number; warning: string | null }>("download_metadata", { force }).then((r) => ({ ...r, warning: r.warning && tb(r.warning) })),
  coverCandidates: (id: string, query?: string) => invoke<{ name: string; url: string }[]>("cover_candidates", { id, query }),
  setCoverFromLibretro: (id: string, name: string) => invoke<Game>("set_cover_from_libretro", { id, name }),
  controlsStatus: () => invoke<EmuControl[]>("controls_status"),
  configureControls: () => invoke<EmuControl[]>("configure_controls"),
  openEmulator: (key: string) => invoke<void>("open_emulator", { key }),
  translatorStatus: () => invoke<{ ready: boolean; bytes: number }>("translator_status"),
  downloadTranslator: () => invoke<{ ready: boolean; bytes: number }>("download_translator"),
  saveTranslations: (items: Record<string, string>) => invoke<void>("save_translations", { items }),
  setGameUser: (id: string, rating: number, status: GameStatus) => invoke<UserGame>("set_game_user", { id, rating, status }),
  gameImages: (id: string) => invoke<string[]>("game_images", { id }),
  downloadMissingBacks: () => invoke<{ done: number; total: number; found: number; errors: string[] }>("download_missing_backs"),
  downloadBack: (id: string) => invoke<Game>("download_back", { id }),
  setGameMeta: (id: string, meta: GameMeta | null) => invoke<void>("set_game_meta", { id, meta }),
  gameArt: (id: string, kinds: ArtKind[]) => invoke<Partial<Record<ArtKind, string>>>("game_art", { id, kinds }),
  localSpines: () => invoke<Record<string, string>>("local_spines"),
  openDownloads: () => invoke<void>("open_downloads"),
  pads: () => invoke<{ id: number; name: string; guid: string }[]>("get_pads"),
  quit: () => invoke<void>("quit_app"),
};

export function on<T>(event: string, cb: (payload: T) => void): Promise<UnlistenFn> {
  return listen<T>(event, (e) => cb(e.payload));
}

/** Versión de las imágenes que se reemplazaron en el mismo archivo (para que la ventana no use la copia vieja). */
const bust: Record<string, number> = {};
export function bustImage(path: string | null | undefined) {
  if (path) bust[path] = Date.now();
}

/** Convierte una ruta local en una URL que la ventana puede mostrar. */
export function fileUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  const url = convertFileSrc(path);
  return bust[path] ? `${url}?v=${bust[path]}` : url;
}

/** Versión chica de una imagen local (ancho en px): las retículas no cargan la portada completa. */
export function thumbUrl(path: string | null | undefined, width: number): string | null {
  if (!path) return null;
  return `${convertFileSrc(path, "mini")}?w=${Math.ceil(width * Math.min(window.devicePixelRatio || 1, 2))}&v=${bust[path] ?? SESSION}`;
}
/** Si una miniatura no se pudo hacer (formato raro, archivo dañado…), su `<img>` pasa a la imagen original. */
export function watchThumbs() {
  const base = new URL(convertFileSrc("", "mini"), location.href).href;
  window.addEventListener("error", (e) => {
    const img = e.target;
    if (!(img instanceof HTMLImageElement) || !img.src.startsWith(base)) return;
    const path = decodeURIComponent(img.src.slice(base.length).split("?")[0]);
    img.src = fileUrl(path)!;
  }, true);
}

/** Las miniaturas se quedan en la memoria de la ventana, pero solo de esta sesión: al reabrir la app se piden de
 *  nuevo (ya hechas, del disco), por si la imagen original cambió. */
const SESSION = Date.now().toString(36);

/** "11 h 20 min" */
export function fmtTime(secs: number): string {
  if (secs < 60) return secs > 0 ? t("< 1 min") : t("Sin jugar");
  const m = Math.round(secs / 60);
  if (m < 60) return t("{m} min", { m });
  return t("{h} h {m} min", { h: Math.floor(m / 60), m: m % 60 });
}

/** "Hoy", "Ayer", "Hace 5 días" */
export function fmtAgo(ts: number): string {
  if (!ts) return t("Nunca");
  const days = Math.floor((Date.now() / 1000 - ts) / 86400);
  const today = new Date().toDateString() === new Date(ts * 1000).toDateString();
  if (today) return t("Hoy");
  if (days <= 1) return t("Ayer");
  if (days < 30) return t("Hace {n} días", { n: days });
  return new Date(ts * 1000).toLocaleDateString(locale(), { day: "numeric", month: "short", year: "numeric" });
}
