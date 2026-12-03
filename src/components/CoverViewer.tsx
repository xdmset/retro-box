import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { fileUrl } from "../api";
import { t } from "../i18n";
import { IconX } from "./Icons";

/** Carátula a pantalla completa. Si hay contraportada, se puede cambiar entre las dos. */
export function CoverViewer({ front, back, start, title, onClose }: { front: string | null; back: string | null; start: "front" | "back"; title: string; onClose: () => void }) {
  const [side, setSide] = useState<"front" | "back">(start === "back" && back ? "back" : "front");
  const src = fileUrl(side === "back" ? back : front);
  useEffect(() => {
    const flip = () => { if (front && back) setSide((s) => (s === "front" ? "back" : "front")); };
    const key = (e: KeyboardEvent) => { if (e.key === "ArrowLeft" || e.key === "ArrowRight") flip(); };
    window.addEventListener("rb-close", onClose);
    window.addEventListener("rb-flip", flip);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("rb-close", onClose);
      window.removeEventListener("rb-flip", flip);
      window.removeEventListener("keydown", key);
    };
  }, [onClose, front, back]);
  if (!src) return null;
  return createPortal(
    <div className="overlay dark viewer" data-modal onClick={onClose} role="dialog" aria-label={title}>
      <img key={side} className="viewer-img" src={src} alt={side === "back" ? t("Contraportada") : t("Portada")} onClick={(e) => e.stopPropagation()} />
      <div className="row viewer-bar" onClick={(e) => e.stopPropagation()}>
        {front && back && (
          <div className="pill seg">
            <button className={`chip${side === "front" ? " on" : ""}`} onClick={() => setSide("front")}>{t("Portada")}</button>
            <button className={`chip${side === "back" ? " on" : ""}`} data-autofocus onClick={() => setSide("back")}>{t("Contraportada")}</button>
          </div>
        )}
        <button className="btn small" aria-label={t("Cerrar")} onClick={onClose}><IconX size={16} /></button>
      </div>
    </div>,
    document.querySelector(".shell") ?? document.body,
  );
}
