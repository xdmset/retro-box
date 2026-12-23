import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { t } from "../i18n";

// Teclado en pantalla para escribir con el control. Escribe en vivo sobre el campo de texto
// (así el buscador filtra mientras escribes).

const ROWS = [
  ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"],
  ["q", "w", "e", "r", "t", "y", "u", "i", "o", "p"],
  ["a", "s", "d", "f", "g", "h", "j", "k", "l", "ñ"],
  ["z", "x", "c", "v", "b", "n", "m", "-", ".", "'"],
];

/** Cambia el valor de un input controlado por React y dispara su onChange. */
export function setInputValue(el: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

export interface KeyboardApi {
  type: (s: string) => void;
  backspace: () => void;
  toggleCaps: () => void;
  accept: () => void;
  cancel: () => void;
}

interface Props {
  target: HTMLInputElement;
  onClose: () => void;
  /** Recibe las acciones para que los botones del control (B, X, Y, Start) puedan usarlas. */
  bind: (api: KeyboardApi | null) => void;
}

export function Keyboard({ target, onClose, bind }: Props) {
  const [value, setValue] = useState(target.value);
  const [caps, setCaps] = useState(false);
  const [original] = useState(target.value);
  const label = target.getAttribute("aria-label") || target.placeholder || target.closest("label")?.textContent?.trim() || t("Escribe");
  const max = target.maxLength > 0 ? target.maxLength : 64;

  const write = (v: string) => {
    const next = v.slice(0, max);
    setValue(next);
    setInputValue(target, next);
  };

  const api: KeyboardApi = {
    type: (s) => write(value + (caps ? s.toUpperCase() : s)),
    backspace: () => write(value.slice(0, -1)),
    toggleCaps: () => setCaps((c) => !c),
    accept: () => { target.dispatchEvent(new FocusEvent("focusout", { bubbles: true })); onClose(); window.setTimeout(() => target.focus(), 30); },
    cancel: () => { write(original); onClose(); window.setTimeout(() => target.focus(), 30); },
  };

  useEffect(() => {
    bind(api);
    return () => bind(null);
  });

  // Al final de la ventana, después del cuadro de diálogo que se esté llenando: el foco va a lo de más arriba.
  return createPortal(
    <div className="overlay osk-wrap" data-modal>
      <div className="pill osk">
        <div className="osk-label">{label}</div>
        <div className="osk-value">{value}<span className="osk-caret" /></div>
        {ROWS.map((row, r) => (
          <div key={r} className="osk-row">
            {row.map((k) => (
              <button key={k} className="osk-key" data-autofocus={k === "g" ? true : undefined} onClick={() => api.type(k)}>
                {caps ? k.toUpperCase() : k}
              </button>
            ))}
          </div>
        ))}
        <div className="osk-row">
          <button className={`osk-key wide${caps ? " on" : ""}`} onClick={api.toggleCaps}>{t("Mayús")}</button>
          <button className="osk-key space" onClick={() => api.type(" ")}>{t("Espacio")}</button>
          <button className="osk-key wide" onClick={api.backspace}>⌫ {t("Borrar")}</button>
          <button className="osk-key wide" onClick={api.cancel}>{t("Cancelar")}</button>
          <button className="osk-key wide pri" onClick={api.accept}>{t("Aceptar")}</button>
        </div>
        <div className="osk-hints">
          <span><b className="key">A</b>{t("Escribir")}</span>
          <span><b className="key">B</b>{t("Borrar")}</span>
          <span><b className="key">X</b>{t("Espacio")}</span>
          <span><b className="key">Y</b>{t("Mayús")}</span>
          <span><b className="key">Start</b>{t("Aceptar")}</span>
          <span><b className="key">Select</b>{t("Cancelar")}</span>
        </div>
      </div>
    </div>,
    document.querySelector(".shell") ?? document.body,
  );
}
