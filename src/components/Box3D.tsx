import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, fileUrl, on } from "../api";
import { useArt } from "../art";
import { loadEngine, type BoxInput, type BoxStage, type StageState } from "../box3d";
import { getLang, t } from "../i18n";
import { useApp } from "../state";
import type { ArtKind, Game } from "../types";
import { BoxCss } from "./BoxCss";
import { play } from "../sound";
import { brandOf, gameColors } from "./Cover";
import { IconBoxOpen, IconFlip } from "./Icons";

/** Si el equipo no tiene WebGL 2 (o se cayó), toda la app usa la caja sencilla hecha con CSS. */
let noWebgl = false;

const KINDS: readonly ArtKind[] = ["spine", "disc", "cart"];
const ARCADE_KINDS: readonly ArtKind[] = ["marquee"];
/** Neo Geo es arcade, pero también tuvo cartucho y estuche propios. */
const NEOGEO_KINDS: readonly ArtKind[] = [...KINDS, ...ARCADE_KINDS];
/** Capturas para la pantalla del mueble arcade. Se recuerdan: el visor abre con las mismas que la ficha. */
const NO_SHOTS: string[] = [];
const knownShots = new Map<string, string[]>();

/** Todo lo que necesita el motor para armar la caja de un juego. */
export function useBoxInput(game: Game): BoxInput {
  const app = useApp();
  const sys = app.sys(game.system);
  const fmt = sys?.fmt ?? "ps2";
  const arcade = fmt === "arcade";
  const meta = app.snap.data.meta?.[game.id];
  const art = useArt(game.id, meta, game.system === "neogeo" ? NEOGEO_KINDS : arcade ? ARCADE_KINDS : KINDS);
  const [, setShots] = useState(NO_SHOTS);
  useEffect(() => {
    if (!arcade || !meta?.shots?.length) return;
    let alive = true;
    api.gameImages(game.id).then((list) => {
      if (list.join() !== knownShots.get(game.id)?.join()) knownShots.set(game.id, list);
      if (alive) setShots(knownShots.get(game.id)!);
    }).catch(() => {});
    return () => { alive = false; };
  }, [game.id, arcade, meta]);
  const text = (getLang() === "es" && app.snap.data.meta_es?.[game.id]) || meta?.overview || undefined;
  const list = knownShots.get(game.id) ?? NO_SHOTS;
  const coin = t("INSERTA MONEDA");
  const front = fileUrl(game.cover), back = fileUrl(game.back);
  return useMemo(() => {
    const c = gameColors(game.id);
    return {
      id: game.id, title: game.title, fmt, system: game.system, brand: { ...brandOf(fmt), fmt }, colors: { bg: c.bg, fg: c.fg },
      discs: Math.max(1, game.discs.length), pal: game.region === "Europa" || game.region === "España", text, coin,
      front, back, spine: fileUrl(art.spine), disc: fileUrl(art.disc), cart: fileUrl(art.cart), marquee: fileUrl(art.marquee),
      shots: list.map((p) => fileUrl(p)!),
    };
  }, [game.id, game.title, game.system, game.region, game.discs.length, fmt, text, coin, front, back, art, list]);
}

interface Props {
  game: Game;
  /** A pantalla completa: rueda para acercar y flechas para girar. */
  viewer?: boolean;
  height: number;
  /** Cara que se está viendo (para saber a cuál va la imagen que se arrastra a la ventana). */
  onFace?: (f: "front" | "back") => void;
  /** Botones extra junto a "Abrir" y "Girar". */
  children?: React.ReactNode;
}

/** Caja del juego en 3D, hecha a las medidas reales de cada consola. Se gira arrastrando y se abre con un clic. */
export function Box3D({ game, viewer = false, height, onFace, children }: Props) {
  const app = useApp();
  const input = useBoxInput(game);
  const dark = app.snap.data.settings.theme !== "light";
  const host = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<BoxStage | null>(null);
  const [failed, setFailed] = useState(noWebgl);
  const [st, setSt] = useState<StageState | null>(null);
  const fail = useCallback(() => { noWebgl = true; setFailed(true); setStage(null); }, []);
  // Si se pierde la tarjeta de video, se espera un momento y se pide otro motor (si ya no se puede, `fail`).
  const [tries, setTries] = useState(0);
  const retry = useRef(0), waits = useRef(0);
  const lost = useCallback(() => {
    setStage(null); setSt(null);
    retry.current = window.setTimeout(() => setTries((n) => n + 1), 900 * 2 ** waits.current++);
  }, []);
  useEffect(() => { if (st?.ready) waits.current = 0; }, [st?.ready]);
  useEffect(() => () => window.clearTimeout(retry.current), []);
  // Con un juego abierto se suelta la GPU; al cerrarlo, la caja se vuelve a armar.
  const paused = !!app.playing;

  useEffect(() => {
    if (failed || paused) return;
    const el = host.current;
    if (!el) return;
    let alive = true, drop = () => {};
    loadEngine().then((m) => {
      if (!alive) return;
      let s: BoxStage;
      try { s = m.getStage(); } catch (e) { if (!m.mayRecover()) throw e; lost(); return; }
      s.attach(el, { viewer, onState: setSt, onFail: lost });
      drop = () => { s.detach(el); m.idleStage(); };
      setStage(s);
    }).catch((e) => { console.warn("Caja 3D:", e); if (alive) fail(); });
    return () => { alive = false; drop(); setStage(null); };
  }, [viewer, failed, paused, fail, lost, tries]);

  useEffect(() => { if (host.current) stage?.setDark(host.current, viewer || dark); }, [stage, dark, viewer]);
  useEffect(() => { if (host.current) stage?.show(host.current, input); }, [stage, input]);
  useEffect(() => { if (st) onFace?.(st.face); }, [st?.face, onFace]);
  // Broche al abrir y cerrar, roce al girar (no al cargar).
  const before = useRef<StageState | null>(null);
  useEffect(() => {
    const b = before.current;
    before.current = st;
    if (!b?.ready || !st?.ready) return;
    if (b.open !== st.open) play(st.open ? "open" : "close");
    else if (b.face !== st.face) play("flip");
  }, [st]);

  // Control: palanca derecha gira, gatillos acercan, RS abre. Teclado: flechas (en el visor).
  useEffect(() => {
    if (!stage) return;
    // Con el visor o la vitrina encima, la caja de la ficha no responde (es la misma, montada en otro lugar).
    const here = () => stage.element === host.current;
    // Tampoco con un cuadro de diálogo o la portada en grande abiertos.
    const mine = () => here() && (viewer || !document.querySelector("[data-modal]"));
    const un = [
      // Soltar la palanca siempre cuenta: si no, la caja se quedaría girando sola al cambiar de ventana.
      on<{ x: number; y: number; z: number }>("pad-stick", (s) => {
        if (!s.x && !s.y && !s.z) stage.setStick(0, 0);
        else if (mine() && document.hasFocus()) stage.setStick(s.x, -s.y, viewer ? s.z : 0);
      }),
      on<{ button: string }>("pad-raw", (e) => { if (e.button === "RS" && mine() && document.hasFocus()) stage.toggleOpen(); }),
    ];
    const rest = () => stage.setStick(0, 0);
    const flip = () => { if (mine()) stage.flip(); }, open = () => { if (mine()) stage.toggleOpen(); };
    const face = (e: Event) => { if (here()) stage.turnTo((e as CustomEvent<"front" | "back">).detail); };
    const nudge = (e: Event) => { const [x, y] = (e as CustomEvent<[number, number]>).detail; stage.nudge(x, y); };
    if (!viewer) window.addEventListener("rb-flip", flip);
    else window.addEventListener("rb-nudge", nudge);
    window.addEventListener("rb-open", open);
    window.addEventListener("rb-face", face);
    window.addEventListener("blur", rest);
    return () => {
      stage.setStick(0, 0);
      un.forEach((p) => p.then((f) => f()));
      window.removeEventListener("rb-flip", flip);
      window.removeEventListener("rb-nudge", nudge);
      window.removeEventListener("rb-open", open);
      window.removeEventListener("rb-face", face);
      window.removeEventListener("blur", rest);
    };
  }, [stage, viewer]);

  if (failed) {
    return (
      <div className="box3d-wrap">
        <BoxCss title={game.title} id={game.id} fmt={input.fmt} front={game.cover} back={game.back} spine={input.spine} height={viewer ? height : Math.round(height * 0.86)} inline={!viewer} onFace={onFace} />
        {children && <div className="row box-actions">{children}</div>}
      </div>
    );
  }
  return (
    <div className={`box3d-wrap${viewer ? " viewer3d" : ""}`} onClick={(e) => e.stopPropagation()}>
      <div ref={host} data-face={st?.face} className={`box3d-host${st?.ready ? " ready" : ""}`} style={{ height }} role="img" aria-label={t("Caja de {title} en 3D", { title: game.title })} />
      <div className="row box-actions">
        {st?.canOpen !== false && (
          <button className="btn" disabled={!st?.ready} onClick={() => stage?.toggleOpen()}>
            <IconBoxOpen size={18} />{st?.arcade ? (st.open ? t("Alejarse") : t("Ver la pantalla")) : st?.open ? t("Cerrar la caja") : t("Abrir la caja")}
          </button>
        )}
        <button className="btn" disabled={!st?.ready} aria-label={t("Girar")} title={t("Girar")} onClick={() => stage?.flip()}><IconFlip size={18} /><span className="lbl">{t("Girar")}</span></button>
        {children}
      </div>
    </div>
  );
}
