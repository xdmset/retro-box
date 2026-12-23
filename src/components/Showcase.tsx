import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { fileUrl, thumbUrl } from "../api";
import { useArt } from "../art";
import { loadEngine } from "../box3d";
import { getLang, locale, t } from "../i18n";
import { useApp } from "../state";
import type { ArtKind, Game } from "../types";
import { useBoxInput } from "./Box3D";
import { Cover, fitHeight } from "./Cover";
import { genresEs } from "./Meta";

const KINDS: readonly ArtKind[] = ["logo", "fanart"];
/** Cada juego se queda este tiempo; después de `MAX` juegos queda solo el reloj (sin gastar GPU). */
const EACH = 15000, MAX = 16;

/** Vitrina: al dejar de usar Retro Box, tus juegos desfilan en 3D como en la pantalla de una recreativa.
 *  Cualquier botón la cierra; A o Enter abre la ficha del juego que se está viendo. */
export function Showcase({ onClose }: { onClose: (open?: string) => void }) {
  const app = useApp();
  const queue = useMemo(() => {
    const mix = (l: Game[]) => [...l].sort(() => Math.random() - 0.5);
    const best = app.games.filter((g) => g.cover);
    return mix(best.length > 2 ? best : app.games).slice(0, MAX);
  }, []);
  const [i, setI] = useState(0);
  const game: Game | undefined = queue[i];
  useEffect(() => {
    const timer = window.setTimeout(() => setI((x) => x + 1), EACH);
    return () => window.clearTimeout(timer);
  }, [i]);

  // Cualquier entrada la cierra (el mouse, solo si de verdad se mueve).
  const cur = useRef(game);
  cur.current = game;
  useEffect(() => {
    let from: [number, number] | null = null;
    const t0 = performance.now();
    const mouse = (e: PointerEvent) => {
      from ??= [e.screenX, e.screenY];
      if (performance.now() - t0 > 500 && Math.hypot(e.screenX - from[0], e.screenY - from[1]) > 12) onClose();
    };
    const key = (e: KeyboardEvent) => { e.preventDefault(); e.stopPropagation(); onClose(e.key === "Enter" ? cur.current?.id : undefined); };
    const pad = (e: Event) => { const b = (e as CustomEvent<string>).detail; onClose(b === "A" || b === "Start" ? cur.current?.id : undefined); };
    const down = () => onClose(cur.current?.id);
    window.addEventListener("pointermove", mouse);
    window.addEventListener("pointerdown", down);
    window.addEventListener("keydown", key, true);
    window.addEventListener("rb-wake", pad);
    return () => {
      window.removeEventListener("pointermove", mouse);
      window.removeEventListener("pointerdown", down);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("rb-wake", pad);
    };
  }, [onClose]);

  return createPortal(
    <div className="showcase theme-dark" data-modal role="dialog" aria-label={t("Vitrina")}>
      {game ? <Piece key="pieza" game={game} /> : <DriftingClock />}
    </div>,
    document.querySelector(".shell") ?? document.body,
  );
}

function Piece({ game }: { game: Game }) {
  const app = useApp();
  const sys = app.sys(game.system);
  const meta = app.snap.data.meta?.[game.id];
  const art = useArt(game.id, meta, KINDS);
  const input = useBoxInput(game);
  const host = useRef<HTMLDivElement>(null);
  const [flat, setFlat] = useState(false);

  // La caja entra girando, se abre a la mitad y se cierra antes de irse.
  const show = useRef<(() => void) | null>(null);
  useEffect(() => {
    let alive = true, drop = () => {};
    loadEngine().then((m) => {
      const el = host.current;
      if (!alive || !el) return;
      const s = m.getStage();
      s.attach(el, { viewer: false, onFail: () => setFlat(true) });
      show.current = () => s.show(el, inputRef.current);
      opener.current = (v) => s.setOpen(v);
      show.current();
      drop = () => { s.detach(el); m.idleStage(); };
    }).catch(() => { if (alive) setFlat(true); });
    return () => { alive = false; show.current = null; opener.current = () => {}; drop(); };
  }, []);
  const inputRef = useRef(input);
  inputRef.current = input;
  const opener = useRef<(v: boolean) => void>(() => {});
  useEffect(() => { show.current?.(); }, [input]);
  useEffect(() => {
    const a = window.setTimeout(() => opener.current(true), 5200);
    const b = window.setTimeout(() => opener.current(false), 12200);
    return () => { window.clearTimeout(a); window.clearTimeout(b); };
  }, [game.id]);

  const text = (getLang() === "es" && app.snap.data.meta_es?.[game.id]) || (getLang() === "en" ? meta?.overview : "") || "";
  const facts = [sys?.label, meta?.release?.slice(0, 4), meta?.developer, meta?.genres && genresEs(meta.genres)].filter(Boolean).join("  ·  ");
  return (
    <>
      <div className="show-bg" key={`bg-${game.id}`}>
        {art.fanart ? <img src={fileUrl(art.fanart) ?? undefined} alt="" /> : game.cover && <img className="soft" src={thumbUrl(game.cover, 32) ?? undefined} alt="" />}
      </div>
      <div className="show-box">
        {flat ? <Cover id={game.id} title={game.title} fmt={sys?.fmt ?? "ps2"} h={fitHeight(sys?.fmt ?? "ps2", 460, 520)} image={game.cover} /> : <div ref={host} className="box3d-host ready" />}
      </div>
      <div className="show-info" key={game.id}>
        {art.logo && <img className="show-logo" src={thumbUrl(art.logo, 520) ?? undefined} alt="" />}
        <h1 className={art.logo ? "small-title" : ""}>{game.title}</h1>
        <p className="show-facts">{facts}</p>
        {text && <p className="show-text">{text}</p>}
        <span className="eyebrow show-press">{t("PRESIONA START")}</span>
      </div>
    </>
  );
}

/** Reloj que cambia de lugar cada 20 s (para no marcar la pantalla). */
function DriftingClock() {
  const [now, setNow] = useState(new Date());
  const [pos, setPos] = useState({ x: 50, y: 50 });
  useEffect(() => {
    const timer = window.setInterval(() => { setNow(new Date()); setPos({ x: 18 + Math.random() * 64, y: 18 + Math.random() * 64 }); }, 20000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <div className="show-clock" style={{ left: `${pos.x}%`, top: `${pos.y}%` }}>
      <b>{now.toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit", hour12: false })}</b>
      <span>RETRO BOX</span>
    </div>
  );
}
