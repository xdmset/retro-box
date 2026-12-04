import { useEffect, useId, useState } from "react";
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

/** Carrusel de imágenes del juego (capturas, pantalla de título, fondo) que rota solo cada 5 s. */
export function ShotCarousel({ id, onOpen }: { id: string; onOpen?: (src: string) => void }) {
  const [imgs, setImgs] = useState<string[] | null>(null);
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    setImgs(null);
    setI(0);
    let alive = true;
    api.gameImages(id).then((l) => { if (alive) setImgs(l); }).catch(() => { if (alive) setImgs([]); });
    return () => { alive = false; };
  }, [id]);
  useEffect(() => {
    if (!imgs || imgs.length < 2 || paused) return;
    const timer = window.setInterval(() => setI((x) => (x + 1) % imgs.length), 5000);
    return () => window.clearInterval(timer);
  }, [imgs, paused]);
  if (imgs === null) return <div className="carousel loading" aria-hidden="true" />;
  if (!imgs.length) return null;
  const go = (d: number) => setI((x) => (x + d + imgs.length) % imgs.length);
  return (
    <div className="carousel" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} aria-roledescription="carousel">
      <div className="carousel-track">
        {imgs.map((src, k) => (
          <img key={src} src={fileUrl(src) ?? undefined} alt="" className={k === i ? "on" : ""} onClick={() => onOpen?.(src)} draggable={false} />
        ))}
      </div>
      {imgs.length > 1 && (
        <>
          <button className="carousel-arr left" aria-label={t("Imagen anterior")} onClick={() => go(-1)}><IconLeft size={18} /></button>
          <button className="carousel-arr right" aria-label={t("Imagen siguiente")} onClick={() => go(1)}><IconRight size={18} /></button>
          <div className="carousel-dots">
            {imgs.map((src, k) => <span key={src} className={k === i ? "on" : ""} />)}
          </div>
        </>
      )}
    </div>
  );
}
