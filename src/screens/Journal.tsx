import { useEffect, useMemo, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { api, fileUrl, fmtAgo, fmtTime, thumbUrl } from "../api";
import { useEdges } from "../hooks";
import { useApp } from "../state";
import { t } from "../i18n";
import { Cover, gameColors, HeroCover } from "../components/Cover";
import { IconFolder, IconLeft, IconRight, IconX } from "../components/Icons";
import { JournalStats } from "../components/JournalStats";
import type { Game, Shot } from "../types";

function group(ts: number): string {
  const days = (Date.now() / 1000 - ts) / 86400;
  if (new Date(ts * 1000).toDateString() === new Date().toDateString()) return t("Hoy");
  if (days < 7) return t("Esta semana");
  if (days < 14) return t("Hace dos semanas");
  if (days < 31) return t("Este mes");
  return t("Antes");
}

export function Journal() {
  const app = useApp();
  const { games, snap } = app;
  const stats = snap.data.stats;
  const [rowRef, row] = useEdges<HTMLDivElement>();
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
    <div className="journal sc">
      <div className="section-head">
        <h2 className="big">{t("Juegos recientes")}</h2>
        <span className="muted">{t("{time} en total", { time: fmtTime(total) })} · {games.length === 1 ? t("1 juego") : t("{n} juegos", { n: games.length })} · {snap.data.favorites.length === 1 ? t("1 favorito") : t("{n} favoritos", { n: snap.data.favorites.length })}</span>
      </div>

      <div className="jrow-wrap" onMouseLeave={() => setBgId(null)}>
        <div className="jbg" aria-hidden="true">
          {bgGame && (
            <div key={bgGame.id} className="jbg-inner" style={{ background: `radial-gradient(ellipse at 65% 30%, ${gameColors(bgGame.id).fg}, ${gameColors(bgGame.id).bg} 60%, transparent 85%)` }}>
              {bgGame.cover
                ? <img src={thumbUrl(bgGame.cover, 240) ?? undefined} alt="" />
                : <div className="jbg-cover"><Cover id={bgGame.id} title={bgGame.title} fmt={app.sys(bgGame.system)?.fmt ?? "ps2"} h={620} /></div>}
            </div>
          )}
        </div>
        {!played.length ? (
          <div className="empty small">
            <h3>{t("Todavía no has jugado nada")}</h3>
            <p>{t("Cuando abras un juego desde Retro Box, aquí aparecerá con su tiempo jugado.")}</p>
          </div>
        ) : (
          <>
            <button className="arr round left" aria-label={t("Ver juegos anteriores")} onClick={() => rowRef.current?.scrollBy({ left: -320, behavior: "smooth" })}><IconLeft size={18} /></button>
            <div className="jrow fade-x nosb" ref={row}>
              {played.slice(0, 14).map((g, i) => {
                const st = stats[g.id];
                const gr = group(st.last_played);
                const show = gr !== lastGroup;
                lastGroup = gr;
                const fmt = app.sys(g.system)?.fmt ?? "ps2";
                const hover = () => setBgId(g.id);
                return (
                  <div key={g.id} className="jitem">
                    <span className="jgroup" style={{ visibility: show ? "visible" : "hidden" }}>{gr}</span>
                    <button className="bare jc-wrap" data-game-id={g.id} aria-label={g.title} onMouseEnter={hover} onFocus={hover} onClick={() => app.openGame(g.id, played.map((x) => x.id))}>
                      <div className="jc">{i === 0 && g.cover ? <HeroCover image={g.cover} h={200} /> : <Cover id={g.id} title={g.title} fmt={fmt} h={200} image={g.cover} />}</div>
                      <span className="badge">{fmtTime(st.play_secs)}</span>
                    </button>
                  </div>
                );
              })}
            </div>
            <button className="arr round right" aria-label={t("Ver más juegos recientes")} onClick={() => rowRef.current?.scrollBy({ left: 320, behavior: "smooth" })}><IconRight size={18} /></button>
          </>
        )}
      </div>

      <JournalStats />

      <div className="section-head left">
        <h2>{t("Capturas")}</h2>
        {shots.length > 0 && (
          <button className="chip sort-btn" onClick={() => setShotSort(shotSort === "rec" ? "name" : "rec")}>
            {t("ORDENAR POR")} <span className="acc">{shotSort === "rec" ? t("MÁS RECIENTES") : t("NOMBRE")}</span>
          </button>
        )}
        <span className="muted push small path-inline" title={snap.data.settings.screenshots_dir ?? ""}>{snap.data.settings.screenshots_dir ?? ""}</span>
        {snap.data.settings.screenshots_dir && (
          <button className="chip" onClick={async () => {
            const dir = await open({ directory: true, title: t("Carpeta de capturas") });
            if (typeof dir === "string") await app.saveSettings({ ...snap.data.settings, screenshots_dir: dir });
          }}><IconFolder size={16} />{t("Cambiar carpeta")}</button>
        )}
      </div>
      {!snap.data.settings.screenshots_dir ? (
        <div className="pill notice">
          <span>{t("Elige la carpeta donde tu emulador guarda las capturas de pantalla y aparecerán aquí.")}</span>
          <button className="btn" onClick={async () => {
            const dir = await open({ directory: true, title: t("Carpeta de capturas") });
            if (typeof dir === "string") await app.saveSettings({ ...snap.data.settings, screenshots_dir: dir });
          }}><IconFolder size={18} />{t("Elegir carpeta")}</button>
        </div>
      ) : !shots.length ? (
        <div className="muted pad">{t("No hay capturas en esa carpeta todavía.")}</div>
      ) : (
        <div className="shots">
          {sortedShots.slice(0, 4).map((s) => (
            <button key={s.path} className="card shot" onClick={() => setShotOpen(s)}>
              <img src={thumbUrl(s.path, 420) ?? undefined} alt="" loading="lazy" />
              <span className="shot-label">{s.name} · {fmtAgo(s.modified)}</span>
            </button>
          ))}
        </div>
      )}

      {shotOpen && (
        <div className="overlay dark theme-dark" data-modal onClick={() => setShotOpen(null)}>
          <img className="shot-big" src={fileUrl(shotOpen.path) ?? undefined} alt={shotOpen.name} />
          <div className="row light">
            <span>{shotOpen.name} · {fmtAgo(shotOpen.modified)}</span>
            <button className="btn" data-autofocus onClick={() => setShotOpen(null)}><IconX size={16} />{t("Cerrar")}</button>
          </div>
        </div>
      )}
    </div>
  );
}
