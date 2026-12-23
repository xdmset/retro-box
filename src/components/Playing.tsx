import { useEffect, useState } from "react";
import { fileUrl, thumbUrl } from "../api";
import { useArt } from "../art";
import { t } from "../i18n";
import { useApp } from "../state";
import type { ArtKind } from "../types";
import { Cover, fitHeight } from "./Cover";

const KINDS: readonly ArtKind[] = ["disc", "cart", "logo", "fanart"];

/** Pantalla "En juego": el disco gira (o el cartucho entra) mientras abre el emulador; luego queda quieta. */
export function PlayingOverlay() {
  const app = useApp();
  const p = app.playing;
  const game = p ? app.games.find((g) => g.id === p.id) : undefined;
  const art = useArt(game?.id, game && app.snap.data.meta?.[game.id], KINDS);
  const [mins, setMins] = useState(0);
  useEffect(() => {
    if (!p) return;
    setMins(0);
    const timer = window.setInterval(() => setMins(Math.floor((Date.now() - p.since) / 60000)), 15000);
    return () => window.clearInterval(timer);
  }, [p?.id, p?.since]);
  if (!p) return null;
  const fmt = game ? app.sys(game.system)?.fmt ?? "ps2" : "ps2";
  const [media, kind] = art.disc ? [art.disc, "disc"] : art.cart ? [art.cart, "cart"] : [null, "box"];
  return (
    <div className="overlay playing theme-dark" data-modal>
      {(art.fanart || game?.cover) && <img className="play-bg" key={art.fanart ?? "portada"} src={(art.fanart ? fileUrl(art.fanart) : thumbUrl(game?.cover, 32)) ?? undefined} alt="" />}
      <div className={`play-media ${kind}`}>
        {media ? <img src={thumbUrl(media, 340) ?? undefined} alt="" /> : game && <Cover id={game.id} title={game.title} fmt={fmt} h={fitHeight(fmt, 300, 280)} image={game.cover} />}
        {kind !== "box" && <span className="play-slot" aria-hidden="true" />}
      </div>
      <span className="eyebrow">{t("EN JUEGO")}</span>
      {art.logo && <img className="play-logo" src={thumbUrl(art.logo, 460) ?? undefined} alt="" />}
      <h1 className={art.logo ? "small-title" : ""}>{game?.title ?? t("Juego")}</h1>
      <p>{t("{emu} está abierto. Cierra el emulador para volver a Retro Box; el tiempo jugado se guarda solo.", { emu: p.emu })}</p>
      {mins > 0 && <span className="play-time">{mins === 1 ? t("Llevas 1 minuto") : t("Llevas {n} minutos", { n: mins })}</span>}
    </div>
  );
}
