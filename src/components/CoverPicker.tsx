import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { api, bustImage } from "../api";
import { useApp } from "../state";
import { IconSearch, IconX } from "./Icons";
import type { Game } from "../types";

/** Busca portadas en libretro-thumbnails para un juego y deja elegir una, aunque ya tenga portada. */
export function CoverPicker({ game, onClose }: { game: Game; onClose: () => void }) {
  const app = useApp();
  const [q, setQ] = useState(game.title);
  const [results, setResults] = useState<{ name: string; url: string }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);

  const search = async (query: string) => {
    setBusy(true);
    try {
      setResults(await api.coverCandidates(game.id, query));
    } catch (e) {
      app.toast(String(e));
      setResults([]);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => { search(game.title); }, [game.id]);
  useEffect(() => {
    window.addEventListener("rb-close", onClose);
    return () => window.removeEventListener("rb-close", onClose);
  }, [onClose]);

  const choose = async (name: string) => {
    setSaving(name);
    try {
      const g = await api.setCoverFromLibretro(game.id, name);
      bustImage(g.cover);
      app.updateGame(g);
      app.toast("Portada guardada");
      onClose();
    } catch (e) {
      app.toast(String(e));
    } finally {
      setSaving(null);
    }
  };

  return createPortal(
    <div className="overlay dim" data-modal onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="pill dialog picker" role="dialog" aria-label="Buscar portada">
        <div className="row between">
          <h2>Buscar portada</h2>
          <button className="btn small" aria-label="Cerrar" onClick={onClose}><IconX size={16} /></button>
        </div>
        <form className="row" onSubmit={(e) => { e.preventDefault(); search(q); }}>
          <label className="pill search grow">
            <IconSearch size={16} />
            <span className="sr">Nombre del juego</span>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nombre del juego…" />
          </label>
          <button className="btn pri" type="submit" disabled={busy}>{busy ? "Buscando…" : "Buscar"}</button>
        </form>
        <p className="muted small">Portadas de libretro-thumbnails para {app.sys(game.system)?.label}. Elige la que quieras usar.</p>
        <div className="picker-grid">
          {results?.map((r, i) => (
            <button key={r.name} className="bare picker-item" data-autofocus={i === 0 || undefined} disabled={!!saving} onClick={() => choose(r.name)} title={r.name}>
              <span className="picker-img"><img src={r.url} alt="" loading="lazy" onError={(e) => e.currentTarget.closest(".picker-item")?.classList.add("broken")} /></span>
              <span className="picker-name">{saving === r.name ? "Guardando…" : r.name}</span>
            </button>
          ))}
          {results && !results.length && !busy && <p className="muted">No encontré portadas con ese nombre. Prueba con menos palabras o el nombre en inglés.</p>}
        </div>
      </div>
    </div>,
    document.querySelector(".shell") ?? document.body,
  );
}
