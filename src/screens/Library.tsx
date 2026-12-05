import { useMemo, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { api, fmtAgo, fmtTime } from "../api";
import { useApp } from "../state";
import { t } from "../i18n";
import { Cover, fitHeight, HeroCover } from "../components/Cover";
import { IconDownload, IconFolder, IconGrid, IconHeart, IconLeft, IconList, IconRight, IconSearch } from "../components/Icons";
import type { Game, GameStatus } from "../types";
import { STATUSES } from "../components/GameUser";
import { genresEs } from "../components/Meta";
import { Marquee } from "../components/Marquee";

type Sort = "az" | "rec" | "mas" | "new" | "rel";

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
  const { games, snap } = app;
  const stats = snap.data.stats;
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<Sort>("az");
  const [view, setView] = useState<"grid" | "list">("grid");
  const [favOnly, setFavOnly] = useState(false);
  const [genre, setGenre] = useState<string | null>(null);
  const [decade, setDecade] = useState<number | null>(null);
  const [status, setStatus] = useState<GameStatus | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const meta = snap.data.meta ?? {};
  const year = (g: Game) => parseInt(meta[g.id]?.release?.slice(0, 4) ?? "", 10) || 0;
  const genresOf = (g: Game) => (meta[g.id]?.genres ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  const [collapsed, setCollapsed] = useState(false);
  const lockUntil = useRef(0);
  // "Recientes" se oculta al bajar y reaparece solo al volver hasta arriba. Antes, al ocultarse la retícula
  // crecía, el scroll regresaba a 0 y volvía a aparecer: el scroll "saltaba" hacia arriba. Ahora:
  // - solo se oculta si después de ocultarse seguirá habiendo contenido para desplazarse;
  // - solo reaparece arriba del todo;
  // - durante la animación (0.5 s) se ignoran los cambios de scroll que ella misma provoca.
  const onGridScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    if (performance.now() < lockUntil.current) return;
    const room = el.scrollHeight - el.clientHeight;
    const next = collapsed ? el.scrollTop > 2 : el.scrollTop > 40 && room > 400;
    if (next !== collapsed) {
      lockUntil.current = performance.now() + 550;
      setCollapsed(next);
    }
  };
  const chipsRef = useRef<HTMLDivElement>(null);

  const secs = (g: Game) => stats[g.id]?.play_secs ?? 0;
  const last = (g: Game) => stats[g.id]?.last_played ?? 0;

  const played = useMemo(() => games.filter((g) => last(g) > 0).sort((a, b) => last(b) - last(a)), [games, stats]);
  const recents = played.length ? played.slice(0, 8) : [...games].sort((a, b) => b.added_at - a.added_at).slice(0, 8);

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
  const activeFilters = (genre ? 1 : 0) + (decade ? 1 : 0) + (status ? 1 : 0);
  const user = snap.data.user ?? {};
  const statusCount = (k: GameStatus) => games.filter((g) => (user[g.id]?.status ?? "") === k).length;

  const list = useMemo(() => {
    const ql = q.trim().toLowerCase();
    let l = games.filter((g) => (!app.sysFilter || g.system === app.sysFilter) && (!favOnly || app.isFav(g.id)) && (!ql || g.title.toLowerCase().includes(ql) || (app.sys(g.system)?.label.toLowerCase().includes(ql) ?? false))
      && (!genre || genresOf(g).includes(genre)) && (!decade || Math.floor(year(g) / 10) * 10 === decade)
      && (!status || (user[g.id]?.status ?? "") === status));
    if (sort === "az") l = [...l].sort((a, b) => a.title.localeCompare(b.title, "es"));
    if (sort === "rec") l = [...l].sort((a, b) => last(b) - last(a));
    if (sort === "mas") l = [...l].sort((a, b) => secs(b) - secs(a));
    if (sort === "new") l = [...l].sort((a, b) => b.added_at - a.added_at);
    // Por fecha de salida, de la más antigua a la más nueva; los que no tienen fecha van al final.
    if (sort === "rel") l = [...l].sort((a, b) => (meta[a.id]?.release || "9999").localeCompare(meta[b.id]?.release || "9999"));
    return l;
  }, [games, q, sort, favOnly, app.sysFilter, snap.data.favorites, stats, genre, decade, meta, status, user]);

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
  const sortOpts: [Sort, string][] = [["az", t("A–Z")], ["rec", t("Recientes")], ["mas", t("Más jugado")], ["new", t("Nuevos")], ["rel", t("Salida")]];

  return (
    <div className="library">
      <section className={`recents${collapsed ? " hidden" : ""}`} aria-hidden={collapsed}>
        <div className="section-head">
          <h2>{played.length ? t("Recientes") : t("Agregados recientemente")}</h2>
          <span className="muted">{played.length ? t("Por última vez jugado") : t("Aún no juegas ninguno")}</span>
        </div>
        <div className="recent-row">
          {hero.cover ? (
            <button className="bare lift hero-btn" data-game-id={hero.id} onClick={() => app.openGame(hero.id, recents.map((x) => x.id))} tabIndex={collapsed ? -1 : 0} aria-label={hero.title}>
              <HeroCover image={hero.cover} fmt={app.sys(hero.system)?.fmt ?? "ps2"} h={220} />
              <div className="hero-caption"><b><Marquee text={hero.title} /></b><span className="muted small">{last(hero) ? t("{time} jugadas · {ago}", { time: fmtTime(secs(hero)), ago: fmtAgo(last(hero)) }) : app.sys(hero.system)?.label}</span></div>
            </button>
          ) : (
            <button className="bare lift hero-btn" data-game-id={hero.id} onClick={() => app.openGame(hero.id, recents.map((x) => x.id))} tabIndex={collapsed ? -1 : 0} aria-label={hero.title}>
              <Cover id={hero.id} title={hero.title} fmt={app.sys(hero.system)?.fmt ?? "ps2"} h={220} image={null} />
              <div className="hero-caption"><b><Marquee text={hero.title} /></b><span className="muted small">{last(hero) ? t("{time} jugadas · {ago}", { time: fmtTime(secs(hero)), ago: fmtAgo(last(hero)) }) : app.sys(hero.system)?.label}</span></div>
            </button>
          )}
          {recents.slice(1).map((g) => (
            <button key={g.id} className="bare lift" data-game-id={g.id} onClick={() => app.openGame(g.id, recents.map((x) => x.id))} tabIndex={collapsed ? -1 : 0} aria-label={g.title}>
              <Cover id={g.id} title={g.title} fmt={app.sys(g.system)?.fmt ?? "ps2"} h={fitHeight(app.sys(g.system)?.fmt ?? "ps2", 280, 180)} image={g.cover} />
            </button>
          ))}
        </div>
      </section>

      <div className="toolbar">
        <h2>{t("Biblioteca completa")}</h2>
        <span className="muted">{list.length === 1 ? t("1 juego") : t("{n} juegos", { n: list.length })}</span>
        <button className={`chip${favOnly ? " on" : ""}`} onClick={() => setFavOnly(!favOnly)}><IconHeart size={14} filled />{t("Favoritos")}</button>
        <button className="chip" title={snap.data.settings.downloads_url || undefined} onClick={async () => {
          if (!snap.data.settings.downloads_url) { app.toast(t("Escribe el enlace de tu página de descargas en Ajustes → Biblioteca")); app.go("settings"); return; }
          try { await api.openDownloads(); } catch (e) { app.toast(String(e)); }
        }}><IconDownload size={14} />{t("Descargar juegos")}</button>
        <button className={`chip${filtersOpen || activeFilters ? " on" : ""}`} aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)}>
          {t("Filtros")}{activeFilters ? <small>{activeFilters}</small> : null}
        </button>
        <label className="pill search">
          <IconSearch size={16} />
          <span className="sr">{t("Buscar juego")}</span>
          <input id="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Buscar…")} />
        </label>
        <div className="pill seg">
          {sortOpts.map(([k, l]) => <button key={k} className={`chip${sort === k ? " on" : ""}`} onClick={() => setSort(k)}>{l}</button>)}
        </div>
        <div className="pill seg">
          <button className={`chip${view === "grid" ? " on" : ""}`} aria-label={t("Vista de cajas")} onClick={() => setView("grid")}><IconGrid size={16} /></button>
          <button className={`chip${view === "list" ? " on" : ""}`} aria-label={t("Vista de lista")} onClick={() => setView("list")}><IconList size={16} /></button>
        </div>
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

      <div className="pill sysrow">
        <button className="arr" aria-label={t("Ver consolas anteriores")} onClick={() => chipsRef.current?.scrollBy({ left: -280, behavior: "smooth" })}><IconLeft size={16} /></button>
        <div className="sys-chips nosb" ref={chipsRef} role="group" aria-label={t("Filtrar por consola")}>
          <button className={`chip${!app.sysFilter ? " on" : ""}`} onClick={() => app.setSysFilter(null)}>{t("Todas")} <small>{games.length}</small></button>
          {systemsPresent.map((s) => (
            <button key={s.id} className={`chip${app.sysFilter === s.id ? " on" : ""}`} onClick={() => app.setSysFilter(app.sysFilter === s.id ? null : s.id)}>{s.label} <small>{s.count}</small></button>
          ))}
        </div>
        <button className="arr" aria-label={t("Ver más consolas")} onClick={() => chipsRef.current?.scrollBy({ left: 280, behavior: "smooth" })}><IconRight size={16} /></button>
      </div>

      <div className="grid-scroll sc" onScroll={onGridScroll}>
        {!list.length && <div className="muted center pad">{t("No hay juegos con estos filtros.")}</div>}
        {view === "grid" ? (
          <div className="game-grid">
            {list.map((g, i) => {
              const fmt = app.sys(g.system)?.fmt ?? "ps2";
              return (
                <button key={g.id} className="bare slot" data-game-id={g.id} onClick={() => app.openGame(g.id, list.map((x) => x.id))} style={{ animationDelay: `${Math.min(i, 20) * 0.02}s` }}>
                  <div className="slot-box"><Cover id={g.id} title={g.title} fmt={fmt} h={fitHeight(fmt, 148, 166)} image={g.cover} /></div>
                  <span className="slot-title" title={g.title}>{app.isFav(g.id) && <span className="fav-dot" aria-label={t("Favorito")}><IconHeart size={11} filled /></span>}<Marquee text={g.title} mode="hover" className="slot-name" />{g.discs.length > 1 && <span className="disc-mini">{g.discs.length} CD</span>}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="game-list">
            {list.map((g) => (
              <div key={g.id} className="pill list-row">
                <button className="bare list-title" data-game-id={g.id} onClick={() => app.openGame(g.id, list.map((x) => x.id))}>{g.title}{g.discs.length > 1 ? ` · ${t("{n} discos", { n: g.discs.length })}` : ""}</button>
                <span className="muted">{app.sys(g.system)?.label}</span>
                <span className="muted">{fmtTime(secs(g))}</span>
                <span className="muted">{fmtAgo(last(g))}</span>
                <button className="btn pri small" onClick={() => app.launch(g.id)}>{t("Jugar")}</button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
