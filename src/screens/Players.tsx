import { useEffect, useState } from "react";
import { api } from "../api";
import { useApp } from "../state";
import { IconPad } from "../components/Icons";
import type { PadInfo } from "../App";
import type { EmuControl } from "../types";

const COLORS = ["#FF5FA2", "#5CE1E6", "#FFB547", "#2FBF71"];

function status(c: EmuControl): [string, string] {
  if (!c.found) return ["No instalado", "off"];
  if (c.mode === "auto") return ["Lo detecta solo", "ok"];
  if (c.mode === "retrobox") return c.ready ? ["Configurado por Retro Box", "ok"] : ["Se configura al abrir un juego", "wait"];
  return ["Asígnalo una vez en el emulador", "manual"];
}

export function Players({ pads, lastPress }: { pads: PadInfo[]; lastPress: Record<number, string> }) {
  const app = useApp();
  const slots = [0, 1, 2, 3].map((i) => pads[i] ?? null);
  const [emus, setEmus] = useState<EmuControl[]>([]);
  useEffect(() => { api.controlsStatus().then(setEmus).catch(() => {}); }, [pads.length]);
  const pending = emus.some((e) => e.found && e.mode === "retrobox" && !e.ready);

  const configure = async () => {
    try {
      setEmus(await api.configureControls());
      app.toast("Control asignado en PCSX2" + (app.snap.platform === "windows" ? " y Dolphin" : ""));
    } catch (e) {
      app.toast(String(e));
    }
  };
  const openEmu = async (c: EmuControl) => {
    try {
      await api.openEmulator(c.key);
      app.toast(`Abriendo ${c.name}: busca su menú de controles o "Input" y asigna los botones de tu control.`);
    } catch (e) {
      app.toast(String(e));
    }
  };

  return (
    <div className="players sc">
      <h2 className="big">Jugadores y controles</h2>
      <p className="muted">Conecta tus controles (USB o Bluetooth). Aquí ves cuáles reconoce Retro Box y puedes probar sus botones.</p>
      <div className="pad-grid">
        {slots.map((p, i) => (
          <div key={i} className={`pill pad-card${p ? "" : " empty-pad"}`}>
            <span className="pbadge" style={{ background: COLORS[i] }}>P{i + 1}</span>
            <span style={{ color: p ? COLORS[i] : "var(--ln)" }}><IconPad size={64} /></span>
            <b className="pad-name">{p ? p.name : "Sin control"}</b>
            <span className="muted small">{p ? (lastPress[p.id] ? `Último botón: ${lastPress[p.id]}` : "Presiona un botón para probar") : "Conecta un control"}</span>
          </div>
        ))}
      </div>

      <section className="pill card-s emu-controls">
        <div className="row between wrap">
          <h3>Control en los emuladores</h3>
          {pads.length > 0 && pending && <button className="btn pri small" onClick={configure}>Configurar ahora</button>}
        </div>
        <p className="muted small">
          Retro Box le pasa tu control al emulador antes de abrir cada juego cuando sabe hacerlo. Los que dicen "Asígnalo una vez" guardan
          la configuración después de hacerlo la primera vez.
        </p>
        {emus.map((c) => {
          const [label, kind] = status(c);
          return (
            <div key={c.key} className="emu-ctl">
              <div className="emu-name"><b>{c.name}</b><span className="muted small">{c.consoles}</span></div>
              <span className={`ctl-state ${kind}`}>{label}</span>
              {c.found && c.mode === "manual" && <button className="chip" onClick={() => openEmu(c)}>Abrir emulador</button>}
            </div>
          );
        })}
      </section>
    </div>
  );
}
