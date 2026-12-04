import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { api, fileUrl } from "../api";
import { t, tk } from "../i18n";
import { useApp } from "../state";
import { IconLeft, IconRight } from "./Icons";
import type { GameStatus } from "../types";

/** Estados de juego, en el orden en que se muestran. */
export const STATUSES: { key: GameStatus; label: string; color: string }[] = [
  { key: "pendiente", label: tk("No empezado"), color: "#8a8a93" },
  { key: "jugando", label: tk("Empezado"), color: "#5CE1E6" },
  { key: "completado", label: tk("Completado"), color: "#2FBF71" },
  { key: "en_espera", label: tk("En espera"), color: "#FFB547" },
  { key: "abandonado", label: tk("Abandonado"), color: "#FF5F6D" },
];

function Star({ fill }: { fill: 0 | 0.5 | 1 }) {
  const id = `half-${useId().replace(/:/g, "")}`;
  return (
    <svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true">
      <defs>
        <linearGradient id={id}>
          <stop offset="50%" stopColor="currentColor" />
          <stop offset="50%" stopColor="transparent" />
        </linearGradient>
      </defs>
      <path d="M12 2.8l2.8 6 6.5.7-4.9 4.4 1.4 6.4L12 17l-5.8 3.3 1.4-6.4-4.9-4.4 6.5-.7z"
        fill={fill === 1 ? "currentColor" : fill === 0.5 ? `url(#${id})` : "transparent"} stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  );
}

/** Calificación personal de 0 a 5 estrellas, de media en media. Con el mouse: mitad izquierda = media estrella.
 *  Con teclado o control: presionar la misma estrella alterna entre entera, media y nada. */
export function Rating({ id }: { id: string }) {
  const app = useApp();
  const u = app.snap.data.user?.[id];
  const value = u?.rating ?? 0;
  const [hover, setHover] = useState<number | null>(null);
  const shown = hover ?? value;
  const set = (v: number) => app.setUserGame(id, v, u?.status ?? "");
  return (
    <div className="rating" role="radiogroup" aria-label={t("Tu calificación")} onMouseLeave={() => setHover(null)}>
      {[1, 2, 3, 4, 5].map((i) => {
        const fill = shown >= i ? 1 : shown >= i - 0.5 ? 0.5 : 0;
        return (
          <button
            key={i}
            className="star"
            role="radio"
            aria-checked={value === i || value === i - 0.5}
            aria-label={t("{n} estrellas", { n: i })}
            onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setHover(e.clientX - r.left < r.width / 2 ? i - 0.5 : i); }}
            onClick={(e) => {
              if (e.detail > 0) {
                // Mouse: la mitad donde se hizo clic. Otra vez lo mismo = quitar calificación.
                const r = e.currentTarget.getBoundingClientRect();
                const v = e.clientX - r.left < r.width / 2 ? i - 0.5 : i;
                set(v === value ? 0 : v);
              } else {
                set(value === i ? i - 0.5 : value === i - 0.5 ? 0 : i);
              }
            }}
          >
            <Star fill={fill as 0 | 0.5 | 1} />
          </button>
        );
      })}
      <span className="rating-value">{value ? value.toFixed(1) : t("Sin calificar")}</span>
    </div>
  );
}

/** Estado del juego: No empezado, Empezado, Completado, En espera, Abandonado. */
export function StatusPicker({ id }: { id: string }) {
  const app = useApp();
  const u = app.snap.data.user?.[id];
  const current = u?.status ?? "";
  return (
    <div className="status-picker" role="radiogroup" aria-label={t("Estado")}>
      {STATUSES.map((s) => (
        <button
          key={s.key}
          role="radio"
          aria-checked={current === s.key}
          className={`chip status-chip${current === s.key ? " on" : ""}`}
          style={{ "--st": s.color } as React.CSSProperties}
          onClick={() => app.setUserGame(id, u?.rating ?? 0, current === s.key ? "" : s.key)}
        >
          <span className="dot" />{t(s.label)}
        </button>
      ))}
    </div>
  );
}

/** Carrusel de imágenes del juego (capturas, pantalla de título, fondo): una tira con cada imagen a su
 *  proporción natural (sin franjas negras), varias a la vez si caben, que avanza sola cada 5 s. */
export function ShotCarousel({ id, onOpen }: { id: string; onOpen?: (src: string) => void }) {
  const [imgs, setImgs] = useState<string[] | null>(null);
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const [shift, setShift] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setImgs(null);
    setI(0);
    let alive = true;
    api.gameImages(id).then((l) => { if (alive) setImgs(l); }).catch(() => { if (alive) setImgs([]); });
    return () => { alive = false; };
  }, [id]);
  // Cuántas posiciones hay: hasta que la última imagen queda pegada al borde derecho.
  const [stops, setStops] = useState<number[]>([0]);
  const measure = () => {
    const b = box.current, tr = track.current;
    if (!b || !tr) return;
    const max = Math.max(0, tr.scrollWidth - b.clientWidth);
    const s: number[] = [];
    for (const el of Array.from(tr.children) as HTMLElement[]) {
      const x = Math.min(el.offsetLeft, max);
      if (!s.length || x > s[s.length - 1] + 2) s.push(x);
      if (x >= max) break;
    }
    setStops(s.length ? s : [0]);
  };
  useLayoutEffect(() => {
    measure();
    const ro = new ResizeObserver(measure);
    if (box.current) ro.observe(box.current);
    return () => ro.disconnect();
  }, [imgs]);
  useEffect(() => { setShift(stops[Math.min(i, stops.length - 1)] ?? 0); }, [i, stops]);
  useEffect(() => {
    if (stops.length < 2 || paused) return;
    const timer = window.setInterval(() => setI((x) => (x + 1) % stops.length), 5000);
    return () => window.clearInterval(timer);
  }, [stops, paused]);
  if (imgs === null) return <div className="carousel loading" aria-hidden="true" />;
  if (!imgs.length) return null;
  const go = (d: number) => setI((x) => (x + d + stops.length) % stops.length);
  return (
    <div ref={box} className="carousel" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} aria-roledescription="carousel">
      <div ref={track} className="carousel-track" style={{ transform: `translateX(-${shift}px)` }}>
        {imgs.map((src) => (
          <img key={src} src={fileUrl(src) ?? undefined} alt="" onLoad={measure} onClick={() => onOpen?.(src)} draggable={false} />
        ))}
      </div>
      {stops.length > 1 && (
        <>
          <button className="carousel-arr left" aria-label={t("Imagen anterior")} onClick={() => go(-1)}><IconLeft size={18} /></button>
          <button className="carousel-arr right" aria-label={t("Imagen siguiente")} onClick={() => go(1)}><IconRight size={18} /></button>
          <div className="carousel-dots">
            {stops.map((x, k) => <span key={x} className={k === i % stops.length ? "on" : ""} />)}
          </div>
        </>
      )}
    </div>
  );
}
