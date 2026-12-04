import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { invoke } from "@tauri-apps/api/core";
import { api } from "../api";
import { tb } from "../i18n/backend";
import { t } from "../i18n";
import { useApp } from "../state";
import { IconX } from "./Icons";
import type { Game } from "../types";

/** Pasos de la guía de cada emulador (texto en español dentro de t()). */
function Steps({ items }: { items: string[] }) {
  return <ol className="online-steps">{items.map((s) => <li key={s}>{s}</li>)}</ol>;
}

/** Juego en línea: con código (PS1/RetroArch) o con la guía de cada emulador. */
export function OnlineDialog({ game, onClose }: { game: Game; onClose: () => void }) {
  const app = useApp();
  const sys = app.sys(game.system);
  const emu = app.emulators.find((e) => e.key === sys?.emulator);
  const [tab, setTab] = useState<"host" | "join">("host");
  const [code, setCode] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    window.addEventListener("rb-close", onClose);
    return () => window.removeEventListener("rb-close", onClose);
  }, [onClose]);
  useEffect(() => {
    if (sys?.emulator === "retroarch_psx") invoke<string>("netplay_code").then(setCode).catch(() => {});
  }, [sys?.emulator]);

  const host = async () => {
    setBusy(true);
    try {
      await invoke("netplay_host", { id: game.id, code });
      onClose();
    } catch (e) {
      app.toast(tb(String(e)));
    } finally {
      setBusy(false);
    }
  };
  const join = async () => {
    setBusy(true);
    try {
      const name = await invoke<string>("netplay_join", { id: game.id, code: joinCode });
      app.toast(t("Conectando a la partida de tu amigo ({game})…", { game: name }));
      onClose();
    } catch (e) {
      app.toast(tb(String(e)));
    } finally {
      setBusy(false);
    }
  };
  const openEmu = async () => {
    if (!emu) return;
    try { await api.openEmulator(emu.key); } catch (e) { app.toast(tb(String(e))); }
  };

  const key = sys?.emulator ?? "";
  let body: React.ReactNode;
  if (key === "retroarch_psx") {
    body = (
      <>
        <div className="pill seg online-tabs">
          <button className={`chip${tab === "host" ? " on" : ""}`} data-autofocus onClick={() => setTab("host")}>{t("Crear partida")}</button>
          <button className={`chip${tab === "join" ? " on" : ""}`} onClick={() => setTab("join")}>{t("Unirme con código")}</button>
        </div>
        {tab === "host" ? (
          <div className="online-box">
            <p className="muted small">{t("Comparte este código con tu amigo. Cuando abras el juego, él podrá unirse escribiéndolo en su Retro Box.")}</p>
            <div className="online-code">
              <span>{code || "······"}</span>
              <button className="chip" disabled={!code} onClick={() => { navigator.clipboard?.writeText(code); app.toast(t("Código copiado")); }}>{t("Copiar")}</button>
            </div>
            <button className="btn pri" disabled={!code || busy} onClick={host}>{t("Abrir el juego como anfitrión")}</button>
          </div>
        ) : (
          <div className="online-box">
            <p className="muted small">{t("Escribe el código que te pasó tu amigo. Él tiene que abrir el juego primero.")}</p>
            <input className="online-input" value={joinCode} maxLength={8} placeholder="ABC123" onChange={(e) => setJoinCode(e.target.value.toUpperCase())} />
            <button className="btn pri" disabled={joinCode.replace(/\W/g, "").length < 6 || busy} onClick={join}>{busy ? t("Buscando…") : t("Unirme")}</button>
          </div>
        )}
        <details className="online-help">
          <summary>{t("Cómo funciona y qué necesitan")}</summary>
          <Steps items={[
            t("Los dos necesitan Retro Box, el mismo juego (el mismo archivo, de la misma región) y la BIOS de PS1."),
            t("No hace falta abrir puertos: la conexión pasa por los servidores de enlace públicos de RetroArch."),
            t("El anfitrión es el jugador 1 y el amigo el jugador 2. Si el juego es de un jugador, el amigo solo mira."),
            t("Si se traba o se desincroniza, cierren el juego y vuelvan a intentarlo. Mientras más cerca estén, mejor va."),
          ]} />
        </details>
      </>
    );
  } else if (key === "dolphin") {
    body = (
      <>
        <p className="muted small">{t("Dolphin ya trae juego en línea con código de anfitrión. Sigan estos pasos:")}</p>
        <Steps items={[
          t("Los dos necesitan el mismo juego y la misma versión de Dolphin (la que trae Retro Box)."),
          t("Anfitrión: abre Dolphin, ve a Herramientas → Iniciar NetPlay (Tools → Start NetPlay), pestaña Hospedar (Host), elige \"Servidor transversal\" (Traversal Server) y el juego, y presiona Hospedar."),
          t("Arriba aparece un código de anfitrión (Host Code): compártelo con tu amigo."),
          t("Amigo: en Dolphin, Herramientas → Iniciar NetPlay → Conectar, elige \"Servidor transversal\", pega el código y presiona Conectar."),
          t("Cuando los dos estén en la sala, el anfitrión presiona Iniciar."),
        ]} />
        {emu?.found && <button className="btn pri" onClick={openEmu}>{t("Abrir Dolphin")}</button>}
      </>
    );
  } else if (key === "ppsspp") {
    body = (
      <>
        <p className="muted small">{t("PPSSPP simula el modo inalámbrico de la PSP por internet. Funciona con juegos que tienen multijugador \"ad hoc\" (local), como Monster Hunter o Patapon.")}</p>
        <Steps items={[
          t("Los dos: abren PPSSPP → Ajustes → Red, activan \"Habilitar red / WLAN\" y en \"Servidor ad hoc\" escriben socom.cc."),
          t("Abran el mismo juego y entren a su modo multijugador local o ad hoc (no el de infraestructura/en línea)."),
          t("Uno crea la sala dentro del juego y el otro se une, como si estuvieran en el mismo cuarto."),
        ]} />
        {emu?.found && <button className="btn pri" onClick={openEmu}>{t("Abrir PPSSPP")}</button>}
      </>
    );
  } else if (key === "mesen") {
    body = (
      <>
        <p className="muted small">{t("Mesen 2 tiene juego en red por dirección IP.")}</p>
        <Steps items={[
          t("Anfitrión: abre el juego, ve a Herramientas → Juego en red → Iniciar servidor (Tools → Netplay → Start Server; puerto 8888)."),
          t("Amigo: abre el mismo juego, Herramientas → Juego en red → Conectar (Tools → Netplay → Connect), y escribe la IP pública del anfitrión."),
          t("Para que funcione por internet, el anfitrión debe abrir el puerto 8888 en su router, o los dos pueden usar una red virtual gratuita como ZeroTier, Tailscale o Radmin VPN y conectarse con la IP de esa red."),
        ]} />
        {emu?.found && <button className="btn pri" onClick={openEmu}>{t("Abrir Mesen 2")}</button>}
      </>
    );
  } else if (key === "melonds") {
    body = (
      <>
        <p className="muted small">{t("melonDS solo simula el Wi-Fi local de la DS. Por internet funciona usando una red virtual (ZeroTier, Tailscale o Radmin VPN), y es experimental.")}</p>
        <Steps items={[
          t("Los dos se unen a la misma red virtual."),
          t("En melonDS: Configuración → Wi-Fi, modo \"Indirecto\" en la red virtual."),
          t("Abran el juego y usen su modo multijugador local (DS Download Play o juego inalámbrico)."),
        ]} />
      </>
    );
  } else {
    body = (
      <p className="muted">
        {t("El emulador de esta consola ({emu}) no tiene juego en línea. Una alternativa para jugar con un amigo es compartir pantalla con una app como Parsec, que le deja usar su control a distancia.", { emu: emu?.name ?? "—" })}
      </p>
    );
  }

  return createPortal(
    <div className="overlay dim" data-modal onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="pill dialog online" role="dialog" aria-label={t("Jugar en línea")}>
        <div className="row between">
          <div className="col">
            <span className="eyebrow">{t("JUGAR EN LÍNEA")}</span>
            <h2>{game.title}</h2>
          </div>
          <button className="btn small" aria-label={t("Cerrar")} onClick={onClose}><IconX size={16} /></button>
        </div>
        {body}
      </div>
    </div>,
    document.querySelector(".shell") ?? document.body,
  );
}
