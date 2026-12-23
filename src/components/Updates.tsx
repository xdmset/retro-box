import { useEffect, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { useApp } from "../state";
import { t } from "../i18n";
import { createPortal } from "react-dom";
import { changesSince } from "../changelog";

// Actualizaciones: Retro Box revisa en GitHub si hay una versión publicada más nueva.
// En Windows y en el AppImage de Linux se descarga e instala sola; con .deb/.rpm se abre la página de descarga.

const RELEASES = "https://github.com/xdmset/retro-box/releases/latest";

type Kind = "windows" | "appimage" | "paquete";

export interface UpdateState {
  available: Update | null;
  checking: boolean;
  progress: number | null;
}

let shared: UpdateState = { available: null, checking: false, progress: null };
const listeners = new Set<(s: UpdateState) => void>();
function set(patch: Partial<UpdateState>) {
  shared = { ...shared, ...patch };
  listeners.forEach((l) => l(shared));
}

/** Busca una versión nueva. Sin internet no hace nada (devuelve null). */
export async function checkForUpdate(): Promise<Update | null> {
  set({ checking: true });
  try {
    const u = await check();
    set({ available: u });
    return u;
  } finally {
    set({ checking: false });
  }
}

/** Instala la actualización (o abre la página si la app se instaló con .deb/.rpm). */
export async function installUpdate(toast: (m: string) => void) {
  const u = shared.available;
  if (!u) return;
  const kind = await invoke<Kind>("install_kind");
  if (kind === "paquete") {
    await invoke("open_url", { url: RELEASES });
    toast(t("Descarga el paquete nuevo (.rpm o .deb) e instálalo encima del actual."));
    return;
  }
  let total = 0;
  let got = 0;
  set({ progress: 0 });
  try {
    await u.downloadAndInstall((e) => {
      if (e.event === "Started") total = e.data.contentLength ?? 0;
      if (e.event === "Progress") { got += e.data.chunkLength; set({ progress: total ? got / total : null }); }
    });
    toast(t("Actualización instalada. Reiniciando Retro Box…"));
    await relaunch();
  } catch (e) {
    set({ progress: null });
    toast(t("No se pudo actualizar: {error}", { error: String(e) }));
  }
}

export function useUpdates(): UpdateState {
  const [s, setS] = useState(shared);
  useEffect(() => {
    listeners.add(setS);
    return () => { listeners.delete(setS); };
  }, []);
  return s;
}

/** Aviso flotante cuando hay versión nueva. Revisa una vez al abrir la app. */
export function UpdateBanner() {
  const app = useApp();
  const { available, progress } = useUpdates();
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => { checkForUpdate().catch(() => {}); }, 4000);
    return () => window.clearTimeout(timer);
  }, []);
  if (!available || hidden) return null;
  return (
    <div className="pill update-banner" role="status">
      <div className="col">
        <b>{t("Nueva versión {version}", { version: available.version })}</b>
        <span className="muted small">
          {progress != null ? t("Descargando… {pct}%", { pct: Math.round(progress * 100) }) : t("Ya puedes actualizar Retro Box.")}
        </span>
      </div>
      {progress == null && (
        <>
          <button className="btn small" onClick={() => setHidden(true)}>{t("Más tarde")}</button>
          <button className="btn pri small" onClick={() => installUpdate(app.toast)}>{t("Actualizar")}</button>
        </>
      )}
    </div>
  );
}

/** Sección "Actualizaciones" de Ajustes. */
export function UpdatesSection() {
  const app = useApp();
  const { available, checking, progress } = useUpdates();
  const [version, setVersion] = useState("");
  useEffect(() => { getVersion().then(setVersion).catch(() => {}); }, []);
  const search = async () => {
    try {
      const u = await checkForUpdate();
      if (!u) app.toast(t("Ya tienes la versión más reciente"));
    } catch {
      app.toast(t("No se pudo revisar. ¿Hay conexión a internet?"));
    }
  };
  return (
    <section className="pill card-s">
      <h3>{t("Actualizaciones")}</h3>
      <p className="muted small">{t("Versión instalada:")} <b>{version || "…"}</b>. {t("Retro Box revisa al abrirse si hay una nueva y te avisa.")}</p>
      {available && <p className="small">{t("Disponible:")} <b>{available.version}</b>{available.body ? ` — ${available.body.split("\n")[0]}` : ""}</p>}
      <div className="row wrap">
        {available
          ? <button className="btn pri" disabled={progress != null} onClick={() => installUpdate(app.toast)}>{progress != null ? t("Descargando… {pct}%", { pct: Math.round((progress ?? 0) * 100) }) : t("Actualizar a {version}", { version: available.version })}</button>
          : <button className="btn" disabled={checking} onClick={search}>{checking ? t("Buscando…") : t("Buscar actualizaciones")}</button>}
      </div>
    </section>
  );
}

/** Una vez después de actualizar: "Retro Box se actualizó a la versión X" con sus novedades. */
export function WhatsNew() {
  const app = useApp();
  const [version, setVersion] = useState<string | null>(null);
  const settings = app.snap.data.settings;
  useEffect(() => { getVersion().then(setVersion).catch(() => {}); }, []);
  const last = settings.last_version ?? "";
  // Primera vez que se abre (o datos de antes de este aviso): se guarda la versión sin mostrar nada.
  useEffect(() => {
    if (version && !last) app.saveSettings({ ...settings, last_version: version });
  }, [version, last]);
  const close = () => { if (version) app.saveSettings({ ...settings, last_version: version }); };
  const shown = !!version && !!last && last !== version;
  useEffect(() => {
    if (!shown) return;
    window.addEventListener("rb-close", close);
    return () => window.removeEventListener("rb-close", close);
  });
  if (!shown) return null;
  const changes = changesSince(last, version);
  return createPortal(
    <div className="overlay dim" data-modal>
      <div className="pill dialog whats-new" role="dialog" aria-label={t("Retro Box se actualizó")}>
        <span className="eyebrow">{t("ACTUALIZADO")}</span>
        <h2>{t("Retro Box se actualizó a la versión {v}", { v: version })}</h2>
        {changes.length > 0 && (
          <ul className="changes">
            {changes.flatMap((c) => c.items).map((item) => <li key={item}>{t(item)}</li>)}
          </ul>
        )}
        <button className="btn pri" data-autofocus onClick={close}>{t("¡Genial!")}</button>
      </div>
    </div>,
    document.querySelector(".shell") ?? document.body,
  );
}
