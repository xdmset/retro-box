import { useEffect, useLayoutEffect, useRef } from "react";

/** Mide el texto y, si no cabe, le pone cuánto y en qué tiempo debe desplazarse. */
function measure(b: HTMLElement) {
  const i = b.firstElementChild as HTMLElement | null;
  if (!i) return;
  const shift = Math.max(0, Math.ceil(i.scrollWidth - b.clientWidth));
  b.classList.toggle("over", shift > 0);
  if (!shift) { b.removeAttribute("title"); return; }
  b.title = i.textContent ?? "";
  b.style.setProperty("--shift", `-${shift}px`);
  // Velocidad constante (~35 px/s) más las pausas en cada extremo.
  b.style.setProperty("--secs", `${Math.max(4, shift / 35 + 2.5)}s`);
}

/** Un solo observador para todos los textos: con uno por juego, las bibliotecas grandes se arrastraban. */
let ro: ResizeObserver | null = null;
const observer = () => (ro ??= new ResizeObserver((list) => list.forEach((e) => measure(e.target as HTMLElement))));

/** Los de `hover` se miden hasta que se necesitan: al pasar el cursor o enfocar su tarjeta. */
function onDemand(e: Event) {
  const card = (e.target as Element | null)?.closest?.(".slot, .lift, .jc-wrap");
  card?.querySelectorAll<HTMLElement>(".marquee.hover").forEach(measure);
}
let listening = false;

/** Texto en una línea que, si no cabe, se desplaza solo de lado a lado (ida y vuelta, con pausas)
 *  para poder leerlo completo. `mode="hover"`: solo se mueve al pasar el cursor o enfocar su tarjeta. */
export function Marquee({ text, mode = "always", className }: { text: string; mode?: "always" | "hover"; className?: string }) {
  const box = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const b = box.current;
    if (!b || mode !== "always") return;
    measure(b);
    observer().observe(b);
    return () => observer().unobserve(b);
  }, [text, mode]);
  useEffect(() => {
    if (mode !== "hover" || listening) return;
    listening = true;
    document.addEventListener("pointerover", onDemand, { passive: true });
    document.addEventListener("focusin", onDemand);
  }, [mode]);
  return (
    <span ref={box} className={`marquee ${mode} ${className ?? ""}`}>
      <span className="marquee-inner">{text}</span>
    </span>
  );
}
