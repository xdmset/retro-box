import { useEffect, useState } from "react";
import { api } from "../api";
import { useApp } from "../state";
import { t } from "../i18n";
import { IconPad } from "../components/Icons";
import type { PadInfo } from "../App";
import type { EmuControl } from "../types";
import { PadMapper } from "../components/PadMapper";

const COLORS = ["#FF5FA2", "#5CE1E6", "#FFB547", "#2FBF71"];

function status(c: EmuControl): [string, string] {
  if (!c.found) return [t("No instalado"), "off"];
  if (c.mode === "auto") return [t("Lo detecta solo"), "ok"];
  if (c.mode === "retrobox") return c.ready ? [t("Configurado por Retro Box"), "ok"] : [t("Se configura al abrir un juego"), "wait"];
  return [t("Asígnalo una vez en el emulador"), "manual"];
}

export function Players({ pads, lastPress }: { pads: PadInfo[]; lastPress: Record<number, string> }) {
  const app = useApp();
  const slots = [0, 1, 2, 3].map((i) => pads[i] ?? null);
  const [emus, setEmus] = useState<EmuControl[]>([]);
  useEffect(() => { api.controlsStatus().then(setEmus).catch(() => {}); }, [pads.length]);
  const [mapping, setMapping] = useState<EmuControl | null>(null);
  const pending = emus.some((e) => e.found && e.mode === "retrobox" && !e.ready);

  const configure = async () => {
    try {
      setEmus(await api.configureControls());
      app.toast(app.snap.platform === "windows" ? t("Control asignado en PCSX2 y Dolphin") : t("Control asignado en PCSX2"));
    } catch (e) {
      app.toast(String(e));
    }
  };
  const openEmu = async (c: EmuControl) => {
    try {
      await api.openEmulator(c.key);
      app.toast(t("Abriendo {name}: busca su menú de controles o \"Input\" y asigna los botones de tu control.", { name: c.name }));
    } catch (e) {
      app.toast(String(e));
    }
  };

  return (
    <div className="players sc">
      <h2 className="big">{t("Jugadores y controles")}</h2>
      <p className="muted">{t("Conecta tus controles (USB o Bluetooth). Aquí ves cuáles reconoce Retro Box y puedes probar sus botones.")}</p>
      <div className="pad-grid">
        {slots.map((p, i) => (
          <div key={i} className={`pill pad-card${p ? "" : " empty-pad"}`}>
            <span className="pbadge" style={{ background: COLORS[i] }}>P{i + 1}</span>
            <span style={{ color: p ? COLORS[i] : "var(--ln)" }}><IconPad size={64} /></span>
            <b className="pad-name">{p ? p.name : t("Sin control")}</b>
            <span className="muted small">{p ? (lastPress[p.id] ? t("Último botón: {b}", { b: lastPress[p.id] }) : t("Presiona un botón para probar")) : t("Conecta un control")}</span>
          </div>
        ))}
      </div>

      <section className="pill card-s emu-controls">
        <div className="row between wrap">
          <h3>{t("Control en los emuladores")}</h3>
          {pads.length > 0 && pending && <button className="btn pri small" onClick={configure}>{t("Configurar ahora")}</button>}
        </div>
        <p className="muted small">
          {t("Retro Box le pasa tu control al emulador antes de abrir cada juego cuando sabe hacerlo. Los que dicen \"Asígnalo una vez\" guardan la configuración después de hacerlo la primera vez.")}
        </p>
        {emus.map((c) => {
          const [label, kind] = status(c);
          return (
            <div key={c.key} className="emu-ctl">
              <div className="emu-name"><b>{c.name}</b><span className="muted small">{c.consoles}</span></div>
              <span className={`ctl-state ${kind}`}>{label}</span>
              {c.found && (c.key === "pcsx2" || c.key === "retroarch_psx" || (c.key === "dolphin" && app.snap.platform === "windows")) && (
                <button className="chip" onClick={() => setMapping(c)}>{t("Asignar botones")}</button>
              )}
              {c.found && <button className="chip" onClick={() => openEmu(c)}>{t("Abrir emulador")}</button>}
            </div>
          );
        })}
      </section>
      {mapping && <PadMapper emu={mapping.key} name={mapping.name} onClose={() => setMapping(null)} />}
    </div>
  );
}
