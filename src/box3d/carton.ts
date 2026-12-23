// Cajas de cartón (NES, SNES, N64, Game Boy, GBA…): paredes impresas, orillas de cartón y solapas que
// se abren de verdad para sacar el cartucho.
import { Color, DoubleSide, Group, Object3D, type Texture } from "three";
import { corners, sheet, slab } from "./geometry";
import { print, solid } from "./materials";
import { mesh, type Media } from "./media";
import { point, type CaseModel } from "./cases";
import type { CaseSpec } from "./specs";

export interface CartonArt {
  front: Texture;
  back: Texture;
  /** Caras angostas: verticales (izquierda y derecha) y horizontales (arriba y abajo). */
  left: Texture;
  right: Texture;
  top: Texture;
  bottom: Texture;
  /** Cara de la solapa que se abre, en horizontal a lo largo de la boca. */
  flap: Texture;
  /** Color promedio de la orilla: pinta los dobleces. */
  edge: string;
}

const T = 0.7; // grosor del cartón

export function buildCarton(spec: CaseSpec, art: CartonArt, media: Media | null): CaseModel {
  const { w: W, h: H, d: D } = spec;
  const root = new Group();
  const board = solid(0xb9b2a6, 0.85, 0);         // interior de cartón gris
  board.side = DoubleSide;
  const fold = solid(new Color(art.edge).lerp(new Color(0xffffff), 0.16), 0.5, 0.3); // doblez impreso

  /** Pared: cartón por dentro, impresión por fuera. El grupo mira hacia +z local. */
  const wall = (w: number, h: number, tex: Texture, x: number, y: number, z: number, rx: number, ry: number) => {
    const g = new Group();
    g.position.set(x, y, z);
    g.rotation.set(rx, ry, 0);
    g.add(mesh(slab(w - 0.1, h - 0.1, T, corners(0.4), 0.3, 3), [fold], 0, 0, -T));
    g.add(mesh(sheet(w - 0.75, h - 0.75, 0.3), print(tex, "print"), 0, 0, 0.03, false));
    const inner = mesh(sheet(w - 1.6, h - 1.6), board, 0, 0, -T - 0.04, false);
    g.add(inner);
    root.add(g);
    return g;
  };
  wall(W, H, art.front, 0, 0, D / 2, 0, 0);
  wall(W, H, art.back, 0, 0, -D / 2, 0, Math.PI);
  wall(D, H, art.left, -W / 2, 0, 0, 0, -Math.PI / 2);
  wall(W, D, art.bottom, 0, -H / 2, 0, Math.PI / 2, 0);
  const right = spec.open === "right";
  if (right) wall(W, D, art.top, 0, H / 2, 0, -Math.PI / 2, 0);
  else wall(D, H, art.right, W / 2, 0, 0, 0, Math.PI / 2);

  // ---- Boca con solapas. En su marco local, +y es hacia afuera y x va a lo largo de la boca. ----
  const mouth = new Group();
  const L = right ? H : W;
  if (right) { mouth.position.set(W / 2, 0, 0); mouth.rotation.z = -Math.PI / 2; } else mouth.position.set(0, H / 2, 0);
  root.add(mouth);
  const flapPiece = (w: number, h: number, tex: Texture | null) => {
    // Lámina acostada: sale de su bisagra hacia +z local, con la impresión hacia +y.
    const g = new Group();
    const s = mesh(slab(w, h, T, [2, 2, 0.3, 0.3], 0.25, 4), tex ? fold : board, 0, 0, h / 2);
    s.rotation.x = -Math.PI / 2;
    s.position.y = -T;
    g.add(s);
    if (tex) {
      const p = mesh(sheet(w - 0.75, h - 0.75, 0.3), print(tex, "print"), 0, 0.03, h / 2, false);
      p.rotation.x = -Math.PI / 2;
      g.add(p);
      // Por dentro se ve el cartón.
      const u = mesh(sheet(w - 1.2, h - 1.2), board, 0, -T - 0.05, h / 2, false);
      u.rotation.x = -Math.PI / 2;
      g.add(u);
    }
    return g;
  };
  const lid = new Group();
  lid.position.set(0, 0, -D / 2);
  lid.add(flapPiece(L - 0.3, D - 0.2, art.flap));
  const tuck = new Group();
  tuck.position.set(0, -0.2, D - 0.6);
  tuck.add(flapPiece(L - 5, Math.min(15, D * 0.6), null));
  lid.add(tuck);
  mouth.add(lid);
  const dusts: Group[] = [];
  const dl = Math.min(L * 0.34, D * 1.15);
  for (const s of [-1, 1]) {
    const g = new Group();
    g.position.set((s * L) / 2, -1.1, 0);
    const f = flapPiece(D - 2.4, dl, null);
    f.rotation.y = -s * Math.PI * 0.5;   // apunta hacia el centro de la boca
    g.add(f);
    mouth.add(g);
    dusts.push(g);
  }

  let rest: Object3D | null = null, show: Object3D | null = null;
  let openW = W, cx = 0;
  if (media) {
    // Va acostado a lo largo de la caja: por el lado sale de costado y por arriba sale de pie.
    rest = right ? point(root, W / 2 - media.w / 2 - 6, 0, 0) : point(root, 0, H / 2 - media.h / 2 - 5, 0);
    const k = media.w < 70 ? 1.35 : 1;
    const gap = media.w * k * 0.5 + 10;
    show = point(root, W / 2 + gap, right ? 0 : -H * 0.04, D / 2 + 26, -0.1, -0.35, 0);
    show.scale.setScalar(k);
    openW = W + gap + media.w * k * 0.5;
    cx = (openW - W) / 2;
  }
  const D2R = Math.PI / 180;
  const setOpen = (t: number) => {
    // Primero la tapa, después las solapas de los lados.
    const a = Math.min(1, t * 1.7), b = Math.max(0, Math.min(1, t * 1.9 - 0.7));
    lid.rotation.x = -128 * D2R * a;
    tuck.rotation.x = (90 - 74 * a) * D2R;
    dusts.forEach((g, i) => { g.rotation.z = (i ? -1 : 1) * 122 * D2R * b; });
  };
  setOpen(0);
  return {
    root, closed: { w: W, h: H, d: D }, opened: { w: openW, h: H + (right ? 0 : D * 0.9), cx, cy: right ? 0 : D * 0.4 },
    setOpen, rest, show, media,
  };
}
