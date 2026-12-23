import { useState, type CSSProperties, type SyntheticEvent } from "react";
import { thumbUrl } from "../api";

// Caja de juego con el formato de su consola. Si hay portada real, se muestra dentro del marco;
// si no, se dibuja un arte generado con colores derivados del juego.

const RATIO: Record<string, number> = { ps2: 0.7, psp: 0.58, gc: 0.71, wii: 0.71, ps1: 1.12, md: 0.72, gba: 0.98, ds: 0.9, snes: 1.38, n64: 1.34, nes: 0.9, ps3: 0.86, n3ds: 0.9, wiiu: 0.71, dc: 1.12, saturn: 1.0, arcade: 0.7, xbox: 0.7, x360: 0.7 };

type Kind = "top" | "side" | "bottom" | "border" | "cart";
const FRAME: Record<string, { kind: Kind; band: string; ink: string; label: string; sub?: string; pat?: string }> = {
  ps2: { kind: "top", band: "#0B0B10", ink: "#E9E9F2", label: "PS2", sub: "DVD" },
  psp: { kind: "top", band: "#0B0B10", ink: "#E9E9F2", label: "PSP", sub: "UMD" },
  gc: { kind: "top", band: "#2A2150", ink: "#E6DFFF", label: "GAMECUBE" },
  wii: { kind: "top", band: "#F1F1F4", ink: "#2A2A33", label: "Wii" },
  ps1: { kind: "side", band: "#0B0B10", ink: "#E9E9F2", label: "PLAYSTATION" },
  md: { kind: "side", band: "#2C5AA0", ink: "#FFFFFF", label: "MEGA DRIVE", pat: "radial-gradient(rgba(255,255,255,.18) 1.5px, transparent 1.6px) 0 0 / 8px 8px" },
  gba: { kind: "side", band: "#B9BCC8", ink: "#24252E", label: "GAME BOY", pat: "repeating-linear-gradient(0deg, rgba(0,0,0,.08) 0 2px, transparent 2px 6px)" },
  ds: { kind: "side", band: "#F1F1F4", ink: "#24252E", label: "DS" },
  snes: { kind: "bottom", band: "#22232B", ink: "#C9CAD6", label: "SUPER NES" },
  n64: { kind: "border", band: "#C8282E", ink: "#FFFFFF", label: "N64" },
  nes: { kind: "cart", band: "#8E8D96", ink: "#1A1A20", label: "NES" },
  ps3: { kind: "top", band: "#0B0B10", ink: "#E9E9F2", label: "PS3", sub: "BLU-RAY" },
  n3ds: { kind: "side", band: "#F1F1F4", ink: "#B0202A", label: "3DS" },
  wiiu: { kind: "top", band: "#1E8FD6", ink: "#FFFFFF", label: "Wii U" },
  dc: { kind: "side", band: "#F1F1F4", ink: "#D8601E", label: "DREAMCAST" },
  saturn: { kind: "side", band: "#0B0B10", ink: "#C9CAD6", label: "SATURN" },
  arcade: { kind: "border", band: "#1A1A20", ink: "#FFB547", label: "ARCADE" },
  xbox: { kind: "top", band: "#1E7B1E", ink: "#FFFFFF", label: "XBOX" },
  x360: { kind: "top", band: "#5DBB1E", ink: "#FFFFFF", label: "XBOX 360" },
};

const PALETTES: [string, string, string, string][] = [
  ["#1A1240", "#FF5FA2", "#FFB547", "#FFF3E6"],
  ["#0F2B3A", "#5CE1E6", "#F3EDE2", "#FFFFFF"],
  ["#FFE7B8", "#FF6B4A", "#2B6CFF", "#1A1A2E"],
  ["#12305E", "#FFB547", "#FF5FA2", "#FFFFFF"],
  ["#0E3B2C", "#E8D27A", "#5CE1E6", "#FFFFFF"],
  ["#160F14", "#C2364F", "#F3EDE2", "#F3EDE2"],
  ["#1B1533", "#9C8CFF", "#5CE1E6", "#F3EDE2"],
  ["#20361A", "#B6E35C", "#FFB547", "#F7FFE8"],
  ["#2E1A47", "#FFB547", "#7BE495", "#FFFFFF"],
  ["#2A0E0E", "#FF6B4A", "#FFB547", "#FFF3E6"],
];
const ARTS = ["sun", "orb", "diag", "pixel"] as const;

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Colores del arte generado de un juego (también se usan para fondos). */
export function gameColors(id: string) {
  const h = hash(id);
  const [bg, fg, fg2, ink] = PALETTES[h % PALETTES.length];
  return { bg, fg, fg2, ink, art: ARTS[(h >> 8) % ARTS.length] };
}

/** Franja de cada consola: color, tinta y nombre (también la usa la caja 3D en lo que no tiene imagen real). */
export function brandOf(fmt: string): { band: string; ink: string; label: string } {
  const { band, ink, label } = FRAME[fmt] ?? FRAME.ps2;
  return { band, ink, label };
}

export function coverRatio(fmt: string): number {
  return RATIO[fmt] ?? 0.7;
}

/** Alto que hace caber la caja en un rectángulo de maxW × maxH. */
export function fitHeight(fmt: string, maxW: number, maxH: number): number {
  return Math.round(Math.min(maxH, maxW / coverRatio(fmt)));
}

interface Props {
  id: string;
  title: string;
  fmt: string;
  h: number;
  image?: string | null;
  className?: string;
}

export function Cover({ id, title, fmt, h, image, className }: Props) {
  if (image) return <RealCover path={image} fmt={fmt} h={h} className={className} />;
  const f = FRAME[fmt] ?? FRAME.ps2;
  const w = Math.round(h * coverRatio(fmt));
  const c = gameColors(id);
  const sideW = fmt === "ps1" ? 9 : 14;
  const inset =
    f.kind === "top" ? { top: "13%", left: 0, right: 0, bottom: 0 }
    : f.kind === "side" ? { top: 0, left: `${sideW}%`, right: 0, bottom: 0 }
    : f.kind === "bottom" ? { top: 0, left: 0, right: 0, bottom: "13%" }
    : f.kind === "border" ? { top: "6%", left: "5%", right: "5%", bottom: "6%" }
    : { top: "17%", left: "11%", right: "11%", bottom: "14%" };
  const label = Math.max(6, Math.round(h * 0.03));
  const titleSize = Math.max(11, Math.round(Math.min(w, h) * 0.11));
  const art: Record<string, CSSProperties> = {
    sun: { width: "78%", aspectRatio: "1", borderRadius: "50%", right: "-14%", top: "8%", background: `repeating-linear-gradient(180deg, ${c.fg} 0 9px, transparent 9px 12px)` },
    orb: { width: "92%", aspectRatio: "1", borderRadius: "50%", left: "30%", top: "-20%", background: `radial-gradient(circle at 35% 35%, ${c.fg}, ${c.fg} 55%, transparent 56%)` },
    diag: { width: "160%", height: "34%", left: "-30%", top: "22%", transform: "rotate(-18deg)", background: c.fg },
    pixel: { width: "70%", aspectRatio: "1", right: "6%", top: "10%", background: `conic-gradient(${c.fg} 25%, transparent 0 50%, ${c.fg} 0 75%, transparent 0) 0 0 / 25% 25%` },
  };

  return (
    <div
      className={`cover ${className ?? ""}`}
      style={{ width: w, height: h, borderRadius: f.kind === "cart" ? "6px 6px 3px 3px" : 6, background: f.kind === "border" || f.kind === "cart" ? f.band : "#0B0B10" }}
    >
      {f.kind === "cart" && (
        <>
          <div style={{ position: "absolute", left: 0, right: 0, top: 0, height: "12%", background: "repeating-linear-gradient(90deg,#77767F 0 3px,#8E8D96 3px 7px)" }} />
          <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: "9%", background: "#77767F" }} />
        </>
      )}
      <div className="cover-art" style={{ ...inset, background: c.bg, borderRadius: f.kind === "cart" ? 3 : 0 }}>
        {(
          <>
            <div style={{ position: "absolute", ...art[c.art] }} />
            <div style={{ position: "absolute", left: "-10%", width: "120%", height: "16%", top: "56%", transform: "rotate(-6deg)", background: c.fg2, opacity: 0.9 }} />
            <div className="cover-scan" />
            <span className="cover-title" style={{ fontSize: titleSize, color: c.ink }}>{title}</span>
          </>
        )}
        <div className="cover-glare" />
      </div>
      {f.kind === "top" && (
        <div className="cover-band" style={{ left: 0, right: 0, top: 0, height: "13%", background: f.band, color: f.ink, fontSize: label, justifyContent: "space-between", padding: "0 7%" }}>
          <span>{f.label}</span>
          <span style={{ opacity: 0.7 }}>{f.sub}</span>
        </div>
      )}
      {f.kind === "side" && (
        <div className="cover-band" style={{ left: 0, top: 0, bottom: 0, width: `${sideW}%`, background: f.pat ? `${f.pat}, ${f.band}` : f.band, color: f.ink, fontSize: Math.max(6, Math.round(h * 0.028)), justifyContent: "center" }}>
          <span style={{ writingMode: "vertical-rl", transform: "rotate(180deg)", whiteSpace: "nowrap" }}>{f.label}</span>
        </div>
      )}
      {f.kind === "bottom" && (
        <div className="cover-band" style={{ left: 0, right: 0, bottom: 0, height: "13%", background: f.band, borderTop: "2px solid #8E8F9C", color: f.ink, fontSize: Math.max(6, Math.round(h * 0.035)), padding: "0 5%" }}>
          <span>{f.label}</span>
        </div>
      )}
    </div>
  );
}

/** Proporción de las portadas ya vistas: al volver a aparecer no "brincan" mientras cargan. */
const ratios = new Map<string, number>();

/** Portada en miniatura: se pide del tamaño que se va a ver. */
function useThumb(path: string, w: number, base: number) {
  const [ratio, setRatio] = useState(ratios.get(path) ?? base);
  return {
    ratio,
    src: thumbUrl(path, w) ?? undefined,
    onLoad: (e: SyntheticEvent<HTMLImageElement>) => {
      const i = e.currentTarget;
      if (!i.naturalHeight) return;
      const r = i.naturalWidth / i.naturalHeight;
      ratios.set(path, r);
      setRatio(r);
    },
  };
}

/** Portada real: la caja toma la proporción de la imagen para mostrarla completa
 *  (logotipo de la consola, clasificación, todo), sin franjas dibujadas encima. */
function RealCover({ path, fmt, h, className }: { path: string; fmt: string; h: number; className?: string }) {
  const base = coverRatio(fmt);
  // Si la imagen es mucho más ancha que la caja de su consola, se baja la altura para no invadir a los vecinos.
  const max = base * 1.2;
  const { ratio, ...img } = useThumb(path, h * max, base);
  const height = ratio > max ? Math.round((h * max) / ratio) : h;
  const width = Math.round(height * ratio);
  return (
    <div className={`cover real ${className ?? ""}`} style={{ width, height, borderRadius: 6 }}>
      <img {...img} alt="" loading="lazy" decoding="async" draggable={false} />
      <div className="cover-glare" />
    </div>
  );
}

/** Solo la portada frontal, con el tamaño de la propia imagen. */
export function HeroCover({ image, h }: { image: string; h: number }) {
  const { ratio, ...img } = useThumb(image, h * 1.4, 1);
  return (
    <div className="hero-cover" style={{ height: h, width: Math.round(h * ratio) }}>
      <img {...img} alt="" decoding="async" draggable={false} style={{ height: "100%", position: "absolute", right: 0, top: 0, maxWidth: "none" }} />
    </div>
  );
}
