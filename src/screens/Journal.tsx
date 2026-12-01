import { useEffect, useMemo, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { api, fileUrl, fmtAgo, fmtTime } from "../api";
import { useApp } from "../state";
import { Cover, gameColors } from "../components/Cover";
import { IconFolder, IconLeft, IconRight, IconX } from "../components/Icons";
import type { Game, Shot } from "../types";

function group(ts: number): string {
  const days = (Date.now() / 1000 - ts) / 86400;
  if (new Date(ts * 1000).toDateString() === new Date().toDateString()) return "Hoy";
  if (days < 7) return "Esta semana";
  if (days < 14) return "Hace dos semanas";
  if (days < 31) return "Este mes";
  return "Antes";
}

export function Journal() {
  const app = useApp();
  const { games, snap } = app;
  const stats = snap.data.stats;
  const rowRef = useRef<HTMLDivElement>(null);
  const [bgId, setBgId] = useState<string | null>(null);
  const [shots, setShots] = useState<Shot[]>([]);
  const [shotOpen, setShotOpen] = useState<Shot | null>(null);
  const [shotSort, setShotSort] = useState<"rec" | "name">("rec");

  const played: Game[] = useMemo(
    () => games.filter((g) => (stats[g.id]?.last_played ?? 0) > 0).sort((a, b) => stats[b.id].last_played - stats[a.id].last_played),
    [games, stats],
  );
  const total = Object.values(stats).reduce((a, s) => a + s.play_secs, 0);

  useEffect(() => {
    api.screenshots().then(setShots).catch(() => setShots([]));
  }, [snap.data.settings.screenshots_dir]);

  useEffect(() => {
    const close = () => setShotOpen(null);
    window.addEventListener("rb-close", close);
    return () => window.removeEventListener("rb-close", close);
  }, []);

  const bgGame = games.find((g) => g.id === bgId);
  const sortedShots = shotSort === "name" ? [...shots].sort((a, b) => a.name.localeCompare(b.name)) : shots;
  let lastGroup = "";

  return (
    <div className="journal">
      <div className="section-head">
        <h2 className="big">Juegos recientes</h2>
        <span className="muted">{fmtTime(total)} en total · {games.length} juegos · {snap.data.favorites.length} favoritos</span>
      </div>

      <div className="jrow-wrap" onMouseLeave={() => setBgId(null)}>
        <div className="jbg" aria-hidden="true">
          {bgGame && (
            <div key={bgGame.id} className="jbg-inner" style={{ background: `radial-gradient(ellipse at 65% 30%, ${gameColors(bgGame.id).fg}, ${gameColors(bgGame.id).bg} 60%, transparent 85%)` }}>
              {bgGame.cover
                ? <img src={fileUrl(bgGame.cover) ?? undefined} alt="" />
                : <div className="jbg-cover"><Cover id={bgGame.id} title={bgGame.title} fmt={app.sys(bgGame.system)?.fmt ?? "ps2"} h={620} /></div>}
            </div>
          )}
        </div>
        {!played.length ? (
          <div className="empty small">
            <h3>Todavía no has jugado nada</h3>
            <p>Cuando abras un juego desde Retro Box, aquí aparecerá con su tiempo jugado.</p>
          </div>
        ) : (
          <>
            <button className="arr round left" aria-label="Ver juegos anteriores" onClick={() => rowRef.current?.scrollBy({ left: -320, behavior: "smooth" })}><IconLeft size={18} /></button>
            <div className="jrow nosb" ref={rowRef}>
              {played.slice(0, 14).map((g, i) => {
                const st = stats[g.id];
                const gr = group(st.last_played);
                const show = gr !== lastGroup;
                lastGroup = gr;
                const fmt = app.sys(g.system)?.fmt ?? "ps2";
                const hover = () => setBgId(g.id);
                if (i === 0) {
                  const c = gameColors(g.id);
                  return (
                    <div key={g.id} className="jitem">
                      <span className="jgroup">{gr}</span>
                      <button className="card hero jc" data-game-id={g.id} style={{ background: c.bg }} onMouseEnter={hover} onFocus={hover} onClick={() => app.openGame(g.id)}>
                        {g.cover ? <img className="hero-img" src={fileUrl(g.cover) ?? undefined} alt="" /> : <div className="hero-sun" style={{ background: `repeating-linear-gradient(180deg, ${c.fg} 0 13px, transparent 13px 18px)` }} />}
                        <div className="hero-shade" />
                        <div className="hero-text"><span className="hero-title">{g.title}</span><span>{fmtTime(st.play_secs)} jugadas</span></div>
                      </button>
                    </div>
                  );
                }
                return (
                  <div key={g.id} className="jitem">
                    <span className="jgroup" style={{ visibility: show ? "visible" : "hidden" }}>{gr}</span>
                    <button className="bare jc-wrap" data-game-id={g.id} aria-label={g.title} onMouseEnter={hover} onFocus={hover} onClick={() => app.openGame(g.id)}>
                      <div className="jc"><Cover id={g.id} title={g.title} fmt={fmt} h={200} image={g.cover} /></div>
                      <span className="badge">{fmtTime(st.play_secs)}</span>
                    </button>
                  </div>
                );
              })}
            </div>
            <button className="arr round right" aria-label="Ver más juegos recientes" onClick={() => rowRef.current?.scrollBy({ left: 320, behavior: "smooth" })}><IconRight size={18} /></button>
          </>
        )}
      </div>

      <div className="section-head left">
        <h2>Capturas</h2>
        {shots.length > 0 && (
          <button className="chip sort-btn" onClick={() => setShotSort(shotSort === "rec" ? "name" : "rec")}>
            ORDENAR POR <span className="acc">{shotSort === "rec" ? "MÁS RECIENTES" : "NOMBRE"}</span>
          </button>
        )}
        <span className="muted push">{snap.data.settings.screenshots_dir ?? ""}</span>
      </div>
      {!snap.data.settings.screenshots_dir ? (
        <div className="pill notice">
          <span>Elige la carpeta donde tu emulador guarda las capturas de pantalla y aparecerán aquí.</span>
          <button className="btn" onClick={async () => {
            const dir = await open({ directory: true, title: "Carpeta de capturas" });
            if (typeof dir === "string") await app.saveSettings({ ...snap.data.settings, screenshots_dir: dir });
          }}><IconFolder size={18} />Elegir carpeta</button>
        </div>
      ) : !shots.length ? (
        <div className="muted pad">No hay capturas en esa carpeta todavía.</div>
      ) : (
        <div className="shots">
          {sortedShots.slice(0, 4).map((s) => (
            <button key={s.path} className="card shot" onClick={() => setShotOpen(s)}>
              <img src={fileUrl(s.path) ?? undefined} alt="" loading="lazy" />
              <span className="shot-label">{s.name} · {fmtAgo(s.modified)}</span>
            </button>
          ))}
        </div>
      )}

      {shotOpen && (
        <div className="overlay dark" data-modal onClick={() => setShotOpen(null)}>
          <img className="shot-big" src={fileUrl(shotOpen.path) ?? undefined} alt={shotOpen.name} />
          <div className="row light">
            <span>{shotOpen.name} · {fmtAgo(shotOpen.modified)}</span>
            <button className="btn" data-autofocus onClick={() => setShotOpen(null)}><IconX size={16} />Cerrar</button>
          </div>
        </div>
      )}
    </div>
  );
}
