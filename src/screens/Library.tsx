import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { api, fmtAgo, fmtTime } from "../api";
import { useEdges, useElementSize, usePersisted, useWindowSize } from "../hooks";
import { useApp } from "../state";
import { t } from "../i18n";
import { Cover, fitHeight, HeroCover } from "../components/Cover";
import { IconDice, IconDownload, IconFilter, IconFolder, IconGrid, IconHeart, IconLeft, IconList, IconRight, IconSearch, IconShelf } from "../components/Icons";
import { Menu } from "../components/Menu";
import { Shelf, type JumpHandle } from "../components/Shelf";
import { Surprise } from "../components/Surprise";
import { VirtualRows, type RowsHandle } from "../components/VirtualRows";
import type { Game, GameStatus } from "../types";
import { STATUSES } from "../components/GameUser";
import { genresEs } from "../components/Meta";
import { Marquee } from "../components/Marquee";

type Sort = "az" | "rec" | "mas" | "new" | "rel";
type View = "grid" | "shelf" | "list";

/** Lo que se recuerda al salir de la Biblioteca y volver (búsqueda, filtros, posición y último juego abierto). */
const memory = { q: "", favOnly: false, genre: null as string | null, decade: null as number | null, status: null as GameStatus | null, filtersOpen: false, scroll: 0,
  /** Último juego enfocado o abierto, si fue en "Recientes", y si se está volviendo de su ficha. */
  last: null as string | null, recent: false, returning: false };
/** Olvida la búsqueda y los filtros: quien elige una consola espera ver todos sus juegos. */
export function forgetFilters() {
  Object.assign(memory, { q: "", favOnly: false, genre: null, decade: null, status: null, scroll: 0, last: null, recent: false, returning: false });
}
function useMemory<K extends keyof typeof memory>(k: K) {
  const [v, set] = useState<(typeof memory)[K]>(memory[k]);
  useEffect(() => { memory[k] = v; }, [v]);
  return [v, set] as const;
}

/** Alto de cada fila: caja (170) + separación (8) + nombre (16). */
const SLOT_H = 196, SLOT_MIN = 156, GAP_X = 16, LIST_H = 54;
/** Relleno a los lados de la retícula (`.grid-scroll`), para que no se corten las sombras. */
const PAD_X = 32;
/** Primera letra para el índice; los que empiezan con número o símbolo van en "#". */
const letterOf = (title: string) => {
  const c = title.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim()[0]?.toUpperCase() ?? "#";
  return c >= "A" && c <= "Z" ? c : "#";
};

export function AddFolderButton({ label = t("Agregar carpeta de juegos"), primary = true }: { label?: string; primary?: boolean }) {
  const app = useApp();
  return (
    <button
      className={`btn${primary ? " pri" : ""}`}
      data-autofocus
      onClick={async () => {
        const dir = await open({ directory: true, multiple: false, title: t("Elige la carpeta donde están tus juegos") });
        if (typeof dir !== "string") return;
        const s = app.snap.data.settings;
        if (s.rom_dirs.includes(dir)) { app.toast(t("Esa carpeta ya está en tu biblioteca")); return; }
        await app.saveSettings({ ...s, rom_dirs: [...s.rom_dirs, dir] });
        await app.scan();
      }}
    >
      <IconFolder size={18} />{label}
    </button>
  );
}

export function Library() {
  const app = useApp();
  const { h: vh } = useWindowSize();
  const { games, snap } = app;
  const stats = snap.data.stats;
  const [q, setQ] = useMemory("q");
  const [sort, setSort] = usePersisted<Sort>("lib.sort", "az");
  const [view, setView] = usePersisted<View>("lib.view", "grid");
  const [favOnly, setFavOnly] = useMemory("favOnly");
  const [genre, setGenre] = useMemory("genre");
  const [decade, setDecade] = useMemory("decade");
  const [status, setStatus] = useMemory("status");
  const [filtersOpen, setFiltersOpen] = useMemory("filtersOpen");
  const [surprise, setSurprise] = useState(false);
  const meta = snap.data.meta ?? {};
  const year = (g: Game) => parseInt(meta[g.id]?.release?.slice(0, 4) ?? "", 10) || 0;
  const genresOf = (g: Game) => (meta[g.id]?.genres ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  const [collapsed, setCollapsed] = useState(() => memory.scroll > 40);
  const lockUntil = useRef(0);
  // "Recientes" se oculta al bajar y reaparece solo al volver hasta arriba. Antes, al ocultarse la retícula
  // crecía, el scroll regresaba a 0 y volvía a aparecer: el scroll "saltaba" hacia arriba. Ahora:
  // - solo se oculta si después de ocultarse seguirá habiendo contenido para desplazarse;
  // - solo reaparece arriba del todo;
  // - durante la animación (0.5 s) se ignoran los cambios de scroll que ella misma provoca.
  // - al terminar la animación se revisa otra vez, por si mientras tanto alguien siguió bajando.
  const recheck = useRef(0);
  const settle = useRef(() => {});
  settle.current = () => {
    const el = scroller.current;
    window.clearTimeout(recheck.current);
    if (!el) return;
    const wait = lockUntil.current - performance.now();
    if (wait > 0) { recheck.current = window.setTimeout(() => settle.current(), wait + 10); return; }
    const room = el.scrollHeight - el.clientHeight;
    const next = collapsed ? el.scrollTop > 2 : el.scrollTop > 40 && room > 400;
    if (next === collapsed) return;
    lockUntil.current = performance.now() + 550;
    setCollapsed(next);
  };
  useEffect(() => () => window.clearTimeout(recheck.current), []);
  const onGridScroll = (e: React.UIEvent<HTMLDivElement>) => { memory.scroll = e.currentTarget.scrollTop; settle.current(); };
  const [chipsRef, chips] = useEdges<HTMLDivElement>();
  const [scroller, box] = useElementSize<HTMLDivElement>();
  const rowsRef = useRef<RowsHandle>(null);
  const shelfRef = useRef<JumpHandle>(null);

  const secs = (g: Game) => stats[g.id]?.play_secs ?? 0;
  const last = (g: Game) => stats[g.id]?.last_played ?? 0;

  const played = useMemo(() => games.filter((g) => last(g) > 0).sort((a, b) => last(b) - last(a)), [games, stats]);
  const recents = useMemo(() => (played.length ? played.slice(0, 8) : [...games].sort((a, b) => b.added_at - a.added_at).slice(0, 8)), [played, games]);

  const systemsPresent = useMemo(() => {
    const count = new Map<string, number>();
    games.forEach((g) => count.set(g.system, (count.get(g.system) ?? 0) + 1));
    return snap.systems.filter((s) => count.has(s.id)).map((s) => ({ ...s, count: count.get(s.id)! }));
  }, [games, snap.systems]);

  // Géneros y décadas presentes en tu biblioteca (de los metadatos), con cuántos juegos tiene cada uno.
  const facets = useMemo(() => {
    const gen = new Map<string, number>();
    const dec = new Map<number, number>();
    games.forEach((g) => {
      genresOf(g).forEach((x) => gen.set(x, (gen.get(x) ?? 0) + 1));
      const y = year(g);
      if (y) dec.set(Math.floor(y / 10) * 10, (dec.get(Math.floor(y / 10) * 10) ?? 0) + 1);
    });
    return {
      genres: [...gen.entries()].sort((a, b) => b[1] - a[1]),
      decades: [...dec.entries()].sort((a, b) => a[0] - b[0]),
    };
  }, [games, meta]);
  // La consola elegida se ve siempre, aunque se haya elegido desde la pantalla de Consolas.
  useEffect(() => {
    const row = chipsRef.current, on = row?.querySelector<HTMLElement>(".chip.on");
    if (!row || !on) return;
    const a = row.getBoundingClientRect(), b = on.getBoundingClientRect();
    if (b.left < a.left + 24 || b.right > a.right - 24) row.scrollBy({ left: b.left + b.width / 2 - a.left - a.width / 2, behavior: "instant" });
  }, [app.sysFilter, systemsPresent.length]);
  const activeFilters = (genre ? 1 : 0) + (decade ? 1 : 0) + (status ? 1 : 0);
  const user = snap.data.user ?? {};
  const statusCount = (k: GameStatus) => games.filter((g) => (user[g.id]?.status ?? "") === k).length;

  const list = useMemo(() => {
    const ql = q.trim().toLowerCase();
    let l = games.filter((g) => (!app.sysFilter || g.system === app.sysFilter) && (!favOnly || app.isFav(g.id)) && (!ql || g.title.toLowerCase().includes(ql) || (app.sys(g.system)?.label.toLowerCase().includes(ql) ?? false))
      && (!genre || genresOf(g).includes(genre)) && (!decade || Math.floor(year(g) / 10) * 10 === decade)
      && (!status || (user[g.id]?.status ?? "") === status));
    // Un solo comparador: `localeCompare` crea uno nuevo en cada comparación.
    const names = new Intl.Collator("es", { numeric: true });
    if (sort === "az") l = [...l].sort((a, b) => names.compare(a.title, b.title));
    if (sort === "rec") l = [...l].sort((a, b) => last(b) - last(a));
    if (sort === "mas") l = [...l].sort((a, b) => secs(b) - secs(a));
    if (sort === "new") l = [...l].sort((a, b) => b.added_at - a.added_at);
    // Por fecha de salida, de la más antigua a la más nueva; los que no tienen fecha van al final.
    if (sort === "rel") l = [...l].sort((a, b) => (meta[a.id]?.release || "9999").localeCompare(meta[b.id]?.release || "9999"));
    return l;
  }, [games, q, sort, favOnly, app.sysFilter, snap.data.favorites, stats, genre, decade, meta, status, user]);

  const openGame = app.openGame;
  const open = useCallback((id: string) => { Object.assign(memory, { last: id, recent: false, returning: true }); openGame(id, list.map((x) => x.id)); }, [openGame, list]);
  const openRecent = (id: string) => { Object.assign(memory, { last: id, recent: true, returning: true, scroll: 0 }); openGame(id, recents.map((x) => x.id)); };
  // Al volver de una ficha, el foco va al último juego que se vio (con LB/RB pudo ser otro que el que se abrió),
  // en "Recientes" o en la retícula, según de dónde salió.
  const [back] = useState(() => ({ id: (memory.returning && app.current?.id) || memory.last, recent: memory.recent, now: memory.returning, top: memory.scroll }));
  useEffect(() => { memory.last = back.id; memory.returning = false; }, [back]);
  const isBack = (id: string, recent: boolean) => (back.id === id && back.recent === recent) || undefined;

  // Filas de la retícula o de la lista: solo se dibujan las que se ven.
  const cols = view === "grid" ? Math.max(1, Math.floor((box.w - PAD_X + GAP_X) / (SLOT_MIN + GAP_X))) : 1;
  const count = Math.ceil(list.length / cols);
  const heights = useMemo(() => Array.from({ length: count }, () => (view === "grid" ? SLOT_H : LIST_H)), [count, view]);

  // Se regresa a la misma altura, o a la fila del juego si quedó fuera de la vista. (El estante lo hace por su cuenta.)
  useEffect(() => {
    const el = scroller.current;
    if (!el || !box.w || view === "shelf" || !(back.top || back.now)) return;
    if (back.top) el.scrollTop = back.top;
    const i = back.now && !back.recent ? list.findIndex((g) => g.id === back.id) : -1;
    if (i >= 0) rowsRef.current?.reveal(Math.floor(i / cols));
    if (el.scrollTop > 40 && !collapsed) { lockUntil.current = performance.now() + 550; setCollapsed(true); }
  }, [box.w > 0]);
  // Con pocos juegos (otra consola, otra búsqueda) no hay a dónde desplazarse, y "Recientes" ya no volvería.
  useEffect(() => {
    const el = scroller.current;
    if (collapsed && el && box.w && el.scrollTop <= 2 && el.scrollHeight - el.clientHeight <= 2) setCollapsed(false);
  }, [collapsed, list, view, box.w, box.h]);
  // La entrada escalonada solo se ve al abrir la Biblioteca: no al volver de un juego ni cuando aparece una fila.
  const [fresh, setFresh] = useState(!back.id);
  useEffect(() => { const timer = window.setTimeout(() => setFresh(false), 900); return () => window.clearTimeout(timer); }, []);

  // Índice de letras (orden A–Z): con el mouse a la derecha, con LT/RT en el control.
  const letters = useMemo(() => {
    if (sort !== "az" || list.length < 36) return [];
    const out: { l: string; i: number }[] = [];
    list.forEach((g, i) => { const l = letterOf(g.title); if (!out.some((x) => x.l === l)) out.push({ l, i }); });
    return out;
  }, [list, sort]);
  const jump = (i: number, focus: boolean) => {
    // Con el control se salta directo: el foco tiene que llegar al juego, y su fila se dibuja hasta que se ve.
    if (view === "shelf") shelfRef.current?.jump(i, !focus); else rowsRef.current?.scrollToRow(Math.floor(i / cols), !focus);
    if (!focus) return;
    const id = list[i].id;
    let tries = 0;
    const land = () => {
      if (landing.current !== id) return;
      const el = scroller.current?.querySelector<HTMLElement>(`[data-game-id="${id}"]`);
      if (!el && tries++ < 20) { window.setTimeout(land, 30); return; }
      el?.focus({ preventScroll: true });
      landing.current = null;
    };
    landing.current = id;
    window.setTimeout(land, 20);
  };
  /** Juego al que se está saltando: si se vuelve a apretar el gatillo antes de llegar, se cuenta desde él. */
  const landing = useRef<string | null>(null);
  const live = useRef({ letters, list, jump });
  live.current = { letters, list, jump };
  useEffect(() => {
    const on = (e: Event) => {
      const { letters, list, jump } = live.current;
      if (letters.length < 2) return;
      const id = landing.current ?? (document.activeElement as HTMLElement | null)?.dataset.gameId;
      const cur = Math.max(0, list.findIndex((g) => g.id === id));
      const k = letters.findIndex((x) => x.l === letterOf(list[cur].title));
      jump(letters[(k + (e as CustomEvent<number>).detail + letters.length) % letters.length].i, true);
    };
    window.addEventListener("rb-letter", on);
    return () => window.removeEventListener("rb-letter", on);
  }, []);

  if (!snap.data.settings.rom_dirs.length) {
    return (
      <div className="empty">
        <span className="eyebrow">{t("BIENVENIDO A RETRO BOX")}</span>
        <h1>{t("Agrega tu carpeta de juegos")}</h1>
        <p>{t("Retro Box busca tus ROMs, reconoce la consola de cada una (también por el nombre de la carpeta, como \"PS2\" o \"SNES\") y arma tu biblioteca. Todo se queda en tu PC.")}</p>
        <AddFolderButton />
      </div>
    );
  }
  if (!games.length) {
    return (
      <div className="empty">
        <h1>{t("No encontré juegos todavía")}</h1>
        <p>{t("Revisa que tus carpetas tengan ROMs ({exts}) y vuelve a escanear.", { exts: ".nes, .sfc, .gba, .z64, .iso, .cue, .chd, .rvz, .cso…" })}</p>
        <div className="row">
          <button className="btn pri" data-autofocus disabled={app.scanning} onClick={app.scan}>{app.scanning ? t("Escaneando…") : t("Escanear de nuevo")}</button>
          <AddFolderButton label={t("Agregar otra carpeta")} primary={false} />
        </div>
      </div>
    );
  }

  const hero = recents[0];
  // El estante necesita la altura completa: ahí "Recientes" no se muestra.
  const hidden = collapsed || view === "shelf";
  // En pantallas bajitas (laptops) "Recientes" se encoge para que abajo quepa una fila completa con sus nombres.
  const heroH = Math.round(Math.min(220, Math.max(140, 220 - (860 - vh) * 0.72)));
  const showLetters = letters.length > 0 && box.h > letters.length * 11;
  const sortOpts: [Sort, string][] = [["az", t("A–Z")], ["rec", t("Recientes")], ["mas", t("Más jugado")], ["new", t("Nuevos")], ["rel", t("Salida")]];

  // De cualquier otra pantalla el control regresa al juego en el que estaba, no solo al último que abrió.
  const remember = (e: React.FocusEvent) => {
    const el = e.target as HTMLElement;
    if (el.dataset.gameId) Object.assign(memory, { last: el.dataset.gameId, recent: !!el.closest(".recent-row") });
  };

  return (
    <div className="library" onFocus={remember}>
      <section className={`recents${hidden ? " hidden" : ""}`} aria-hidden={hidden}>
        <div className="section-head">
          <h2>{played.length ? t("Recientes") : t("Agregados recientemente")}</h2>
          <span className="muted">{played.length ? t("Por última vez jugado") : t("Aún no juegas ninguno")}</span>
        </div>
        <div className="recent-row" style={{ height: heroH + 78 }}>
          {hero.cover ? (
            <button className="bare lift hero-btn" data-game-id={hero.id} data-autofocus={isBack(hero.id, true)} onClick={() => openRecent(hero.id)} tabIndex={hidden ? -1 : 0} aria-label={hero.title}>
              <HeroCover image={hero.cover} h={heroH} />
              <div className="hero-caption"><b><Marquee text={hero.title} /></b><span className="muted small">{last(hero) ? t("{time} jugadas · {ago}", { time: fmtTime(secs(hero)), ago: fmtAgo(last(hero)) }) : app.sys(hero.system)?.label}</span></div>
            </button>
          ) : (
            <button className="bare lift hero-btn" data-game-id={hero.id} data-autofocus={isBack(hero.id, true)} onClick={() => openRecent(hero.id)} tabIndex={hidden ? -1 : 0} aria-label={hero.title}>
              <Cover id={hero.id} title={hero.title} fmt={app.sys(hero.system)?.fmt ?? "ps2"} h={heroH} image={null} />
              <div className="hero-caption"><b><Marquee text={hero.title} /></b><span className="muted small">{last(hero) ? t("{time} jugadas · {ago}", { time: fmtTime(secs(hero)), ago: fmtAgo(last(hero)) }) : app.sys(hero.system)?.label}</span></div>
            </button>
          )}
          {recents.slice(1).map((g) => (
            <button key={g.id} className="bare lift" data-game-id={g.id} data-autofocus={isBack(g.id, true)} onClick={() => openRecent(g.id)} tabIndex={hidden ? -1 : 0} aria-label={g.title}>
              <Cover id={g.id} title={g.title} fmt={app.sys(g.system)?.fmt ?? "ps2"} h={fitHeight(app.sys(g.system)?.fmt ?? "ps2", heroH * 1.27, Math.round(heroH * 0.82))} image={g.cover} />
            </button>
          ))}
        </div>
      </section>

      <div className="toolbar">
        <h2>{t("Biblioteca completa")}</h2>
        <span className="muted">{list.length === 1 ? t("1 juego") : t("{n} juegos", { n: list.length })}</span>
        <button className={`chip${favOnly ? " on" : ""}`} aria-label={t("Favoritos")} title={t("Favoritos")} aria-pressed={favOnly} onClick={() => setFavOnly(!favOnly)}><IconHeart size={14} filled /><span className="lbl">{t("Favoritos")}</span></button>
        <button className="chip surprise-btn" disabled={!list.length} aria-label={t("Sorpréndeme")} title={t("Elige un juego al azar")} onClick={() => setSurprise(true)}><IconDice size={16} /><span className="lbl">{t("Sorpréndeme")}</span></button>
        <button className="chip" aria-label={t("Descargar juegos")} title={snap.data.settings.downloads_url || t("Descargar juegos")} onClick={async () => {
          if (!snap.data.settings.downloads_url) { app.toast(t("Escribe el enlace de tu página de descargas en Ajustes → Biblioteca")); app.go("settings"); return; }
          try { await api.openDownloads(); } catch (e) { app.toast(String(e)); }
        }}><IconDownload size={14} /><span className="lbl">{t("Descargar juegos")}</span></button>
        <button className={`chip${filtersOpen || activeFilters ? " on" : ""}`} aria-expanded={filtersOpen} aria-label={t("Filtros")} title={t("Filtros")} onClick={() => setFiltersOpen(!filtersOpen)}>
          <IconFilter size={15} /><span className="lbl">{t("Filtros")}</span>{activeFilters ? <small>{activeFilters}</small> : null}
        </button>
        <label className="pill search">
          <IconSearch size={16} />
          <span className="sr">{t("Buscar juego")}</span>
          <input id="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Buscar…")} />
        </label>
      </div>

      {filtersOpen && (
        <div className="pill filters">
          <div className="filter-group">
            <span className="muted small">{t("Estado")}</span>
            <div className="filter-chips">
              <button className={`chip${!status ? " on" : ""}`} onClick={() => setStatus(null)}>{t("Todos")}</button>
              {STATUSES.map((st) => {
                const n = statusCount(st.key);
                return n ? (
                  <button key={st.key} className={`chip status-chip${status === st.key ? " on" : ""}`} style={{ "--st": st.color } as React.CSSProperties} onClick={() => setStatus(status === st.key ? null : st.key)}>
                    <span className="dot" />{t(st.label)} <small>{n}</small>
                  </button>
                ) : null;
              })}
            </div>
          </div>
          {!facets.genres.length && !facets.decades.length ? (
            <p className="muted small">{t("Para filtrar por género y fecha de salida, primero descarga los metadatos en Ajustes → Metadatos.")}</p>
          ) : (
            <>
              <div className="filter-group">
                <span className="muted small">{t("Género")}</span>
                <div className="filter-chips">
                  <button className={`chip${!genre ? " on" : ""}`} onClick={() => setGenre(null)}>{t("Todos")}</button>
                  {facets.genres.map(([g, n]) => (
                    <button key={g} className={`chip${genre === g ? " on" : ""}`} onClick={() => setGenre(genre === g ? null : g)}>{genresEs(g)} <small>{n}</small></button>
                  ))}
                </div>
              </div>
              <div className="filter-group">
                <span className="muted small">{t("Salida")}</span>
                <div className="filter-chips">
                  <button className={`chip${!decade ? " on" : ""}`} onClick={() => setDecade(null)}>{t("Todas")}</button>
                  {facets.decades.map(([d, n]) => (
                    <button key={d} className={`chip${decade === d ? " on" : ""}`} onClick={() => setDecade(decade === d ? null : d)}>{t("Años {d}", { d: String(d).slice(2) })} <small>{n}</small></button>
                  ))}
                </div>
              </div>
              {activeFilters > 0 && <button className="chip" onClick={() => { setGenre(null); setDecade(null); setStatus(null); }}>{t("Quitar filtros")}</button>}
            </>
          )}
        </div>
      )}

      <div className="toolrow">
      <Menu label={t("Orden")} value={sort} options={sortOpts} onChange={setSort} />
      <div className="pill seg views">
        <button className={`chip${view === "grid" ? " on" : ""}`} aria-label={t("Vista de cajas")} title={t("Vista de cajas")} onClick={() => setView("grid")}><IconGrid size={16} /></button>
        <button className={`chip${view === "shelf" ? " on" : ""}`} aria-label={t("Vista de estante")} title={t("Vista de estante")} onClick={() => setView("shelf")}><IconShelf size={16} /></button>
        <button className={`chip${view === "list" ? " on" : ""}`} aria-label={t("Vista de lista")} title={t("Vista de lista")} onClick={() => setView("list")}><IconList size={16} /></button>
      </div>
      <div className="pill sysrow">
        <button className="arr" aria-label={t("Ver consolas anteriores")} onClick={() => chipsRef.current?.scrollBy({ left: -280, behavior: "smooth" })}><IconLeft size={16} /></button>
        <div className="sys-chips fade-x nosb" ref={chips} role="group" aria-label={t("Filtrar por consola")}>
          <button className={`chip${!app.sysFilter ? " on" : ""}`} onClick={() => app.setSysFilter(null)}>{t("Todas")} <small>{games.length}</small></button>
          {systemsPresent.map((s) => (
            <button key={s.id} className={`chip${app.sysFilter === s.id ? " on" : ""}`} onClick={() => app.setSysFilter(app.sysFilter === s.id ? null : s.id)}>{s.label} <small>{s.count}</small></button>
          ))}
        </div>
        <button className="arr" aria-label={t("Ver más consolas")} onClick={() => chipsRef.current?.scrollBy({ left: 280, behavior: "smooth" })}><IconRight size={16} /></button>
      </div>
      </div>

      <div className={`grid-wrap${showLetters ? " indexed" : ""}`}>
        <div className="grid-scroll sc" ref={scroller} onScroll={onGridScroll}>
          {!list.length && (
            <div className="col center pad no-games">
              <span className="muted">{t("No hay juegos con estos filtros.")}</span>
              <button className="btn" onClick={() => { setQ(""); setFavOnly(false); setGenre(null); setDecade(null); setStatus(null); app.setSysFilter(null); }}>{t("Quitar filtros")}</button>
            </div>
          )}
          {view === "shelf" ? (
            <Shelf list={list} scroller={scroller} onOpen={open} back={back} handle={shelfRef} />
          ) : box.w > 0 && (
            <VirtualRows key={view} heights={heights} gap={view === "grid" ? 20 : 6} scroller={scroller} handle={rowsRef} render={(row) => (view === "grid" ? (
              <div className="game-grid" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
                {list.slice(row * cols, (row + 1) * cols).map((g, k) => {
                  const fmt = app.sys(g.system)?.fmt ?? "ps2";
                  const i = row * cols + k;
                  return (
                    <button key={g.id} className={`bare slot${fresh && i < 40 ? " fresh" : ""}`} data-game-id={g.id} data-autofocus={isBack(g.id, false)} onClick={() => open(g.id)} style={fresh ? { animationDelay: `${Math.min(i, 20) * 0.02}s` } : undefined}>
                      <div className="slot-box"><Cover id={g.id} title={g.title} fmt={fmt} h={fitHeight(fmt, 148, 166)} image={g.cover} /></div>
                      <span className="slot-title" title={g.title}>{app.isFav(g.id) && <span className="fav-dot" aria-label={t("Favorito")}><IconHeart size={11} filled /></span>}<Marquee text={g.title} mode="hover" className="slot-name" />{g.discs.length > 1 && <span className="disc-mini">{g.discs.length} CD</span>}</span>
                    </button>
                  );
                })}
              </div>
            ) : ((g) => (
              <div className="pill list-row">
                <button className="bare list-title" data-game-id={g.id} data-autofocus={isBack(g.id, false)} onClick={() => open(g.id)}>{g.title}{g.discs.length > 1 ? ` · ${t("{n} discos", { n: g.discs.length })}` : ""}</button>
                <span className="muted">{app.sys(g.system)?.label}</span>
                <span className="muted">{fmtTime(secs(g))}</span>
                <span className="muted">{fmtAgo(last(g))}</span>
                <button className="btn pri small" onClick={() => app.launch(g.id)}>{t("Jugar")}</button>
              </div>
            ))(list[row]))} />
          )}
        </div>
        {showLetters && (
          <div className="letters" data-nonav aria-hidden="true">
            {letters.map((x) => <button key={x.l} tabIndex={-1} onClick={() => jump(x.i, false)}>{x.l}</button>)}
          </div>
        )}
      </div>
      {surprise && <Surprise games={list} onClose={() => setSurprise(false)} />}
    </div>
  );
}
