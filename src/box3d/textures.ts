// Imágenes de la caja: carga con tamaño limitado, colores del arte y lo que se dibuja cuando no hay
// imagen real (lomos, contraportada, etiqueta del disco o del cartucho).
import { CanvasTexture, SRGBColorSpace, type Texture, type WebGLRenderer } from "three";
import { traceMask } from "./geometry";
import type { Vector2 } from "three";

export type Img = HTMLCanvasElement | HTMLImageElement;
const MAX = 2048;

/** Carga una imagen lista para WebGL. `null` si no existe o no se puede leer. */
export async function loadImage(url: string | null | undefined): Promise<HTMLImageElement | null> {
  if (!url) return null;
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.decoding = "async";
  img.src = url;
  try {
    await img.decode();
    return img.naturalWidth ? img : null;
  } catch {
    return null;
  }
}

export const sizeOf = (i: Img): [number, number] => (i instanceof HTMLImageElement ? [i.naturalWidth, i.naturalHeight] : [i.width, i.height]);

export function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return [c, c.getContext("2d")!];
}

/** Recorta una parte de la imagen (fracciones 0–1) y opcionalmente la gira 90°. */
export function crop(i: Img, x: number, y: number, w: number, h: number, turn: 0 | 90 | -90 = 0): HTMLCanvasElement {
  const [iw, ih] = sizeOf(i);
  const sw = iw * w, sh = ih * h;
  const k = Math.min(1, MAX / Math.max(sw, sh));
  const dw = sw * k, dh = sh * k;
  const [c, g] = turn ? canvas(dh, dw) : canvas(dw, dh);
  if (turn) {
    g.translate(c.width / 2, c.height / 2);
    g.rotate((turn * Math.PI) / 180);
    g.drawImage(i, iw * x, ih * y, sw, sh, -dw / 2, -dh / 2, dw, dh);
  } else g.drawImage(i, iw * x, ih * y, sw, sh, 0, 0, c.width, c.height);
  return c;
}

export function texture(i: Img, renderer: WebGLRenderer): Texture {
  const [w, h] = sizeOf(i);
  const t = new CanvasTexture(Math.max(w, h) > MAX ? crop(i, 0, 0, 1, 1) : i);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return t;
}

// ---------- Colores del arte ----------

export interface Palette {
  /** Color de la orilla izquierda, la que toca el lomo. */
  edge: string;
  /** Color dominante oscuro y color vivo del arte. */
  dark: string;
  vivid: string;
  /** ¿La orilla es clara? (para escribir encima con tinta oscura) */
  light: boolean;
}

const hex = (r: number, g: number, b: number) => `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;

export function palette(i: Img | null, fallback: { bg: string; fg: string }): Palette {
  if (!i) return { edge: fallback.bg, dark: fallback.bg, vivid: fallback.fg, light: false };
  const N = 40;
  const [, g] = canvas(N, N);
  g.drawImage(i, 0, 0, N, N);
  let d: Uint8ClampedArray;
  try { d = g.getImageData(0, 0, N, N).data; } catch { return { edge: fallback.bg, dark: fallback.bg, vivid: fallback.fg, light: false }; }
  let er = 0, eg = 0, eb = 0, en = 0;
  const bins = new Map<number, { n: number; r: number; g: number; b: number }>();
  let best = -1, vr = 200, vg = 200, vb = 200;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const k = (y * N + x) * 4, r = d[k], gg = d[k + 1], b = d[k + 2];
    if (d[k + 3] < 128) continue;
    if (x < 2) { er += r; eg += gg; eb += b; en++; }
    const q = ((r >> 5) << 10) | ((gg >> 5) << 5) | (b >> 5);
    const o = bins.get(q) ?? { n: 0, r: 0, g: 0, b: 0 };
    o.n++; o.r += r; o.g += gg; o.b += b;
    bins.set(q, o);
  }
  let dark = { n: 0, r: 20, g: 20, b: 26 };
  bins.forEach((o) => {
    const r = o.r / o.n, gg = o.g / o.n, b = o.b / o.n;
    const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b);
    const sat = mx ? (mx - mn) / mx : 0;
    const score = Math.sqrt(o.n) * sat * (0.25 + mx / 255);
    if (score > best) { best = score; vr = r; vg = gg; vb = b; }
    if (0.3 * r + 0.59 * gg + 0.11 * b < 120 && o.n > dark.n) dark = { n: o.n, r, g: gg, b };
  });
  en = en || 1;
  er /= en; eg /= en; eb /= en;
  return { edge: hex(er, eg, eb), dark: hex(dark.r, dark.g, dark.b), vivid: hex(vr, vg, vb), light: 0.3 * er + 0.59 * eg + 0.11 * eb > 150 };
}

// ---------- Texto ----------

export const TITLE_FONT = '"Chakra Petch", sans-serif';
export const LABEL_FONT = '"Press Start 2P", monospace';

export async function fontsReady() {
  try { await Promise.all([document.fonts.load(`700 48px ${TITLE_FONT}`), document.fonts.load(`32px ${LABEL_FONT}`)]); } catch { /* se dibuja con la de respaldo */ }
}

/** Escribe un texto en una línea y lo achica (o recorta con …) para que quepa. */
function fitText(g: CanvasRenderingContext2D, s: string, x: number, y: number, max: number, size: number, font: string, weight = 700, min = 0.55) {
  let px = size;
  g.font = `${weight} ${px}px ${font}`;
  const w = g.measureText(s).width;
  if (w > max) px = Math.max(size * min, (size * max) / w);
  g.font = `${weight} ${px}px ${font}`;
  let out = s;
  while (out.length > 3 && g.measureText(out).width > max) out = `${out.slice(0, -2).trimEnd()}…`;
  g.fillText(out, x, y);
}

export interface Brand { band: string; ink: string; label: string; fmt?: string }

/** Cómo es el lomo típico de cada consola: color de fondo, franja con el nombre y dónde va. */
interface SpineStyle { base?: string; ink?: string; band?: string; bandInk?: string; at?: "top" | "bottom"; size?: number }
const SPINE: Record<string, SpineStyle> = {
  ps1: { base: "#0b0b0d", ink: "#ffffff" },
  dc: { base: "#191817", ink: "#ffffff" },
  saturn: { base: "#e6e4dc", ink: "#26262e" },
  ps2: { band: "#08080b", bandInk: "#e9e9f2", at: "top" },
  ps3: { band: "#08080b", bandInk: "#e9e9f2", at: "top" },
  psp: { band: "#08080b", bandInk: "#e9e9f2", at: "top" },
  gc: { band: "#0b0b10", bandInk: "#cfc8f5", at: "bottom" },
  wii: { base: "#f2f3f5", ink: "#2f8fc4" },
  wiiu: { base: "#f2f3f5", ink: "#2f7fae", band: "#1e8fd6", bandInk: "#ffffff", at: "top", size: 0.16 },
  xbox: { base: "#0c0d0c", ink: "#ffffff", band: "#0c0d0c", bandInk: "#8bd02c", at: "top" },
  x360: { band: "#e9ece6", bandInk: "#5c9a1c", at: "top" },
  ds: { band: "#f2f3f5", bandInk: "#24252e", at: "top" },
  n3ds: { base: "#f2f3f5", ink: "#b0202a" },
  md: { at: "bottom" },
};

/** Lomo dibujado al estilo de su consola; el título se lee de arriba hacia abajo. */
export function drawSpine(o: { title: string; brand: Brand; pal: Palette; w: number; h: number }): HTMLCanvasElement {
  const H = 1400, W = Math.max(56, Math.round((H * o.w) / o.h));
  const [c, g] = canvas(W, H);
  const st = SPINE[o.brand.fmt ?? ""] ?? {};
  const base = st.base ?? o.pal.edge;
  const ink = st.ink ?? (o.pal.light ? "#141418" : "#ffffff");
  g.fillStyle = base;
  g.fillRect(0, 0, W, H);
  g.save();
  g.translate(W / 2, 0);
  g.rotate(Math.PI / 2);
  g.textBaseline = "middle";
  const band = st.band ? H * (st.size ?? 0.25) : 0;
  const pad = Math.max(26, W * 0.4);
  const label = Math.min(W * 0.3, 32);
  if (st.band) {
    const x = st.at === "bottom" ? H - band : 0;
    g.fillStyle = st.band;
    g.fillRect(x, -W / 2, band, W);
    g.fillStyle = st.bandInk ?? "#fff";
    g.textAlign = "center";
    fitText(g, o.brand.label, x + band / 2, 0, band * 0.8, label, LABEL_FONT, 400, 0.4);
  }
  // Sin franja, el nombre de la consola va chico en una orilla.
  g.fillStyle = ink;
  let from = (st.at !== "bottom" ? band : 0) + pad, to = H - (st.at === "bottom" ? band : 0) - pad;
  if (!st.band) {
    g.globalAlpha = 0.72;
    if (st.at === "bottom") { g.textAlign = "right"; fitText(g, o.brand.label, to, 0, H * 0.24, label * 0.8, LABEL_FONT, 400, 0.4); to -= H * 0.27; }
    else { g.textAlign = "left"; fitText(g, o.brand.label, from, 0, H * 0.2, label * 0.8, LABEL_FONT, 400, 0.4); from += H * 0.24; }
    g.globalAlpha = 1;
  }
  g.textAlign = "left";
  fitText(g, o.title.toUpperCase(), from, W * 0.02, to - from, W * (W < 90 ? 0.66 : 0.5), TITLE_FONT);
  g.restore();
  return c;
}

/** Difumina reduciendo y volviendo a crecer por pasos (el filtro `blur` de canvas no existe en WebKit). */
export function blurred(i: Img): HTMLCanvasElement {
  let [c, g] = canvas(12, 12);
  g.imageSmoothingQuality = "high";
  g.drawImage(i, 0, 0, 12, 12);
  for (const n of [24, 48, 96, 192, 384]) {
    const [d, dg] = canvas(n, n);
    dg.imageSmoothingEnabled = true;
    dg.imageSmoothingQuality = "high";
    // Cada paso se promedia con copias movidas medio pixel: borra la cuadrícula.
    const s = n / c.width / 2;
    dg.globalAlpha = 1;
    dg.drawImage(c, 0, 0, n, n);
    dg.globalAlpha = 0.5;
    dg.drawImage(c, -s, -s, n + s * 2, n + s * 2);
    dg.globalAlpha = 0.33;
    dg.drawImage(c, s, s, n - s * 2, n - s * 2);
    c = d; g = dg;
  }
  return c;
}

/** Contraportada dibujada (cuando no hay real): arte difuminado, título y código de barras. */
export function drawBack(o: { title: string; brand: Brand; pal: Palette; front: Img | null; w: number; h: number; text?: string; plain?: boolean }): HTMLCanvasElement {
  const W = 760, H = Math.round((W * o.h) / o.w);
  const [c, g] = canvas(W, H);
  g.fillStyle = o.pal.dark;
  g.fillRect(0, 0, W, H);
  if (o.front) {
    g.globalAlpha = 0.75;
    g.drawImage(blurred(o.front), -W * 0.1, -H * 0.1, W * 1.2, H * 1.2);
    g.globalAlpha = 1;
  }
  const v = g.createLinearGradient(0, 0, 0, H);
  v.addColorStop(0, "rgba(0,0,0,.35)"); v.addColorStop(0.5, "rgba(0,0,0,.6)"); v.addColorStop(1, "rgba(0,0,0,.82)");
  g.fillStyle = v;
  g.fillRect(0, 0, W, H);
  g.fillStyle = o.brand.band;
  g.fillRect(0, 0, W, H * 0.07);
  g.fillStyle = o.brand.ink;
  g.textBaseline = "middle";
  g.font = `400 ${H * 0.02}px ${LABEL_FONT}`;
  g.fillText(o.brand.label, W * 0.05, H * 0.037);
  g.fillStyle = "#fff";
  g.textAlign = "left";
  fitText(g, o.title.toUpperCase(), W * 0.07, H * 0.16, W * 0.86, W * 0.075, TITLE_FONT);
  if (o.text) {
    g.font = `400 ${W * 0.031}px Inter, sans-serif`;
    g.fillStyle = "rgba(255,255,255,.86)";
    const words = o.text.split(/\s+/);
    let line = "", y = H * 0.24;
    const step = W * 0.046, last = H * 0.78;
    for (const word of words) {
      if (g.measureText(`${line} ${word}`).width > W * 0.86) {
        const end = y + step > last;
        g.fillText(end ? `${line}…` : line, W * 0.07, y);
        y += step;
        line = word;
        if (end) { line = ""; break; }
      } else line = line ? `${line} ${word}` : word;
    }
    if (line) g.fillText(line, W * 0.07, y);
  }
  if (o.plain) return c;
  // Código de barras de adorno.
  g.fillStyle = "#fff";
  g.fillRect(W * 0.7, H * 0.86, W * 0.24, H * 0.095);
  g.fillStyle = "#111";
  let x = W * 0.715;
  for (let i = 0; x < W * 0.92; i++) { const b = ((i * 7919) % 5) + 1; if (i % 2 === 0) g.fillRect(x, H * 0.868, b, H * 0.068); x += b + 0.6; }
  return c;
}

// ---------- Disco ----------

/** Deja solo el círculo del disco: busca dónde está el arte y borra lo de afuera y el agujero. */
export function discArt(i: Img): HTMLCanvasElement {
  const S = 1024;
  const [w, h] = sizeOf(i);
  // Límites del arte: donde hay opacidad, o donde el color se separa del de las esquinas.
  const N = 96;
  const [, sg] = canvas(N, N);
  sg.drawImage(i, 0, 0, N, N);
  let x0 = 0, y0 = 0, x1 = N, y1 = N;
  try {
    const d = sg.getImageData(0, 0, N, N).data;
    const px = (x: number, y: number) => (y * N + x) * 4;
    const c0 = px(1, 1);
    const hasAlpha = d[c0 + 3] < 40;
    const on = (x: number, y: number) => {
      const k = px(x, y);
      if (hasAlpha) return d[k + 3] > 100;
      return Math.abs(d[k] - d[c0]) + Math.abs(d[k + 1] - d[c0 + 1]) + Math.abs(d[k + 2] - d[c0 + 2]) > 60;
    };
    const row = (y: number) => { let n = 0; for (let x = 0; x < N; x++) n += on(x, y) ? 1 : 0; return n; };
    const col = (x: number) => { let n = 0; for (let y = 0; y < N; y++) n += on(x, y) ? 1 : 0; return n; };
    let a = 0, b = N - 1, l = 0, r = N - 1;
    while (a < N / 3 && row(a) < 3) a++;
    while (b > (2 * N) / 3 && row(b) < 3) b--;
    while (l < N / 3 && col(l) < 3) l++;
    while (r > (2 * N) / 3 && col(r) < 3) r--;
    // Solo si lo encontrado es más o menos cuadrado; si no, se usa la imagen completa.
    const bw = (r - l + 1) * w, bh = (b - a + 1) * h;
    if (bw && bh && Math.abs(bw / bh - 1) < 0.08) { x0 = l; x1 = r + 1; y0 = a; y1 = b + 1; }
  } catch { /* imagen sin permiso de lectura: se usa completa */ }
  const sx = (x0 / N) * w, sy = (y0 / N) * h, sw = ((x1 - x0) / N) * w, shh = ((y1 - y0) / N) * h;
  const side = Math.min(sw, shh);
  const [c, g] = canvas(S, S);
  g.beginPath();
  g.arc(S / 2, S / 2, S / 2 - 1, 0, Math.PI * 2);
  g.clip();
  g.drawImage(i, sx + (sw - side) / 2, sy + (shh - side) / 2, side, side, 0, 0, S, S);
  hole(g, S);
  return c;
}

/** Agujero del centro (15 mm de 120) y aro transparente. */
function hole(g: CanvasRenderingContext2D, S: number) {
  g.globalCompositeOperation = "destination-out";
  g.beginPath();
  g.arc(S / 2, S / 2, (S / 2) * 0.128, 0, Math.PI * 2);
  g.fill();
  g.globalCompositeOperation = "source-over";
}

/** Disco dibujado con el arte de la portada (cuando no hay foto del disco real). */
export function drawDisc(o: { title: string; brand: Brand; pal: Palette; front: Img | null }): HTMLCanvasElement {
  const S = 1024, R = S / 2;
  const [c, g] = canvas(S, S);
  g.save();
  g.beginPath();
  g.arc(R, R, R - 12, 0, Math.PI * 2);
  g.clip();
  g.fillStyle = o.pal.dark;
  g.fillRect(0, 0, S, S);
  if (o.front) {
    const [w, h] = sizeOf(o.front);
    const k = Math.max(S / w, S / h);
    g.drawImage(o.front, (S - w * k) / 2, (S - h * k) * 0.35, w * k, h * k);
  }
  const v = g.createLinearGradient(0, 0, 0, S);
  v.addColorStop(0, "rgba(0,0,0,.05)"); v.addColorStop(0.58, "rgba(0,0,0,.12)"); v.addColorStop(0.72, "rgba(0,0,0,.72)"); v.addColorStop(1, "rgba(0,0,0,.86)");
  g.fillStyle = v;
  g.fillRect(0, 0, S, S);
  g.fillStyle = "#fff";
  g.textAlign = "center";
  g.textBaseline = "middle";
  fitText(g, o.title.toUpperCase(), R, S * 0.77, S * 0.74, S * 0.07, TITLE_FONT);
  fitText(g, o.brand.label, R, S * 0.86, S * 0.4, S * 0.026, LABEL_FONT, 400);
  g.restore();
  // Aro metálico alrededor del agujero, como en los discos reales.
  g.beginPath();
  g.arc(R, R, R * 0.36, 0, Math.PI * 2);
  g.arc(R, R, R * 0.3, 0, Math.PI * 2, true);
  g.fillStyle = "rgba(214,219,226,.92)";
  g.fill();
  g.globalCompositeOperation = "destination-out";
  g.beginPath();
  g.arc(R, R, R * 0.3, 0, Math.PI * 2);
  g.globalAlpha = 0.78;
  g.fill();
  g.globalAlpha = 1;
  g.globalCompositeOperation = "source-over";
  hole(g, S);
  return c;
}

// ---------- Cartucho ----------

/** Recorta la foto de un cartucho por su silueta. Devuelve la imagen recortada, su contorno y el color de la carcasa. */
export function cartArt(i: Img): { image: HTMLCanvasElement; points: Vector2[]; ratio: number; shell: string } | null {
  const [iw, ih] = sizeOf(i);
  const k = Math.min(1, 400 / Math.max(iw, ih));
  const w = Math.max(8, Math.round(iw * k)), h = Math.max(8, Math.round(ih * k));
  const [, g] = canvas(w, h);
  g.drawImage(i, 0, 0, w, h);
  let d: Uint8ClampedArray;
  try { d = g.getImageData(0, 0, w, h).data; } catch { return null; }
  const mask = new Uint8Array(w * h);
  let clear = 0;
  for (let p = 0; p < w * h; p++) if (d[p * 4 + 3] < 100) clear++;
  const corner = d[3] < 100 || d[(w - 1) * 4 + 3] < 100 || d[((h - 1) * w) * 4 + 3] < 100;
  if (corner || clear > w * h * 0.004) {
    for (let p = 0; p < w * h; p++) mask[p] = d[p * 4 + 3] >= 100 ? 1 : 0;
  } else {
    // Sin transparencia: se quita el fondo liso (blanco o negro) entrando por las orillas.
    const ref = [d[0], d[1], d[2]];
    const flat = ref.every((v) => v > 235) || ref.every((v) => v < 16);
    mask.fill(1);
    if (flat) {
      const st: number[] = [];
      for (let x = 0; x < w; x++) st.push(x, (h - 1) * w + x);
      for (let y = 0; y < h; y++) st.push(y * w, y * w + w - 1);
      while (st.length) {
        const p = st.pop()!;
        if (!mask[p]) continue;
        const o = p * 4;
        if (Math.abs(d[o] - ref[0]) + Math.abs(d[o + 1] - ref[1]) + Math.abs(d[o + 2] - ref[2]) > 42) continue;
        mask[p] = 0;
        const x = p % w, y = (p / w) | 0;
        if (x) st.push(p - 1);
        if (x < w - 1) st.push(p + 1);
        if (y) st.push(p - w);
        if (y < h - 1) st.push(p + w);
      }
    }
  }
  let x0 = w, y0 = h, x1 = 0, y1 = 0, n = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (mask[y * w + x]) { n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (n < w * h * 0.2) return null;
  // Figura incompleta (el fondo se "comió" un cartucho negro): mejor el rectángulo entero.
  if (n < (x1 - x0 + 1) * (y1 - y0 + 1) * 0.62) { mask.fill(1); x0 = y0 = 0; x1 = w - 1; y1 = h - 1; }
  // Color de la carcasa: promedio de la orilla de abajo, donde no hay etiqueta.
  let r = 0, gg = 0, b = 0, m = 0;
  for (let y = Math.max(y0, y1 - 14); y <= y1 - 4; y++) for (let x = x0 + 8; x < x1 - 8; x++) if (mask[y * w + x]) { const o = (y * w + x) * 4; r += d[o]; gg += d[o + 1]; b += d[o + 2]; m++; }
  m = m || 1;
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
  const sub = new Uint8Array(cw * ch);
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) sub[y * cw + x] = mask[(y + y0) * w + x + x0];
  const points = traceMask(sub, cw, ch);
  if (!points) return null;
  const image = crop(i, x0 / w, y0 / h, cw / w, ch / h);
  // Detrás del arte va el color de la carcasa, para que las orillas transparentes no salgan blancas.
  const [bg, bgx] = canvas(image.width, image.height);
  bgx.fillStyle = hex(r / m, gg / m, b / m);
  bgx.fillRect(0, 0, bg.width, bg.height);
  bgx.drawImage(image, 0, 0);
  return { image: bg, points, ratio: cw / ch, shell: hex(r / m, gg / m, b / m) };
}

/** Etiqueta de cartucho dibujada con el arte de la portada. */
export function drawLabel(o: { title: string; brand: Brand; pal: Palette; front: Img | null; w: number; h: number }): HTMLCanvasElement {
  const W = 640, H = Math.round((W * o.h) / o.w);
  const [c, g] = canvas(W, H);
  g.fillStyle = o.pal.dark;
  g.fillRect(0, 0, W, H);
  if (o.front) {
    const [w, h] = sizeOf(o.front);
    const k = Math.max(W / w, H / h);
    g.drawImage(o.front, (W - w * k) / 2, (H - h * k) * 0.3, w * k, h * k);
  } else {
    const l = g.createLinearGradient(0, 0, W, H);
    l.addColorStop(0, o.pal.dark); l.addColorStop(1, o.pal.vivid);
    g.fillStyle = l;
    g.fillRect(0, 0, W, H);
  }
  g.fillStyle = o.brand.band;
  g.fillRect(0, H * 0.86, W, H * 0.14);
  g.fillStyle = o.brand.ink;
  g.textBaseline = "middle";
  g.textAlign = "center";
  fitText(g, o.title.toUpperCase(), W / 2, H * 0.932, W * 0.92, H * 0.08, TITLE_FONT);
  return c;
}
