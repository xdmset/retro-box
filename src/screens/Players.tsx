import { IconPad } from "../components/Icons";
import type { PadInfo } from "../App";

const COLORS = ["#FF5FA2", "#5CE1E6", "#FFB547", "#2FBF71"];

export function Players({ pads, lastPress }: { pads: PadInfo[]; lastPress: Record<number, string> }) {
  const slots = [0, 1, 2, 3].map((i) => pads[i] ?? null);
  return (
    <div className="players">
      <h2 className="big">Jugadores y controles</h2>
      <p className="muted">Conecta tus controles (USB o Bluetooth). Cada emulador asigna los jugadores por su cuenta; aquí ves cuáles reconoce Retro Box y puedes probar sus botones.</p>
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
    </div>
  );
}
