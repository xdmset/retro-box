// Navegación espacial: mueve el foco al elemento más cercano en la dirección pedida.
// Funciona igual con el control (eventos "pad" del backend) y con el teclado.

export type Dir = "Up" | "Down" | "Left" | "Right";

const SELECTOR = 'button:not([disabled]), a[href], input:not([type="file"]), select, textarea, [data-nav]';

/** ¿Se ve? Es lo caro de revisar (estilos calculados), así que se pregunta solo por los mejores candidatos.
 *  `entering`: también cuenta el que apenas viene apareciendo (transparente por su animación de entrada). */
function visible(el: HTMLElement, entering = false): boolean {
  if (el.closest("[data-nonav]")) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  const st = getComputedStyle(el);
  if (st.visibility === "hidden" || (!entering && Number(st.opacity) <= 0.05)) return false;
  // Lo que está dentro de un panel escondido ("Recientes" al bajar) no cuenta.
  return !el.closest('[aria-hidden="true"]');
}

function modal(): HTMLElement | null {
  const all = document.querySelectorAll<HTMLElement>("[data-modal]");
  return all[all.length - 1] ?? null;
}

/** Elementos navegables dentro del modal abierto (el de más arriba), o de toda la ventana. */
function candidates(): HTMLElement[] {
  return Array.from((modal() ?? document).querySelectorAll<HTMLElement>(SELECTOR));
}

export function focusFirst(): void {
  const m = modal();
  const prefer = (m ?? document).querySelector<HTMLElement>("[data-autofocus]");
  const el = prefer && visible(prefer, true) ? prefer : candidates().find((e) => (m || e.closest("main")) && visible(e));
  el?.focus();
  el?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

/** Panel vertical que contiene a `el`, si todavía se puede desplazar hacia `dir`. */
function panelOf(el: HTMLElement, dir: Dir): HTMLElement | null {
  if (dir !== "Up" && dir !== "Down") return null;
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (p.scrollHeight <= p.clientHeight + 2 || !/auto|scroll/.test(getComputedStyle(p).overflowY)) continue;
    return (dir === "Up" ? p.scrollTop : p.scrollHeight - p.clientHeight - p.scrollTop) > 2 ? p : null;
  }
  return null;
}

/** ¿Está escondido en otro panel? Por ejemplo, una consola de la fila de filtros que todavía no se desplaza: aunque
 *  no se vea, su posición queda encima de los botones de al lado. (En el mismo panel que `from` sí se vale: se desplaza.) */
function tucked(el: HTMLElement, b: DOMRect, from: HTMLElement): boolean {
  const x = b.left + b.width / 2, y = b.top + b.height / 2;
  for (let p = el.parentElement; p && !p.contains(from); p = p.parentElement) {
    const r = p.getBoundingClientRect();
    if ((x < r.left || x > r.right || y < r.top || y > r.bottom) && getComputedStyle(p).overflow !== "visible") return true;
  }
  return false;
}

interface Found { el: HTMLElement; b: DOMRect; gap: number; side: number; score: number; ahead: boolean }

/** Dentro de una tarjeta se avanza renglón por renglón: el más cercano y, en él, lo que quede más derecho.
 *  Así no se saltan los interruptores, que van pegados a la orilla. */
function nextRow(list: Found[], section: HTMLElement, usable: (f: Found) => boolean): HTMLElement | null {
  const inside = list.filter((f) => section.contains(f.el) && usable(f));
  if (!inside.length) return null;
  const near = inside.reduce((x, y) => (y.gap < x.gap ? y : x)).b;
  return inside.filter((f) => f.b.top < near.bottom - 2 && f.b.bottom > near.top + 2).reduce((x, y) => (y.side < x.side ? y : x)).el;
}

let lastMove = 0;
/** Mueve el foco. Devuelve `false` si no había a dónde ir. */
export function move(dir: Dir): boolean {
  const all = candidates();
  const cur = document.activeElement as HTMLElement | null;
  if (!cur || cur === document.body || !all.includes(cur)) {
    focusFirst();
    return true;
  }
  const a = cur.getBoundingClientRect();
  const ax = a.left + a.width / 2, ay = a.top + a.height / 2;
  const vertical = dir === "Up" || dir === "Down";
  const found: Found[] = [];
  for (const el of all) {
    if (el === cur) continue;
    const b = el.getBoundingClientRect();
    if (b.width < 2 || b.height < 2) continue;
    const dx = b.left + b.width / 2 - ax, dy = b.top + b.height / 2 - ay;
    /** Hueco entre los dos en la dirección pedida (negativo si se enciman). */
    let gap: number;
    switch (dir) {
      case "Right": if (dx <= 4) continue; gap = b.left - a.right; break;
      case "Left": if (dx >= -4) continue; gap = a.left - b.right; break;
      case "Down": if (dy <= 4) continue; gap = b.top - a.bottom; break;
      case "Up": if (dy >= -4) continue; gap = a.top - b.bottom; break;
    }
    const side = Math.abs(vertical ? dx : dy), size = vertical ? [a.height, b.height] : [a.width, b.width];
    found.push({ el, b, gap, side, score: Math.max(gap + size[0] / 2, 0) + side * 2.2, ahead: gap >= -4 - Math.min(...size) * 0.25 });
  }
  found.sort((x, y) => x.score - y.score);
  // Primero lo que de verdad está hacia allá: dos lomos de distinto alto están lado a lado, no uno arriba del otro.
  const ahead = found.filter((f) => f.ahead);
  const usable = (f: Found) => visible(f.el) && !tucked(f.el, f.b, cur);
  const section = vertical ? cur.closest<HTMLElement>("section") : null;
  let best = section && nextRow(ahead, section, usable);
  if (!best) {
    // Mientras su panel tenga a dónde desplazarse se sigue dentro de él: lo de afuera (los botones de los lados)
    // puede quedar más cerca que la siguiente fila, que todavía no se ve.
    const panel = panelOf(cur, dir);
    const next = (panel && ahead.find((f) => panel.contains(f.el) && usable(f))) || ahead.find(usable);
    // A otra tarjeta se entra por su orilla, aunque ahí el botón quede hasta el otro lado.
    const into = vertical ? next?.el.closest<HTMLElement>("section") : null;
    best = (into && nextRow(ahead, into, usable)) || next?.el || (found.find(usable) ?? found.find((f) => visible(f.el)))?.el || null;
  }
  if (!best) return false;
  best.focus({ preventScroll: true });
  // Con el botón sostenido, el desplazamiento suave nunca alcanza al foco: ahí se salta directo.
  const now = performance.now();
  best.scrollIntoView({ block: "nearest", inline: "nearest", behavior: now - lastMove < 220 ? "instant" : "smooth" });
  lastMove = now;
  return true;
}

/** Activa el modo "control": se dibuja el anillo de foco aunque el último clic haya sido con mouse. */
export function setPadMode(on: boolean): void {
  document.body.classList.toggle("pad-mode", on);
}
