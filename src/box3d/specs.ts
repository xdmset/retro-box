// Medidas y materiales reales (en milímetros) de la caja de cada consola.
// Fuentes: medidas estándar de estuches (DVD 135×190×14, CD 142×125×10.4, Blu-ray 135×171.5×13,
// DS 137×125×15, 3DS 137×125×12…) y la proporción real de las portadas escaneadas de cada consola.

/** jewel = estuche de CD · keep = estuche de plástico con funda · carton = caja de cartón · cabinet = mueble de arcade */
export type CaseKind = "jewel" | "keep" | "carton" | "cabinet";
export type PlasticId = "black" | "navy" | "white" | "green" | "lime" | "cerulean" | "clear" | "smoke" | "blue";
export type CartId = "nes" | "snes" | "n64" | "gb" | "gbc" | "gba" | "md" | "nds" | "n3ds" | "aes";

export type MediaSpec =
  /** Disco: diámetro y color de la cara grabada (negro en PS1, azul/plata en CD/DVD…). */
  | { kind: "disc"; d: number; under: "silver" | "black" | "violet" | "gold" | "blue"; count: number }
  | { kind: "umd" }
  | { kind: "cart"; id: CartId }
  | { kind: "none" };

export interface CaseSpec {
  kind: CaseKind;
  /** Medidas por fuera, cerrada. */
  w: number;
  h: number;
  d: number;
  /** Papel de la portada: medidas y centro respecto al centro de la cara. */
  art: { w: number; h: number; x: number; y: number };
  plastic: PlasticId;
  /** Radio de las esquinas de fuera (el lomo casi no las redondea). */
  corner: number;
  /** Franja de plástico sin papel arriba (estuches de PS3). */
  header?: boolean;
  /** Pestaña para colgar (Mega Drive) o seguros en la orilla (Neo Geo). */
  extra?: "hang" | "latch";
  /** Estuche de CD: ancho de la bisagra con costillas (0 = lisa y angosta, el estuche largo). */
  hinge?: number;
  /** Por dónde se abre: como libro, por arriba o por el lado derecho. */
  open: "book" | "top" | "right";
  media: MediaSpec;
}

const DVD = { w: 135, h: 190, d: 14.5, art: { w: 129.5, h: 183.5, x: 0.6, y: 0 }, corner: 4.5, open: "book" as const };

/** Ajusta una caja de cartón a la proporción de su portada (las japonesas suelen ser verticales). */
function fitCarton(spec: CaseSpec, ratio: number | null): CaseSpec {
  if (!ratio) return spec;
  const now = spec.w / spec.h;
  if (Math.abs(ratio / now - 1) < 0.05) return spec;
  const long = Math.max(spec.w, spec.h);
  const [w, h] = ratio >= 1 ? [long, long / ratio] : [long * ratio, long];
  // Si cambió de horizontal a vertical, se abre por arriba.
  const open = ratio >= 1.15 ? spec.open : "top";
  return { ...spec, w, h, art: { w, h, x: 0, y: 0 }, open };
}

const carton = (w: number, h: number, d: number, open: "top" | "right", id: CartId): CaseSpec => ({
  kind: "carton", w, h, d, art: { w, h, x: 0, y: 0 }, plastic: "black", corner: 0.6, open, media: { kind: "cart", id },
});

/** Caja de un juego. `ratio` = ancho/alto de su portada; `discs` = cuántos discos trae; `pal` = edición europea. */
export function specFor(o: { fmt: string; system: string; ratio: number | null; discs: number; pal?: boolean }): CaseSpec {
  const discs = Math.max(1, o.discs);
  const r = o.ratio;
  const disc = (under: "silver" | "black" | "violet" | "gold" | "blue", d = 120): MediaSpec => ({ kind: "disc", d, under, count: Math.min(discs, 4) });
  switch (o.fmt) {
    case "ps1":
    case "dc":
    case "saturn": {
      const under = o.fmt === "ps1" ? "black" : o.fmt === "dc" ? "gold" : "silver";
      // Estuche largo de Estados Unidos (Saturn y los primeros de PlayStation).
      if (r && r < 0.8) {
        const h = Math.min(222, 127 / r + 5);
        return { kind: "jewel", w: 135, h, d: 19, art: { w: 127, h: h - 5, x: 2.4, y: 0 }, plastic: "black", corner: 1.6, open: "book", hinge: 0, media: disc(under) };
      }
      // Los estuches europeos son más gruesos (y los de Dreamcast, azules).
      const thick = discs > 2 ? 22 : o.pal && o.fmt !== "saturn" ? 15 : 10.4;
      const plastic: PlasticId = o.fmt === "dc" ? (o.pal ? "blue" : "smoke") : "black";
      // Escaneo del estuche entero (con la bisagra): la imagen ocupa todo el frente.
      const full = !!r && r > 1.08;
      return {
        kind: "jewel", w: 142, h: 125, d: thick, hinge: 14,
        art: full ? { w: 141, h: 124, x: 0, y: 0 } : { w: 121, h: 120.5, x: 8.6, y: 0 },
        plastic, corner: 1.6, open: "book", media: disc(under),
      };
    }
    case "ps2": return { kind: "keep", ...DVD, plastic: "black", media: disc("violet") };
    case "gc": return { kind: "keep", ...DVD, plastic: "black", media: disc("silver", 80) };
    case "wii": return { kind: "keep", ...DVD, plastic: "white", media: disc("silver") };
    case "wiiu": return { kind: "keep", ...DVD, plastic: "cerulean", media: disc("blue") };
    case "xbox": return { kind: "keep", ...DVD, plastic: "green", media: disc("gold") };
    case "x360": return { kind: "keep", ...DVD, plastic: "lime", media: disc("gold") };
    case "ps3": {
      // El papel de los estuches Blu-ray mide 149 mm de alto y arriba queda una franja de plástico.
      const tall = !!r && r < 0.8;
      return { kind: "keep", w: 135, h: 171.5, d: 14, art: tall ? { w: 129.5, h: 165, x: 0.6, y: 0 } : { w: 129.5, h: 149, x: 0.6, y: -8.6 }, plastic: "clear", corner: 6.5, header: !tall, open: "book", media: disc("blue") };
    }
    case "psp": return { kind: "keep", w: 104, h: 178, d: 14, art: { w: 99.5, h: 171.5, x: 0.5, y: 0 }, plastic: "clear", corner: 6, open: "book", media: { kind: "umd" } };
    case "ds": return { kind: "keep", w: 137, h: 125, d: o.pal ? 18 : 15.5, art: { w: 131, h: 118.5, x: 0.6, y: 0 }, plastic: o.pal ? "clear" : "black", corner: 4.5, open: "book", media: { kind: "cart", id: "nds" } };
    case "n3ds": return { kind: "keep", w: 137, h: 125, d: 12, art: { w: 131, h: 118.5, x: 0.6, y: 0 }, plastic: "white", corner: 4.5, open: "book", media: { kind: "cart", id: "n3ds" } };
    case "md": return { kind: "keep", w: 134, h: 184, d: 30, art: { w: 126, h: 177, x: 0.8, y: 0 }, plastic: "black", corner: 5, open: "book", extra: "hang", media: { kind: "cart", id: "md" } };
    case "snes": return fitCarton(carton(181, 127, 28, "right", "snes"), r);
    case "n64": return fitCarton(carton(184, 128, 30, "right", "n64"), r);
    case "nes": return fitCarton(carton(126, 180, 25, "top", "nes"), r);
    case "gba": return fitCarton(carton(125, 125, 22, "top", o.system === "gb" ? "gb" : o.system === "gbc" ? "gbc" : "gba"), r);
    case "arcade":
      // Neo Geo de casa (AES): estuche grande de plástico. Lo demás es un mueble de arcade.
      if (o.system === "neogeo" && r && r > 0.6 && r < 0.8) {
        return { kind: "keep", w: 184, h: 262, d: 38, art: { w: 173, h: 173 / r > 253 ? 253 : 173 / r, x: 1, y: 0 }, plastic: "black", corner: 6, open: "book", extra: "latch", media: { kind: "cart", id: "aes" } };
      }
      return { kind: "cabinet", w: 660, h: 1750, d: 820, art: { w: 0, h: 0, x: 0, y: 0 }, plastic: "black", corner: 0, open: "book", media: { kind: "none" } };
    default: return { kind: "keep", ...DVD, plastic: "black", media: disc("silver") };
  }
}
