import { useMemo } from "react";
import { fileUrl, fmtTime } from "../api";
import { locale, t } from "../i18n";
import { useApp } from "../state";
import { gameColors } from "./Cover";

const DAY = 86400;

/** Estadísticas personales del Diario: totales, más jugados, actividad de 30 días e historial de sesiones. */
export function JournalStats() {
  const app = useApp();
  const { games, snap } = app;
  const stats = snap.data.stats;
  const sessions = snap.data.sessions ?? [];
  const byId = useMemo(() => new Map(games.map((g) => [g.id, g])), [games]);

  const totals = useMemo(() => {
    const list = Object.entries(stats);
    return {
      secs: list.reduce((a, [, s]) => a + s.play_secs, 0),
      played: list.filter(([, s]) => s.play_secs > 0).length,
      launches: list.reduce((a, [, s]) => a + s.launches, 0),
      completed: Object.values(snap.data.user ?? {}).filter((u) => u.status === "completado").length,
    };
  }, [stats, snap.data.user]);

  const top = useMemo(
    () => Object.entries(stats).filter(([id, s]) => s.play_secs > 0 && byId.has(id)).sort((a, b) => b[1].play_secs - a[1].play_secs).slice(0, 6),
    [stats, byId],
  );

  // Minutos jugados por día en los últimos 30 días (según el historial de sesiones).
  const days = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const start = today.getTime() / 1000 - 29 * DAY;
    const out = Array.from({ length: 30 }, (_, i) => ({ day: start + i * DAY, secs: 0 }));
    for (const s of sessions) {
      const k = Math.floor((s.start - start) / DAY);
      if (k >= 0 && k < 30) out[k].secs += s.secs;
    }
    return out;
  }, [sessions]);
  const maxDay = Math.max(1, ...days.map((d) => d.secs));
  const recent = sessions.slice(-12).reverse().filter((s) => byId.has(s.id));

  if (!totals.played && !sessions.length) return null;
  const fmtDate = (ts: number) => new Date(ts * 1000).toLocaleDateString(locale(), { day: "numeric", month: "short" });
  const fmtWhen = (ts: number) => new Date(ts * 1000).toLocaleString(locale(), { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  return (
    <section className="jstats">
      <h2 className="big">{t("Tus estadísticas")}</h2>
      <div className="kpis">
        <div className="pill kpi"><span className="muted small">{t("Tiempo total")}</span><b>{fmtTime(totals.secs)}</b></div>
        <div className="pill kpi"><span className="muted small">{t("Juegos jugados")}</span><b>{totals.played}</b></div>
        <div className="pill kpi"><span className="muted small">{t("Sesiones")}</span><b>{sessions.length}</b></div>
        <div className="pill kpi"><span className="muted small">{t("Veces abiertos")}</span><b>{totals.launches}</b></div>
        <div className="pill kpi"><span className="muted small">{t("Completados")}</span><b>{totals.completed}</b></div>
      </div>

      <div className="jstats-grid">
        <div className="pill card-s">
          <h3>{t("Más jugados")}</h3>
          {top.map(([id, s], k) => {
            const g = byId.get(id)!;
            const img = fileUrl(g.cover);
            return (
              <button key={id} className="bare top-row" onClick={() => app.openGame(id)}>
                <span className="top-rank">{k + 1}</span>
                <span className="top-thumb" style={{ background: gameColors(id).bg }}>{img && <img src={img} alt="" loading="lazy" />}</span>
                <span className="top-main">
                  <span className="top-title">{g.title}</span>
                  <span className="top-bar"><span style={{ width: `${(s.play_secs / top[0][1].play_secs) * 100}%` }} /></span>
                </span>
                <span className="top-num"><b>{fmtTime(s.play_secs)}</b><span className="muted small">{s.launches === 1 ? t("1 vez") : t("{n} veces", { n: s.launches })}</span></span>
              </button>
            );
          })}
        </div>

        <div className="col jstats-side">
          <div className="pill card-s">
            <h3>{t("Actividad (30 días)")}</h3>
            {sessions.length ? (
              <>
                <div className="activity" role="img" aria-label={t("Minutos jugados por día")}>
                  {days.map((d) => (
                    <span key={d.day} className={d.secs ? "on" : ""} style={{ height: `${Math.max(4, (d.secs / maxDay) * 100)}%` }} title={`${fmtDate(d.day)}: ${fmtTime(d.secs)}`} />
                  ))}
                </div>
                <div className="row between muted small"><span>{fmtDate(days[0].day)}</span><span>{t("Hoy")}</span></div>
              </>
            ) : (
              <p className="muted small">{t("Tu actividad aparecerá aquí a partir de tu próxima sesión de juego.")}</p>
            )}
          </div>
          {recent.length > 0 && (
            <div className="pill card-s">
              <h3>{t("Historial")}</h3>
              {recent.map((s, k) => (
                <button key={`${s.id}-${s.start}-${k}`} className="bare hist-row" onClick={() => app.openGame(s.id)}>
                  <span className="hist-title">{byId.get(s.id)!.title}</span>
                  <span className="muted small">{fmtWhen(s.start)}</span>
                  <b className="small">{fmtTime(s.secs)}</b>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
