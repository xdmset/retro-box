import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { BiosStatus, EmuInfo, Game, GameOpts, Settings, Shot, Snapshot } from "./types";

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
  removeBios: (system: "ps1" | "ps2") => invoke<BiosStatus>("remove_bios", { system }),
  screenshots: () => invoke<Shot[]>("list_screenshots"),
  downloadMetadata: (force = false) => invoke<{ found: number; total: number }>("download_metadata", { force }),
  pads: () => invoke<{ id: number; name: string; guid: string }[]>("get_pads"),
  quit: () => invoke<void>("quit_app"),
};

export function on<T>(event: string, cb: (payload: T) => void): Promise<UnlistenFn> {
  return listen<T>(event, (e) => cb(e.payload));
}

/** Convierte una ruta local en una URL que la ventana puede mostrar. */
export function fileUrl(path: string | null | undefined): string | null {
  return path ? convertFileSrc(path) : null;
}

/** "11 h 20 min" */
export function fmtTime(secs: number): string {
  if (secs < 60) return secs > 0 ? "< 1 min" : "Sin jugar";
  const m = Math.round(secs / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

/** "Hoy", "Ayer", "Hace 5 días" */
export function fmtAgo(ts: number): string {
  if (!ts) return "Nunca";
  const days = Math.floor((Date.now() / 1000 - ts) / 86400);
  const today = new Date().toDateString() === new Date(ts * 1000).toDateString();
  if (today) return "Hoy";
  if (days <= 1) return "Ayer";
  if (days < 30) return `Hace ${days} días`;
  return new Date(ts * 1000).toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" });
}
