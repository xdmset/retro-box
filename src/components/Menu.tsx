import { useEffect, useRef, useState } from "react";
import { IconCheck, IconDown } from "./Icons";

/** Menú desplegable de una sola opción. Se maneja igual con mouse, teclado y control (A elige, B cierra). */
export function Menu<T extends string>({ value, options, onChange, label }: { value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void; label: string }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    box.current?.querySelector<HTMLElement>("[aria-checked=true]")?.focus();
    const close = () => { setOpen(false); button.current?.focus(); };
    const outside = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener("rb-close", close);
    window.addEventListener("pointerdown", outside);
    return () => { window.removeEventListener("rb-close", close); window.removeEventListener("pointerdown", outside); };
  }, [open]);
  return (
    <div className="menu" ref={box}>
      <button ref={button} className="pill menu-btn" aria-haspopup="menu" aria-expanded={open} aria-label={`${label}: ${options.find(([k]) => k === value)?.[1]}`} title={label} onClick={() => setOpen(!open)}>
        <span className="muted">{label}</span><b>{options.find(([k]) => k === value)?.[1]}</b><IconDown size={14} />
      </button>
      {open && (
        <div className="pill menu-list" role="menu" data-modal>
          {options.map(([k, l]) => (
            <button key={k} role="menuitemradio" aria-checked={k === value} className={`chip${k === value ? " on" : ""}`} onClick={() => { onChange(k); setOpen(false); button.current?.focus(); }}>
              {l}{k === value && <IconCheck size={14} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
