import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "../api";
import { t } from "../i18n";
import { useApp } from "../state";
import { IconX } from "./Icons";
import type { Game, GameMeta } from "../types";

const ESRB_OPTIONS: [string, string][] = [
  ["", "—"], ["EC - Early Childhood", "EC"], ["E - Everyone", "E"], ["E10+ - Everyone 10+", "E10+"],
  ["T - Teen", "T"], ["M - Mature", "M"], ["AO - Adults Only", "AO"], ["RP - Rating Pending", "RP"],
];

/** Escribir a mano los datos de un juego. Se guardan y las descargas de LaunchBox ya no los cambian. */
export function MetaEditor({ game, onClose }: { game: Game; onClose: () => void }) {
  const app = useApp();
  const cur = app.snap.data.meta?.[game.id];
  const manual = app.snap.data.meta_manual?.includes(game.id) ?? false;
  const [f, setF] = useState({
    overview: cur?.overview ?? "",
    release: cur?.release ?? "",
    esrb: cur?.esrb ?? "",
    genres: cur?.genres ?? "",
    developer: cur?.developer ?? "",
    publisher: cur?.publisher ?? "",
    players: cur?.players ? String(cur.players) : "",
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const dateOk = !f.release || /^\d{4}(-\d{2}-\d{2})?$/.test(f.release.trim());

  useEffect(() => {
    window.addEventListener("rb-close", onClose);
    return () => window.removeEventListener("rb-close", onClose);
  }, [onClose]);

  const save = async () => {
    const meta: GameMeta = {
      // Lo que no se edita aquí (capturas, lomo, disco, logotipo…) se queda como está.
      ...cur,
      name: cur?.name || game.title,
      overview: f.overview.trim(),
      esrb: f.esrb,
      release: f.release.trim(),
      genres: f.genres.split(",").map((x) => x.trim()).filter(Boolean).join(", "),
      developer: f.developer.trim(),
      publisher: f.publisher.trim(),
      players: f.players ? Math.max(1, parseInt(f.players, 10) || 1) : null,
      rating: cur?.rating ?? null,
    };
    try {
      await api.setGameMeta(game.id, meta);
      await app.refresh();
      app.toast(t("Datos del juego guardados"));
      onClose();
    } catch (e) {
      app.toast(String(e));
    }
  };
  const reset = async () => {
    try {
      await api.setGameMeta(game.id, null);
      const error = await api.downloadMetadata(false).then(() => null, (e) => String(e));
      await app.refresh();
      app.toast(error ?? t("Se usan otra vez los datos de LaunchBox"));
      onClose();
    } catch (e) {
      app.toast(String(e));
    }
  };

  return createPortal(
    <div className="overlay dim" data-modal onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="pill dialog meta-editor" role="dialog" aria-label={t("Editar datos del juego")}>
        <div className="row between">
          <div className="col">
            <span className="eyebrow">{t("EDITAR DATOS")}</span>
            <h2>{game.title}</h2>
          </div>
          <button className="btn small" aria-label={t("Cerrar")} onClick={onClose}><IconX size={16} /></button>
        </div>
        <label className="field">
          <span>{t("Descripción")}</span>
          <textarea rows={5} value={f.overview} onChange={set("overview")} placeholder={t("De qué trata el juego…")} />
        </label>
        <div className="meta-editor-grid">
          <label className="field">
            <span>{t("Fecha de salida")}</span>
            <input value={f.release} onChange={set("release")} placeholder={t("AAAA-MM-DD o solo el año")} className={dateOk ? "" : "bad"} />
          </label>
          <label className="field">
            <span>{t("Jugadores")}</span>
            <input type="number" min={1} max={16} value={f.players} onChange={set("players")} placeholder="1" />
          </label>
          <label className="field">
            <span>{t("Género (separa con comas)")}</span>
            <input value={f.genres} onChange={set("genres")} placeholder={t("Acción, Aventura")} />
          </label>
          <label className="field">
            <span>{t("Desarrollador")}</span>
            <input value={f.developer} onChange={set("developer")} />
          </label>
          <label className="field">
            <span>{t("Editor")}</span>
            <input value={f.publisher} onChange={set("publisher")} />
          </label>
        </div>
        <div className="field">
          <span>{t("Clasificación ESRB")}</span>
          <div className="pill seg esrb-seg">
            {ESRB_OPTIONS.map(([v, l]) => (
              <button key={l} className={`chip${f.esrb === v ? " on" : ""}`} onClick={() => setF({ ...f, esrb: v })}>{l}</button>
            ))}
          </div>
        </div>
        {!dateOk && <p className="small warn-text">{t("La fecha debe ser AAAA-MM-DD (por ejemplo 1998-03-29) o solo el año.")}</p>}
        <div className="row between wrap">
          {manual ? <button className="btn" onClick={reset}>{t("Volver a los datos de LaunchBox")}</button> : <span />}
          <div className="row">
            <button className="btn" onClick={onClose}>{t("Cancelar")}</button>
            <button className="btn pri" disabled={!dateOk} onClick={save}>{t("Guardar")}</button>
          </div>
        </div>
      </div>
    </div>,
    document.querySelector(".shell") ?? document.body,
  );
}
