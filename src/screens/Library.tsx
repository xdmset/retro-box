import { useMemo, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { fmtAgo, fmtTime } from "../api";
import { useApp } from "../state";
import { Cover, fitHeight, HeroCover } from "../components/Cover";
import { IconFolder, IconGrid, IconHeart, IconLeft, IconList, IconRight, IconSearch } from "../components/Icons";
import type { Game } from "../types";

type Sort = "az" | "rec" | "mas" | "new";

export function AddFolderButton({ label = "Agregar carpeta de juegos", primary = true }: { label?: string; primary?: boolean }) {
  const app = useApp();
  return (
    <button
      className={`btn${primary ? " pri" : ""}`}
      data-autofocus
      onClick={async () => {
        const dir = await open({ directory: true, multiple: false, title: "Elige la carpeta donde están tus juegos" });
        if (typeof dir !== "string") return;
        const s = app.snap.data.settings;
        if (s.rom_dirs.includes(dir)) { app.toast("Esa carpeta ya está en tu biblioteca"); return; }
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
  const [collapsed, setCollapsed] = useState(false);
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

  const list = useMemo(() => {
    const ql = q.trim().toLowerCase();
    let l = games.filter((g) => (!app.sysFilter || g.system === app.sysFilter) && (!favOnly || app.isFav(g.id)) && (!ql || g.title.toLowerCase().includes(ql) || (app.sys(g.system)?.label.toLowerCase().includes(ql) ?? false)));
    if (sort === "az") l = [...l].sort((a, b) => a.title.localeCompare(b.title, "es"));
    if (sort === "rec") l = [...l].sort((a, b) => last(b) - last(a));
    if (sort === "mas") l = [...l].sort((a, b) => secs(b) - secs(a));
    if (sort === "new") l = [...l].sort((a, b) => b.added_at - a.added_at);
    return l;
  }, [games, q, sort, favOnly, app.sysFilter, snap.data.favorites, stats]);

  if (!snap.data.settings.rom_dirs.length) {
    return (
      <div className="empty">
        <span className="eyebrow">BIENVENIDO A RETRO BOX</span>
        <h1>Agrega tu carpeta de juegos</h1>
        <p>Retro Box busca tus ROMs, reconoce la consola de cada una (también por el nombre de la carpeta, como "PS2" o "SNES") y arma tu biblioteca. Todo se queda en tu PC.</p>
        <AddFolderButton />
      </div>
    );
  }
  if (!games.length) {
    return (
      <div className="empty">
        <h1>No encontré juegos todavía</h1>
        <p>Revisa que tus carpetas tengan ROMs (.nes, .sfc, .gba, .z64, .iso, .cue, .chd, .rvz, .cso…) y vuelve a escanear.</p>
        <div className="row">
          <button className="btn pri" data-autofocus disabled={app.scanning} onClick={app.scan}>{app.scanning ? "Escaneando…" : "Escanear de nuevo"}</button>
          <AddFolderButton label="Agregar otra carpeta" primary={false} />
        </div>
      </div>
    );
  }

  const hero = recents[0];
  const sortOpts: [Sort, string][] = [["az", "A–Z"], ["rec", "Recientes"], ["mas", "Más jugado"], ["new", "Nuevos"]];

  return (
    <div className="library">
      <section className={`recents${collapsed ? " hidden" : ""}`} aria-hidden={collapsed}>
        <div className="section-head">
          <h2>{played.length ? "Recientes" : "Agregados recientemente"}</h2>
          <span className="muted">{played.length ? "Por última vez jugado" : "Aún no juegas ninguno"}</span>
        </div>
        <div className="recent-row">
          {hero.cover ? (
            <button className="bare lift" data-game-id={hero.id} onClick={() => app.openGame(hero.id)} tabIndex={collapsed ? -1 : 0} aria-label={hero.title}>
              <HeroCover image={hero.cover} fmt={app.sys(hero.system)?.fmt ?? "ps2"} h={220} />
              <div className="hero-caption"><b>{hero.title}</b><span className="muted small">{last(hero) ? `${fmtTime(secs(hero))} jugadas · ${fmtAgo(last(hero))}` : app.sys(hero.system)?.label}</span></div>
            </button>
          ) : (
            <button className="bare lift" data-game-id={hero.id} onClick={() => app.openGame(hero.id)} tabIndex={collapsed ? -1 : 0} aria-label={hero.title}>
              <Cover id={hero.id} title={hero.title} fmt={app.sys(hero.system)?.fmt ?? "ps2"} h={220} image={null} />
              <div className="hero-caption"><b>{hero.title}</b><span className="muted small">{last(hero) ? `${fmtTime(secs(hero))} jugadas · ${fmtAgo(last(hero))}` : app.sys(hero.system)?.label}</span></div>
            </button>
          )}
          {recents.slice(1).map((g) => (
            <button key={g.id} className="bare lift" data-game-id={g.id} onClick={() => app.openGame(g.id)} tabIndex={collapsed ? -1 : 0} aria-label={g.title}>
              <Cover id={g.id} title={g.title} fmt={app.sys(g.system)?.fmt ?? "ps2"} h={fitHeight(app.sys(g.system)?.fmt ?? "ps2", 280, 180)} image={g.cover} />
            </button>
          ))}
        </div>
      </section>

      <div className="toolbar">
        <h2>Biblioteca completa</h2>
        <span className="muted">{list.length} juegos</span>
        <button className={`chip${favOnly ? " on" : ""}`} onClick={() => setFavOnly(!favOnly)}><IconHeart size={14} filled />Favoritos</button>
        <label className="pill search">
          <IconSearch size={16} />
          <span className="sr">Buscar juego</span>
          <input id="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar…" />
        </label>
        <div className="pill seg">
          {sortOpts.map(([k, l]) => <button key={k} className={`chip${sort === k ? " on" : ""}`} onClick={() => setSort(k)}>{l}</button>)}
        </div>
        <div className="pill seg">
          <button className={`chip${view === "grid" ? " on" : ""}`} aria-label="Vista de cajas" onClick={() => setView("grid")}><IconGrid size={16} /></button>
          <button className={`chip${view === "list" ? " on" : ""}`} aria-label="Vista de lista" onClick={() => setView("list")}><IconList size={16} /></button>
        </div>
      </div>

      <div className="pill sysrow">
        <button className="arr" aria-label="Ver consolas anteriores" onClick={() => chipsRef.current?.scrollBy({ left: -280, behavior: "smooth" })}><IconLeft size={16} /></button>
        <div className="sys-chips nosb" ref={chipsRef} role="group" aria-label="Filtrar por consola">
          <button className={`chip${!app.sysFilter ? " on" : ""}`} onClick={() => app.setSysFilter(null)}>Todas <small>{games.length}</small></button>
          {systemsPresent.map((s) => (
            <button key={s.id} className={`chip${app.sysFilter === s.id ? " on" : ""}`} onClick={() => app.setSysFilter(app.sysFilter === s.id ? null : s.id)}>{s.label} <small>{s.count}</small></button>
          ))}
        </div>
        <button className="arr" aria-label="Ver más consolas" onClick={() => chipsRef.current?.scrollBy({ left: 280, behavior: "smooth" })}><IconRight size={16} /></button>
      </div>

      <div className="grid-scroll sc" onScroll={(e) => { const h = e.currentTarget.scrollTop > 24; if (h !== collapsed) setCollapsed(h); }}>
        {!list.length && <div className="muted center pad">No hay juegos con estos filtros.</div>}
        {view === "grid" ? (
          <div className="game-grid">
            {list.map((g, i) => {
              const fmt = app.sys(g.system)?.fmt ?? "ps2";
              return (
                <button key={g.id} className="bare slot" data-game-id={g.id} onClick={() => app.openGame(g.id)} style={{ animationDelay: `${Math.min(i, 20) * 0.02}s` }}>
                  <div className="slot-box"><Cover id={g.id} title={g.title} fmt={fmt} h={fitHeight(fmt, 148, 166)} image={g.cover} /></div>
                  <span className="slot-title" title={g.title}>{app.isFav(g.id) && <span className="fav-dot" aria-label="Favorito"><IconHeart size={11} filled /></span>}<span className="slot-name">{g.title}</span>{g.discs.length > 1 && <span className="disc-mini">{g.discs.length} CD</span>}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="game-list">
            {list.map((g) => (
              <div key={g.id} className="pill list-row">
                <button className="bare list-title" data-game-id={g.id} onClick={() => app.openGame(g.id)}>{g.title}{g.discs.length > 1 ? ` · ${g.discs.length} discos` : ""}</button>
                <span className="muted">{app.sys(g.system)?.label}</span>
                <span className="muted">{fmtTime(secs(g))}</span>
                <span className="muted">{fmtAgo(last(g))}</span>
                <button className="btn pri small" onClick={() => app.launch(g.id)}>Jugar</button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
