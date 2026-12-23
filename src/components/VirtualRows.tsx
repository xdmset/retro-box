import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref, type RefObject } from "react";

export interface RowsHandle {
  scrollToRow: (i: number, smooth?: boolean) => void;
  /** Si la fila no se ve completa, salta a ella. */
  reveal: (i: number) => void;
}

interface Props {
  /** Alto de cada fila (sin la separación). */
  heights: number[];
  gap: number;
  render: (i: number) => ReactNode;
  /** Elemento que se desplaza. */
  scroller: RefObject<HTMLElement | null>;
  handle?: Ref<RowsHandle>;
  /** Avisa qué filas están dibujadas (para pedir sus imágenes). */
  onRows?: (rows: number[]) => void;
}

/** Margen que se dibuja fuera de la vista, para que al bajar rápido no se vean huecos. */
const OVER = 700;

/** Lista de filas que solo dibuja las que se ven: con miles de juegos la Biblioteca pesa lo mismo que con treinta.
 *  La fila que tiene el foco (y sus vecinas) siempre existe, para que el control pueda seguir avanzando. */
export function VirtualRows({ heights, gap, render, scroller, handle, onRows }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const tops = useMemo(() => {
    const out = [0];
    for (const h of heights) out.push(out[out.length - 1] + h + gap);
    return out;
  }, [heights, gap]);
  const total = Math.max(0, tops[heights.length] - gap);
  const [range, setRange] = useState<[number, number]>([0, 6]);
  /** Fila enfocada (o la última a la que se saltó). */
  const [focus, setFocus] = useState(-1);

  /** Fila que contiene la posición `y` (búsqueda binaria). */
  const at = (y: number) => {
    let a = 0, b = heights.length - 1;
    while (a < b) { const m = (a + b + 1) >> 1; if (tops[m] <= y) a = m; else b = m - 1; }
    return Math.max(0, a);
  };
  const start = () => {
    const sc = scroller.current, el = box.current;
    return sc && el ? el.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop : 0;
  };

  useLayoutEffect(() => {
    const sc = scroller.current;
    if (!sc) return;
    let raf = 0;
    const read = () => {
      raf = 0;
      const y = sc.scrollTop - start();
      const a = at(y - OVER), b = at(y + sc.clientHeight + OVER);
      setRange((r) => (r[0] === a && r[1] === b ? r : [a, b]));
    };
    const later = () => { raf ||= requestAnimationFrame(read); };
    read();
    sc.addEventListener("scroll", later, { passive: true });
    const ro = new ResizeObserver(later);
    ro.observe(sc);
    return () => { cancelAnimationFrame(raf); sc.removeEventListener("scroll", later); ro.disconnect(); };
  }, [tops]);

  useImperativeHandle(handle, () => ({
    scrollToRow: (i, smooth = true) => {
      const row = Math.min(i, heights.length - 1);
      // Se dibuja desde ya, sin esperar a que el desplazamiento llegue: quien la pidió quizá quiera enfocarla.
      setFocus(row);
      scroller.current?.scrollTo({ top: Math.max(0, start() + tops[row] - 8), behavior: smooth ? "smooth" : "auto" });
    },
    reveal: (i) => {
      const sc = scroller.current;
      if (!sc) return;
      setFocus(i);
      const top = start() + tops[i];
      if (top < sc.scrollTop || top + heights[i] > sc.scrollTop + sc.clientHeight) sc.scrollTop = Math.max(0, top - 8);
    },
  }), [tops]);

  const set = new Set<number>();
  for (let i = range[0]; i <= Math.min(range[1], heights.length - 1); i++) set.add(i);
  if (focus >= 0) for (let i = focus - 2; i <= focus + 2; i++) if (i >= 0 && i < heights.length) set.add(i);
  const rows = [...set].sort((a, b) => a - b);
  const key = rows.join();
  useEffect(() => { onRows?.(rows); }, [key, heights, onRows]);

  return (
    <div ref={box} className="vrows" style={{ height: total }}>
      {rows.map((i) => (
        <div key={i} className="vrow" style={{ top: tops[i], height: heights[i] }} onFocus={() => setFocus(i)}>{render(i)}</div>
      ))}
    </div>
  );
}
