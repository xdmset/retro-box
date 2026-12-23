import { useEffect, useRef, useState } from "react";
import { fileUrl } from "../api";
import { gameColors } from "./Cover";

/** Grosor de la caja según la consola, como fracción de su altura (estuche de DVD, de CD, caja de cartucho…). */
const DEPTH: Record<string, number> = { ps2: 0.075, gc: 0.075, wii: 0.075, psp: 0.09, ds: 0.09, ps1: 0.085, md: 0.12, gba: 0.2, snes: 0.19, n64: 0.19, nes: 0.19, ps3: 0.07, n3ds: 0.09, wiiu: 0.075, dc: 0.085, saturn: 0.1, arcade: 0.02, xbox: 0.075, x360: 0.075 };

/** Caja sencilla hecha con CSS, para equipos sin WebGL 2: frente, contraportada, lomo y cantos.
 *  Se gira arrastrando (o con ← →) y gira sola despacio. `spine`: URL del lomo real, si hay. */
export function BoxCss({ id, title, fmt, front, back, spine, height, inline, onFace }: { id: string; title: string; fmt: string; front: string | null; back: string | null; spine: string | null; height: number; inline?: boolean; onFace?: (f: "front" | "back") => void }) {
  const [ratio, setRatio] = useState(0.7);
  const [rot, setRot] = useState({ x: -8, y: -28 });
  const drag = useRef<{ x: number; y: number; rx: number; ry: number } | null>(null);
  const idle = useRef(0);
  const c = gameColors(id);

  // Gira sola mientras nadie la toca.
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = now - last;
      last = now;
      if (!drag.current && now - idle.current > 2500) setRot((r) => ({ ...r, y: r.y + dt * 0.012 }));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    const key = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        idle.current = performance.now();
        setRot((r) => ({ ...r, y: r.y + (e.key === "ArrowLeft" ? -20 : 20) }));
      }
    };
    window.addEventListener("keydown", key);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("keydown", key); };
  }, []);

  // Y la voltea; al guardar una portada o contraportada nueva, se enseña esa cara.
  const face = Math.cos((rot.y * Math.PI) / 180) < 0 ? "back" : "front";
  useEffect(() => { onFace?.(face); }, [face, onFace]);
  useEffect(() => {
    if (!inline) return;
    const turn = (to?: "front" | "back") => {
      idle.current = performance.now() + 5000;
      setRot((r) => {
        const now = Math.cos((r.y * Math.PI) / 180) < 0 ? "back" : "front";
        return { x: -8, y: (to ?? (now === "front" ? "back" : "front")) === "back" ? 152 : -28 };
      });
    };
    // Con el visor encima, Y es para él.
    const flip = () => { if (!document.querySelector(".viewer")) turn(); }, show = (e: Event) => turn((e as CustomEvent<"front" | "back">).detail);
    window.addEventListener("rb-flip", flip);
    window.addEventListener("rb-face", show);
    return () => { window.removeEventListener("rb-flip", flip); window.removeEventListener("rb-face", show); };
  }, [inline]);

  const h = height;
  const w = Math.round(h * ratio);
  const d = Math.max(10, Math.round(h * (DEPTH[fmt] ?? 0.08)));
  const frontUrl = fileUrl(front);
  const backUrl = fileUrl(back);
  const edge = `linear-gradient(90deg, rgba(255,255,255,.12), rgba(0,0,0,.25)), ${c.bg}`;

  return (
    <div
      className={`box3d-stage${inline ? " inline" : ""}`}
      onPointerDown={(e) => { (e.target as HTMLElement).setPointerCapture?.(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, rx: rot.x, ry: rot.y }; }}
      onPointerMove={(e) => {
        const s = drag.current;
        if (!s) return;
        setRot({ x: Math.max(-35, Math.min(35, s.rx - (e.clientY - s.y) * 0.3)), y: s.ry + (e.clientX - s.x) * 0.45 });
      }}
      onPointerUp={() => { drag.current = null; idle.current = performance.now(); }}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="box3d" style={{ width: w, height: h, transform: `rotateX(${rot.x}deg) rotateY(${rot.y}deg)` }}>
        {/* Frente y atrás */}
        <div className="box3d-face" style={{ width: w, height: h, transform: `translateZ(${d / 2}px)`, background: c.bg }}>
          {frontUrl && <img src={frontUrl} alt="" draggable={false} onLoad={(e) => { const i = e.currentTarget; if (i.naturalHeight) setRatio(i.naturalWidth / i.naturalHeight); }} />}
        </div>
        <div className="box3d-face" style={{ width: w, height: h, transform: `rotateY(180deg) translateZ(${d / 2}px)`, background: c.bg }}>
          {backUrl ? <img src={backUrl} alt="" draggable={false} /> : <span className="box3d-noback">{title}</span>}
        </div>
        {/* Lomo (izquierda) con el título, y canto derecho */}
        <div className="box3d-face box3d-spine" style={{ width: d, height: h, left: (w - d) / 2, transform: `rotateY(-90deg) translateZ(${w / 2}px)`, background: edge, color: c.ink }}>
          {spine ? <img src={spine} alt="" draggable={false} className="box3d-spine-img" /> : <span>{title}</span>}
        </div>
        <div className="box3d-face" style={{ width: d, height: h, left: (w - d) / 2, transform: `rotateY(90deg) translateZ(${w / 2}px)`, background: edge }} />
        {/* Arriba y abajo */}
        <div className="box3d-face" style={{ width: w, height: d, top: (h - d) / 2, transform: `rotateX(90deg) translateZ(${h / 2}px)`, background: edge }} />
        <div className="box3d-face" style={{ width: w, height: d, top: (h - d) / 2, transform: `rotateX(-90deg) translateZ(${h / 2}px)`, background: edge }} />
      </div>
      <div className="box3d-shadow" style={{ width: w * 1.1 }} />
    </div>
  );
}
