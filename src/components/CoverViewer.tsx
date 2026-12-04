import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { fileUrl } from "../api";
import { t } from "../i18n";
import { useWindowSize } from "../hooks";
import { Box3D } from "./Box3D";
import { IconX } from "./Icons";

type Mode = "front" | "back" | "3d";

/** Carátula a pantalla completa: portada, contraportada o la caja en 3D (se gira arrastrando). */
export function CoverViewer({ id, fmt, front, back, start, title, onClose }: { id: string; fmt: string; front: string | null; back: string | null; start: "front" | "back"; title: string; onClose: () => void }) {
  const [mode, setMode] = useState<Mode>(start === "back" && back ? "back" : "front");
  const { h: vh } = useWindowSize();
  const src = fileUrl(mode === "back" ? back : front);
  useEffect(() => {
    // Y cambia entre portada, contraportada y 3D.
    const order: Mode[] = back ? ["front", "back", "3d"] : ["front", "3d"];
    const next = () => setMode((m) => order[(order.indexOf(m) + 1) % order.length]);
    const key = (e: KeyboardEvent) => { if (mode !== "3d" && (e.key === "ArrowLeft" || e.key === "ArrowRight")) next(); };
    window.addEventListener("rb-close", onClose);
    window.addEventListener("rb-flip", next);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("rb-close", onClose);
      window.removeEventListener("rb-flip", next);
      window.removeEventListener("keydown", key);
    };
  }, [onClose, back, mode]);
  if (!front && !back) return null;
  return createPortal(
    <div className="overlay dark viewer" data-modal onClick={onClose} role="dialog" aria-label={title}>
      {mode === "3d" ? (
        <Box3D id={id} title={title} fmt={fmt} front={front} back={back} height={Math.round(Math.min(560, vh * 0.62))} />
      ) : (
        src && <img key={mode} className="viewer-img" src={src} alt={mode === "back" ? t("Contraportada") : t("Portada")} onClick={(e) => e.stopPropagation()} />
      )}
      <div className="row viewer-bar" onClick={(e) => e.stopPropagation()}>
        <div className="pill seg">
          {front && <button className={`chip${mode === "front" ? " on" : ""}`} onClick={() => setMode("front")}>{t("Portada")}</button>}
          {back && <button className={`chip${mode === "back" ? " on" : ""}`} onClick={() => setMode("back")}>{t("Contraportada")}</button>}
          <button className={`chip${mode === "3d" ? " on" : ""}`} data-autofocus onClick={() => setMode("3d")}>{t("Caja 3D")}</button>
        </div>
        <button className="btn small" aria-label={t("Cerrar")} onClick={onClose}><IconX size={16} /></button>
      </div>
      {mode === "3d" && <p className="viewer-hint">{t("Arrastra para girar la caja")}</p>}
    </div>,
    document.querySelector(".shell") ?? document.body,
  );
}
