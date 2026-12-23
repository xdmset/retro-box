import { memo, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type CSSProperties, type Ref, type RefObject } from "react";
import { api, fmtAgo, fmtTime, thumbUrl } from "../api";
import { specFor } from "../box3d/specs";
import { useElementSize } from "../hooks";
import { t } from "../i18n";
import { useApp } from "../state";
import type { Game, SystemDef } from "../types";
import { brandOf, Cover, coverRatio, gameColors } from "./Cover";
import { VirtualRows, type RowsHandle } from "./VirtualRows";

export interface JumpHandle { jump: (index: number, smooth: boolean) => void }

/** Píxeles por milímetro. El grueso se exagera un poco para que los lomos de CD y DVD se puedan leer. */
const SCALE = 1.22;
const THICK = 1.42;
/** Aire arriba de cada fila (para el juego que se saca) y alto de la repisa. */
const HEAD = 34, BOARD = 34, PAD = 22;

/** Hueco entre dos consolas en la misma repisa. */
const GROUP = 26;

interface Item { g: Game; sys: SystemDef; index: number; w: number; h: number; cw: number; x: number }
interface Group { sys: SystemDef; x: number; count: number | null }
interface Row { items: Item[]; groups: Group[]; h: number; cw: number }

function sizeOf(g: Game, fmt: string) {
  const s = specFor({ fmt, system: g.system, ratio: null, discs: Math.max(1, g.discs.length), pal: g.region === "Europa" || g.region === "España" });
  // Los muebles de arcade no caben en una repisa: se guardan como carpetas del tamaño de un estuche.
  const { w, h, d } = s.kind === "cabinet" ? { w: 140, h: 176, d: 16 } : s;
  return { w: Math.round(d * SCALE * THICK), h: Math.round(h * SCALE), cw: Math.round(w * SCALE) };
}

/** Lomos ya descargados y los que se van pidiendo conforme aparecen en pantalla. */
function useSpines(ids: string[]) {
  const app = useApp();
  const meta = app.snap.data.meta;
  const [map, setMap] = useState<Record<string, string>>({});
  const asked = useRef(new Set<string>());
  useEffect(() => { api.localSpines().then((m) => setMap((x) => ({ ...m, ...x }))).catch(() => {}); }, [meta]);
  const key = ids.join();
  useEffect(() => {
    // Se espera un momento: al bajar rápido no se piden los que solo pasaron de largo.
    const timer = window.setTimeout(() => {
      ids.filter((id) => meta?.[id]?.spine && !map[id] && !asked.current.has(id)).slice(0, 60).forEach((id) => {
        asked.current.add(id);
        // Si no se pudo (sin internet), en un rato se puede volver a pedir.
        const later = () => { window.setTimeout(() => asked.current.delete(id), 20000); };
        api.gameArt(id, ["spine"]).then((a) => { if (a.spine) setMap((x) => ({ ...x, [id]: a.spine! })); else later(); }).catch(later);
      });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [key, meta, map]);
  return map;
}

/** Un juego en la repisa: su lomo de frente y, al sacarlo, la portada. */
const Spine = memo(function Spine({ it, gap, spine, active, first, onOpen, onActive }: {
  it: Item; gap: number; spine: string | undefined; active: boolean; first: boolean; onOpen: (id: string) => void; onActive: (id: string) => void;
}) {
  const { g } = it;
  const fmt = it.sys.fmt;
  const b = brandOf(fmt);
  const c = gameColors(g.id);
  // La portada a 16 px de ancho, estirada, da un fondo con los colores del juego sin cargar nada pesado.
  const wash = !spine && g.cover ? thumbUrl(g.cover, 16) : null;
  const plain = fmt === "ps1" || fmt === "dc";
  // El nombre se ajusta al largo del lomo; los muy largos usan dos renglones si el lomo es ancho.
  const room = it.h - b.label.length * 6.4 - 34, full = Math.min(16, it.w * 0.46), fit = Math.min(full, room / (g.title.length * 0.6));
  const two = fit < full * 0.72 && it.w >= 28, size = Math.min(full * 0.82, (room * 2) / (g.title.length * 0.68));
  // Algunos lomos vienen escaneados acostados.
  const [turned, setTurned] = useState(0);
  return (
    <button
      className={`bare spine${active ? " out" : ""}`} data-game-id={g.id} data-autofocus={first || undefined} aria-label={g.title}
      style={{ "--w": `${it.w}px`, "--h": `${it.h}px`, "--cw": `${it.cw}px`, "--gap": `${gap}px`, "--band": b.band, "--ink": b.ink, "--bg": plain ? "#0b0b0d" : c.bg } as CSSProperties}
      onClick={() => onOpen(g.id)} onPointerEnter={() => onActive(g.id)} onFocus={() => onActive(g.id)}
    >
      <span className="spine-3d">
        <span className={`spine-face${spine ? " real" : ""}`}>
          {spine ? (
            <img
              className={turned ? "turned" : undefined} src={thumbUrl(spine, turned ? Math.max(it.h, it.w * turned) : it.w * 1.5) ?? undefined} alt="" draggable={false} decoding="async"
              onLoad={(e) => { const r = e.currentTarget.naturalWidth / e.currentTarget.naturalHeight; if (r > 1 && !turned) setTurned(r); }}
            />
          ) : (
            <>
              {wash && !plain && <img className="wash" src={wash} alt="" draggable={false} decoding="async" />}
              <span className="spine-band"><span>{b.label}</span></span>
              <span className={`spine-title${two ? " two" : ""}`} style={{ fontSize: Math.max(9, two ? size : fit) }}>{g.title}</span>
            </>
          )}
        </span>
        {active && (
          <span className="spine-cover">
            {g.cover ? <img src={thumbUrl(g.cover, it.cw) ?? undefined} alt="" draggable={false} /> : <Cover id={g.id} title={g.title} fmt={fmt} h={Math.round(it.cw / coverRatio(fmt))} />}
          </span>
        )}
      </span>
    </button>
  );
});

/** Estante: tus juegos parados uno junto a otro por consola, con su lomo real y a escala entre sí. */
export function Shelf({ list, scroller, onOpen, back, handle }: {
  list: Game[]; scroller: RefObject<HTMLElement | null>; onOpen: (id: string) => void; handle?: Ref<JumpHandle>;
  /** Último juego enfocado, altura a la que se quedó y si se está volviendo de su ficha. */
  back: { id: string | null; top: number; now: boolean };
}) {
  const app = useApp();
  const [ref, { w: width }] = useElementSize<HTMLDivElement>();
  const rowsRef = useRef<RowsHandle>(null);
  const [active, setActive] = useState<string | null>(null);

  // Las consolas van una tras otra, como en un mueble de verdad: si caben, comparten repisa.
  const rows = useMemo(() => {
    const out: Row[] = [];
    if (!width) return out;
    const bySys = new Map<string, { g: Game; index: number }[]>();
    list.forEach((g, index) => { const l = bySys.get(g.system); if (l) l.push({ g, index }); else bySys.set(g.system, [{ g, index }]); });
    const inner = width - PAD * 2;
    let row: Row | null = null, x = 0;
    const next = () => { row = { items: [], groups: [], h: 0, cw: 0 }; out.push(row); x = 0; return row; };
    for (const sys of app.snap.systems) {
      const games = bySys.get(sys.id);
      if (!games) continue;
      const sizes = games.map(({ g }) => sizeOf(g, sys.fmt));
      // Al final de cada repisa queda lugar para la portada del juego que se saque.
      const fits = (r: Row, from: number, w: number, cw: number) => from + w <= inner - Math.max(r.cw, cw) * 0.86 - 34;
      // Una consola solo empieza a media repisa si caben ahí varios de sus juegos.
      const some = sizes.slice(0, 4).reduce((a, s) => a + s.w + 1, 0);
      const plate = sys.label.length * 9.4 + String(games.length).length * 8 + 74;
      let start = 0;
      games.forEach(({ g, index }, i) => {
        const s = sizes[i];
        if (!row) row = next();
        if (i === 0 && row.items.length) { if (fits(row, x + GROUP, Math.max(some, plate), s.cw)) x += GROUP; else row = next(); }
        else if (row.items.length && !fits(row, x, s.w, s.cw)) row = next();
        if (i === 0 || !row.items.length) { start = x; row.groups.push({ sys, x, count: i === 0 ? games.length : null }); }
        row.items.push({ g, sys, index, ...s, x });
        row.h = Math.max(row.h, s.h);
        row.cw = Math.max(row.cw, s.cw);
        x += s.w + 1;
      });
      // La placa con el nombre de la consola también ocupa lugar.
      x = Math.max(x, start + plate);
    }
    return out;
  }, [list, width, app.snap.systems]);
  const heights = useMemo(() => rows.map((r) => HEAD + r.h + BOARD), [rows]);

  useImperativeHandle(handle, () => ({
    jump: (index, smooth) => { const i = rows.findIndex((r) => r.items.some((x) => x.index === index)); if (i >= 0) rowsRef.current?.scrollToRow(i, smooth); },
  }), [rows]);
  // Se regresa a la misma altura; al volver de una ficha, su juego sigue afuera (y si no se ve, se va a su repisa).
  const placed = useRef(false);
  useEffect(() => {
    if (placed.current || !rows.length) return;
    placed.current = true;
    if (back.top && scroller.current) scroller.current.scrollTop = back.top;
    const i = back.now ? rows.findIndex((r) => r.items.some((x) => x.g.id === back.id)) : -1;
    if (i < 0) return;
    rowsRef.current?.reveal(i);
    setActive(back.id);
  }, [rows]);

  const [shown, setShown] = useState<string[]>([]);
  const onRows = useCallback((list: number[]) => setShown(list.flatMap((i) => rows[i]?.items.map((x) => x.g.id) ?? [])), [rows]);
  const spines = useSpines(shown);
  const stats = app.snap.data.stats;

  return (
    <div className="shelf" ref={ref} onPointerLeave={() => setActive(null)}>
      <VirtualRows heights={heights} gap={10} scroller={scroller} handle={rowsRef} onRows={onRows} render={(i) => {
        const r = rows[i];
        if (!r) return null;
        const cur = r.items.find((x) => x.g.id === active);
        const secs = cur ? stats[cur.g.id]?.play_secs ?? 0 : 0;
        return (
          <div className={`shelf-row${cur ? " picked" : ""}`}>
            <div className="shelf-games" style={{ paddingTop: HEAD }}>
              {r.items.map((it, k) => (
                <Spine key={it.g.id} it={it} gap={k ? it.x - r.items[k - 1].x - r.items[k - 1].w : 0} spine={spines[it.g.id]} active={active === it.g.id} first={it.g.id === back.id} onOpen={onOpen} onActive={setActive} />
              ))}
            </div>
            <div className="shelf-board">
              {r.groups.map((x) => (
                <span key={x.sys.id} className="shelf-plate" style={{ left: PAD + x.x }}>
                  <b>{x.sys.label}</b>{x.count !== null && <span>{x.count === 1 ? t("1 juego") : t("{n} juegos", { n: x.count })}</span>}
                </span>
              ))}
              {/* El nombre va debajo de su caja; si no cabe hasta la orilla, el espacio de la izquierda cede. */}
              {cur && <><i style={{ flex: `0 1 ${cur.x}px` }} /><span className="shelf-tag" key={cur.g.id}><b>{cur.g.title}</b><span>{secs ? `${fmtTime(secs)} · ${fmtAgo(stats[cur.g.id].last_played)}` : t("Sin jugar")}</span></span></>}
            </div>
          </div>
        );
      }} />
    </div>
  );
}
