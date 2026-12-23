// Imágenes sueltas de cada juego (lomo, disco, cartucho, logotipo, marquesina, fondo). El backend las
// baja de LaunchBox la primera vez y después salen del disco.
import { useEffect, useState } from "react";
import { api } from "./api";
import type { ArtKind, GameMeta } from "./types";

export type Art = Partial<Record<ArtKind, string>>;

/** Ya resueltas en esta sesión: al volver a un juego aparecen sin esperar. */
const known = new Map<string, Art>();

/** Las que el juego sí tiene en su ficha de metadatos. */
export const artIn = (meta: GameMeta | undefined, kinds: readonly ArtKind[]) => kinds.filter((k) => meta?.[k]);

const keyOf = (id: string, meta: GameMeta | undefined, kinds: readonly ArtKind[]) => `${id}|${kinds.map((k) => meta?.[k] ?? "").join("|")}`;

/** Rutas locales de las imágenes pedidas. Empieza vacío y se completa cuando llegan. */
export function useArt(id: string | null | undefined, meta: GameMeta | undefined, kinds: readonly ArtKind[]): Art {
  const have = artIn(meta, kinds);
  const key = id ? keyOf(id, meta, kinds) : "";
  const [got, setGot] = useState<{ key: string; art: Art }>({ key: "", art: {} });
  useEffect(() => {
    if (!id || !have.length || known.has(key)) return;
    let alive = true;
    api.gameArt(id, have).then((art) => {
      // Si faltó alguna (sin internet), no se da por buena: se vuelve a intentar la próxima vez.
      if (have.every((k) => art[k])) known.set(key, art);
      if (alive) setGot({ key, art });
    }).catch(() => {});
    return () => { alive = false; };
  }, [key]);
  if (!key || !have.length) return NONE;
  return known.get(key) ?? (got.key === key ? got.art : NONE);
}
const NONE: Art = {};
