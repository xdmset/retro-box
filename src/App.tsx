import { useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { api, fileUrl, on } from "./api";
import { UpdateBanner, WhatsNew } from "./components/Updates";
import { capture } from "./components/PadMapper";
import { blip, focusFirst, move, setPadMode, type Dir } from "./nav";
import { useApp } from "./state";
import { locale, t } from "./i18n";
import { IconConsole, IconGear, IconHome, IconLeft, IconMoon, IconPad, IconPower, IconSun } from "./components/Icons";
import { Library } from "./screens/Library";
import { Journal } from "./screens/Journal";
import { GameScreen } from "./screens/Game";
import { SettingsScreen } from "./screens/Settings";
import { ProfileScreen, PROFILE_COLORS } from "./screens/Profile";
import { Players } from "./screens/Players";
import { Consoles } from "./screens/Consoles";
import { Keyboard, type KeyboardApi } from "./components/Keyboard";
import type { Screen } from "./types";

/** Tecla que equivale a cada botón del control (barra de pistas en modo teclado). */
const KEYS: Record<string, string> = { A: "Enter", B: "Esc", X: "F", Y: "/", "LB/RB": "Q / E", Start: "Enter", Select: "—" };

export interface PadInfo { id: number; name: string; guid: string }

function Clock() {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 10_000);
    return () => window.clearInterval(t);
  }, []);
  return (
    <div className="pill clock">
      <span className="clock-time">{now.toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit", hour12: false })}</span>
      <span className="clock-date">{now.toLocaleDateString(locale(), { weekday: "short", day: "numeric", month: "short" })}</span>
    </div>
  );
}

export default function App() {
  const app = useApp();
  const { snap, screen, go } = app;
  const settings = snap.data.settings;
  const dark = settings.theme !== "light";
  const [pads, setPads] = useState<PadInfo[]>([]);
  const [lastPress, setLastPress] = useState<Record<number, string>>({});
  // Último tipo de entrada usado: decide qué muestra la barra de pistas (botones, teclas o nada).
  const [input, setInput] = useState<"pad" | "key" | "mouse">("mouse");
  // Teclado en pantalla: campo de texto que se está editando con el control.
  const [oskTarget, setOskTarget] = useState<HTMLInputElement | null>(null);
  const oskApi = useRef<KeyboardApi | null>(null);
  const openOsk = (el: HTMLInputElement) => { setOskTarget(el); window.setTimeout(focusFirst, 60); };

  // Lista de controles conectados.
  useEffect(() => {
    const p = on<PadInfo[]>("pads", setPads);
    // Los que ya estaban conectados antes de abrir la ventana.
    api.pads().then((p) => { setPads(p); if (p.length) setInput("pad"); }).catch(() => {});
    return () => { p.then((f) => f()); };
  }, []);

  // Al cambiar de pantalla, el foco va al primer elemento si se navega con control.
  useEffect(() => {
    if (document.body.classList.contains("pad-mode")) window.setTimeout(focusFirst, 120);
  }, [screen]);

  // ¿La ventana de Retro Box tiene el foco? (evento de Tauri + respaldo con focus/blur del navegador).
  const windowFocused = useRef(document.hasFocus());
  useEffect(() => {
    const onFocus = () => { windowFocused.current = true; };
    const onBlur = () => { windowFocused.current = false; };
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
    const un = getCurrentWindow().onFocusChanged(({ payload }) => { windowFocused.current = payload; });
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
      un.then((f) => f());
    };
  }, []);

  // Entrada unificada: control (backend) + teclado.
  useEffect(() => {
    const focusedGameId = () => (document.activeElement as HTMLElement | null)?.closest<HTMLElement>("[data-game-id]")?.dataset.gameId ?? null;
    const handle = (b: string, source: "pad" | "key") => {
      if (app.playing) return;
      setPadMode(true);
      const sounds = settings.sounds;
      // Con el teclado en pantalla abierto, los botones escriben en vez de navegar.
      const kb = oskApi.current;
      if (kb && !(b === "Up" || b === "Down" || b === "Left" || b === "Right" || b === "A")) {
        blip(b === "B" ? "back" : "ok", sounds);
        if (b === "B") { if (source === "key") kb.cancel(); else kb.backspace(); }
        else if (b === "X") kb.type(" ");
        else if (b === "Y") kb.toggleCaps();
        else if (b === "Start") kb.accept();
        else if (b === "Select") kb.cancel();
        return;
      }
      if (b === "Up" || b === "Down" || b === "Left" || b === "Right") {
        move(b as Dir);
        blip("move", sounds);
        return;
      }
      switch (b) {
        case "A": {
          const el = document.activeElement as HTMLElement | null;
          if (el instanceof HTMLInputElement && source === "pad" && !oskApi.current) { blip("ok", sounds); openOsk(el); }
          else if (el && el !== document.body) { blip("ok", sounds); el.click(); } else focusFirst();
          break;
        }
        case "B":
          blip("back", sounds);
          if (app.powerOpen) app.setPowerOpen(false);
          else if (document.querySelector("[data-modal]")) window.dispatchEvent(new CustomEvent("rb-close"));
          else if (screen !== "library") app.back();
          break;
        case "X": {
          const id = focusedGameId() ?? (screen === "game" ? app.current?.id : null);
          if (id) app.toggleFav(id);
          break;
        }
        case "Y":
          if (screen === "game") window.dispatchEvent(new CustomEvent("rb-flip"));
          else {
            go("library");
            window.setTimeout(() => {
              const s = document.getElementById("search") as HTMLInputElement | null;
              s?.focus();
              if (s && source === "pad") openOsk(s);
            }, 80);
          }
          break;
        case "LB":
        case "RB": {
          // En la ficha de un juego: juego anterior/siguiente. En lo demás: cambiar de sección.
          if (screen === "game") { app.stepGame(b === "RB" ? 1 : -1); break; }
          const order: Screen[] = ["library", "journal"];
          const i = Math.max(0, order.indexOf(screen));
          go(order[(i + (b === "RB" ? 1 : order.length - 1)) % order.length]);
          break;
        }
        case "Start": {
          const id = screen === "game" ? app.current?.id : focusedGameId();
          if (id) app.launch(id);
          break;
        }
        case "Select":
          app.saveSettings({ ...settings, theme: dark ? "light" : "dark" });
          break;
      }
    };
    const unPad = on<{ button: string; pad: number }>("pad", (e) => {
      // El control solo maneja Retro Box cuando su ventana tiene el foco: si estás en otra ventana
      // (el navegador, o un emulador que abrió su propia ventana), los botones no hacen nada aquí.
      if (!windowFocused.current) return;
      // Asignando botones: el control solo sirve para elegir el botón, no para navegar.
      if (capture.active) return;
      setInput("pad");
      setLastPress((p) => ({ ...p, [e.pad]: e.button }));
      handle(e.button, "pad");
    });
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.tagName === "INPUT";
      const map: Record<string, string> = { ArrowUp: "Up", ArrowDown: "Down", Escape: "B" };
      // Teclas equivalentes a los botones del control (las que muestra la barra de pistas con teclado).
      if (!typing) Object.assign(map, { ArrowLeft: "Left", ArrowRight: "Right", Enter: "A", f: "X", F: "X", "/": "Y", g: "Y", G: "Y", q: "LB", Q: "LB", e: "RB", E: "RB" });
      if (!typing && !e.ctrlKey && !e.altKey && !e.metaKey) setInput("key");
      if (e.key === "F11") {
        e.preventDefault();
        const w = getCurrentWindow();
        w.isFullscreen().then((f) => w.setFullscreen(!f));
        return;
      }
      const b = map[e.key];
      if (b) { e.preventDefault(); handle(b, "key"); }
    };
    // Solo un movimiento real del mouse (no el temblor de la mesa) oculta la barra de pistas.
    let lastXY: [number, number] | null = null;
    const onMouse = (e: MouseEvent) => {
      if (lastXY && Math.abs(e.screenX - lastXY[0]) + Math.abs(e.screenY - lastXY[1]) > 6) {
        setPadMode(false);
        setInput("mouse");
      }
      lastXY = [e.screenX, e.screenY];
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousemove", onMouse);
    return () => {
      unPad.then((f) => f());
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousemove", onMouse);
    };
  }, [app, screen, go, settings, dark]);

  // Si se cambia de pantalla, se cierra el teclado.
  useEffect(() => { setOskTarget(null); }, [screen]);

  const rail = (s: Screen) => `rail${screen === s ? " on" : ""}`;
  const photo = fileUrl(snap.data.profile.photo);
  const playingGame = app.playing ? app.games.find((g) => g.id === app.playing!.id) : null;

  const hints: { k: string; label: string; act: () => void }[] =
    screen === "game"
      ? [
          { k: "A", label: t("Jugar"), act: () => app.current && app.launch(app.current.id) },
          { k: "X", label: t("Favorito"), act: () => app.current && app.toggleFav(app.current.id) },
          { k: "Y", label: t("Girar caja"), act: () => window.dispatchEvent(new CustomEvent("rb-flip")) },
          { k: "LB/RB", label: t("Otro juego"), act: () => app.stepGame(1) },
          { k: "B", label: t("Atrás"), act: () => app.back() },
        ]
      : screen === "library" || screen === "journal"
        ? [
            { k: "A", label: t("Abrir"), act: () => (document.activeElement as HTMLElement)?.click() },
            { k: "X", label: t("Favorito"), act: () => { const id = (document.activeElement as HTMLElement)?.closest<HTMLElement>("[data-game-id]")?.dataset.gameId; if (id) app.toggleFav(id); else app.toast(t("Selecciona un juego primero")); } },
            { k: "Y", label: t("Buscar"), act: () => { go("library"); window.setTimeout(() => document.getElementById("search")?.focus(), 80); } },
            { k: "LB/RB", label: t("Cambiar sección"), act: () => go(screen === "library" ? "journal" : "library") },
          ]
        : [{ k: "B", label: t("Biblioteca"), act: () => go("library") }];

  return (
    <div className={`shell ${dark ? "theme-dark" : "theme-light"}`}>
      {settings.scanlines && <div className="scanlines" aria-hidden="true" />}

      <Clock />
      {app.canBack && (
        <button className="pill back-btn" aria-label={t("Atrás")} onClick={() => app.back()}><IconLeft size={18} /><span>{t("Atrás")}</span></button>
      )}
      <nav aria-label={t("Secciones")} className="pill topnav">
        <button className={`chip${screen === "library" ? " on" : ""}`} onClick={() => go("library")}>{t("Biblioteca")}</button>
        <button className={`chip${screen === "journal" ? " on" : ""}`} onClick={() => go("journal")}>{t("Diario")}</button>
      </nav>
      <div className="topright">
        <button className="pill status" onClick={() => go("players")}>
          <span className={`led${pads.length ? "" : " off"}`} />
          {pads.length === 1 ? t("1 control") : t("{n} controles", { n: pads.length })}
        </button>
        <button className="rail" aria-label={t("Cambiar tema claro u oscuro")} onClick={() => app.saveSettings({ ...settings, theme: dark ? "light" : "dark" })}>
          {dark ? <IconSun /> : <IconMoon />}
        </button>
        <button className={rail("settings")} aria-label={t("Ajustes")} onClick={() => go("settings")}><IconGear size={24} /></button>
      </div>

      <div className="rails left">
        <button className={rail("library")} aria-label={t("Inicio")} style={{ color: "#FF5FA2" }} onClick={() => go("library")}><IconHome size={26} /></button>
        <button className={`${rail("profile")} avatar-rail`} aria-label={t("Perfil")} onClick={() => go("profile")}>
          {photo ? <img src={photo} alt="" /> : <span className="p1" style={{ color: PROFILE_COLORS[snap.data.profile.color] ?? "#E89B1E" }}>P1</span>}
        </button>
      </div>
      <div className="rails right">
        <button className={rail("consoles")} aria-label={t("Consolas")} style={{ color: "var(--acc)" }} onClick={() => go("consoles")}><IconConsole size={28} /></button>
        <button className="rail" aria-label={t("Salir")} onClick={() => app.setPowerOpen(true)}><IconPower size={26} /></button>
        <button className={rail("players")} aria-label={t("Jugadores")} style={{ color: "#2FBF71" }} onClick={() => go("players")}><IconPad size={28} /></button>
      </div>

      <main key={screen} className="screen">
        {screen === "library" && <Library />}
        {screen === "journal" && <Journal />}
        {screen === "game" && <GameScreen />}
        {screen === "settings" && <SettingsScreen />}
        {screen === "profile" && <ProfileScreen />}
        {screen === "players" && <Players pads={pads} lastPress={lastPress} />}
        {screen === "consoles" && <Consoles />}
      </main>

      {input !== "mouse" && (input === "key" || pads.length > 0) && (
        <div className="pill hints">
          {hints.map((h) => (
            <button key={h.k} className="hint" onClick={h.act}>
              <span className={`key${input === "key" ? " kb" : ""}`}>{input === "key" ? (screen === "game" && h.k === "Y" ? "G" : KEYS[h.k] ?? h.k) : h.k}</span>{h.label}
            </button>
          ))}
        </div>
      )}

      {oskTarget && <Keyboard target={oskTarget} onClose={() => setOskTarget(null)} bind={(api) => { oskApi.current = api; }} />}

      <UpdateBanner />
      <WhatsNew />
      {app.toastMsg && <div role="status" className="toast">{app.toastMsg}</div>}

      {app.playing && (
        <div className="overlay playing" data-modal>
          <span className="eyebrow">{t("EN JUEGO")}</span>
          <h1>{playingGame?.title ?? t("Juego")}</h1>
          <p>{t("{emu} está abierto. Cierra el emulador para volver a Retro Box; el tiempo jugado se guarda solo.", { emu: app.playing.emu })}</p>
        </div>
      )}

      {app.powerOpen && (
        <div className="overlay dim" data-modal onClick={(e) => e.target === e.currentTarget && app.setPowerOpen(false)}>
          <div className="pill dialog">
            <h2>{t("¿Salir de Retro Box?")}</h2>
            <p>{t("Tus partidas y tiempo de juego ya están guardados en esta PC.")}</p>
            <div className="row">
              <button className="btn" data-autofocus onClick={() => app.setPowerOpen(false)}>{t("Cancelar")}</button>
              <button className="btn pri" onClick={() => api.quit()}>{t("Salir")}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
