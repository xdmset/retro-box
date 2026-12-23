import { useMemo, useState } from "react";
import { fmtTime } from "../api";
import { locale, t } from "../i18n";
import type { Session } from "../types";

interface Day { date: Date; secs: number; games: string[] }

/** Minutos a partir de los que sube el tono. */
const STEPS = [1, 20, 60, 120];
const level = (secs: number) => STEPS.filter((m) => secs >= m * 60).length || (secs > 0 ? 1 : 0);
const keyOf = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

/** Tu año jugando: un cuadro por día (semanas en columnas), más intenso entre más jugaste. */
export function YearMap({ sessions, title }: { sessions: Session[]; title: (id: string) => string | undefined }) {
  const { weeks, months, played, best, streak, current, total } = useMemo(() => {
    const byDay = new Map<string, { secs: number; ids: Set<string> }>();
    for (const s of sessions) {
      const k = keyOf(new Date(s.start * 1000));
      const d = byDay.get(k) ?? { secs: 0, ids: new Set<string>() };
      d.secs += s.secs;
      d.ids.add(s.id);
      byDay.set(k, d);
    }
    const today = new Date();
    today.setHours(12, 0, 0, 0);
    // 53 columnas de domingo a sábado; la última es la semana en curso.
    const first = new Date(today);
    first.setDate(first.getDate() - today.getDay() - 52 * 7);
    const weeks: Day[][] = [], months: { col: number; name: string }[] = [];
    let played = 0, total = 0, run = 0, streak = 0, before = 0;
    let best: Day | null = null;
    const d = new Date(first);
    for (let w = 0; w < 53; w++) {
      const col: Day[] = [];
      for (let i = 0; i < 7 && d <= today; i++) {
        const x = byDay.get(keyOf(d));
        const day: Day = { date: new Date(d), secs: x?.secs ?? 0, games: x ? [...x.ids].map(title).filter((n): n is string => !!n) : [] };
        if (d.getDate() === 1) months.push({ col: w, name: d.toLocaleDateString(locale(), { month: "short" }).replace(".", "") });
        before = run;
        if (day.secs) { played++; total += day.secs; run++; streak = Math.max(streak, run); if (!best || day.secs > best.secs) best = day; } else run = 0;
        col.push(day);
        d.setDate(d.getDate() + 1);
      }
      weeks.push(col);
    }
    // Hoy todavía puede no tener partidas sin que se rompa la racha.
    return { weeks, months, played, best: best as Day | null, streak, current: run || before, total };
  }, [sessions, title]);

  const [tip, setTip] = useState<{ day: Day; x: number; y: number; right: boolean } | null>(null);
  const long = (d: Date) => d.toLocaleDateString(locale(), { weekday: "long", day: "numeric", month: "long" });
  const over = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-d]");
    if (!el) return setTip(null);
    const [w, i] = el.dataset.d!.split(",").map(Number);
    const box = e.currentTarget.getBoundingClientRect(), c = el.getBoundingClientRect();
    setTip({ day: weeks[w][i], x: c.left + c.width / 2 - box.left, y: c.top - box.top, right: c.left - box.left > box.width * 0.6 });
  };
  const days = (n: number) => (n === 1 ? t("1 día") : t("{n} días", { n }));
  // Una inicial por renglón alterno: lunes, miércoles y viernes.
  const initials = [1, 3, 5].map((i) => ({ i, name: new Date(2023, 0, 1 + i).toLocaleDateString(locale(), { weekday: "short" }).replace(".", "") }));

  return (
    <div className="pill card-s year">
      <div className="row between wrap">
        <h3>{t("Tu año jugando")}</h3>
        <span className="muted small">{t("{time} en {days}", { time: fmtTime(total), days: days(played) })}</span>
      </div>
      <div className="year-map" onPointerOver={over} onPointerLeave={() => setTip(null)}
        role="img" aria-label={t("Días jugados en el último año: {n}. Racha más larga: {streak}.", { n: played, streak: days(streak) })}>
        <div className="year-months">{months.map((m, k) => (m.col < 51 && (!k || m.col - months[k - 1].col > 2) ? <span key={m.col} style={{ gridColumn: m.col + 1 }}>{m.name}</span> : null))}</div>
        <div className="year-days">{initials.map((d) => <span key={d.i} style={{ gridRow: d.i + 1 }}>{d.name}</span>)}</div>
        <div className="year-grid">
          {weeks.flatMap((col, w) => col.map((d, i) => <i key={`${w}-${i}`} data-d={`${w},${i}`} data-l={level(d.secs)} style={{ gridColumn: w + 1, gridRow: i + 1 }} />))}
        </div>
        {tip && (
          <div className={`year-tip${tip.right ? " right" : ""}`} style={{ left: tip.x, top: tip.y }}>
            <b>{tip.day.secs ? fmtTime(tip.day.secs) : t("Sin jugar")}</b>
            <span>{long(tip.day.date)}</span>
            {tip.day.games.slice(0, 3).map((g) => <span key={g} className="muted">{g}</span>)}
            {tip.day.games.length > 3 && <span className="muted">{t("y {n} más", { n: tip.day.games.length - 3 })}</span>}
          </div>
        )}
      </div>
      <div className="row between wrap year-foot">
        <div className="row wrap">
          <span><b>{days(current)}</b> <span className="muted">{t("racha actual")}</span></span>
          <span><b>{days(streak)}</b> <span className="muted">{t("racha más larga")}</span></span>
          {best && <span><b>{fmtTime(best.secs)}</b> <span className="muted">{t("tu mejor día ({date})", { date: best.date.toLocaleDateString(locale(), { day: "numeric", month: "short" }) })}</span></span>}
        </div>
        <span className="year-legend muted small">{t("Menos")}{[0, 1, 2, 3, 4].map((l) => <i key={l} data-l={l} />)}{t("Más")}</span>
      </div>
    </div>
  );
}
