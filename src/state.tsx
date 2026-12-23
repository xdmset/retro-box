import { tb } from "./i18n/backend";
import { setLang, t } from "./i18n";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { api, fmtTime, on } from "./api";
import { releaseEngine } from "./box3d";
import { play, setSounds } from "./sound";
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
}

const AppCtx = createContext<Ctx | null>(null);

export function useApp(): Ctx {
  const c = useContext(AppCtx);
  if (!c) throw new Error("useApp fuera de AppProvider");
  return c;
}

// Los avisos viven fuera del contexto: mostrar uno no vuelve a dibujar toda la app.
let toastMsg = "";
let toastTimer = 0;
const toastSubs = new Set<() => void>();
function setToast(msg: string) { toastMsg = msg; toastSubs.forEach((f) => f()); }
function toast(msg: string) {
  window.clearTimeout(toastTimer);
  setToast(msg);
  toastTimer = window.setTimeout(() => setToast(""), Math.min(6000, 2600 + msg.length * 28));
}
/** Aviso que se está mostrando ("" = ninguno). */
export function useToast(): string {
  return useSyncExternalStore((f) => { toastSubs.add(f); return () => { toastSubs.delete(f); }; }, () => toastMsg);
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
  const [playing, setPlaying] = useState<Playing | null>(null);
  const [scanning, setScanning] = useState(false);
  const [powerOpen, setPowerOpen] = useState(false);
  const snapRef = useRef(snap);
  snapRef.current = snap;

  // Todo cambio hecho aquí pasa por `change`: si ocurre uno mientras llega el estado completo del
  // backend, ese estado ya es viejo y se pide otra vez (si no, el cambio se perdería en pantalla).
  const changes = useRef(0);
  const change = useCallback((f: (s: Snapshot) => Snapshot) => { changes.current++; setSnap(f); }, []);
  // Los ajustes se guardan uno a la vez y en orden: cada guardado los manda todos, y si el más viejo
  // llegara al último borraría lo nuevo.
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  const refresh = useCallback(async () => {
    for (;;) {
      const n = changes.current;
      await saving.current;
      const s = await api.getState();
      if (n === changes.current) { setSnap(s); return; }
    }
  }, []);
  /** Juegos que se están abriendo. */
  const launching = useRef(new Set<string>());
  const settings = snap.data.settings;
  useLayoutEffect(() => { setSounds(settings.sounds); }, [settings.sounds]);

  // Eventos del backend: inicio y fin de partida.
  useEffect(() => {
    const un = [
      // También cubre los juegos en línea, que no pasan por `launch`.
      on<string>("game-started", (id) => {
        const { data, systems, emulators } = snapRef.current;
        const emu = systems.find((x) => x.id === data.library.find((g) => g.id === id)?.system)?.emulator;
        setPlaying({ id, emu: emulators.find((e) => e.key === emu)?.name ?? t("El emulador"), since: Date.now() });
      }),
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
  }, [refresh]);

  // La memoria de video es para el emulador mientras se juega.
  useEffect(() => { if (playing) releaseEngine(); }, [playing]);

  // La base de una versión anterior no trae discos, cartuchos ni logotipos: se renueva sola una vez,
  // si se permite bajar datos automáticamente.
  const wantsBase = snap.meta_base === "vieja" && settings.auto_fetch && snap.data.library.length > 0;
  useEffect(() => {
    if (!wantsBase) return;
    const timer = window.setTimeout(async () => {
      toast(t("Actualizando la base de juegos en segundo plano (110 MB): trae discos, cartuchos y logotipos reales…"));
      try {
        await api.downloadMetadata(false);
        await refresh();
        toast(t("Listo: tus juegos ya muestran sus discos, cartuchos y logotipos reales"));
      } catch { /* sin internet: se intenta la próxima vez */ }
    }, 9000);
    return () => window.clearTimeout(timer);
  }, [wantsBase, refresh]);

  const sysMap = useMemo(() => new Map(snap.systems.map((s) => [s.id, s])), [snap.systems]);

  const byId = useMemo(() => new Map(snap.data.library.map((g) => [g.id, g])), [snap.data.library]);
  const favs = useMemo(() => new Set(snap.data.favorites), [snap.data.favorites]);

  const value = useMemo<Ctx>(() => ({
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
    current: (currentId && byId.get(currentId)) || null,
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
      const find = (id: string) => byId.get(id) ?? null;
      return { prev: find(browse[(i - 1 + browse.length) % browse.length]), next: find(browse[(i + 1) % browse.length]) };
    })(),
    sysFilter,
    setSysFilter,
    toast,
    playing,
    launch: async (id) => {
      // Con doble clic llegan dos: el segundo no cuenta.
      if (launching.current.has(id) || playing) return;
      launching.current.add(id);
      const slow = window.setTimeout(() => toast(t("Abriendo {title}…", { title: byId.get(id)?.title ?? "" })), 1200);
      try {
        play("launch");
        const emu = await api.launch(id);
        // "En juego" lo enciende y lo apaga el backend (`game-started` y `game-ended`): si el emulador se
        // cierra al instante, esta respuesta llega después y no debe volver a encenderlo.
        setPlaying((p) => (p?.id === id ? { ...p, emu } : p));
      } catch (e) {
        toast(String(e));
      } finally {
        window.clearTimeout(slow);
        launching.current.delete(id);
      }
    },
    toggleFav: async (id) => {
      const fav = await api.toggleFavorite(id);
      play(fav ? "fav" : "back");
      change((s) => ({ ...s, data: { ...s.data, favorites: fav ? [...s.data.favorites, id] : s.data.favorites.filter((f) => f !== id) } }));
      toast(fav ? t("Añadido a favoritos") : t("Quitado de favoritos"));
    },
    isFav: (id) => favs.has(id),
    saveSettings: async (settings) => {
      change((s) => ({ ...s, data: { ...s.data, settings } }));
      const job = saving.current.then(() => api.saveSettings(settings));
      saving.current = job.catch(() => {});
      try {
        const emulators = await job;
        change((s) => ({ ...s, emulators }));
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
        change((s) => ({ ...s, data: { ...s.data, library: games } }));
        toast(games.length === 1 ? t("Biblioteca actualizada: 1 juego") : games.length ? t("Biblioteca actualizada: {n} juegos", { n: games.length }) : t("No se encontraron juegos en tus carpetas"));
        // Juegos nuevos: se bajan solos sus metadatos, portadas y contraportadas (si está activado).
        const nuevos = games.filter((g) => !before.has(g.id)).length;
        if (nuevos && snap.data.settings.auto_fetch) {
          (async () => {
            toast(t("Buscando datos y portadas de {n} juegos nuevos…", { n: nuevos }));
            try { await api.downloadMetadata(false); } catch { /* sin internet: se intenta la próxima vez */ }
            try { if (snap.data.settings.covers.libretro) await api.downloadCovers(); } catch { /* idem */ }
            try { await api.downloadMissingBacks(); } catch { /* idem */ }
            await refresh();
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
      change((s) => ({ ...s, data: { ...s.data, game_opts: { ...s.data.game_opts, [id]: o } } }));
    },
    refresh,
    setProfileLocal: (p) => change((s) => ({ ...s, data: { ...s.data, profile: { ...s.data.profile, ...p } } })),
    updateGame: (g) => change((s) => ({ ...s, data: { ...s.data, library: s.data.library.map((x) => (x.id === g.id ? g : x)) } })),
    setUserGame: async (id, rating, status) => {
      try {
        const u = await api.setGameUser(id, rating, status);
        change((s) => {
          const user = { ...(s.data.user ?? {}) };
          if (!u.rating && !u.status) delete user[id]; else user[id] = u;
          return { ...s, data: { ...s.data, user } };
        });
      } catch (e) {
        toast(String(e));
      }
    },
    mergeMetaEs: (items) => change((s) => ({ ...s, data: { ...s.data, meta_es: { ...(s.data.meta_es ?? {}), ...items } } })),
    powerOpen,
    setPowerOpen,
  }), [snap, sysMap, byId, favs, screen, browse, currentId, sysFilter, playing, scanning, powerOpen, refresh]);

  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}
