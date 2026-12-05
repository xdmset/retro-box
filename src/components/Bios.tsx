import { tb } from "../i18n/backend";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { open } from "@tauri-apps/plugin-dialog";
import { api } from "../api";
import { useApp } from "../state";
import { t } from "../i18n";
import { IconX } from "./Icons";
import type { BiosSlot, BiosStatus } from "../types";

/** Abre el selector de archivos, importa las BIOS elegidas y avisa el resultado. */
async function pickAndImport(toast: (m: string) => void): Promise<BiosStatus | null> {
  const f = await open({ multiple: true, directory: false, title: t("Elige tu BIOS (.bin)"), filters: [{ name: "BIOS", extensions: ["bin", "rom", "zip", "BIN", "ROM", "ZIP"] }, { name: t("Todos los archivos"), extensions: ["*"] }] });
  const paths = Array.isArray(f) ? f : typeof f === "string" ? [f] : [];
  if (!paths.length) return null;
  const r = await api.importBios(paths);
  toast([...r.messages, ...r.errors].map(tb).join(" "));
  return r.status;
}

function Row({ name, slots }: { name: string; slots: BiosSlot[] }) {
  return (
    <div className="bios-row">
      <b>{name}</b>
      <div className="bios-slots">
        {slots.map((s) => (
          <span key={s.label + s.detail} className={`bios-slot ${s.status}`} title={tb(s.detail)}>
            <span className="dot" />
            {tb(s.label)}
            <small>{s.status === "ok" ? t("Lista") : s.status === "respaldo" ? t("Respaldo") : s.status === "opcional" ? t("Opcional") : t("Falta")}</small>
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
  const remove = async (system: string, name: string) => {
    setStatus(await api.removeBios(system));
    app.refresh();
    app.toast(t("BIOS de {system} quitada", { system: name }));
  };
  // Solo se muestran las consolas que tienes en la biblioteca (o las que ya tienen BIOS).
  const owned = new Set(app.games.map((g) => g.system));
  const GROUP_SYSTEMS: Record<string, string[]> = { saturn: ["saturn"], dc: ["dc"], naomi: ["naomi"], neogeo: ["neogeo"], xbox: ["xbox"] };
  const others = (status.others ?? []).filter((g) => g.slots.some((s) => s.status === "ok") || (GROUP_SYSTEMS[g.id] ?? []).some((x) => owned.has(x)));
  const hasPs3 = owned.has("ps3");

  return (
    <section className="pill card-s">
      <h3>BIOS</h3>
      <p className="muted small">{t("PS1, PS2, Saturn, Xbox y los juegos de arcade de Neo Geo y Naomi la necesitan; PS3 necesita su firmware. Las demás consolas funcionan sin BIOS.")}</p>
      <Row name="PS1" slots={status.ps1} />
      <Row name="PS2" slots={status.ps2} />
      {others.map((g) => <Row key={g.id} name={g.name} slots={g.slots} />)}
      {status.ps1.some((s) => s.status === "respaldo") && (
        <p className="muted small">{t("\"Respaldo\" quiere decir que esa región usa la BIOS de otra. Casi todos los juegos funcionan así; si alguno falla, agrega la de su región.")}</p>
      )}
      <div className="row wrap">
        <button className="btn pri" onClick={add}>{t("Agregar BIOS…")}</button>
        <button className="btn" onClick={() => setGuide(true)}>{t("Cómo conseguir una BIOS")}</button>
        {hasPs1 && <button className="btn small" onClick={() => remove("ps1", "PS1")}>{t("Quitar {system}", { system: "PS1" })}</button>}
        {hasPs2 && <button className="btn small" onClick={() => remove("ps2", "PS2")}>{t("Quitar {system}", { system: "PS2" })}</button>}
        {others.filter((g) => g.slots.some((s) => s.status === "ok")).map((g) => (
          <button key={g.id} className="btn small" onClick={() => remove(g.id, g.name)}>{t("Quitar {system}", { system: g.name })}</button>
        ))}
      </div>
      {hasPs3 && <Ps3Firmware />}
      {guide && <BiosGuide onClose={() => setGuide(false)} onAdd={async () => { setGuide(false); await add(); }} />}
    </section>
  );
}

/** Firmware de PS3: RPCS3 lo instala desde el archivo oficial de Sony (PS3UPDAT.PUP). */
function Ps3Firmware() {
  const app = useApp();
  const [st, setSt] = useState<{ found: boolean; firmware: boolean } | null>(null);
  useEffect(() => { api.ps3Status().then(setSt).catch(() => {}); }, []);
  const install = async () => {
    const f = await open({ multiple: false, directory: false, title: t("Elige el archivo PS3UPDAT.PUP"), filters: [{ name: "PS3UPDAT.PUP", extensions: ["PUP", "pup"] }] });
    if (typeof f !== "string") return;
    try {
      await api.ps3InstallFirmware(f);
      app.toast(t("RPCS3 está instalando el firmware. Cuando termine, ciérralo y abre tu juego."));
    } catch (e) {
      app.toast(tb(String(e)));
    }
  };
  if (!st) return null;
  return (
    <div className="bios-row">
      <b>PS3</b>
      <div className="col">
        <span className={`bios-slot ${st.firmware ? "ok" : "falta"}`}><span className="dot" />{t("Firmware")}<small>{st.firmware ? t("Listo") : t("Falta")}</small></span>
        {!st.firmware && (
          <>
            <p className="muted small">{t("RPCS3 necesita el firmware oficial de PS3. Es gratis: descarga el archivo PS3UPDAT.PUP de la página de Sony y elígelo aquí.")}</p>
            <div className="row wrap">
              <button className="btn" onClick={() => api.openUrl("https://www.playstation.com/en-us/support/hardware/ps3/system-software/").catch((e) => app.toast(String(e)))}>{t("Abrir la página de Sony")}</button>
              <button className="btn pri" disabled={!st.found} onClick={install}>{t("Instalar firmware…")}</button>
            </div>
            {!st.found && <p className="muted small">{t("Primero descarga RPCS3 en Ajustes → Emuladores.")}</p>}
          </>
        )}
      </div>
    </div>
  );
}

// Nombres de los pasos: funciones para traducirlos al dibujar (el idioma puede cambiar).
const STEPS = [() => t("Qué necesitas"), () => t("Conseguirla"), () => t("Buscarla en internet"), () => t("Agregarla"), () => t("Problemas")];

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
      <div className="pill dialog guide" role="dialog" aria-label={t("Guía de BIOS")}>
        <div className="row between">
          <h2>{t("Guía de BIOS")}</h2>
          <button className="btn small" aria-label={t("Cerrar guía")} onClick={onClose}><IconX size={16} /></button>
        </div>
        <div className="guide-tabs" role="tablist">
          {STEPS.map((name, i) => (
            <button key={i} role="tab" aria-selected={step === i} className={`chip${step === i ? " on" : ""}`} data-autofocus={i === 0 || undefined} onClick={() => setStep(i)}>
              {i + 1}. {name()}
            </button>
          ))}
        </div>

        <div className="guide-body">
          {step === 0 && (
            <>
              <p>{t("La BIOS es el programa interno de la consola. Algunos emuladores la necesitan para arrancar los juegos, y no se puede incluir en Retro Box porque tiene derechos de autor de cada fabricante.")}</p>
              <table className="guide-table">
                <thead><tr><th>{t("Consola")}</th><th>{t("¿Necesita BIOS?")}</th><th>{t("Archivo")}</th></tr></thead>
                <tbody>
                  <tr><td>PS1</td><td>{t("Sí")}</td><td><code>scph5501.bin</code> {t("EE. UU.")} · <code>scph5502.bin</code> {t("Europa")} · <code>scph5500.bin</code> {t("Japón")} (512 KB)</td></tr>
                  <tr><td>PS2</td><td>{t("Sí")}</td><td>{t("Cualquier BIOS de PS2, por ejemplo")} <code>scph39001.bin</code> {t("o")} <code>scph70012.bin</code> (4 MB)</td></tr>
                  <tr><td>Saturn</td><td>{t("Sí")}</td><td><code>mpr-17933.bin</code> {t("EE. UU. / Europa")} · <code>sega_101.bin</code> {t("Japón")} (512 KB)</td></tr>
                  <tr><td>Xbox</td><td>{t("Sí")}</td><td><code>mcpx_1.0.bin</code> (512 bytes) {t("y la flash de la consola (256 KB o 1 MB). El disco duro lo baja Retro Box.")}</td></tr>
                  <tr><td>Neo Geo</td><td>{t("Sí")}</td><td><code>neogeo.zip</code> {t("(también sirve dejarlo junto a tus juegos)")}</td></tr>
                  <tr><td>Naomi / Atomiswave</td><td>{t("Sí")}</td><td><code>naomi.zip</code> · <code>naomi2.zip</code> · <code>awbios.zip</code></td></tr>
                  <tr><td>Dreamcast</td><td>{t("Opcional")}</td><td><code>dc_boot.bin</code> (2 MB) · <code>dc_flash.bin</code> (128 KB). {t("Flycast arranca casi todo sin ella.")}</td></tr>
                  <tr><td>PS3</td><td>{t("Firmware")}</td><td><code>PS3UPDAT.PUP</code> {t("— gratis en la página oficial de Sony.")}</td></tr>
                  <tr><td>{t("GBA y DS")}</td><td>{t("No")}</td><td>{t("mGBA y melonDS traen una libre")}</td></tr>
                  <tr><td>NES, SNES, N64, Mega Drive, GameCube, Wii, PSP, 3DS, Wii U, Xbox 360, CPS-1/2/3</td><td>{t("No")}</td><td>—</td></tr>
                </tbody>
              </table>
              <p>{t("Con una sola BIOS de PS1 basta para empezar; lo ideal es que sea de la misma región que tus juegos (EE. UU. para NTSC-U, Europa para PAL, incluidos los de España).")}</p>
            </>
          )}
          {step === 1 && (
            <>
              <p><b>{t("La forma legal es sacarla de tu propia consola.")}</b></p>
              <ol>
                <li><b>PS2:</b> {t("con una PS2 que abra programas caseros (por ejemplo con FreeMcBoot u OpenTuna en la memory card), copia a una USB el programa")} <i>biosdrain</i> {t("(es el que recomienda PCSX2), ábrelo desde uLaunchELF y guarda la BIOS en la USB.")}</li>
                <li><b>PS1:</b> {t("es más difícil. Se necesita una PS1 con cartucho de trucos (Xplorer o Action Replay con Caetla) o con chip, y un cable a la PC. Las guías de la comunidad de PSX-Place explican el proceso.")}</li>
                <li>{t("Copia el archivo a tu PC y agrégalo en el paso 4.")}</li>
              </ol>
              <p className="muted">{t("Una BIOS de PS2 no sirve para PS1, aunque la PS2 juegue discos de PS1.")}</p>
            </>
          )}
          {step === 2 && (
            <>
              <p className="guide-warn">{t("Descargar una BIOS que no sacaste de tu consola puede ir contra las leyes de derechos de autor de tu país. La decisión es tuya.")}</p>
              <p>{t("Si la buscas en internet, estas reglas te ayudan a dar con el archivo correcto y a no bajar nada peligroso:")}</p>
              <ol>
                <li><b>{t("Busca por el nombre exacto del archivo")}</b>, {t("por ejemplo")} <code>scph5501.bin</code> {t("(PS1 EE. UU.)")} {t("o")} <code>scph39001.bin</code> {t("(PS2 EE. UU.)")}. {t("Los nombres de cada región están en el paso 1.")}</li>
                <li><b>{t("Revisa el tamaño:")}</b> {t("512 KB para PS1 y Saturn, 4 MB para PS2. Si mide otra cosa, no es una BIOS.")}</li>
                <li>{t("Suele venir dentro de un")} <code>.zip</code> {t("o")} <code>.7z</code>{t(": descomprímelo y quédate solo con el")} <code>.bin</code>. {t("Excepción: las de arcade (neogeo.zip, naomi.zip…) se agregan tal cual, sin descomprimir.")}</li>
                <li><b>{t("Nunca abras un .exe, .msi, .apk ni \"instaladores\" o \"descargadores\"")}</b>. {t("Una BIOS no se instala ni se ejecuta; si una página te pide instalar algo, sal de ahí.")}</li>
                <li>{t("No necesitas cuenta, pago ni extensiones del navegador.")}</li>
              </ol>
              <p>{t("No te preocupes por equivocarte de archivo: Retro Box revisa el contenido al agregarlo y rechaza lo que no sea una BIOS real de PS1 o PS2.")}</p>
            </>
          )}
          {step === 3 && (
            <>
              <ol>
                <li>{t("Ve a")} <b>{t("Ajustes → BIOS")}</b> {t("(aquí mismo) y elige")} <b>{t("Agregar BIOS…")}</b></li>
                <li>{t("Selecciona el archivo")} <code>.bin</code>{t(". Puedes elegir varios a la vez (por ejemplo PS1 y PS2).")}</li>
                <li>{t("Retro Box detecta la consola, la región y la versión, y le pone el nombre que espera cada emulador. No tienes que renombrar nada.")}</li>
                <li>{t("Listo: la próxima vez que abras un juego, el emulador ya la usa. No hace falta configurarlo.")}</li>
              </ol>
              <p className="muted">{t("Se guardan en la carpeta de datos de Retro Box, en")} <code>bios/ps1</code> {t("y")} <code>bios/ps2</code> ({t("Saturn, Dreamcast, Naomi y Neo Geo también van en")} <code>bios/ps1</code>{t(", que es la carpeta de RetroArch")}; Xbox {t("en")} <code>bios/xbox</code>).</p>
              <div className="row"><button className="btn pri" onClick={onAdd}>{t("Agregar BIOS ahora…")}</button></div>
            </>
          )}
          {step === 4 && (
            <ul className="guide-faq">
              <li><b>{t("\"No es una BIOS de PS1 ni de PS2\"")}</b>: {t("elegiste otro archivo (un .zip, una imagen o un juego). Descomprime y elige el .bin.")}</li>
              <li><b>{t("\"Mide lo mismo que una BIOS, pero no lo es\"")}</b>: {t("el archivo está dañado o es falso. Busca otro.")}</li>
              <li><b>{t("Una región dice \"Respaldo\"")}</b>: {t("esa región usa la BIOS de otra. Si un juego de esa región se queda en negro, agrega la BIOS de su región.")}</li>
              <li><b>{t("\"Falta la BIOS de PS1/PS2\" al abrir un juego")}</b>: {t("todavía no agregas ninguna para esa consola.")}</li>
              <li><b>{t("El juego se cierra al iniciar")}</b>: {t("revisa que el archivo del juego esté completo. Si usas .cue, el nombre del .bin que aparece dentro del .cue debe ser igual al del archivo real.")}</li>
            </ul>
          )}
        </div>

        <div className="row between">
          <button className="btn" disabled={step === 0} onClick={() => setStep(step - 1)}>{t("Anterior")}</button>
          <span className="muted small">{t("{n} de {total}", { n: step + 1, total: STEPS.length })}</span>
          {step < STEPS.length - 1
            ? <button className="btn pri" onClick={() => setStep(step + 1)}>{t("Siguiente")}</button>
            : <button className="btn pri" onClick={onClose}>{t("Terminar")}</button>}
        </div>
      </div>
    </div>,
    document.querySelector(".shell") ?? document.body,
  );
}
