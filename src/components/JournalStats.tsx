import { useCallback, useMemo } from "react";
import { fmtTime, thumbUrl } from "../api";
import { locale, t } from "../i18n";
import { useApp } from "../state";
import { gameColors } from "./Cover";
import { YearMap } from "./YearMap";

/** Estadísticas personales del Diario: totales, el año día por día, más jugados, tiempo por consola e historial. */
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

  // Tiempo por consola: las 7 con más horas; las demás se juntan en una sola barra.
  const bySystem = useMemo(() => {
    const sum = new Map<string, number>();
    for (const [id, s] of Object.entries(stats)) {
      const g = byId.get(id);
      if (g && s.play_secs) sum.set(g.system, (sum.get(g.system) ?? 0) + s.play_secs);
    }
    const all = [...sum].sort((a, b) => b[1] - a[1]).map(([id, secs]) => ({ id, name: app.sys(id)?.label ?? id, secs }));
    const rest = all.slice(7).reduce((a, x) => a + x.secs, 0);
    return rest ? [...all.slice(0, 7), { id: "", name: t("Otras"), secs: rest }] : all;
  }, [stats, byId, snap.systems]);
  const maxSys = Math.max(1, ...bySystem.map((x) => x.secs));
  const titleOf = useCallback((id: string) => byId.get(id)?.title, [byId]);
  const recent = sessions.slice(-12).reverse().filter((s) => byId.has(s.id));

  if (!totals.played && !sessions.length) return null;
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

      {sessions.length ? <YearMap sessions={sessions} title={titleOf} /> : (
        <div className="pill card-s"><h3>{t("Tu año jugando")}</h3><p className="muted small">{t("Tu actividad aparecerá aquí a partir de tu próxima sesión de juego.")}</p></div>
      )}

      <div className="jstats-grid">
        <div className="pill card-s">
          <h3>{t("Más jugados")}</h3>
          {top.map(([id, s], k) => {
            const g = byId.get(id)!;
            const img = thumbUrl(g.cover, 80);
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
          {bySystem.length > 0 && (
            <div className="pill card-s">
              <h3>{t("Tiempo por consola")}</h3>
              {bySystem.map((x) => (
                <div key={x.id || "otras"} className="sys-row">
                  <span className="sys-name">{x.name}</span>
                  <span className="top-bar"><span style={{ width: `${(x.secs / maxSys) * 100}%` }} /></span>
                  <b className="small">{fmtTime(x.secs)}</b>
                </div>
              ))}
            </div>
          )}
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
