import { useEffect, useMemo, useState } from "react";
import { api, fileUrl } from "../api";
import { useApp } from "../state";
import { t } from "../i18n";
import { forgetFilters } from "./Library";

// Ilustraciones propias por tipo de consola (sin logotipos ni diseños de marca).
type ArtKind = "cart" | "disc" | "hand" | "dual" | "wide" | "cabinet";
function Art({ kind }: { kind: ArtKind }) {
  const p = { width: 132, height: 96, viewBox: "0 0 120 90", fill: "none", stroke: "currentColor", strokeWidth: 2.5, "aria-hidden": true };
  switch (kind) {
    case "cart": return <svg {...p}><rect x="36" y="14" width="48" height="32" rx="3" fill="currentColor" fillOpacity=".25" /><rect x="44" y="20" width="32" height="16" rx="2" /><rect x="10" y="42" width="100" height="36" rx="8" fill="currentColor" fillOpacity=".15" /><path d="M22 66h22" /><circle cx="88" cy="60" r="4" fill="currentColor" /><circle cx="98" cy="60" r="4" /></svg>;
    case "disc": return <svg {...p}><circle cx="60" cy="28" r="22" fill="currentColor" fillOpacity=".2" /><circle cx="60" cy="28" r="6" /><rect x="10" y="50" width="100" height="28" rx="8" fill="currentColor" fillOpacity=".15" /><path d="M22 64h40" /><circle cx="94" cy="64" r="4" fill="currentColor" /></svg>;
    case "hand": return <svg {...p}><rect x="8" y="20" width="104" height="54" rx="24" fill="currentColor" fillOpacity=".15" /><rect x="38" y="30" width="44" height="32" rx="3" fill="currentColor" fillOpacity=".3" /><path d="M22 40v14M15 47h14" /><circle cx="94" cy="43" r="4" fill="currentColor" /><circle cx="102" cy="51" r="4" fill="currentColor" /></svg>;
    case "dual": return <svg {...p}><rect x="26" y="4" width="68" height="38" rx="6" fill="currentColor" fillOpacity=".15" /><rect x="38" y="10" width="44" height="26" rx="2" fill="currentColor" fillOpacity=".3" /><rect x="26" y="46" width="68" height="40" rx="6" fill="currentColor" fillOpacity=".15" /><rect x="42" y="52" width="36" height="26" rx="2" fill="currentColor" fillOpacity=".3" /></svg>;
    case "cabinet": return <svg {...p}><path d="M38 4h44v82H38z" fill="currentColor" fillOpacity=".15" /><rect x="44" y="12" width="32" height="24" rx="2" fill="currentColor" fillOpacity=".3" /><path d="M38 44h44l6 10H32z" /><path d="M48 50v-5" /><circle cx="48" cy="44" r="3" fill="currentColor" /><circle cx="66" cy="49" r="2.5" fill="currentColor" /><circle cx="74" cy="49" r="2.5" fill="currentColor" /></svg>;
    case "wide": return <svg {...p}><rect x="4" y="24" width="112" height="44" rx="22" fill="currentColor" fillOpacity=".15" /><rect x="30" y="30" width="60" height="32" rx="3" fill="currentColor" fillOpacity=".3" /><path d="M14 46h10M19 41v10" /><circle cx="102" cy="42" r="3" fill="currentColor" /><circle cx="102" cy="52" r="3" fill="currentColor" /></svg>;
  }
}

const KIND: Record<string, ArtKind> = {
  nes: "cart", snes: "cart", n64: "cart", md: "cart", gc: "disc", wii: "disc", ps1: "disc", ps2: "disc", gb: "hand", gbc: "hand", gba: "hand", nds: "dual", psp: "wide",
  ps3: "disc", n3ds: "dual", wiiu: "wide", dc: "disc", saturn: "disc", xbox: "disc", x360: "disc", naomi: "cabinet", neogeo: "cabinet", cps1: "cabinet", cps2: "cabinet", cps3: "cabinet",
};
const COLOR: Record<string, string> = {
  nes: "#E8C547", snes: "#5CE1E6", n64: "#E8D27A", md: "#FFB547", gc: "#9C8CFF", wii: "#FF5FA2", ps1: "#C2364F", ps2: "#FF5FA2", gb: "#7BE495", gbc: "#B6E35C", gba: "#FF6B4A", nds: "#FF5FA2", psp: "#B6E35C",
  ps3: "#5CE1E6", n3ds: "#FF6B4A", wiiu: "#5CE1E6", dc: "#FFB547", saturn: "#9C8CFF", xbox: "#7BE495", x360: "#B6E35C", naomi: "#FF5FA2", neogeo: "#FFB547", cps1: "#E8C547", cps2: "#5CE1E6", cps3: "#FF6B4A",
};

export function Consoles() {
  const app = useApp();
  const [images, setImages] = useState<Record<string, string>>(app.snap.console_images ?? {});
  const [loading, setLoading] = useState(false);
  const missing = app.snap.systems.some((s) => !images[s.id]);

  const download = async (silent: boolean) => {
    setLoading(true);
    try {
      const imgs = await api.downloadConsoleImages();
      setImages(imgs);
      if (!silent) app.toast(t("Fotos de consolas listas"));
    } catch (e) {
      if (!silent) app.toast(String(e));
    } finally {
      setLoading(false);
    }
  };

  // La primera vez que se abre la pantalla, intenta bajar las fotos (si no hay internet, se quedan las ilustraciones).
  useEffect(() => {
    if (missing) download(true);
  }, []);

  const counts = useMemo(() => {
    const m = new Map<string, number>();
    app.games.forEach((g) => m.set(g.system, (m.get(g.system) ?? 0) + 1));
    return m;
  }, [app.games]);
  return (
    <div className="consoles">
      <div className="console-head">
        <h2 className="big">{t("Consolas")}</h2>
        {missing && (
          <button className="btn" disabled={loading} onClick={() => download(false)}>
            {loading ? t("Descargando fotos…") : t("Descargar fotos de consolas")}
          </button>
        )}
      </div>
      <div className="console-grid">
        {app.snap.systems.map((s) => {
          const n = counts.get(s.id) ?? 0;
          const emu = app.emulators.find((e) => e.key === s.emulator);
          return (
            <button key={s.id} className="card console" disabled={!n} onClick={() => { forgetFilters(); app.setSysFilter(s.id); app.go("library"); app.toast(t("Mostrando juegos de {console}", { console: s.label })); }}>
              <div className="console-art" style={{ color: COLOR[s.id], background: `radial-gradient(circle at 50% 60%, ${COLOR[s.id]}2E, transparent 70%), var(--s2)` }}>
                {images[s.id] ? <img src={fileUrl(images[s.id]) ?? undefined} alt="" loading="lazy" /> : <Art kind={KIND[s.id] ?? "disc"} />}
              </div>
              <div className="console-text">
                <b>{s.label}</b>
                <span className="muted small">{n === 1 ? t("1 juego") : t("{n} juegos", { n })} · {emu?.name}{emu && !emu.found ? ` ${t("(falta)")}` : ""}</span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
