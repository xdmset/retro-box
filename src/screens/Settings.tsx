import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open } from "@tauri-apps/plugin-dialog";
import { api, on } from "../api";
import { useApp } from "../state";
import { AddFolderButton } from "./Library";
import { IconFolder, IconX } from "../components/Icons";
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
    app.toast(`Instalando ${name} con Flatpak… puede tardar unos minutos.`);
    try {
      await api.installFlatpak(key);
      await app.refresh();
      app.toast(`${name} instalado`);
    } catch (e) {
      app.toast(String(e));
    } finally {
      setInstalling(null);
    }
  };

  useEffect(() => {
    const p = on<{ done: number; total: number; found: number }>("covers-progress", setCovers);
    return () => { p.then((f) => f()); };
  }, []);

  const setEmu = (key: string, patch: Partial<EmuConfig>) =>
    save({ emulators: { ...s.emulators, [key]: { ...(s.emulators[key] ?? { enabled: true, path: "", args: "" }), ...patch } } });

  const pickDir = async (title: string) => {
    const d = await open({ directory: true, title });
    return typeof d === "string" ? d : null;
  };

  const downloadCovers = async () => {
    setCovers({ done: 0, total: 0, found: 0 });
    try {
      const r = await api.downloadCovers();
      await app.refresh();
      if (!r.total) app.toast("Todos tus juegos ya tienen portada");
      else if (r.errors.length && !r.found) app.toast(`No se pudieron descargar portadas. ${r.errors[0]}`);
      else app.toast(`Portadas encontradas: ${r.found} de ${r.total}${r.found < r.total ? ". Las que faltan puedes ponerlas tú (mismo nombre que la ROM)." : ""}`);
    } catch (e) {
      app.toast(String(e));
    } finally {
      setCovers(null);
    }
  };

  return (
    <div className="settings sc">
      <section className="pill card-s">
        <h3>Apariencia</h3>
        <div className="row">
          <button className={`btn grow${s.theme !== "light" ? " pri" : ""}`} onClick={() => save({ theme: "dark" })}>Oscuro</button>
          <button className={`btn grow${s.theme === "light" ? " pri" : ""}`} onClick={() => save({ theme: "light" })}>Claro</button>
        </div>
        <div className="row between"><span>Líneas de TV en el fondo</span><Switch label="Líneas de TV" on={s.scanlines} onChange={(v) => save({ scanlines: v })} /></div>
        <div className="row between"><span>Sonidos de interfaz</span><Switch label="Sonidos" on={s.sounds} onChange={(v) => save({ sounds: v })} /></div>
        <div className="row between">
          <span className="grow">Iniciar en pantalla completa <small className="muted nowrap">(F11 la alterna)</small></span>
          <Switch label="Pantalla completa al iniciar" on={s.start_fullscreen} onChange={(v) => { save({ start_fullscreen: v }); getCurrentWindow().setFullscreen(v); }} />
        </div>
      </section>

      <section className="pill card-s span2">
        <h3>Emuladores incluidos</h3>
        <p className="muted small">Retro Box busca cada emulador en la carpeta <code>emulators/&lt;nombre&gt;</code> junto al programa, en el PATH{app.snap.platform === "linux" ? ", en Flatpak" : ", en Archivos de programa"} o en la ruta que indiques.</p>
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
                  <span className={`found${e.found ? "" : " missing"}`} title={e.found ?? ""}>{e.found ? "Encontrado" : "No encontrado"}</span>
                  <code className="lic">{e.license}</code>
                  {!e.found && e.flatpak && (
                    <button className="chip" disabled={!!installing} onClick={() => installFlatpak(e.key, e.name)}>
                      {installing === e.key ? "Instalando…" : "Instalar con Flatpak"}
                    </button>
                  )}
                </div>
                <div className="emu-actions">
                  <button className="chip" onClick={() => setOpenEmu(expanded ? null : e.key)}>{expanded ? "Cerrar" : "Configurar"}</button>
                  <Switch label={e.name} on={cfg.enabled} onChange={(v) => setEmu(e.key, { enabled: v })} />
                </div>
              </div>
              {expanded && (
                <div className="emu-body">
                  {e.found && <p className="muted small">Ruta detectada: <code>{e.found}</code></p>}
                  <label className="field">
                    <span>Ruta del ejecutable (vacío = automático)</span>
                    <div className="row">
                      <input key={cfg.path} defaultValue={cfg.path} placeholder={app.snap.platform === "windows" ? "C:\\Emuladores\\…\\programa.exe" : "/usr/bin/… o flatpak:id.de.la.app"} onBlur={(ev) => setEmu(e.key, { path: ev.target.value.trim() })} />
                      <button className="btn" onClick={async () => {
                        const f = await open({ directory: false, title: `Ejecutable de ${e.name}` });
                        if (typeof f === "string") setEmu(e.key, { path: f });
                      }}>Elegir…</button>
                      {cfg.path && <button className="btn" aria-label="Quitar ruta" onClick={() => setEmu(e.key, { path: "" })}><IconX size={16} /></button>}
                    </div>
                  </label>
                  <label className="field">
                    <span>Argumentos (fichas: {"{rom}"}, {"{fs}"} = pantalla completa{e.key === "retroarch_psx" ? ", {core}" : ""}{e.key === "ares" ? ", {ares_system}" : ""})</span>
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
        <h3>Biblioteca</h3>
        {s.rom_dirs.length === 0 && <p className="muted small">Todavía no agregas carpetas.</p>}
        {s.rom_dirs.map((d) => (
          <div key={d} className="row dir">
            <code className="grow">{d}</code>
            <button className="btn small" aria-label={`Quitar ${d}`} onClick={() => save({ rom_dirs: s.rom_dirs.filter((x) => x !== d) })}><IconX size={14} /></button>
          </div>
        ))}
        <div className="row wrap">
          <AddFolderButton label="Agregar carpeta" primary={false} />
          <button className="btn pri" disabled={app.scanning || !s.rom_dirs.length} onClick={app.scan}>{app.scanning ? "Escaneando…" : "Escanear biblioteca"}</button>
        </div>
      </section>

      <section className="pill card-s">
        <h3>Portadas</h3>
        <div className="row between">
          <div className="col"><span>libretro-thumbnails</span><span className="muted small">Descarga el frente por nombre de ROM (una sola vez)</span></div>
          <Switch label="libretro-thumbnails" on={s.covers.libretro} onChange={(v) => save({ covers: { ...s.covers, libretro: v } })} />
        </div>
        <div className="row between">
          <div className="col"><span>Mis escaneos</span><span className="muted small">Imágenes con el mismo nombre que la ROM; "-back" o "-full" para la contraportada</span></div>
          <Switch label="Mis escaneos" on={s.covers.own} onChange={(v) => save({ covers: { ...s.covers, own: v } })} />
        </div>
        <div className="row">
          <code className="grow">{s.own_covers_dir ?? "Carpeta de escaneos: junto a cada ROM"}</code>
          <button className="btn small" onClick={async () => { const d = await pickDir("Carpeta con tus escaneos"); if (d) save({ own_covers_dir: d }); }}><IconFolder size={16} /></button>
          {s.own_covers_dir && <button className="btn small" aria-label="Quitar carpeta" onClick={() => save({ own_covers_dir: null })}><IconX size={14} /></button>}
        </div>
        <div className="row">
          <button className="btn pri" disabled={!!covers || !s.covers.libretro} onClick={downloadCovers}>
            {covers ? `Descargando… ${covers.done}/${covers.total || "?"}` : "Descargar portadas faltantes"}
          </button>
          <div className="bar-track grow"><div className="bar-fill" style={{ width: covers?.total ? `${(covers.done / covers.total) * 100}%` : 0 }} /></div>
        </div>
        <p className="muted small">Después de agregar escaneos propios, vuelve a escanear la biblioteca.</p>
      </section>

      <MetaSection />

      <UpdatesSection />

      <section className="pill card-s">
        <h3>Datos</h3>
        <p className="muted small">Tu biblioteca, tiempo jugado y ajustes se guardan en:</p>
        <code>{app.snap.data_dir}</code>
      </section>
    </div>
  );
}
