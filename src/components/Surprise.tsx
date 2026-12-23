import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { fmtTime } from "../api";
import { t } from "../i18n";
import { play } from "../sound";
import { useApp } from "../state";
import type { Game } from "../types";
import { Cover, fitHeight } from "./Cover";
import { IconDice, IconPlay, IconX } from "./Icons";
import { genresEs } from "./Meta";

const STEP = 176, STRIP = 34, STOP = 29, TIME = 3600;
const calm = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/** Ruleta de juegos: elige uno de los que se están viendo, con preferencia por los que no has jugado. */
export function Surprise({ games, onClose }: { games: Game[]; onClose: () => void }) {
  const app = useApp();
  const { stats, user, meta } = app.snap.data;
  const [round, setRound] = useState(0);
  const [done, setDone] = useState(false);
  const strip = useRef<HTMLDivElement>(null);
  const before = useRef<string | null>(null);

  const list = useMemo(() => {
    const weight = (g: Game) => {
      const s = user?.[g.id]?.status;
      if (g.id === before.current) return 0;
      return (s === "completado" || s === "abandonado" ? 0.25 : 1) * (stats[g.id]?.launches ? 1 : 3) * (g.cover ? 1 : 0.6);
    };
    const total = games.reduce((a, g) => a + weight(g), 0);
    let x = Math.random() * total;
    const chosen = games.find((g) => (x -= weight(g)) < 0) ?? games[0];
    before.current = chosen.id;
    const others = games.length > 1 ? games.filter((g) => g !== chosen) : games;
    // Sin repetir vecinos mientras haya de dónde escoger.
    const mixed = Array.from({ length: Math.ceil(STRIP / others.length) }, () => [...others].sort(() => Math.random() - 0.5)).flat();
    return Array.from({ length: STRIP }, (_, i) => (i === STOP ? chosen : mixed[i]));
  }, [round]);
  const game = list[STOP];

  // Se frena sola; cada portada que cruza el centro suena.
  useEffect(() => {
    const el = strip.current;
    if (!el) return;
    setDone(false);
    const end = -(STOP * STEP) + (Math.random() - 0.5) * STEP * 0.3;
    if (calm()) { el.style.transform = `translateX(${-(STOP * STEP)}px)`; setDone(true); return; }
    let raf = 0, last = -1;
    const t0 = performance.now();
    const frame = (now: number) => {
      const p = Math.min(1, (now - t0) / TIME);
      const x = end * (1 - Math.pow(1 - p, 3.6));
      el.style.transform = `translateX(${x}px)`;
      const at = Math.round(-x / STEP);
      if (at !== last) { last = at; play("tick"); }
      if (p < 1) raf = requestAnimationFrame(frame);
      else {
        el.style.transition = "transform .35s cubic-bezier(.3,1.6,.5,1)";
        el.style.transform = `translateX(${-(STOP * STEP)}px)`;
        play("win");
        setDone(true);
      }
    };
    el.style.transition = "none";
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [round]);

  useEffect(() => {
    window.addEventListener("rb-close", onClose);
    return () => window.removeEventListener("rb-close", onClose);
  }, [onClose]);
  useEffect(() => { if (done) document.querySelector<HTMLElement>(".surprise [data-autofocus]")?.focus({ preventScroll: true }); }, [done]);

  const m = meta?.[game.id];
  const s = stats[game.id];
  return createPortal(
    <div className="overlay dark theme-dark surprise" data-modal role="dialog" aria-label={t("Sorpréndeme")} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <span className="eyebrow">{done ? t("HOY TOCA…") : t("ELIGIENDO JUEGO")}</span>
      <div className={`roulette${done ? " done" : ""}`}>
        <div className="roulette-strip" ref={strip}>
          {list.map((g, i) => {
            const fmt = app.sys(g.system)?.fmt ?? "ps2";
            return <div key={i} className={`roulette-item${i === STOP ? " pick" : ""}`}><Cover id={g.id} title={g.title} fmt={fmt} h={fitHeight(fmt, 150, 200)} image={g.cover} /></div>;
          })}
        </div>
        <span className="roulette-mark" aria-hidden="true" />
      </div>
      <div className={`surprise-info${done ? " on" : ""}`} aria-live="polite">
        <h2>{done ? game.title : "…"}</h2>
        <p>{[app.sys(game.system)?.label, m?.release?.slice(0, 4), m?.genres && genresEs(m.genres), s?.play_secs ? t("{time} jugadas", { time: fmtTime(s.play_secs) }) : t("Sin jugar")].filter(Boolean).join(" · ")}</p>
        <div className="row">
          <button className="btn pri" data-autofocus disabled={!done} onClick={() => { onClose(); app.launch(game.id); }}><IconPlay size={15} />{t("Jugar")}</button>
          <button className="btn" disabled={!done} onClick={() => { onClose(); app.openGame(game.id, games.map((g) => g.id)); }}>{t("Ver la ficha")}</button>
          <button className="btn" disabled={!done} onClick={() => setRound(round + 1)}><IconDice size={18} />{t("Otro")}</button>
          <button className="btn" aria-label={t("Cerrar")} onClick={onClose}><IconX size={16} /></button>
        </div>
      </div>
    </div>,
    document.querySelector(".shell") ?? document.body,
  );
}
