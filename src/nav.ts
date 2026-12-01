// Navegación espacial: mueve el foco al elemento más cercano en la dirección pedida.
// Funciona igual con el control (eventos "pad" del backend) y con el teclado.

export type Dir = "Up" | "Down" | "Left" | "Right";

const SELECTOR = 'button:not([disabled]), a[href], input:not([type="file"]), select, [data-nav]';

function visible(el: HTMLElement): boolean {
  if (el.closest("[data-nonav]")) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  const st = getComputedStyle(el);
  return st.visibility !== "hidden" && st.display !== "none" && Number(st.opacity) > 0.05;
}

/** Elementos navegables dentro del modal abierto, o de toda la ventana. */
function candidates(): HTMLElement[] {
  const modal = document.querySelector<HTMLElement>("[data-modal]");
  const root: ParentNode = modal ?? document;
  return Array.from(root.querySelectorAll<HTMLElement>(SELECTOR)).filter(visible);
}

export function focusFirst(): void {
  const modal = document.querySelector<HTMLElement>("[data-modal]");
  const prefer = (modal ?? document).querySelector<HTMLElement>("[data-autofocus]");
  const el = prefer && visible(prefer) ? prefer : candidates().find((e) => e.closest("main"));
  el?.focus();
  el?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

export function move(dir: Dir): void {
  const all = candidates();
  const cur = document.activeElement as HTMLElement | null;
  if (!cur || !all.includes(cur)) {
    focusFirst();
    return;
  }
  const a = cur.getBoundingClientRect();
  const ax = a.left + a.width / 2;
  const ay = a.top + a.height / 2;
  let best: HTMLElement | null = null;
  let bestScore = Infinity;
  for (const el of all) {
    if (el === cur) continue;
    const b = el.getBoundingClientRect();
    const bx = b.left + b.width / 2;
    const by = b.top + b.height / 2;
    const dx = bx - ax;
    const dy = by - ay;
    let main: number;
    let side: number;
    switch (dir) {
      case "Right": main = b.left - a.right + a.width / 2; side = Math.abs(dy); if (dx <= 4) continue; break;
      case "Left": main = a.left - b.right + a.width / 2; side = Math.abs(dy); if (dx >= -4) continue; break;
      case "Down": main = b.top - a.bottom + a.height / 2; side = Math.abs(dx); if (dy <= 4) continue; break;
      case "Up": main = a.top - b.bottom + a.height / 2; side = Math.abs(dx); if (dy >= -4) continue; break;
    }
    const score = Math.max(main, 0) + side * 2.2;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }
  if (best) {
    best.focus({ preventScroll: true });
    best.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
  }
}

/** Activa el modo "control": se dibuja el anillo de foco aunque el último clic haya sido con mouse. */
export function setPadMode(on: boolean): void {
  document.body.classList.toggle("pad-mode", on);
}

/** Sonidos cortos de interfaz con Web Audio (sin archivos). */
let ctx: AudioContext | null = null;
export function blip(kind: "move" | "ok" | "back", enabled: boolean): void {
  if (!enabled) return;
  try {
    ctx ??= new AudioContext();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = "square";
    o.frequency.value = kind === "move" ? 660 : kind === "ok" ? 990 : 330;
    g.gain.setValueAtTime(0.025, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.07);
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + 0.08);
  } catch {
    /* sin audio disponible */
  }
}
