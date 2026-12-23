import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { fileUrl } from "../api";
import { t } from "../i18n";
import { useWindowSize } from "../hooks";
import type { Game } from "../types";
import { Box3D } from "./Box3D";
import { IconX } from "./Icons";

export type ViewMode = "front" | "back" | "3d";

/** Carátula a pantalla completa: portada, contraportada o la caja en 3D (se gira arrastrando y se abre). */
export function CoverViewer({ game, start, onClose }: { game: Game; start: ViewMode; onClose: () => void }) {
  const { cover: front, back, title } = game;
  const [mode, setMode] = useState<ViewMode>(start === "back" && !back ? "front" : start === "front" && !front ? "3d" : start);
  const { h: vh } = useWindowSize();
  const src = fileUrl(mode === "back" ? back : front);
  useEffect(() => {
    // Y cambia entre portada, contraportada y 3D.
    const order: ViewMode[] = [...(front ? ["front" as const] : []), ...(back ? ["back" as const] : []), "3d"];
    const next = () => setMode((m) => order[(order.indexOf(m) + 1) % order.length]);
    window.addEventListener("rb-close", onClose);
    window.addEventListener("rb-flip", next);
    return () => {
      window.removeEventListener("rb-close", onClose);
      window.removeEventListener("rb-flip", next);
    };
  }, [onClose, front, back]);
  return createPortal(
    <div className={`overlay dark theme-dark viewer${mode === "3d" ? " in3d" : ""}`} data-modal data-arrows={mode === "3d" ? "" : undefined} onClick={onClose} role="dialog" aria-label={title}>
      {mode === "3d" ? (
        <Box3D game={game} viewer height={Math.round(vh - 200)} />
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
      {mode === "3d" && <p className="viewer-hint">{t("Arrastra para girar · clic para abrir · rueda para acercar")}</p>}
    </div>,
    document.querySelector(".shell") ?? document.body,
  );
}
