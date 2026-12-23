import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open } from "@tauri-apps/plugin-dialog";
import { api, on } from "../api";
import { useApp } from "../state";
import { t } from "../i18n";
import { AddFolderButton } from "./Library";
import { IconFolder, IconMoon, IconSun, IconX } from "../components/Icons";
import { BiosSection } from "../components/Bios";
import { UpdatesSection } from "../components/Updates";
import { MetaSection } from "../components/Meta";
import type { EmuConfig, Settings } from "../types";

function Switch({ on: value, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button role="switch" aria-checked={value} aria-label={label} className={`sw${value ? " on" : ""}`} onClick={() => onChange(!value)} />;
}

export function SettingsScreen() {
  const app = useApp();
  const s = app.snap.data.settings;
  const save = (patch: Partial<Settings>) => app.saveSettings({ ...s, ...patch });
  const [covers, setCovers] = useState<{ done: number; total: number; found: number } | null>(null);
  const [openEmu, setOpenEmu] = useState<string | null>(null);
  const [installing, setInstalling] = useState<string | null>(null);

  const installFlatpak = async (key: string, name: string) => {
    setInstalling(key);
    app.toast(t("Instalando {name} con Flatpak… puede tardar unos minutos.", { name }));
    try {
      await api.installFlatpak(key);
      await app.refresh();
      app.toast(t("{name} instalado", { name }));
    } catch (e) {
      app.toast(String(e));
    } finally {
      setInstalling(null);
    }
  };

  // Descarga de emuladores que no vienen en el instalador (MAME, RPCS3, Azahar, Cemu…).
  const [emuDl, setEmuDl] = useState<{ key: string; done: number; total: number } | null>(null);
  const downloadEmu = async (key: string, name: string) => {
    setEmuDl({ key, done: 0, total: 0 });
    try {
      await api.downloadEmulator(key);
      await app.refresh();
      app.toast(t("{name} listo", { name }));
    } catch (e) {
      app.toast(String(e));
    } finally {
      setEmuDl(null);
    }
  };

  useEffect(() => {
    // `null` = terminó.
    const p = on<{ done: number; total: number; found: number } | null>("covers-progress", setCovers);
    const q = on<{ key: string; done: number; total: number }>("emu-progress", (x) => setEmuDl((cur) => (cur ? x : cur)));
    return () => { p.then((f) => f()); q.then((f) => f()); };
  }, []);

  const setEmu = (key: string, patch: Partial<EmuConfig>) =>
    save({ emulators: { ...s.emulators, [key]: { ...(s.emulators[key] ?? { enabled: true, path: "", args: "" }), ...patch } } });

  const pickDir = async (title: string) => {
    const d = await open({ directory: true, title });
    return typeof d === "string" ? d : null;
  };

  // Frentes de libretro-thumbnails y contraportadas de LaunchBox (que baja sus metadatos si hace falta).
  const [stage, setStage] = useState<"front" | "back" | null>(null);
  // Entre una etapa y otra no hay avance que mostrar, pero sigue ocupado.
  const busy = covers ?? (stage ? { done: 0, total: 0, found: 0 } : null);
  const downloadCovers = async () => {
    setCovers({ done: 0, total: 0, found: 0 });
    let front = { found: 0, total: 0 };
    try {
      setStage("front");
      if (s.covers.libretro) {
        const r = await api.downloadCovers();
        front = r;
        if (r.errors.length && !r.found && r.total) app.toast(t("No se pudieron descargar portadas. {error}", { error: r.errors[0] }));
      }
      setStage("back");
      setCovers({ done: 0, total: 0, found: 0 });
      const b = await api.downloadMissingBacks();
      await app.refresh();
      if (!front.total && !b.total) app.toast(t("Todos tus juegos ya tienen portada y contraportada"));
      else app.toast(t("Portadas: {f} de {ft} · Contraportadas: {b} de {bt}", { f: front.found, ft: front.total, b: b.found, bt: b.total }));
    } catch (e) {
      app.toast(String(e));
    } finally {
      setCovers(null);
      setStage(null);
    }
  };

  return (
    <div className="settings sc">
      <section className="pill card-s">
        <h3>{t("Apariencia")}</h3>
        <div className="row between setting-row">
          <span>{t("Idioma")}</span>
          <div className="pill seg" role="radiogroup" aria-label={t("Idioma")}>
            {/* Cada idioma con su propio nombre: no se traducen. */}
            <button role="radio" aria-checked={s.lang !== "en"} className={`chip${s.lang !== "en" ? " on" : ""}`} onClick={() => save({ lang: "es" })}>Español</button>
            <button role="radio" aria-checked={s.lang === "en"} className={`chip${s.lang === "en" ? " on" : ""}`} onClick={() => save({ lang: "en" })}>English</button>
          </div>
        </div>
        <div className="row between setting-row">
          <span>{t("Tema")}</span>
          <div className="pill seg" role="radiogroup" aria-label={t("Tema")}>
            <button role="radio" aria-checked={s.theme !== "light"} className={`chip${s.theme !== "light" ? " on" : ""}`} onClick={() => save({ theme: "dark" })}><IconMoon size={15} />{t("Oscuro")}</button>
            <button role="radio" aria-checked={s.theme === "light"} className={`chip${s.theme === "light" ? " on" : ""}`} onClick={() => save({ theme: "light" })}><IconSun size={15} />{t("Claro")}</button>
          </div>
        </div>
        <div className="row between setting-row">
          <span className="col">{t("Caja del juego")}<small className="muted">{t("En 3D tiene las medidas de la caja real: gírala arrastrando y ábrela para sacar el disco o el cartucho.")}</small></span>
          <div className="pill seg" role="radiogroup" aria-label={t("Caja del juego")}>
            <button role="radio" aria-checked={s.box_view !== "3d"} className={`chip${s.box_view !== "3d" ? " on" : ""}`} onClick={() => save({ box_view: "2d" })}>2D</button>
            <button role="radio" aria-checked={s.box_view === "3d"} className={`chip${s.box_view === "3d" ? " on" : ""}`} onClick={() => save({ box_view: "3d" })}>3D</button>
          </div>
        </div>
        <div className="row between setting-row">
          <span className="col">{t("Vitrina")}<small className="muted">{t("Al dejar de usar Retro Box, tus juegos desfilan en 3D.")} <button className="link" onClick={() => window.dispatchEvent(new CustomEvent("rb-showcase"))}>{t("Verla ahora")}</button></small></span>
          <div className="pill seg" role="radiogroup" aria-label={t("Minutos para que empiece la vitrina")}>
            {[0, 3, 5, 15].map((m) => (
              <button key={m} role="radio" aria-checked={(s.showcase ?? 5) === m} className={`chip${(s.showcase ?? 5) === m ? " on" : ""}`} onClick={() => save({ showcase: m })}>{m ? t("{n} min", { n: m }) : t("Nunca")}</button>
            ))}
          </div>
        </div>
        <div className="row between"><span>{t("Líneas de TV en el fondo")}</span><Switch label={t("Líneas de TV")} on={s.scanlines} onChange={(v) => save({ scanlines: v })} /></div>
        <div className="row between"><span>{t("Sonidos de interfaz")}</span><Switch label={t("Sonidos")} on={s.sounds} onChange={(v) => save({ sounds: v })} /></div>
        <div className="row between">
          <span className="grow">{t("Iniciar en pantalla completa")} <small className="muted nowrap">{t("(F11 la alterna)")}</small></span>
          <Switch label={t("Pantalla completa al iniciar")} on={s.start_fullscreen} onChange={(v) => { save({ start_fullscreen: v }); getCurrentWindow().setFullscreen(v); }} />
        </div>
      </section>

      <section className="pill card-s span2">
        <h3>{t("Emuladores incluidos")}</h3>
        <p className="muted small">{t("Retro Box busca cada emulador en la carpeta")} <code>emulators/&lt;{t("nombre")}&gt;</code> {app.snap.platform === "linux" ? t("junto al programa, en el PATH, en Flatpak o en la ruta que indiques.") : t("junto al programa, en el PATH, en Archivos de programa o en la ruta que indiques.")}</p>
        {app.emulators.map((e) => {
          const cfg = s.emulators[e.key] ?? e.config;
          const expanded = openEmu === e.key;
          return (
            <div key={e.key} className="emu">
              <div className="emu-head">
                <div className="emu-name">
                  <b>{e.name}</b>
                  <span className="muted small">{e.consoles}</span>
                </div>
                <div className="emu-tags">
                  <span className={`found${e.found && (!e.core || e.core_ok) ? "" : " missing"}`} title={e.found ?? ""}>{!e.found ? t("No encontrado") : e.core && !e.core_ok ? t("Falta el núcleo") : t("Encontrado")}</span>
                  <code className="lic">{e.license}</code>
                  {e.downloadable && (!e.found || (e.core && !e.core_ok)) && (
                    <button className="chip" disabled={!!emuDl} onClick={() => downloadEmu(e.key, e.name)}>
                      {emuDl?.key === e.key
                        ? (emuDl.total ? t("Descargando… {pct}%", { pct: Math.round((emuDl.done / emuDl.total) * 100) }) : t("Descargando…"))
                        : t("Descargar")}
                    </button>
                  )}
                  {!e.found && !e.core && e.flatpak && (
                    <button className="chip" disabled={!!installing} onClick={() => installFlatpak(e.key, e.name)}>
                      {installing === e.key ? t("Instalando…") : t("Instalar con Flatpak")}
                    </button>
                  )}
                </div>
                <div className="emu-actions">
                  <button className="chip" onClick={() => setOpenEmu(expanded ? null : e.key)}>{expanded ? t("Cerrar") : t("Configurar")}</button>
                  <Switch label={e.name} on={cfg.enabled} onChange={(v) => setEmu(e.key, { enabled: v })} />
                </div>
              </div>
              {expanded && (
                <div className="emu-body">
                  {e.found && <p className="muted small">{t("Ruta detectada:")} <code>{e.found}</code></p>}
                  <label className="field">
                    <span>{t("Ruta del ejecutable (vacío = automático)")}</span>
                    <div className="row">
                      <input key={cfg.path} defaultValue={cfg.path} placeholder={app.snap.platform === "windows" ? t("C:\\Emuladores\\…\\programa.exe") : t("/usr/bin/… o flatpak:id.de.la.app")} onBlur={(ev) => setEmu(e.key, { path: ev.target.value.trim() })} />
                      <button className="btn" onClick={async () => {
                        const f = await open({ directory: false, title: t("Ejecutable de {name}", { name: e.name }) });
                        if (typeof f === "string") setEmu(e.key, { path: f });
                      }}>{t("Elegir…")}</button>
                      {cfg.path && <button className="btn" aria-label={t("Quitar ruta")} onClick={() => setEmu(e.key, { path: "" })}><IconX size={16} /></button>}
                    </div>
                  </label>
                  <label className="field">
                    <span>{t("Argumentos")} ({t("fichas:")} {"{rom}"}, {"{fs}"} = {t("pantalla completa")}{e.core ? ", {core}" : ""}{e.key === "ares" ? ", {ares_system}" : ""})</span>
                    <input key={cfg.args} defaultValue={cfg.args} placeholder={e.default_args} onBlur={(ev) => setEmu(e.key, { args: ev.target.value })} />
                  </label>
                </div>
              )}
            </div>
          );
        })}
      </section>

      <BiosSection />

      <section className="pill card-s">
        <h3>{t("Biblioteca")}</h3>
        {s.rom_dirs.length === 0 && <p className="muted small">{t("Todavía no agregas carpetas.")}</p>}
        {s.rom_dirs.map((d) => (
          <div key={d} className="row dir">
            <code className="grow">{d}</code>
            <button className="btn small" aria-label={t("Quitar {dir}", { dir: d })} onClick={() => save({ rom_dirs: s.rom_dirs.filter((x) => x !== d) })}><IconX size={14} /></button>
          </div>
        ))}
        <div className="row wrap">
          <AddFolderButton label={t("Agregar carpeta")} primary={false} />
          <button className="btn pri" disabled={app.scanning || !s.rom_dirs.length} onClick={app.scan}>{app.scanning ? t("Escaneando…") : t("Escanear biblioteca")}</button>
        </div>
        <div className="row between">
          <div className="col"><span>{t("Descomprimir juegos automáticamente")}</span><span className="muted small">{t("Los .zip y .7z con juegos de consola se extraen al escanear y se borra el comprimido. Los de arcade se dejan como están.")}</span></div>
          <Switch label={t("Descomprimir juegos automáticamente")} on={s.auto_extract} onChange={(v) => save({ auto_extract: v })} />
        </div>
        <div className="row between">
          <div className="col"><span>{t("Bajar datos y portadas de los juegos nuevos")}</span><span className="muted small">{t("Descripción, clasificación, portada y contraportada, en cuanto se detecta un juego.")}</span></div>
          <Switch label={t("Bajar datos y portadas de los juegos nuevos")} on={s.auto_fetch} onChange={(v) => save({ auto_fetch: v })} />
        </div>
        <label className="field">
          <span>{t("Tu página de descargas (se abre con el botón \"Descargar juegos\" de la Biblioteca)")}</span>
          <input key={s.downloads_url} defaultValue={s.downloads_url} placeholder="https://…" onBlur={(e) => save({ downloads_url: e.target.value.trim() })} />
        </label>
      </section>

      <section className="pill card-s">
        <h3>{t("Portadas")}</h3>
        <div className="row between">
          <div className="col"><span>libretro-thumbnails</span><span className="muted small">{t("Descarga el frente por nombre de ROM (una sola vez)")}</span></div>
          <Switch label="libretro-thumbnails" on={s.covers.libretro} onChange={(v) => save({ covers: { ...s.covers, libretro: v } })} />
        </div>
        <div className="row between">
          <div className="col"><span>{t("Mis escaneos")}</span><span className="muted small">{t("Imágenes con el mismo nombre que la ROM; \"-back\" o \"-full\" para la contraportada")}</span></div>
          <Switch label={t("Mis escaneos")} on={s.covers.own} onChange={(v) => save({ covers: { ...s.covers, own: v } })} />
        </div>
        <div className="row">
          <code className="grow">{s.own_covers_dir ?? t("Carpeta de escaneos: junto a cada ROM")}</code>
          <button className="btn small" onClick={async () => { const d = await pickDir(t("Carpeta con tus escaneos")); if (d) save({ own_covers_dir: d }); }}><IconFolder size={16} /></button>
          {s.own_covers_dir && <button className="btn small" aria-label={t("Quitar carpeta")} onClick={() => save({ own_covers_dir: null })}><IconX size={14} /></button>}
        </div>
        <div className="row">
          <button className="btn pri" disabled={!!busy} onClick={downloadCovers}>
            {busy
              ? (stage === "back" ? t("Contraportadas… {done}/{total}", { done: busy.done, total: busy.total || "?" }) : t("Portadas… {done}/{total}", { done: busy.done, total: busy.total || "?" }))
              : t("Descargar portadas y contraportadas faltantes")}
          </button>
          <div className="bar-track grow"><div className="bar-fill" style={{ width: busy?.total ? `${(busy.done / busy.total) * 100}%` : 0 }} /></div>
        </div>
        <p className="muted small">{t("Después de agregar escaneos propios, vuelve a escanear la biblioteca.")}</p>
      </section>

      <MetaSection />

      <UpdatesSection />

      <section className="pill card-s">
        <h3>{t("Datos")}</h3>
        <p className="muted small">{t("Tu biblioteca, tiempo jugado y ajustes se guardan en:")}</p>
        <code>{app.snap.data_dir}</code>
      </section>
    </div>
  );
}
