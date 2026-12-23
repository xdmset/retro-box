// Arma el modelo de la caja de un juego: carga sus imágenes, dibuja las que falten y elige el tipo de caja.
import type { BufferGeometry, Material, Mesh, Object3D, Texture, WebGLRenderer } from "three";
import { buildCabinet, drawAttract, drawMarquee } from "./cabinet";
import { buildCarton } from "./carton";
import { buildJewel, buildKeep, type CaseModel } from "./cases";
import { buildCart, buildCartFromArt, buildDisc, CART_SIZE, LABEL, type Media } from "./media";
import { specFor, type CaseSpec } from "./specs";
import { cartArt, crop, discArt, drawBack, drawDisc, drawLabel, drawSpine, fontsReady, loadImage, palette, sizeOf, texture, type Brand, type Img, type Palette } from "./textures";

export interface BoxInput {
  id: string;
  title: string;
  /** Formato de caja (`fmt` de systems.rs) y consola. */
  fmt: string;
  system: string;
  brand: Brand;
  /** Colores del arte generado, para juegos sin portada. */
  colors: { bg: string; fg: string };
  discs: number;
  /** Edición europea (cambia el estuche de algunas consolas). */
  pal?: boolean;
  text?: string;
  /** Texto de la pantalla de arcade cuando no hay capturas. */
  coin: string;
  front: string | null;
  back: string | null;
  spine: string | null;
  disc: string | null;
  cart: string | null;
  marquee: string | null;
  shots: string[];
}

export interface Built { model: CaseModel; spec: CaseSpec; pal: Palette; dispose(): void }

/** Las imágenes ya decodificadas se guardan un rato: al llegar el lomo o el disco no se vuelve a leer la portada. */
const images = new Map<string, Promise<HTMLImageElement | null>>();
function image(url: string | null): Promise<HTMLImageElement | null> {
  if (!url) return Promise.resolve(null);
  let p = images.get(url);
  if (!p) {
    p = loadImage(url);
    images.set(url, p);
    p.then((i) => { if (!i) images.delete(url); });
    if (images.size > 14) images.delete(images.keys().next().value!);
  }
  return p;
}
export const forgetImages = () => images.clear();

/** Una contraportada escaneada puede traer pegado el lomo (o la portada completa desplegada). */
function splitBack(back: Img, spec: CaseSpec): { back: Img; spine: Img | null; spine2: Img | null } {
  const [w, h] = sizeOf(back);
  const r = w / h;
  if (spec.kind === "keep" && r > 1.3 && spec.w < spec.h) {
    // Contraportada + lomo + frente, tal como viene la portada impresa de un DVD.
    const s = spec.d / (spec.w * 2 + spec.d), p = (1 - s) / 2;
    return { back: crop(back, 0, 0, p, 1), spine: crop(back, p, 0, s, 1), spine2: null };
  }
  if (spec.kind === "jewel" && spec.h < 150 && r > 1.235) {
    // Tarjeta trasera de CD con sus dos lomos (6.5 mm de 151).
    const s = 6.5 / 151;
    return { back: crop(back, s, 0, 1 - s * 2, 1), spine: crop(back, 0, 0, s, 1), spine2: crop(back, 1 - s, 0, s, 1) };
  }
  return { back, spine: null, spine2: null };
}

export async function build(o: BoxInput, renderer: WebGLRenderer, still: boolean): Promise<Built> {
  await fontsReady();
  const [front, back, spine, disc, cart, marquee] = await Promise.all([o.front, o.back, o.spine, o.disc, o.cart, o.marquee].map(image));
  const ratio = front ? sizeOf(front)[0] / sizeOf(front)[1] : null;
  const spec = specFor({ fmt: o.fmt, system: o.system, ratio, discs: o.discs, pal: o.pal });
  const pal = palette(front, o.colors);
  const made: Texture[] = [];
  const tex = (i: Img): Texture => { const t = texture(i, renderer); made.push(t); return t; };

  let model: CaseModel;
  if (spec.kind === "cabinet") {
    const shots = (await Promise.all(o.shots.slice(0, 6).map(image))).filter((i): i is HTMLImageElement => !!i);
    model = buildCabinet({
      pal, front, still,
      marquee: tex(marquee ?? drawMarquee(o.title, pal)),
      shots: shots.length ? shots.map(tex) : [tex(drawAttract(o.title, o.coin, pal))],
    });
  } else {
    const frontImg: Img = front ?? drawBack({ title: o.title, brand: o.brand, pal, front: null, w: spec.art.w, h: spec.art.h });
    const parts = back ? splitBack(back, spec) : null;
    const backImg: Img = parts?.back ?? drawBack({ title: o.title, brand: o.brand, pal, front, w: spec.w, h: spec.h, text: o.text });
    // Lomo real: siempre en vertical (algunos escaneos vienen acostados).
    let spineImg: Img | null = spine ?? parts?.spine ?? null;
    if (spineImg) { const [w, h] = sizeOf(spineImg); if (w > h) spineImg = crop(spineImg, 0, 0, 1, 1, 90); }
    const drawn = () => drawSpine({ title: o.title, brand: o.brand, pal, w: spec.d, h: spec.h });
    const side = spineImg ?? drawn();

    const media = buildMedia();
    if (spec.kind === "carton") {
      // El lomo real puede ser de la cara larga o de la corta: se decide por su proporción.
      const r = spineImg ? sizeOf(spineImg)[0] / sizeOf(spineImg)[1] : 0;
      const tall = !spineImg || Math.abs(r - spec.d / spec.h) <= Math.abs(r - spec.d / spec.w);
      // Caras angostas verticales (alto de la caja) y horizontales (ancho de la caja).
      // Las dos caras de la caja llevan el mismo arte: si la proporción se parece, el escaneo sirve para ambas.
      const near = (a: number) => r > 0 && Math.max(a / r, r / a) < 1.8;
      const vert = spineImg && (tall || near(spec.d / spec.h)) ? spineImg : drawSpine({ title: o.title, brand: o.brand, pal, w: spec.d, h: spec.h });
      const horiz = crop(spineImg && (!tall || near(spec.d / spec.w)) ? spineImg : drawSpine({ title: o.title, brand: o.brand, pal, w: spec.d, h: spec.w }), 0, 0, 1, 1, -90);
      const flap = spec.open === "right" ? crop(vert, 0, 0, 1, 1, -90) : horiz;
      const v = tex(vert), hz = tex(horiz);
      model = buildCarton(spec, { front: tex(frontImg), back: tex(backImg), left: v, right: v, top: hz, bottom: hz, flap: flap === horiz ? hz : tex(flap), edge: pal.edge }, media);
    } else {
      const s = tex(side);
      const art = {
        front: tex(frontImg), back: tex(backImg), spine: s, spine2: parts?.spine2 ? tex(parts.spine2) : s,
        inside: tex(drawBack({ title: o.title, brand: o.brand, pal, front, w: spec.art.w, h: spec.art.h, plain: true })),
        manual: null as unknown as Texture,
      };
      art.manual = art.front;
      model = (spec.kind === "jewel" ? buildJewel : buildKeep)(spec, art, media);
    }
  }

  function buildMedia(): Media | null {
    const m = spec.media;
    if (m.kind === "none") return null;
    if (m.kind === "disc") return buildDisc(tex(disc ? discArt(disc) : drawDisc({ title: o.title, brand: o.brand, pal, front })), m.d, m.under);
    const id = m.kind === "umd" ? "umd" : m.id;
    const photo = cart ?? (id === "umd" ? disc : null);
    const cut = photo ? cartArt(photo) : null;
    if (cut) return buildCartFromArt(tex(cut.image), cut.points, cut.ratio, cut.shell, CART_SIZE[id]);
    const L = LABEL[id];
    return buildCart(id, tex(id === "umd" ? drawDisc({ title: o.title, brand: o.brand, pal, front }) : drawLabel({ title: o.title, brand: o.brand, pal, front, w: L.w, h: L.h })));
  }

  return { model, spec, pal, dispose: () => { free(model.root); if (model.media) free(model.media.object); made.forEach((t) => t.dispose()); } };
}

/** Libera geometrías y materiales (las texturas se liberan aparte). */
function free(root: Object3D) {
  const geos = new Set<BufferGeometry>(), mats = new Set<Material>();
  root.traverse((o) => {
    const m = o as Mesh;
    if (m.geometry) geos.add(m.geometry);
    if (m.material) (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => mats.add(x));
  });
  geos.forEach((g) => g.dispose());
  mats.forEach((m) => {
    for (const v of Object.values(m)) if (v && (v as Texture).isTexture && (v as { userData?: { own?: boolean } }).userData?.own) (v as Texture).dispose();
    m.dispose();
  });
}
