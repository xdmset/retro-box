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
  /** Regresa a la pantalla anterior (o a la Biblioteca). */
  back: () => void;
  canBack: boolean;
  current: Game | null;
  /** Abre la ficha de un juego. `list`: el orden para pasar al anterior/siguiente (lo que se estaba viendo). */
  openGame: (id: string, list?: string[]) => void;
  /** Juego anterior (-1) o siguiente (+1) de la lista con la que se abrió. */
  stepGame: (d: number) => void;
  /** Juegos vecinos en esa lista (para mostrar sus nombres en las flechas). */
  neighbors: { prev: Game | null; next: Game | null };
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
  // Historial de pantallas para "Atrás", y la lista de juegos con la que se abrió la ficha actual.
  const [, setHistory] = useState<Screen[]>([]);
  const [browse, setBrowse] = useState<string[]>([]);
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
      // Descompresión de juegos al escanear.
      on<{ done: number; total: number; name: string }>("extract-progress", (e) => {
        toast(e.done < e.total
          ? t("Descomprimiendo {k} de {n}: {name}", { k: e.done + 1, n: e.total, name: e.name })
          : e.total === 1 ? t("1 juego descomprimido") : t("{n} juegos descomprimidos", { n: e.total }));
      }),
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
    go: (s) => {
      if (s === screen) return;
      // A la Biblioteca (el inicio) se llega "limpio": no se guarda historial para volver.
      setHistory((h) => (s === "library" ? [] : [...h, screen].slice(-20)));
      setScreen(s);
    },
    back: () => {
      setHistory((h) => {
        const prev = h[h.length - 1] ?? "library";
        setScreen(prev === screen ? "library" : prev);
        return h.slice(0, -1);
      });
    },
    canBack: screen !== "library",
    current: snap.data.library.find((g) => g.id === currentId) ?? null,
    openGame: (id, list) => {
      if (list?.length) setBrowse(list);
      else setBrowse((b) => (b.includes(id) ? b : [...snap.data.library].sort((a, b2) => a.title.localeCompare(b2.title)).map((g) => g.id)));
      setCurrentId(id);
      if (screen !== "game") setHistory((h) => [...h, screen].slice(-20));
      setScreen("game");
    },
    stepGame: (d) => {
      if (!currentId || !browse.length) return;
      const i = browse.indexOf(currentId);
      const next = browse[(Math.max(0, i) + d + browse.length) % browse.length];
      if (next) setCurrentId(next);
    },
    neighbors: (() => {
      const i = currentId ? browse.indexOf(currentId) : -1;
      if (i < 0 || browse.length < 2) return { prev: null, next: null };
      const find = (id: string) => snap.data.library.find((g) => g.id === id) ?? null;
      return { prev: find(browse[(i - 1 + browse.length) % browse.length]), next: find(browse[(i + 1) % browse.length]) };
    })(),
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
        const before = new Set(snap.data.library.map((g) => g.id));
        const games = await api.scan();
        setSnap((s) => ({ ...s, data: { ...s.data, library: games } }));
        toast(games.length === 1 ? t("Biblioteca actualizada: 1 juego") : games.length ? t("Biblioteca actualizada: {n} juegos", { n: games.length }) : t("No se encontraron juegos en tus carpetas"));
        // Juegos nuevos: se bajan solos sus metadatos, portadas y contraportadas (si está activado).
        const nuevos = games.filter((g) => !before.has(g.id)).length;
        if (nuevos && snap.data.settings.auto_fetch) {
          (async () => {
            toast(t("Buscando datos y portadas de {n} juegos nuevos…", { n: nuevos }));
            try { await api.downloadMetadata(false); } catch { /* sin internet: se intenta la próxima vez */ }
            try { if (snap.data.settings.covers.libretro) await api.downloadCovers(); } catch { /* idem */ }
            try { await api.downloadMissingBacks(); } catch { /* idem */ }
            setSnap(await api.getState());
            toast(t("Listo: datos y portadas de tus juegos nuevos"));
          })();
        }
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
