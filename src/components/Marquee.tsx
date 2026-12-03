import { useLayoutEffect, useRef, useState } from "react";

/** Texto en una línea que, si no cabe, se desplaza solo de lado a lado (ida y vuelta, con pausas)
 *  para poder leerlo completo. `mode="hover"`: solo se mueve al pasar el cursor o enfocar su tarjeta. */
export function Marquee({ text, mode = "always", className }: { text: string; mode?: "always" | "hover"; className?: string }) {
  const box = useRef<HTMLSpanElement>(null);
  const inner = useRef<HTMLSpanElement>(null);
  const [shift, setShift] = useState(0);
  useLayoutEffect(() => {
    const measure = () => {
      const b = box.current, i = inner.current;
      if (b && i) setShift(Math.max(0, Math.ceil(i.scrollWidth - b.clientWidth)));
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (box.current) ro.observe(box.current);
    return () => ro.disconnect();
  }, [text]);
  // Velocidad constante (~35 px/s) más las pausas en cada extremo.
  const secs = Math.max(4, shift / 35 + 2.5);
  return (
    <span ref={box} className={`marquee ${mode}${shift > 0 ? " over" : ""} ${className ?? ""}`} title={shift > 0 ? text : undefined}>
      <span ref={inner} className="marquee-inner" style={shift > 0 ? ({ "--shift": `-${shift}px`, "--secs": `${secs}s` } as React.CSSProperties) : undefined}>
        {text}
      </span>
    </span>
  );
}
