import { useEffect, useState } from "react";
import { api, on } from "../api";
import { useApp } from "../state";
import type { GameMeta } from "../types";
// Insignias oficiales de la ESRB (dominio público, Wikimedia Commons, versión 2013).
import esrbEC from "../assets/esrb/EC.svg";
import esrbE from "../assets/esrb/E.svg";
import esrbE10 from "../assets/esrb/E10.svg";
import esrbT from "../assets/esrb/T.svg";
import esrbM from "../assets/esrb/M.svg";
import esrbAO from "../assets/esrb/AO.svg";
import esrbRP from "../assets/esrb/RP.svg";

// Metadatos de LaunchBox Games DB: descripción, clasificación ESRB, fecha de salida, género…

/** Código ESRB → [insignia, descripción en español]. */
const ESRB: Record<string, [string, string]> = {
  EC: [esrbEC, "Primera infancia"],
  E: [esrbE, "Para todos"],
  "E10+": [esrbE10, "Mayores de 10 años"],
  T: [esrbT, "Adolescentes (13+)"],
  M: [esrbM, "Maduro (17+)"],
  AO: [esrbAO, "Solo adultos (18+)"],
  RP: [esrbRP, "Clasificación pendiente"],
};

const GENRES: Record<string, string> = {
  Action: "Acción", Adventure: "Aventura", "Role-Playing": "Rol", Platform: "Plataformas", Racing: "Carreras", Sports: "Deportes",
  Puzzle: "Rompecabezas", Shooter: "Disparos", Stealth: "Sigilo", Horror: "Terror", Strategy: "Estrategia", Fighting: "Pelea",
  Simulation: "Simulación", Music: "Música", Party: "Fiesta", Education: "Educativo", Educational: "Educativo", Compilation: "Recopilación",
  "Board Game": "Juego de mesa", "Construction and Management Simulation": "Construcción y gestión", "Flight Simulator": "Simulador de vuelo",
  "Life Simulation": "Simulación de vida", Sandbox: "Mundo abierto", "Vehicle Simulation": "Simulación de vehículos", "Visual Novel": "Novela visual",
  "Light Gun": "Pistola de luz", Quiz: "Preguntas", Cards: "Cartas", Casino: "Casino", Pinball: "Pinball", "Beat 'em Up": "Beat 'em up",
  Fishing: "Pesca", Rhythm: "Ritmo", "Interactive Movie": "Película interactiva", Survival: "Supervivencia", Open: "Mundo abierto",
};

/** [insignia, descripción] de la clasificación; `null` si no tiene o es un código desconocido. */
export function esrbOf(m: GameMeta): [string, string] | null {
  const code = m.esrb.split(" - ")[0]?.trim();
  return code ? ESRB[code] ?? null : null;
}

export function fmtRelease(r: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(r)) {
    const [y, mo, d] = r.split("-").map(Number);
    return new Date(y, mo - 1, d).toLocaleDateString("es-MX", { day: "numeric", month: "long", year: "numeric" });
  }
  return r;
}

export function genresEs(g: string): string {
  return g.split(",").map((x) => x.trim()).filter(Boolean).map((x) => GENRES[x] ?? x).join(", ");
}

/** Bloque de la ficha del juego: clasificación, fecha, género, estudio y descripción. */
export function GameMetaBlock({ meta, onDownload, busy }: { meta: GameMeta | undefined; onDownload: () => void; busy: boolean }) {
  const [more, setMore] = useState(false);
  if (!meta) {
    return (
      <div className="meta-empty">
        <span className="muted small">Sin descripción, clasificación ni fecha de salida todavía.</span>
        <button className="chip" disabled={busy} onClick={onDownload}>{busy ? "Descargando…" : "Descargar metadatos"}</button>
      </div>
    );
  }
  const esrb = esrbOf(meta);
  const studio = [meta.developer, meta.publisher].filter((x, i, a) => x && a.indexOf(x) === i).join(" · ");
  return (
    <div className="meta">
      <div className="meta-facts">
        {esrb && (
          <span className="esrb" title={`ESRB: ${meta.esrb}`}>
            <img src={esrb[0]} alt={`ESRB ${meta.esrb}`} draggable={false} />
            <span>{esrb[1]}</span>
          </span>
        )}
        {meta.release && <div><span className="muted">Salida</span><b>{fmtRelease(meta.release)}</b></div>}
        {meta.genres && <div><span className="muted">Género</span><b>{genresEs(meta.genres)}</b></div>}
        {studio && <div><span className="muted">Estudio</span><b>{studio}</b></div>}
        {meta.players != null && meta.players > 0 && <div><span className="muted">Jugadores</span><b>{meta.players}</b></div>}
      </div>
      {meta.overview && (
        <div className="meta-overview">
          <p className={more ? "" : "clamp"}>{meta.overview}</p>
          {meta.overview.length > 260 && <button className="chip" onClick={() => setMore(!more)}>{more ? "Ver menos" : "Leer más"}</button>}
        </div>
      )}
    </div>
  );
}

/** Descarga los metadatos y avisa el resultado. Lo usan Ajustes y la ficha del juego. */
export function useMetaDownload() {
  const app = useApp();
  const [progress, setProgress] = useState<{ stage: string; done: number; total: number } | null>(null);
  useEffect(() => {
    const p = on<{ stage: string; done: number; total: number }>("meta-progress", setProgress);
    return () => { p.then((f) => f()); };
  }, []);
  const run = async (force = false) => {
    setProgress({ stage: "inicio", done: 0, total: 0 });
    try {
      const r = await api.downloadMetadata(force);
      await app.refresh();
      app.toast(r.total ? `Metadatos listos: ${r.found} de ${r.total} juegos` : "Metadatos descargados. Agrega juegos para verlos.");
    } catch (e) {
      app.toast(String(e));
    } finally {
      setProgress(null);
    }
  };
  const label = !progress ? null
    : progress.stage === "descarga" ? `Descargando base… ${progress.total ? Math.round((progress.done / progress.total) * 100) : 0}%`
    : progress.stage === "procesando" ? "Preparando base…"
    : progress.stage === "asignando" ? "Asignando a tus juegos…"
    : "Conectando…";
  return { run, busy: !!progress, label, progress };
}

/** Sección "Metadatos" de Ajustes. */
export function MetaSection() {
  const app = useApp();
  const { run, busy, label, progress } = useMetaDownload();
  const n = Object.keys(app.snap.data.meta ?? {}).length;
  const pct = progress?.stage === "descarga" && progress.total ? (progress.done / progress.total) * 100 : busy ? 100 : 0;
  return (
    <section className="pill card-s">
      <h3>Metadatos</h3>
      <p className="muted small">
        Descripción, clasificación ESRB, fecha de salida, género y estudio de cada juego, desde la base pública de LaunchBox Games DB
        (en inglés). Se descarga una vez (~110 MB) y luego funciona sin internet.
      </p>
      <p className="small">{n ? `${n} de ${app.games.length} juegos tienen metadatos.` : "Todavía no descargas metadatos."}</p>
      <div className="row">
        <button className="btn pri" disabled={busy} onClick={() => run(false)}>{label ?? "Descargar metadatos"}</button>
        <div className="bar-track grow"><div className="bar-fill" style={{ width: `${pct}%` }} /></div>
      </div>
      {n > 0 && !busy && <button className="chip" onClick={() => run(true)}>Actualizar la base (juegos nuevos)</button>}
    </section>
  );
}
