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
  } else if (key === "retroarch_dc" || key === "retroarch_saturn" || key === "retroarch_mame") {
    body = (
      <>
        <p className="muted small">{t("Estos juegos se abren con RetroArch, que tiene juego en red propio. Todavía no está probado con estos núcleos, así que puede fallar en algunos juegos.")}</p>
        <Steps items={[
          t("Los dos necesitan el mismo archivo del juego (y la misma BIOS, si la consola la usa)."),
          t("Anfitrión: abre el juego, presiona F1 para el menú de RetroArch → Juego en red (Netplay) → Hospedar (Host)."),
          t("Amigo: abre el mismo juego, F1 → Juego en red → Actualizar lista de salas (Refresh Netplay Host List) y elige la sala del anfitrión."),
          t("En arcade, CPS-3 y Naomi pesan más; si se traba, prueben con un juego de Neo Geo o CPS-2."),
        ]} />
      </>
    );
  } else if (key === "xemu") {
    body = (
      <>
        <p className="muted small">{t("xemu juega en línea como si las dos Xbox estuvieran conectadas con cable (System Link), en juegos como Halo, Crimson Skies o Star Wars Battlefront.")}</p>
        <Steps items={[
          t("Los dos se unen a la misma red virtual gratuita (ZeroTier, Tailscale o Radmin VPN)."),
          t("En xemu: Máquina → Red (Machine → Network): actívala, elige \"UDP Tunnel\" y en la dirección remota escribe la IP de tu amigo en la red virtual (puerto 9368). Tu amigo hace lo mismo con la tuya."),
          t("Abran el juego y entren a su modo System Link / LAN."),
        ]} />
        {emu?.found && <button className="btn pri" onClick={openEmu}>{t("Abrir xemu")}</button>}
      </>
    );
  } else if (key === "rpcs3") {
    body = (
      <>
        <p className="muted small">{t("RPCS3 se conecta a RPCN, un servidor gratuito que revive el modo en línea de algunos juegos de PS3.")}</p>
        <Steps items={[
          t("Los dos: abren RPCS3 → Configuración → RPCN y crean una cuenta (llega un código a su correo)."),
          t("En Configuración → Red, pongan el estado de red en \"Conectado\" y PSN en \"RPCN\"."),
          t("Abran el juego y entren a su modo en línea. Revisen en la lista de compatibilidad de RPCN cuáles juegos funcionan."),
        ]} />
        {emu?.found && <button className="btn pri" onClick={openEmu}>{t("Abrir RPCS3")}</button>}
      </>
    );
  } else if (key === "azahar") {
    body = (
      <>
        <p className="muted small">{t("Azahar simula el modo inalámbrico local de la 3DS con salas por internet (Pokémon, Monster Hunter, Mario Kart 7…).")}</p>
        <Steps items={[
          t("Anfitrión: abre el juego y ve a Multijugador → Crear sala (Multiplayer → Host Room). Pon un nombre y, si quieres, contraseña."),
          t("Amigo: Multijugador → Buscar salas públicas (Browse Public Game Lobby) y entra a la sala del anfitrión."),
          t("Dentro del juego usen su modo inalámbrico local, como si estuvieran en el mismo cuarto."),
        ]} />
        {emu?.found && <button className="btn pri" onClick={openEmu}>{t("Abrir Azahar")}</button>}
      </>
    );
  } else if (key === "cemu") {
    body = (
      <>
        <p className="muted small">{t("Cemu se conecta a Pretendo Network, que revive el modo en línea de Wii U (Mario Kart 8, Splatoon…). Necesita archivos de tu propia Wii U.")}</p>
        <Steps items={[
          t("Saca de tu Wii U los archivos de cuenta y de sistema con la guía de Cemu (\"Online play\"), y ponlos en Cemu."),
          t("En Cemu: Opciones → Ajustes generales → Cuenta, elige tu cuenta y \"Pretendo\" como servicio."),
          t("Abran el juego y usen su modo en línea normal."),
        ]} />
        {emu?.found && <button className="btn pri" onClick={openEmu}>{t("Abrir Cemu")}</button>}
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
