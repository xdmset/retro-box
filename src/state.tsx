import { tb } from "./i18n/backend";
import { setLang, t } from "./i18n";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, fmtTime, on } from "./api";
import type { EmuInfo, Game, GameOpts, GameStatus, Screen, Settings, Snapshot, SystemDef } from "./types";

interface Playing {
  id: string;
  emu: string;
  since: number;
}

interface Ctx {
  snap: Snapshot;
  games: Game[];
  sys: (id: string) => SystemDef | undefined;
  screen: Screen;
  go: (s: Screen) => void;
  current: Game | null;
  openGame: (id: string) => void;
  sysFilter: string | null;
  setSysFilter: (s: string | null) => void;
  toast: (msg: string) => void;
  toastMsg: string;
  playing: Playing | null;
  launch: (id: string) => Promise<void>;
  toggleFav: (id: string) => Promise<void>;
  isFav: (id: string) => boolean;
  saveSettings: (s: Settings) => Promise<void>;
  emulators: EmuInfo[];
  scan: () => Promise<void>;
  scanning: boolean;
  setGameOpts: (id: string, o: GameOpts) => Promise<void>;
  refresh: () => Promise<void>;
  setProfileLocal: (p: Partial<Snapshot["data"]["profile"]>) => void;
  updateGame: (g: Game) => void;
  /** Agrega descripciones traducidas (ya guardadas en el backend). */
  mergeMetaEs: (items: Record<string, string>) => void;
  /** Guarda calificación y estado de un juego. */
  setUserGame: (id: string, rating: number, status: GameStatus) => Promise<void>;
  powerOpen: boolean;
  setPowerOpen: (b: boolean) => void;
  focusedGame: string | null;
  setFocusedGame: (id: string | null) => void;
}

const AppCtx = createContext<Ctx | null>(null);

export function useApp(): Ctx {
  const c = useContext(AppCtx);
  if (!c) throw new Error("useApp fuera de AppProvider");
  return c;
}

export function AppProvider({ initial, children }: { initial: Snapshot; children: ReactNode }) {
  const [snap, setSnap] = useState(initial);
  // El idioma se fija antes de dibujar a los hijos, así todos los t("…") usan el actual.
  setLang(snap.data.settings.lang);
  const [screen, setScreen] = useState<Screen>("library");
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [sysFilter, setSysFilter] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState("");
  const [playing, setPlaying] = useState<Playing | null>(null);
  const [scanning, setScanning] = useState(false);
  const [powerOpen, setPowerOpen] = useState(false);
  const [focusedGame, setFocusedGame] = useState<string | null>(null);
  const toastTimer = useRef<number>(0);

  const toast = useCallback((msg: string) => {
    window.clearTimeout(toastTimer.current);
    setToastMsg(msg);
    toastTimer.current = window.setTimeout(() => setToastMsg(""), 3200);
  }, []);

  const refresh = useCallback(async () => setSnap(await api.getState()), []);

  // Eventos del backend: inicio y fin de partida.
  useEffect(() => {
    const un = [
      on<string>("game-started", () => {}),
      on<{ id: string; secs: number; error: string | null }>("game-ended", async (e) => {
        setPlaying(null);
        if (e.error) toast(tb(e.error));
        else toast(t("Sesión guardada: {time} jugados", { time: fmtTime(e.secs) }));
        await refresh();
      }),
    ];
    return () => { un.forEach((p) => p.then((f) => f())); };
  }, [refresh, toast]);

  const sysMap = useMemo(() => new Map(snap.systems.map((s) => [s.id, s])), [snap.systems]);

  const value: Ctx = {
    snap,
    games: snap.data.library,
    sys: (id) => sysMap.get(id),
    screen,
    go: (s) => setScreen(s),
    current: snap.data.library.find((g) => g.id === currentId) ?? null,
    openGame: (id) => { setCurrentId(id); setScreen("game"); },
    sysFilter,
    setSysFilter,
    toast,
    toastMsg,
    playing,
    launch: async (id) => {
      try {
        const emu = await api.launch(id);
        setPlaying({ id, emu, since: Date.now() });
      } catch (e) {
        toast(String(e));
      }
    },
    toggleFav: async (id) => {
      const fav = await api.toggleFavorite(id);
      setSnap((s) => ({ ...s, data: { ...s.data, favorites: fav ? [...s.data.favorites, id] : s.data.favorites.filter((f) => f !== id) } }));
      toast(fav ? t("Añadido a favoritos") : t("Quitado de favoritos"));
    },
    isFav: (id) => snap.data.favorites.includes(id),
    saveSettings: async (settings) => {
      setSnap((s) => ({ ...s, data: { ...s.data, settings } }));
      try {
        const emulators = await api.saveSettings(settings);
        setSnap((s) => ({ ...s, emulators }));
      } catch (e) {
        toast(String(e));
      }
    },
    emulators: snap.emulators,
    scan: async () => {
      setScanning(true);
      try {
        const games = await api.scan();
        setSnap((s) => ({ ...s, data: { ...s.data, library: games } }));
        toast(games.length === 1 ? t("Biblioteca actualizada: 1 juego") : games.length ? t("Biblioteca actualizada: {n} juegos", { n: games.length }) : t("No se encontraron juegos en tus carpetas"));
      } catch (e) {
        toast(String(e));
      } finally {
        setScanning(false);
      }
    },
    scanning,
    setGameOpts: async (id, o) => {
      await api.setGameOpts(id, o);
      setSnap((s) => ({ ...s, data: { ...s.data, game_opts: { ...s.data.game_opts, [id]: o } } }));
    },
    refresh,
    setProfileLocal: (p) => setSnap((s) => ({ ...s, data: { ...s.data, profile: { ...s.data.profile, ...p } } })),
    updateGame: (g) => setSnap((s) => ({ ...s, data: { ...s.data, library: s.data.library.map((x) => (x.id === g.id ? g : x)) } })),
    setUserGame: async (id, rating, status) => {
      try {
        const u = await api.setGameUser(id, rating, status);
        setSnap((s) => {
          const user = { ...(s.data.user ?? {}) };
          if (!u.rating && !u.status) delete user[id]; else user[id] = u;
          return { ...s, data: { ...s.data, user } };
        });
      } catch (e) {
        toast(String(e));
      }
    },
    mergeMetaEs: (items) => setSnap((s) => ({ ...s, data: { ...s.data, meta_es: { ...(s.data.meta_es ?? {}), ...items } } })),
    powerOpen,
    setPowerOpen,
    focusedGame,
    setFocusedGame,
  };

  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}
