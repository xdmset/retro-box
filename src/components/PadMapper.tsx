import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { invoke } from "@tauri-apps/api/core";
import { on } from "../api";
import { tb } from "../i18n/backend";
import { t } from "../i18n";
import { useApp } from "../state";
import { IconX } from "./Icons";

/** Mientras se espera un botón, la navegación normal de la app con el control se pausa (lo revisa App.tsx). */
export const capture = { active: false };

/** Cómo se llama cada botón de consola en pantalla (los de PS2 con sus símbolos). */
const TARGET_LABEL: Record<string, string> = {
  Cross: "✕ Cross", Circle: "○ Circle", Square: "□ Square", Triangle: "△ Triangle",
  Up: "↑", Down: "↓", Left: "←", Right: "→",
};

/** Asignar los botones del control a los de la consola en un emulador (PCSX2, RetroArch para PS1 y Dolphin en Windows). */
export function PadMapper({ emu, name, onClose }: { emu: string; name: string; onClose: () => void }) {
  const app = useApp();
  const [map, setMap] = useState<[string, string][] | null>(null);
  const [waiting, setWaiting] = useState<string | null>(null);
  const waitingRef = useRef<string | null>(null);
  waitingRef.current = waiting;

  useEffect(() => {
    invoke<[string, string][]>("pad_map_get", { emu }).then(setMap).catch((e) => app.toast(tb(String(e))));
  }, [emu]);

  // Botón físico presionado mientras se espera: se asigna. Esc cancela.
  useEffect(() => {
    const p = on<{ button: string }>("pad-raw", (e) => {
      const target = waitingRef.current;
      if (!target) return;
      setMap((m) => m && m.map(([k, v]) => [k, k === target ? e.button : v]));
      setWaiting(null);
    });
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && waitingRef.current) { e.stopPropagation(); setWaiting(null); } };
    window.addEventListener("keydown", key, true);
    return () => { p.then((f) => f()); window.removeEventListener("keydown", key, true); };
  }, []);
  useEffect(() => { capture.active = waiting !== null; return () => { capture.active = false; }; }, [waiting]);
  useEffect(() => {
    const close = () => { if (!waitingRef.current) onClose(); };
    window.addEventListener("rb-close", close);
    return () => window.removeEventListener("rb-close", close);
  }, [onClose]);

  const save = async (m: [string, string][] | null) => {
    try {
      await invoke("pad_map_set", { emu, map: m ? Object.fromEntries(m) : {} });
      app.toast(m ? t("Botones guardados en {emu}", { emu: name }) : t("Botones de fábrica restaurados en {emu}", { emu: name }));
      onClose();
    } catch (e) {
      app.toast(tb(String(e)));
    }
  };

  return createPortal(
    <div className="overlay dim" data-modal onClick={(e) => e.target === e.currentTarget && !waiting && onClose()}>
      <div className="pill dialog mapper" role="dialog" aria-label={t("Asignar botones")}>
        <div className="row between">
          <h2>{t("Botones en {emu}", { emu: name })}</h2>
          <button className="btn small" aria-label={t("Cerrar")} onClick={onClose}><IconX size={16} /></button>
        </div>
        <p className="muted small">{t("Elige un botón de la consola y presiona el botón de tu control que quieras usar. Los sticks se quedan como están.")}</p>
        <div className="mapper-grid">
          {map?.map(([target, raw], i) => (
            <button key={target} className={`mapper-row${waiting === target ? " waiting" : ""}`} data-autofocus={i === 0 || undefined} onClick={() => setWaiting(waiting === target ? null : target)}>
              <span className="mapper-target">{TARGET_LABEL[target] ?? target}</span>
              <span className="mapper-raw">{waiting === target ? t("Presiona un botón…") : <span className="key">{raw}</span>}</span>
            </button>
          ))}
        </div>
        <div className="row between">
          <button className="btn" onClick={() => save(null)}>{t("Restaurar de fábrica")}</button>
          <button className="btn pri" disabled={!map || !!waiting} onClick={() => save(map)}>{t("Guardar")}</button>
        </div>
      </div>
    </div>,
    document.querySelector(".shell") ?? document.body,
  );
}
