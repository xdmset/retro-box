import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { open } from "@tauri-apps/plugin-dialog";
import { api } from "../api";
import { useApp } from "../state";
import { IconX } from "./Icons";
import type { BiosSlot, BiosStatus } from "../types";

/** Abre el selector de archivos, importa las BIOS elegidas y avisa el resultado. */
async function pickAndImport(toast: (m: string) => void): Promise<BiosStatus | null> {
  const f = await open({ multiple: true, directory: false, title: "Elige tu BIOS (.bin)", filters: [{ name: "BIOS", extensions: ["bin", "rom", "BIN", "ROM"] }, { name: "Todos los archivos", extensions: ["*"] }] });
  const paths = Array.isArray(f) ? f : typeof f === "string" ? [f] : [];
  if (!paths.length) return null;
  const r = await api.importBios(paths);
  toast([...r.messages, ...r.errors].join(" "));
  return r.status;
}

function Row({ name, slots }: { name: string; slots: BiosSlot[] }) {
  return (
    <div className="bios-row">
      <b>{name}</b>
      <div className="bios-slots">
        {slots.map((s) => (
          <span key={s.label + s.detail} className={`bios-slot ${s.status}`} title={s.detail}>
            <span className="dot" />
            {s.label}
            <small>{s.status === "ok" ? "Lista" : s.status === "respaldo" ? "Respaldo" : "Falta"}</small>
          </span>
        ))}
      </div>
    </div>
  );
}

/** Sección "BIOS" de Ajustes. */
export function BiosSection() {
  const app = useApp();
  const [status, setStatus] = useState<BiosStatus>(app.snap.bios);
  const [guide, setGuide] = useState(false);
  const hasPs1 = status.ps1.some((s) => s.status !== "falta");
  const hasPs2 = status.ps2.some((s) => s.status !== "falta");

  const add = async () => {
    try {
      const st = await pickAndImport(app.toast);
      if (st) { setStatus(st); app.refresh(); }
    } catch (e) {
      app.toast(String(e));
    }
  };
  const remove = async (system: "ps1" | "ps2") => {
    setStatus(await api.removeBios(system));
    app.refresh();
    app.toast(`BIOS de ${system.toUpperCase()} quitada`);
  };

  return (
    <section className="pill card-s">
      <h3>BIOS</h3>
      <p className="muted small">Solo PS1 y PS2 la necesitan. Las demás consolas funcionan sin BIOS.</p>
      <Row name="PS1" slots={status.ps1} />
      <Row name="PS2" slots={status.ps2} />
      {status.ps1.some((s) => s.status === "respaldo") && (
        <p className="muted small">"Respaldo" quiere decir que esa región usa la BIOS de otra. Casi todos los juegos funcionan así; si alguno falla, agrega la de su región.</p>
      )}
      <div className="row wrap">
        <button className="btn pri" onClick={add}>Agregar BIOS…</button>
        <button className="btn" onClick={() => setGuide(true)}>Cómo conseguir una BIOS</button>
        {hasPs1 && <button className="btn small" onClick={() => remove("ps1")}>Quitar PS1</button>}
        {hasPs2 && <button className="btn small" onClick={() => remove("ps2")}>Quitar PS2</button>}
      </div>
      {guide && <BiosGuide onClose={() => setGuide(false)} onAdd={async () => { setGuide(false); await add(); }} />}
    </section>
  );
}

const STEPS = ["Qué necesitas", "Conseguirla", "Buscarla en internet", "Agregarla", "Problemas"] as const;

/** Guía paso a paso, en pestañas cortas para poder recorrerla con el control. */
export function BiosGuide({ onClose, onAdd }: { onClose: () => void; onAdd: () => void }) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    window.addEventListener("rb-close", onClose);
    return () => window.removeEventListener("rb-close", onClose);
  }, [onClose]);

  // Se dibuja sobre toda la ventana (dentro de .shell para conservar el tema).
  return createPortal(
    <div className="overlay dim" data-modal onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="pill dialog guide" role="dialog" aria-label="Guía de BIOS">
        <div className="row between">
          <h2>Guía de BIOS</h2>
          <button className="btn small" aria-label="Cerrar guía" onClick={onClose}><IconX size={16} /></button>
        </div>
        <div className="guide-tabs" role="tablist">
          {STEPS.map((t, i) => (
            <button key={t} role="tab" aria-selected={step === i} className={`chip${step === i ? " on" : ""}`} data-autofocus={i === 0 || undefined} onClick={() => setStep(i)}>
              {i + 1}. {t}
            </button>
          ))}
        </div>

        <div className="guide-body">
          {step === 0 && (
            <>
              <p>La BIOS es el programa interno de la consola. Los emuladores de PS1 y PS2 la necesitan para arrancar los juegos, y no se puede incluir en Retro Box porque tiene derechos de autor de Sony.</p>
              <table className="guide-table">
                <thead><tr><th>Consola</th><th>¿Necesita BIOS?</th><th>Archivo</th></tr></thead>
                <tbody>
                  <tr><td>PS1</td><td>Sí</td><td><code>scph5501.bin</code> EE. UU. · <code>scph5502.bin</code> Europa · <code>scph5500.bin</code> Japón (512 KB)</td></tr>
                  <tr><td>PS2</td><td>Sí</td><td>Cualquier BIOS de PS2, por ejemplo <code>scph39001.bin</code> o <code>scph70012.bin</code> (4 MB)</td></tr>
                  <tr><td>GBA y DS</td><td>No</td><td>mGBA y melonDS traen una libre</td></tr>
                  <tr><td>NES, SNES, N64, Mega Drive, GameCube, Wii, PSP</td><td>No</td><td>—</td></tr>
                </tbody>
              </table>
              <p>Con una sola BIOS de PS1 basta para empezar; lo ideal es que sea de la misma región que tus juegos (EE. UU. para NTSC-U, Europa para PAL, incluidos los de España).</p>
            </>
          )}
          {step === 1 && (
            <>
              <p><b>La forma legal es sacarla de tu propia consola.</b></p>
              <ol>
                <li><b>PS2:</b> con una PS2 que abra programas caseros (por ejemplo con FreeMcBoot u OpenTuna en la memory card), copia a una USB el programa <i>biosdrain</i> (es el que recomienda PCSX2), ábrelo desde uLaunchELF y guarda la BIOS en la USB.</li>
                <li><b>PS1:</b> es más difícil. Se necesita una PS1 con cartucho de trucos (Xplorer o Action Replay con Caetla) o con chip, y un cable a la PC. Las guías de la comunidad de PSX-Place explican el proceso.</li>
                <li>Copia el archivo a tu PC y agrégalo en el paso 4.</li>
              </ol>
              <p className="muted">Una BIOS de PS2 no sirve para PS1, aunque la PS2 juegue discos de PS1.</p>
            </>
          )}
          {step === 2 && (
            <>
              <p className="guide-warn">Descargar una BIOS que no sacaste de tu consola puede ir contra las leyes de derechos de autor de tu país. La decisión es tuya.</p>
              <p>Si la buscas en internet, estas reglas te ayudan a dar con el archivo correcto y a no bajar nada peligroso:</p>
              <ol>
                <li><b>Busca por el nombre exacto del archivo</b>, por ejemplo <code>scph5501.bin</code> (PS1 EE. UU.) o <code>scph39001.bin</code> (PS2 EE. UU.). Los nombres de cada región están en el paso 1.</li>
                <li><b>Revisa el tamaño:</b> 512 KB para PS1 y 4 MB para PS2. Si mide otra cosa, no es una BIOS.</li>
                <li>Suele venir dentro de un <code>.zip</code> o <code>.7z</code>: descomprímelo y quédate solo con el <code>.bin</code>.</li>
                <li><b>Nunca abras un .exe, .msi, .apk ni "instaladores" o "descargadores"</b>. Una BIOS no se instala ni se ejecuta; si una página te pide instalar algo, sal de ahí.</li>
                <li>No necesitas cuenta, pago ni extensiones del navegador.</li>
              </ol>
              <p>No te preocupes por equivocarte de archivo: Retro Box revisa el contenido al agregarlo y rechaza lo que no sea una BIOS real de PS1 o PS2.</p>
            </>
          )}
          {step === 3 && (
            <>
              <ol>
                <li>Ve a <b>Ajustes → BIOS</b> (aquí mismo) y elige <b>Agregar BIOS…</b></li>
                <li>Selecciona el archivo <code>.bin</code>. Puedes elegir varios a la vez (por ejemplo PS1 y PS2).</li>
                <li>Retro Box detecta la consola, la región y la versión, y le pone el nombre que espera cada emulador. No tienes que renombrar nada.</li>
                <li>Listo: la próxima vez que abras un juego, el emulador ya la usa. No hace falta configurarlo.</li>
              </ol>
              <p className="muted">Se guardan en la carpeta de datos de Retro Box, en <code>bios/ps1</code> y <code>bios/ps2</code>.</p>
              <div className="row"><button className="btn pri" onClick={onAdd}>Agregar BIOS ahora…</button></div>
            </>
          )}
          {step === 4 && (
            <ul className="guide-faq">
              <li><b>"No es una BIOS de PS1 ni de PS2"</b>: elegiste otro archivo (un .zip, una imagen o un juego). Descomprime y elige el .bin.</li>
              <li><b>"Mide lo mismo que una BIOS, pero no lo es"</b>: el archivo está dañado o es falso. Busca otro.</li>
              <li><b>Una región dice "Respaldo"</b>: esa región usa la BIOS de otra. Si un juego de esa región se queda en negro, agrega la BIOS de su región.</li>
              <li><b>"Falta la BIOS de PS1/PS2" al abrir un juego</b>: todavía no agregas ninguna para esa consola.</li>
              <li><b>El juego se cierra al iniciar</b>: revisa que el archivo del juego esté completo. Si usas .cue, el nombre del .bin que aparece dentro del .cue debe ser igual al del archivo real.</li>
            </ul>
          )}
        </div>

        <div className="row between">
          <button className="btn" disabled={step === 0} onClick={() => setStep(step - 1)}>Anterior</button>
          <span className="muted small">{step + 1} de {STEPS.length}</span>
          {step < STEPS.length - 1
            ? <button className="btn pri" onClick={() => setStep(step + 1)}>Siguiente</button>
            : <button className="btn pri" onClick={onClose}>Terminar</button>}
        </div>
      </div>
    </div>,
    document.querySelector(".shell") ?? document.body,
  );
}
