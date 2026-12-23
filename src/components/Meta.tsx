import { useEffect, useState } from "react";
import { api, on } from "../api";
import { useApp } from "../state";
import { getLang, locale, t } from "../i18n";
import type { GameMeta } from "../types";
import { translateMany } from "../translate";
// Insignias oficiales de la ESRB (dominio público, Wikimedia Commons, versión 2013).
import esrbEC from "../assets/esrb/EC.svg";
import esrbE from "../assets/esrb/E.svg";
import esrbE10 from "../assets/esrb/E10.svg";
import esrbT from "../assets/esrb/T.svg";
import esrbM from "../assets/esrb/M.svg";
import esrbAO from "../assets/esrb/AO.svg";
import esrbRP from "../assets/esrb/RP.svg";

// Metadatos de LaunchBox Games DB: descripción, clasificación ESRB, fecha de salida, género…

/** Código ESRB → [insignia, descripción]. La descripción se traduce al dibujar (el idioma puede cambiar). */
const ESRB: Record<string, [string, () => string]> = {
  EC: [esrbEC, () => t("Primera infancia")],
  E: [esrbE, () => t("Para todos")],
  "E10+": [esrbE10, () => t("Mayores de 10 años")],
  T: [esrbT, () => t("Adolescentes (13+)")],
  M: [esrbM, () => t("Maduro (17+)")],
  AO: [esrbAO, () => t("Solo adultos (18+)")],
  RP: [esrbRP, () => t("Clasificación pendiente")],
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
  const e = code ? ESRB[code] : undefined;
  return e ? [e[0], e[1]()] : null;
}

export function fmtRelease(r: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(r)) {
    const [y, mo, d] = r.split("-").map(Number);
    return new Date(y, mo - 1, d).toLocaleDateString(locale(), { day: "numeric", month: "long", year: "numeric" });
  }
  return r;
}

/** Géneros para mostrar: en español la traducción de la tabla; en inglés el nombre original de LaunchBox. */
export function genresEs(g: string): string {
  const en = getLang() === "en";
  return g.split(",").map((x) => x.trim()).filter(Boolean).map((x) => (en ? x : GENRES[x] ?? x)).join(", ");
}

/** Bloque de la ficha del juego: clasificación, fecha, género, estudio y descripción. */
export function GameMetaBlock({ gameId, meta, onDownload, busy }: { gameId: string; meta: GameMeta | undefined; onDownload: () => void; busy: boolean }) {
  const app = useApp();
  const tr = useTranslator();
  const [more, setMore] = useState(false);
  const [showOriginal, setShowOriginal] = useState(false);
  const [translating, setTranslating] = useState(false);
  const spanish = getLang() === "es";
  const translated = app.snap.data.meta_es?.[gameId];

  const translateThis = async () => {
    if (!meta?.overview) return;
    setTranslating(true);
    try {
      if (!tr.ready) await tr.download();
      const [es] = await translateMany([meta.overview]);
      if (es) {
        await api.saveTranslations({ [gameId]: es });
        app.mergeMetaEs({ [gameId]: es });
      }
    } catch (e) {
      app.toast(String(e));
    } finally {
      setTranslating(false);
    }
  };
  // Con el traductor ya descargado, la descripción se traduce sola al abrir la ficha.
  useEffect(() => {
    if (spanish && meta?.overview && !translated && tr.ready && !translating) translateThis();
  }, [gameId, spanish, tr.ready, meta?.overview]);

  if (!meta) {
    return (
      <div className="meta-empty">
        <span className="muted small">{t("Sin descripción, clasificación ni fecha de salida todavía.")}</span>
        <button className="chip" disabled={busy} onClick={onDownload}>{busy ? t("Descargando…") : t("Descargar metadatos")}</button>
      </div>
    );
  }
  const esrb = esrbOf(meta);
  const studio = [meta.developer, meta.publisher].filter((x, i, a) => x && a.indexOf(x) === i).join(" · ");
  const text = spanish && translated && !showOriginal ? translated : meta.overview;
  return (
    <div className="meta">
      <div className="meta-facts">
        {esrb && (
          <span className="esrb" title={`ESRB: ${meta.esrb}`}>
            <img src={esrb[0]} alt={`ESRB ${meta.esrb}`} draggable={false} />
            <span>{esrb[1]}</span>
          </span>
        )}
        {meta.release && <div><span className="muted">{t("Salida")}</span><b>{fmtRelease(meta.release)}</b></div>}
        {meta.genres && <div><span className="muted">{t("Género")}</span><b>{genresEs(meta.genres)}</b></div>}
        {studio && <div><span className="muted">{t("Estudio")}</span><b>{studio}</b></div>}
        {meta.players != null && meta.players > 0 && <div><span className="muted">{t("Jugadores")}</span><b>{meta.players}</b></div>}
      </div>
      {meta.overview && (
        <div className="meta-overview">
          <p className={more ? "" : "clamp"}>{text}</p>
          <div className="row wrap">
            {text.length > 260 && <button className="chip" onClick={() => setMore(!more)}>{more ? t("Ver menos") : t("Leer más")}</button>}
            {spanish && translated && (
              <button className="chip" onClick={() => setShowOriginal(!showOriginal)}>{showOriginal ? t("Ver traducción") : t("Ver original (inglés)")}</button>
            )}
            {spanish && !translated && (
              <button className="chip" disabled={translating || tr.busy} onClick={translateThis}>
                {translating ? (tr.busy ? tr.label : t("Traduciendo…")) : t("Traducir al español")}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** Estado y descarga del traductor sin internet (compartido entre la ficha y Ajustes). */
export function useTranslator() {
  const app = useApp();
  const [ready, setReady] = useState<boolean | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  useEffect(() => {
    api.translatorStatus().then((s) => setReady(s.ready)).catch(() => setReady(false));
    const p = on<{ done: number; total: number }>("translator-progress", setProgress);
    return () => { p.then((f) => f()); };
  }, []);
  const download = async () => {
    setProgress({ done: 0, total: 0 });
    try {
      const s = await api.downloadTranslator();
      setReady(s.ready);
    } catch (e) {
      app.toast(String(e));
      throw e;
    } finally {
      setProgress(null);
    }
  };
  const pct = progress?.total ? Math.round((progress.done / progress.total) * 100) : 0;
  return { ready: !!ready, busy: !!progress, pct, label: progress ? t("Descargando traductor… {pct}%", { pct }) : null, download };
}

/** Descarga los metadatos y avisa el resultado. Lo usan Ajustes y la ficha del juego. */
export function useMetaDownload() {
  const app = useApp();
  const [progress, setProgress] = useState<{ stage: string; done: number; total: number } | null>(null);
  useEffect(() => {
    // Llega `null` al terminar, aunque la descarga la haya empezado otra parte (la renovación automática, un escaneo).
    const p = on<{ stage: string; done: number; total: number } | null>("meta-progress", setProgress);
    return () => { p.then((f) => f()); };
  }, []);
  const run = async (force = false) => {
    setProgress({ stage: "inicio", done: 0, total: 0 });
    try {
      const r = await api.downloadMetadata(force);
      await app.refresh();
      if (r.warning) app.toast(t("No se pudo actualizar la base; se siguen usando los datos que ya tenías. {error}", { error: r.warning }));
      else app.toast(r.total ? t("Metadatos listos: {found} de {total} juegos", { found: r.found, total: r.total }) : t("Metadatos descargados. Agrega juegos para verlos."));
    } catch (e) {
      app.toast(String(e));
    } finally {
      setProgress(null);
    }
  };
  const label = !progress ? null
    : progress.stage === "descarga" ? t("Descargando base… {pct}%", { pct: progress.total ? Math.round((progress.done / progress.total) * 100) : 0 })
    : progress.stage === "procesando" ? t("Preparando base…")
    : progress.stage === "asignando" ? t("Asignando a tus juegos…")
    : t("Conectando…");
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
      <h3>{t("Metadatos")}</h3>
      <p className="muted small">
        {t("Descripción, clasificación ESRB, fecha de salida, género y estudio de cada juego, desde la base pública de LaunchBox Games DB (en inglés). Se descarga una vez (~110 MB) y luego funciona sin internet.")}
      </p>
      {app.snap.meta_base === "vieja" && <p className="notice small">{t("Tu base es de una versión anterior: actualízala para ver los discos, cartuchos y logotipos reales de tus juegos.")}</p>}
      <p className="small">{n ? t("{n} de {total} juegos tienen metadatos.", { n, total: app.games.length }) : t("Todavía no descargas metadatos.")}</p>
      <div className="row">
        <button className="btn pri" disabled={busy} onClick={() => run(false)}>{label ?? (app.snap.meta_base === "vieja" ? t("Actualizar metadatos") : t("Descargar metadatos"))}</button>
        <div className="bar-track grow"><div className="bar-fill" style={{ width: `${pct}%` }} /></div>
      </div>
      {n > 0 && !busy && <button className="chip" onClick={() => run(true)}>{t("Actualizar la base (juegos nuevos)")}</button>}
      {getLang() === "es" && n > 0 && <TranslateAll />}
    </section>
  );
}

/** Traduce al español todas las descripciones que falten (dentro de Ajustes → Metadatos). */
function TranslateAll() {
  const app = useApp();
  const tr = useTranslator();
  const [count, setCount] = useState<{ done: number; total: number } | null>(null);
  const meta = app.snap.data.meta ?? {};
  const done = app.snap.data.meta_es ?? {};
  const pending = Object.entries(meta).filter(([id, m]) => m.overview && !done[id]);

  const run = async () => {
    try {
      if (!tr.ready) await tr.download();
      const ids = pending.map(([id]) => id);
      setCount({ done: 0, total: ids.length });
      // Por lotes de 10: se guarda lo traducido aunque se cierre la app a medias.
      for (let i = 0; i < ids.length; i += 10) {
        const batch = ids.slice(i, i + 10);
        const out = await translateMany(batch.map((id) => meta[id].overview), (d) => setCount({ done: i + d, total: ids.length }));
        const items: Record<string, string> = {};
        batch.forEach((id, k) => { if (out[k]) items[id] = out[k]; });
        await api.saveTranslations(items);
        app.mergeMetaEs(items);
      }
      app.toast(t("Descripciones traducidas: {n}", { n: ids.length }));
    } catch (e) {
      app.toast(String(e));
    } finally {
      setCount(null);
    }
  };

  const pct = count ? (count.total ? (count.done / count.total) * 100 : 0) : tr.busy ? tr.pct : 0;
  return (
    <div className="translate-all">
      <p className="muted small">
        {t("Las descripciones vienen en inglés. Retro Box las traduce al español sin internet con el traductor de Firefox (se descarga una vez, ~37 MB).")}
      </p>
      <div className="row">
        <button className="btn" disabled={!pending.length || !!count || tr.busy} onClick={run}>
          {count ? t("Traduciendo… {done} de {total}", { done: count.done, total: count.total })
            : tr.busy ? tr.label
            : pending.length ? t("Traducir {n} descripciones", { n: pending.length }) : t("Todas las descripciones están traducidas")}
        </button>
        <div className="bar-track grow"><div className="bar-fill" style={{ width: `${pct}%` }} /></div>
      </div>
    </div>
  );
}
