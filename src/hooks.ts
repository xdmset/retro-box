import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

/** Tamaño de la ventana, actualizado al cambiarla. */
export function useWindowSize() {
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight });
  useEffect(() => {
    const on = () => setSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return size;
}

/** Tamaño de un elemento, aunque aparezca después (la Biblioteca empieza vacía hasta que hay juegos). */
export function useElementSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [el, setEl] = useState<T | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => { setEl(ref.current); });
  useEffect(() => {
    if (!el) return;
    const read = () => setSize((s) => (s.w === el.clientWidth && s.h === el.clientHeight ? s : { w: el.clientWidth, h: el.clientHeight }));
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [ref, size] as const;
}

/** Para tiras que se desplazan de lado: marca en su contenedor (`data-before`, `data-after`) hacia dónde queda algo
 *  por ver. Con eso el estilo desvanece solo esas orillas (`.fade-x`) y apaga las flechas que no llevan a nada. */
export function useEdges<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);
  const set = useCallback((el: T | null) => {
    ref.current = el;
    if (!el) return;
    const read = () => {
      el.parentElement?.toggleAttribute("data-before", el.scrollLeft > 2);
      el.parentElement?.toggleAttribute("data-after", el.scrollLeft < el.scrollWidth - el.clientWidth - 2);
    };
    read();
    el.addEventListener("scroll", read, { passive: true });
    const size = new ResizeObserver(read), items = new MutationObserver(read);
    size.observe(el);
    items.observe(el, { childList: true });
    return () => { ref.current = null; el.removeEventListener("scroll", read); size.disconnect(); items.disconnect(); };
  }, []);
  return [ref, set] as const;
}

/** Estado que se recuerda entre sesiones (preferencias de pantalla: orden, vista…). */
export function usePersisted<T>(key: string, initial: T) {
  const name = `rb.${key}`;
  const [v, setV] = useState<T>(() => {
    try { const s = localStorage.getItem(name); return s === null ? initial : (JSON.parse(s) as T); } catch { return initial; }
  });
  const set = useCallback((x: T) => {
    setV(x);
    try { localStorage.setItem(name, JSON.stringify(x)); } catch { /* sin almacenamiento */ }
  }, [name]);
  return [v, set] as const;
}
