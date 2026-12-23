import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { api, fileUrl, on } from "./api";
import { UpdateBanner, WhatsNew } from "./components/Updates";
import { capture } from "./components/PadMapper";
import { focusFirst, move, setPadMode, type Dir } from "./nav";
import { play } from "./sound";
import { useApp, useToast } from "./state";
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
import { PlayingOverlay } from "./components/Playing";
import { Showcase } from "./components/Showcase";
import type { Screen } from "./types";

/** Tecla que equivale a cada botón del control (barra de pistas en modo teclado). */
const KEYS: Record<string, string> = { A: "Enter", B: "Esc", X: "F", Y: "/", "LB/RB": "Q / E", RS: "O", Start: "Enter", Select: "—" };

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

function Toast() {
  const msg = useToast();
  return msg ? <div key={msg} role="status" className="toast">{msg}</div> : null;
}

/** Arranque: el nombre se enciende como un letrero y deja ver la biblioteca. No detiene nada: es solo un velo. */
function Intro() {
  const [on, setOn] = useState(() => !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => { const timer = window.setTimeout(() => setOn(false), 1700); return () => window.clearTimeout(timer); }, []);
  if (!on) return null;
  return <div className="intro" aria-hidden="true"><div className="intro-name"><span>RETRO</span><span>BOX</span></div><i /></div>;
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

  // Vitrina: se enciende sola tras unos minutos sin tocar nada (Ajustes → Apariencia).
  const [showcase, setShowcase] = useState(false);
  const lastInput = useRef(Date.now());
  const closeShowcase = useCallback((id?: string) => {
    lastInput.current = Date.now();
    setShowcase(false);
    if (id) live.current.app.openGame(id);
  }, []);
  useEffect(() => {
    const on = () => { if (live.current.app.games.length) setShowcase(true); };
    const minutes = settings.showcase ?? 5;
    const timer = window.setInterval(() => {
      if (!minutes) return;
      // Jugando, en otra ventana o con algo abierto no cuenta: al volver empieza de cero.
      if (live.current.app.playing || !windowFocused.current || document.hidden || document.querySelector("[data-modal]")) { lastInput.current = Date.now(); return; }
      if (Date.now() - lastInput.current > minutes * 60000) on();
    }, 10000);
    window.addEventListener("rb-showcase", on);
    return () => { window.clearInterval(timer); window.removeEventListener("rb-showcase", on); };
  }, [settings.showcase]);

  // Lo último de la app, sin volver a registrar los eventos en cada cambio.
  const live = useRef({ app, screen, showcase });
  live.current = { app, screen, showcase };

  // Entrada unificada: control (backend) + teclado.
  useEffect(() => {
    const focusedGameId = () => (document.activeElement as HTMLElement | null)?.closest<HTMLElement>("[data-game-id]")?.dataset.gameId ?? null;
    const send = (name: string, detail?: unknown) => window.dispatchEvent(new CustomEvent(name, { detail }));
    const handle = (b: string, source: "pad" | "key") => {
      const { app, screen } = live.current;
      if (app.playing) return;
      setPadMode(true);
      // Con el teclado en pantalla abierto, los botones escriben en vez de navegar.
      const kb = oskApi.current;
      if (kb && !(b === "Up" || b === "Down" || b === "Left" || b === "Right" || b === "A")) {
        play(b === "B" ? "back" : "ok");
        if (b === "B") { if (source === "key") kb.cancel(); else kb.backspace(); }
        else if (b === "X") kb.type(" ");
        else if (b === "Y") kb.toggleCaps();
        else if (b === "Start") kb.accept();
        else if (b === "Select") kb.cancel();
        return;
      }
      if (b === "Up" || b === "Down" || b === "Left" || b === "Right") {
        // En la caja 3D a pantalla completa, las flechas del teclado la giran.
        if (source === "key" && document.querySelector("[data-arrows]")) {
          send("rb-nudge", [b === "Left" ? -1 : b === "Right" ? 1 : 0, b === "Up" ? -1 : b === "Down" ? 1 : 0]);
          return;
        }
        if (move(b as Dir)) play("move");
        return;
      }
      switch (b) {
        case "A": {
          const el = document.activeElement as HTMLElement | null;
          if (el instanceof HTMLInputElement && source === "pad" && !oskApi.current) { play("ok"); openOsk(el); }
          else if (el && el !== document.body) { play("ok"); el.click(); } else focusFirst();
          break;
        }
        case "B":
          play("back");
          if (app.powerOpen) app.setPowerOpen(false);
          else if (document.querySelector("[data-modal]")) send("rb-close");
          else if (screen !== "library") app.back();
          break;
        case "X": {
          const id = focusedGameId() ?? (screen === "game" ? app.current?.id : null);
          if (id) app.toggleFav(id);
          break;
        }
        case "Y":
          if (screen === "game") send("rb-flip");
          else {
            app.go("library");
            window.setTimeout(() => {
              const s = document.getElementById("search") as HTMLInputElement | null;
              s?.focus();
              if (s && source === "pad") openOsk(s);
            }, 80);
          }
          break;
        case "O":
          send("rb-open");
          break;
        case "LB":
        case "RB": {
          if (document.querySelector("[data-modal]")) break;
          // En la ficha de un juego: juego anterior/siguiente. En lo demás: cambiar de sección.
          if (screen === "game") { play("flip"); app.stepGame(b === "RB" ? 1 : -1); break; }
          const order: Screen[] = ["library", "journal"];
          const i = Math.max(0, order.indexOf(screen));
          app.go(order[(i + (b === "RB" ? 1 : order.length - 1)) % order.length]);
          break;
        }
        case "Start": {
          const id = screen === "game" ? app.current?.id : focusedGameId();
          if (id) app.launch(id);
          break;
        }
        case "Select": {
          const s = app.snap.data.settings;
          app.saveSettings({ ...s, theme: s.theme === "light" ? "dark" : "light" });
          break;
        }
      }
    };
    const unPad = on<{ button: string; pad: number }>("pad", (e) => {
      // El control solo maneja Retro Box cuando su ventana tiene el foco: si estás en otra ventana
      // (el navegador, o un emulador que abrió su propia ventana), los botones no hacen nada aquí.
      if (!windowFocused.current) return;
      lastInput.current = Date.now();
      // Asignando botones: el control solo sirve para elegir el botón, no para navegar.
      if (capture.active) return;
      setInput("pad");
      setLastPress((p) => ({ ...p, [e.pad]: e.button }));
      if (live.current.showcase) { send("rb-wake", e.button); return; }
      handle(e.button, "pad");
    });
    // Botones que solo llegan "en crudo" (los demás también mandan `pad`, justo después de este). En la
    // Biblioteca, los gatillos cambian de letra.
    const unRaw = on<{ button: string }>("pad-raw", (e) => {
      if (!windowFocused.current || capture.active || !/^(LT|RT|LS|RS)$/.test(e.button)) return;
      lastInput.current = Date.now();
      const { app, screen, showcase } = live.current;
      if (showcase) { send("rb-wake", e.button); return; }
      if (app.playing || screen !== "library" || document.querySelector("[data-modal]")) return;
      if (e.button === "LT" || e.button === "RT") { setPadMode(true); play("flip"); send("rb-letter", e.button === "RT" ? 1 : -1); }
    });
    const unStick = on("pad-stick", () => { lastInput.current = Date.now(); });
    const onKey = (e: KeyboardEvent) => {
      lastInput.current = Date.now();
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement)?.tagName);
      const map: Record<string, string> = { ArrowUp: "Up", ArrowDown: "Down", Escape: "B" };
      // En un cuadro de texto largo las flechas mueven el cursor.
      if ((e.target as HTMLElement)?.tagName === "TEXTAREA") { delete map.ArrowUp; delete map.ArrowDown; }
      // Teclas equivalentes a los botones del control (las que muestra la barra de pistas con teclado).
      if (!typing) Object.assign(map, { ArrowLeft: "Left", ArrowRight: "Right", Enter: "A", f: "X", F: "X", "/": "Y", g: "Y", G: "Y", q: "LB", Q: "LB", e: "RB", E: "RB", o: "O", O: "O" });
      if (!typing && !e.ctrlKey && !e.altKey && !e.metaKey) setInput("key");
      if (e.key === "F11") {
        e.preventDefault();
        const w = getCurrentWindow();
        w.isFullscreen().then((f) => w.setFullscreen(!f));
        return;
      }
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      const b = map[e.key];
      if (b) { e.preventDefault(); handle(b, "key"); }
    };
    // Solo un movimiento real del mouse (no el temblor de la mesa) oculta la barra de pistas.
    let lastXY: [number, number] | null = null;
    const onMouse = (e: MouseEvent) => {
      if (lastXY && Math.abs(e.screenX - lastXY[0]) + Math.abs(e.screenY - lastXY[1]) > 6) {
        lastInput.current = Date.now();
        setPadMode(false);
        setInput("mouse");
      }
      lastXY = [e.screenX, e.screenY];
    };
    const touch = () => { lastInput.current = Date.now(); };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousemove", onMouse, { passive: true });
    window.addEventListener("pointerdown", touch, { passive: true });
    window.addEventListener("wheel", touch, { passive: true });
    return () => {
      [unPad, unRaw, unStick].forEach((p) => p.then((f) => f()));
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousemove", onMouse);
      window.removeEventListener("pointerdown", touch);
      window.removeEventListener("wheel", touch);
    };
  }, []);

  // Si se cambia de pantalla, se cierra el teclado.
  useEffect(() => { setOskTarget(null); }, [screen]);

  const rail = (s: Screen) => `rail${screen === s ? " on" : ""}`;
  const tint = (c: string) => ({ "--c": c }) as CSSProperties;
  const photo = fileUrl(snap.data.profile.photo);

  const hints: { k: string; label: string; act: () => void }[] =
    screen === "game"
      ? [
          { k: "A", label: t("Jugar"), act: () => app.current && app.launch(app.current.id) },
          { k: "X", label: t("Favorito"), act: () => app.current && app.toggleFav(app.current.id) },
          { k: "Y", label: t("Girar caja"), act: () => window.dispatchEvent(new CustomEvent("rb-flip")) },
          ...(settings.box_view === "3d" ? [{ k: "RS", label: app.current && app.sys(app.current.system)?.fmt === "arcade" ? t("Ver la pantalla") : t("Abrir caja"), act: () => window.dispatchEvent(new CustomEvent("rb-open")) }] : []),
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
        <button className={`${rail("library")} tint`} aria-label={t("Inicio")} style={tint("#FF5FA2")} onClick={() => go("library")}><IconHome size={26} /></button>
        <button className={`${rail("profile")} avatar-rail`} aria-label={t("Perfil")} onClick={() => go("profile")}>
          {photo ? <img src={photo} alt="" /> : <span className="p1 tint" style={tint(PROFILE_COLORS[snap.data.profile.color] ?? "#E89B1E")}>P1</span>}
        </button>
      </div>
      <div className="rails right">
        <button className={rail("consoles")} aria-label={t("Consolas")} style={{ color: "var(--acc)" }} onClick={() => go("consoles")}><IconConsole size={28} /></button>
        <button className="rail" aria-label={t("Salir")} onClick={() => app.setPowerOpen(true)}><IconPower size={26} /></button>
        <button className={`${rail("players")} tint`} aria-label={t("Jugadores")} style={tint("#2FBF71")} onClick={() => go("players")}><IconPad size={28} /></button>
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
        <div className="pill hints" data-nonav>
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
      <Toast />

      <PlayingOverlay />
      {showcase && !app.playing && <Showcase onClose={closeShowcase} />}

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
      <Intro />
    </div>
  );
}
