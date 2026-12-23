import { useCallback, useEffect, useRef, useState } from "react";
import { useWindowSize } from "../hooks";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open } from "@tauri-apps/plugin-dialog";
import { api, bustImage, fileUrl, fmtAgo, fmtTime, thumbUrl } from "../api";
import { useArt } from "../art";
import { useApp } from "../state";
import { t } from "../i18n";
import { Cover, coverRatio, fitHeight, gameColors } from "../components/Cover";
import { IconExpand, IconFlip, IconHeart, IconLeft, IconPlay, IconRight, IconX } from "../components/Icons";
import { GameMetaBlock, useMetaDownload } from "../components/Meta";
import { CoverPicker } from "../components/CoverPicker";
import { CoverViewer, type ViewMode } from "../components/CoverViewer";
import { OnlineDialog } from "../components/Online";
import { Box3D } from "../components/Box3D";
import { MetaEditor } from "../components/MetaEditor";
import { Rating, ShotCarousel, StatusPicker } from "../components/GameUser";
import type { ArtKind } from "../types";

const ART: readonly ArtKind[] = ["logo", "fanart"];

function fmtSize(b: number): string {
  if (b > 1024 ** 3) return `${(b / 1024 ** 3).toFixed(1)} GB`;
  if (b > 1024 ** 2) return `${(b / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(b / 1024))} KB`;
}

export function GameScreen() {
  const app = useApp();
  const { w: vw, h: vh } = useWindowSize();
  const metaDl = useMetaDownload();
  const [picker, setPicker] = useState(false);
  const [viewer, setViewer] = useState<ViewMode | null>(null);
  const [shot, setShot] = useState<string | null>(null);
  const [online, setOnline] = useState(false);
  const [editMeta, setEditMeta] = useState(false);
  const viewerRef = useRef(false);
  viewerRef.current = viewer !== null;
  const g = app.current;
  const in3d = app.snap.data.settings.box_view === "3d";
  const in3dRef = useRef(in3d);
  in3dRef.current = in3d;
  /** ¿Se está viendo la contraportada? En 3D lo dice la caja (`onFace`), que es la que gira. */
  const [flipped, setFlipped] = useState(false);
  const turnTo = (face: "front" | "back") => {
    if (in3dRef.current) window.dispatchEvent(new CustomEvent("rb-face", { detail: face })); else setFlipped(face === "back");
  };
  const [showBack, setShowBack] = useState(false);
  const [optsOpen, setOptsOpen] = useState(false);
  /** Se está arrastrando una imagen: para qué cara es (la que se veía al entrar a la ventana). */
  const [dragging, setDragging] = useState<"front" | "back" | null>(null);
  const dragFace = useRef(dragging);
  // Portada completa desplegada (contraportada + lomo + frente): se muestra solo la parte de atrás.
  const [wrapBack, setWrapBack] = useState(false);
  const flippedRef = useRef(flipped);
  flippedRef.current = flipped;
  const gameId = app.current?.id;

  const setImage = async (kind: "front" | "back", src: string | null) => {
    if (!gameId) return;
    try {
      const g = await api.setGameImage(gameId, kind, src);
      // Si ya había una, la nueva se guarda en el mismo archivo.
      bustImage(kind === "back" ? g.back : g.cover);
      app.updateGame(g);
      app.toast(src ? (kind === "back" ? t("Contraportada guardada") : t("Portada guardada")) : (kind === "back" ? t("Contraportada quitada") : t("Portada quitada")));
      if (src) turnTo(kind);
    } catch (e) {
      app.toast(String(e));
    }
  };

  const [backBusy, setBackBusy] = useState(false);
  const fetchBack = async () => {
    if (!gameId) return;
    setBackBusy(true);
    try {
      const g = await api.downloadBack(gameId);
      bustImage(g.back);
      app.updateGame(g);
      turnTo("back");
      app.toast(t("Contraportada guardada"));
    } catch (e) {
      app.toast(String(e));
    } finally {
      setBackBusy(false);
    }
  };

  const pick = async (kind: "front" | "back") => {
    const f = await open({ title: kind === "back" ? t("Elige la contraportada") : t("Elige la portada"), filters: [{ name: t("Imágenes"), extensions: ["png", "jpg", "jpeg", "webp"] }] });
    if (typeof f === "string") setImage(kind, f);
  };

  // Arrastrar una imagen a la ventana: va a la cara que se está viendo.
  useEffect(() => {
    const seen = () => (flippedRef.current ? "back" as const : "front" as const);
    const drag = (f: "front" | "back" | null) => { dragFace.current = f; setDragging(f); };
    const un = getCurrentWebview().onDragDropEvent((e) => {
      const p = e.payload;
      if (p.type === "enter" || p.type === "over") { if (!dragFace.current) drag(seen()); }
      else if (p.type === "leave") drag(null);
      else if (p.type === "drop") {
        const face = dragFace.current ?? seen();
        drag(null);
        const img = p.paths.find((x) => /\.(png|jpe?g|webp)$/i.test(x));
        if (img) setImage(face, img);
        else if (p.paths.length) app.toast(t("Arrastra una imagen PNG, JPG o WEBP"));
      }
    });
    return () => { un.then((f) => f()); };
  }, [gameId]);

  // Al pasar a otro juego (flechas, LB/RB), la caja vuelve a mostrar el frente.
  useEffect(() => { setFlipped(false); setShowBack(false); setViewer(null); setShot(null); }, [gameId]);

  // Se dibuja solo la cara visible y se cambia a media vuelta: así no depende de
  // backface-visibility, que algunos WebKit sin aceleración ignoran.
  useEffect(() => {
    const t = window.setTimeout(() => setShowBack(flipped), 230);
    return () => window.clearTimeout(t);
  }, [flipped]);

  useEffect(() => {
    // Con la carátula en grande abierta, Y cambia de cara ahí (no gira la caja de atrás).
    const flip = () => { if (!viewerRef.current && !in3dRef.current) setFlipped((f) => !f); };
    const close = () => { setOptsOpen(false); setShot(null); };
    window.addEventListener("rb-flip", flip);
    window.addEventListener("rb-close", close);
    return () => { window.removeEventListener("rb-flip", flip); window.removeEventListener("rb-close", close); };
  }, []);

  const art = useArt(g?.id, g ? app.snap.data.meta?.[g.id] : undefined, ART);
  const onFace = useCallback((f: "front" | "back") => setFlipped(f === "back"), []);

  if (!g) return <div className="empty"><h1>{t("Elige un juego en la biblioteca")}</h1></div>;

  const sys = app.sys(g.system);
  const fmt = sys?.fmt ?? "ps2";
  // La caja crece con la ventana (antes medía fijo 330×420 y en pantallas grandes sobraba espacio).
  const h = fitHeight(fmt, Math.min(560, Math.max(300, vw * 0.27)), Math.min(640, Math.max(380, vh * 0.56)));
  const w = Math.round(h * coverRatio(fmt));
  const st = app.snap.data.stats[g.id];
  const emu = app.emulators.find((e) => e.key === sys?.emulator);
  const opts = app.snap.data.game_opts[g.id] ?? { fullscreen: true, extra_args: "" };
  const fav = app.isFav(g.id);
  const c = gameColors(g.id);
  const back = fileUrl(g.back);
  const settings = app.snap.data.settings;
  // Cambiar entre 2D y 3D aquí mismo; se queda guardado (es el mismo ajuste de Apariencia).
  const mode = (
    <div className="pill seg box-mode" role="radiogroup" aria-label={t("Caja del juego")}>
      {(["2d", "3d"] as const).map((m) => (
        <button key={m} role="radio" aria-checked={settings.box_view === m} className={`chip${settings.box_view === m ? " on" : ""}`} onClick={() => { if (settings.box_view !== m) app.saveSettings({ ...settings, box_view: m }); }}>{m.toUpperCase()}</button>
      ))}
    </div>
  );

  return (
    <div className="game">
      {/* Ilustración del juego de fondo; mientras llega (o si no hay), los colores de su portada. */}
      {(art.fanart || g.cover) && (
        <div className={`game-bg${art.fanart ? "" : " soft"}`} key={`bg-${g.id}-${art.fanart ? 1 : 0}`} aria-hidden="true">
          <img src={(art.fanart ? fileUrl(art.fanart) : thumbUrl(g.cover, 32)) ?? undefined} alt="" />
        </div>
      )}
      <div className={`game-left${in3d ? " in3d" : ""}`}>
        {in3d ? (
          <Box3D game={g} height={Math.round(Math.min(720, Math.max(400, vh * 0.62)))} onFace={onFace}>
            <button className="btn icon" aria-label={t("Ver en grande")} title={t("Ver en grande")} onClick={() => setViewer("3d")}><IconExpand size={17} /></button>
            {mode}
          </Box3D>
        ) : (<>
        <div
          className={`flip-stage${(flipped ? g.back : g.cover) ? " zoomable" : ""}`}
          title={(flipped ? g.back : g.cover) ? t("Ver en grande") : undefined}
          onClick={() => { if (flipped ? g.back : g.cover) setViewer(flipped ? "back" : "front"); }}
        >
          <div className="flip" style={{ width: w, height: h, transform: `rotateY(${flipped ? 180 : -10}deg)` }}>
            {!showBack && <div className="face"><Cover id={g.id} title={g.title} fmt={fmt} h={h} image={g.cover} /></div>}
            {showBack && <div className="face backface" style={{ background: c.bg }}>
              {back ? (
                <img src={back} alt={t("Contraportada")} className={wrapBack ? "wrap-back" : ""}
                  onLoad={(e) => { const i = e.currentTarget; setWrapBack(i.naturalWidth / i.naturalHeight > coverRatio(fmt) * 1.6); }} />
              ) : (
                <div className="back-fallback">
                  <span className="eyebrow amber">{t("CONTRAPORTADA")}</span>
                  <p>
                    {t("No encontré la contraportada. Usa")} <b>{t("Elegir contraportada")}</b>{t(", arrastra aquí la imagen, o ponla junto a la ROM terminada en")}{" "}
                    <b>-back</b> {t("o")} <b>-full</b> {t("(también sirve una subcarpeta \"contraportadas\").")}
                  </p>
                  <dl>
                    <dt>{t("Consola")}</dt><dd>{sys?.label}</dd>
                    <dt>{t("Región")}</dt><dd>{g.region ?? "—"}</dd>
                    <dt>{t("Tamaño")}</dt><dd>{fmtSize(g.size)}</dd>
                    {g.discs.length > 1 && <><dt>{t("Discos")}</dt><dd>{g.discs.length}</dd></>}
                  </dl>
                </div>
              )}
            </div>}
          </div>
        </div>
        <div className="row box-actions">
          <button className="btn" onClick={() => setFlipped(!flipped)}><IconFlip size={18} />{flipped ? t("Ver portada") : t("Girar la caja")}</button>
          {mode}
        </div>
        </>)}
        {dragging && <div className="drop-hint">{dragging === "back" ? t("Suelta la imagen para usarla como contraportada") : t("Suelta la imagen para usarla como portada")}</div>}
      </div>

      <div className="game-info">
        <div className="row">
          <span className="badge-sys">{sys?.label}</span>
          {g.region && <span className="muted">{g.region}</span>}
          {g.discs.length > 1 && <span className="disc-chip">{t("{n} discos", { n: g.discs.length })}</span>}
          {emu && !emu.found && <span className="warn-chip">{t("Falta el emulador {emu}", { emu: emu.name })}</span>}
        </div>
        {art.logo && <img className="game-logo" key={g.id} src={thumbUrl(art.logo, 460) ?? undefined} alt="" draggable={false} />}
        <h1 className={`game-title${art.logo ? " with-logo" : ""}`}>{g.title}</h1>
        <div className="row wrap game-actions">
          <button className="btn pri big" data-autofocus onClick={() => app.launch(g.id)}><IconPlay size={16} />{t("Jugar")}</button>
          <button className={`btn big heart${fav ? " on" : ""}`} aria-pressed={fav} aria-label={fav ? t("En favoritos") : t("Favorito")} title={fav ? t("Quitar de favoritos") : t("Agregar a favoritos")} onClick={() => app.toggleFav(g.id)}><IconHeart size={22} filled={fav} /></button>
          {(app.snap.data.meta?.[g.id]?.players ?? 2) > 1 && <button className="btn big" onClick={() => setOnline(true)}>{t("Jugar en línea")}</button>}
          <button className="btn big" onClick={() => setOptsOpen(true)}>{t("Opciones del juego")}</button>
        </div>
        <div className="mine">
          <Rating id={g.id} />
          <StatusPicker id={g.id} />
        </div>
        <GameMetaBlock gameId={g.id} meta={app.snap.data.meta?.[g.id]} onDownload={() => metaDl.run(false)} busy={metaDl.busy} />
        <ShotCarousel id={g.id} onOpen={setShot} />
        <div className="stat-row">
          <div><span className="muted">{t("Tiempo jugado")}</span><b>{fmtTime(st?.play_secs ?? 0)}</b></div>
          <div><span className="muted">{t("Última vez")}</span><b>{fmtAgo(st?.last_played ?? 0)}</b></div>
          <div><span className="muted">{t("Veces abierto")}</span><b>{st?.launches ?? 0}</b></div>
        </div>
      </div>

      {app.neighbors.prev && (
        <button className="game-step left" aria-label={t("Juego anterior: {title}", { title: app.neighbors.prev.title })} title={app.neighbors.prev.title} onClick={() => app.stepGame(-1)}>
          <IconLeft size={22} />
        </button>
      )}
      {app.neighbors.next && (
        <button className="game-step right" aria-label={t("Juego siguiente: {title}", { title: app.neighbors.next.title })} title={app.neighbors.next.title} onClick={() => app.stepGame(1)}>
          <IconRight size={22} />
        </button>
      )}

      {shot && (
        <div className="overlay dark theme-dark viewer" data-modal onClick={() => setShot(null)}>
          <img className="viewer-img" src={fileUrl(shot) ?? undefined} alt="" />
        </div>
      )}
      {viewer && <CoverViewer game={g} start={viewer} onClose={() => setViewer(null)} />}
      {editMeta && <MetaEditor game={g} onClose={() => setEditMeta(false)} />}
      {online && <OnlineDialog game={g} onClose={() => setOnline(false)} />}
      {picker && <CoverPicker game={g} onClose={() => setPicker(false)} />}

      {optsOpen && (
        <aside className="pill side-panel" data-modal>
          <div className="row between opt-head">
            <h2>{t("Opciones del juego")}</h2>
            <button className="rail small" aria-label={t("Cerrar")} onClick={() => setOptsOpen(false)}><IconX size={18} /></button>
          </div>
          <div className="opt-group">
            <h4>{t("Portada")}</h4>
            <div className="row wrap">
              <button className="chip" data-autofocus onClick={() => pick("front")}>{t("Elegir portada")}</button>
              <button className="chip" onClick={() => setPicker(true)}>{t("Buscar en internet")}</button>
              {g.cover && <button className="chip" onClick={() => setImage("front", null)}>{t("Quitar")}</button>}
            </div>
          </div>
          <div className="opt-group">
            <h4>{t("Contraportada")}</h4>
            <div className="row wrap">
              <button className="chip" onClick={() => pick("back")}>{t("Elegir contraportada")}</button>
              {!g.back && <button className="chip" disabled={backBusy} onClick={fetchBack}>{backBusy ? t("Buscando…") : t("Descargar de LaunchBox")}</button>}
              {g.back && <button className="chip" onClick={() => setImage("back", null)}>{t("Quitar")}</button>}
            </div>
          </div>
          <div className="opt-group">
            <h4>{t("Datos del juego")}</h4>
            <div className="row wrap">
              <button className="chip" onClick={() => { setOptsOpen(false); setEditMeta(true); }}>{t("Editar datos del juego")}</button>
            </div>
          </div>
          <div className="opt-group">
            <h4>{t("Emulador")}</h4>
            <p className="small">{emu?.name ?? "—"} {emu && <span className={`found${emu.found ? "" : " missing"}`}>{emu.found ? t("Encontrado") : t("No encontrado")}</span>}</p>
            <label className="row between">
              <span>{t("Abrir en pantalla completa")}</span>
              <button role="switch" aria-checked={opts.fullscreen} className={`sw${opts.fullscreen ? " on" : ""}`} onClick={() => app.setGameOpts(g.id, { ...opts, fullscreen: !opts.fullscreen })} />
            </label>
            <label className="field">
              <span>{emu ? t("Argumentos extra para {emu}", { emu: emu.name }) : t("Argumentos extra para el emulador")}</span>
              <input defaultValue={opts.extra_args} placeholder={t("Ej.: -nogui")} onBlur={(e) => app.setGameOpts(g.id, { ...opts, extra_args: e.target.value })} />
            </label>
            <p className="muted small">{t("Se guardan solo para este juego y se agregan al final del comando del emulador. Para cambiar la configuración gráfica, ábrela desde el propio emulador.")}</p>
          </div>
          <div className="opt-group">
            <h4>{t("Archivo")}</h4>
            <code className="path-full" title={g.path}>{g.path}</code>
            <p className="muted small">{fmtSize(g.size)}{g.region ? ` · ${g.region}` : ""}{g.discs.length > 1 ? ` · ${t("{n} discos", { n: g.discs.length })}` : ""}</p>
          </div>
        </aside>
      )}
    </div>
  );
}
