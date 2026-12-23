// Estuches de plástico: el de CD (tapa transparente, bisagra con costillas, bandeja y folleto) y el
// tipo DVD (dos mitades con lomo flexible, papel bajo una funda brillante, disco y manual adentro).
import { BoxGeometry, DoubleSide, Group, InstancedMesh, Object3D, Path, TorusGeometry, type BufferGeometry, type Texture } from "three";
import { arc, corners, cup, extrude, loft, roundedShape, sheet, slab } from "./geometry";
import { clearPlastic, plastic, print, solid } from "./materials";
import { buildHub, mesh, plateWithHole, type Media } from "./media";
import type { CaseSpec } from "./specs";

/** Texturas ya listas (reales o dibujadas). */
export interface CaseArt {
  front: Texture;
  back: Texture;
  spine: Texture;
  /** Lomo derecho (los estuches de CD traen dos). */
  spine2: Texture;
  /** Lo que se ve por dentro: reverso del folleto y portada del manual. */
  inside: Texture;
  manual: Texture;
}

export interface CaseModel {
  root: Group;
  /** Medidas cerrada y abierta (ancho, alto, centro) para encuadrar la cámara. */
  closed: { w: number; h: number; d: number };
  opened: { w: number; h: number; cx: number; cy: number };
  /** Mueve la tapa: 0 cerrada, 1 abierta. */
  setOpen(t: number): void;
  /** Dónde descansa el disco o cartucho, y a dónde sale cuando se muestra. */
  rest: Object3D | null;
  show: Object3D | null;
  media: Media | null;
  /** Animación propia (pantalla del mueble de arcade…). */
  tick?(now: number, dt: number): boolean;
}

const D2R = Math.PI / 180;
export const point = (parent: Object3D, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): Object3D => {
  const o = new Object3D();
  o.position.set(x, y, z);
  o.rotation.set(rx, ry, rz);
  parent.add(o);
  return o;
};

// ---------- Estuche tipo DVD ----------

export function buildKeep(spec: CaseSpec, art: CaseArt, media: Media | null): CaseModel {
  const { w: W, h: H, d: D } = spec;
  const half = D / 2, HINGE = 1.8;
  const root = new Group();
  const body = plastic(spec.plastic);
  const clearCase = spec.plastic === "clear";
  if (clearCase) { body.transparent = true; body.opacity = 0.62; body.side = DoubleSide; }
  const film = clearPlastic({ base: 0.02, rim: 0.12, rough: 0.07, film: true, tint: 0xffffff });
  const cw = W - HINGE, r = spec.corner;

  // Mitad de atrás (fija): lleva el disco.
  const backGeo = cup(cw, H, half, [r, 1.2, 1.2, r], 1.6, 1.8, 1.5);
  const back = mesh(backGeo, body, HINGE / 2, 0, 0);
  back.rotation.y = Math.PI;
  root.add(back);

  // Lomo: gira sobre la orilla de atrás y la tapa gira sobre la orilla del lomo.
  const pivot = new Group();
  pivot.position.set(-W / 2 + HINGE / 2, 0, -(half - HINGE / 2));
  root.add(pivot);
  const span = D - HINGE;
  const plate = mesh(slab(D - 1.1, H, 1.5, corners(1), 0.6), body);
  plate.rotation.y = -Math.PI / 2;
  plate.position.set(-HINGE / 2 + 1.5, 0, span / 2);
  pivot.add(plate);
  const lid = new Group();
  lid.position.set(0, 0, span);
  pivot.add(lid);
  // Coordenadas de la tapa: origen en su bisagra.
  const lx = W / 2 - HINGE / 2, lz = -(half - HINGE / 2);
  const frontGeo = cup(cw, H, half, [1.2, r, r, 1.2], 1.6, 1.8, 1.5);
  lid.add(mesh(frontGeo, body, lx + HINGE / 2, 0, lz));

  // Papel de la portada, el lomo y la contraportada, con su funda encima.
  const A = spec.art;
  const paper = (t: Texture) => { const m = print(t, "film"); if (clearCase) m.side = DoubleSide; return m; };
  const over = 0.06;
  lid.add(mesh(sheet(A.w, A.h, 0.7), paper(art.front), lx + A.x, A.y, lz + half + over, false));
  const bArt = mesh(sheet(A.w, A.h, 0.7), paper(art.back), A.x, A.y, -half - over, false);
  bArt.rotation.y = Math.PI;
  root.add(bArt);
  const sArt = mesh(sheet(D - 2.2, A.h, 0.4), paper(art.spine), -HINGE / 2 - over, A.y, span / 2, false);
  sArt.rotation.y = -Math.PI / 2;
  pivot.add(sArt);
  // La funda llega casi a la orilla: se nota como un borde brillante sobre el plástico.
  const fw = W - 5, fh = H - 3.2;
  const f1 = mesh(sheet(fw, fh, 1.2), film, lx - 1.4, 0, lz + half + 0.22, false);
  const f2 = mesh(sheet(fw, fh, 1.2), film, -1.4, 0, -half - 0.22, false);
  f2.rotation.y = Math.PI;
  const f3 = mesh(sheet(D - 1.6, fh, 0.6), film, -HINGE / 2 - 0.22, 0, span / 2, false);
  f3.rotation.y = -Math.PI / 2;
  for (const f of [f1, f2, f3]) f.renderOrder = 4;
  lid.add(f1); root.add(f2); pivot.add(f3);

  // Franja superior de los estuches Blu-ray (plástico con relieve, sin papel).
  if (spec.header) {
    const strip = clearPlastic({ base: 0.2, rim: 0.45, rough: 0.22, tint: 0xe8edf2 });
    const hy = A.y + A.h / 2 + (H / 2 - (A.y + A.h / 2)) / 2;
    const hg = slab(A.w - 6, 10.5, 0.9, corners(2.4), 0.4);
    const s1 = mesh(hg, strip, lx + A.x, hy, lz + half - 0.2, false);
    const s2 = mesh(hg, strip, A.x, hy, -half + 0.2, false);
    s2.rotation.y = Math.PI;
    s1.renderOrder = s2.renderOrder = 3;
    lid.add(s1); root.add(s2);
  }

  // Muesca para abrir con el dedo, a la mitad de la orilla derecha.
  const notch = slab(36, half * 0.95, 0.5, corners(half * 0.45), 0.2);
  const inner = plastic(spec.plastic);
  inner.color.multiplyScalar(clearCase ? 0.9 : 0.55);
  const n1 = mesh(notch, inner, lx + W / 2 - 0.42, 0, lz + half * 0.5, false);
  n1.rotation.set(0, Math.PI / 2, Math.PI / 2);
  lid.add(n1);

  if (spec.extra === "hang") {
    // Pestaña para colgar en la tienda, con su ranura (estuches de Mega Drive).
    const s = roundedShape(46, 17, [5, 5, 1, 1], 5);
    const slot = new Path();
    slot.moveTo(-11, 1); slot.lineTo(-3, 1); slot.absarc(0, 2.6, 3.4, Math.PI * 0.9, Math.PI * 0.1, true); slot.lineTo(11, 1); slot.lineTo(11, -1.8); slot.lineTo(-11, -1.8); slot.closePath();
    s.holes.push(slot);
    root.add(mesh(extrude(s, 2.6, 0.6, [-23, -8.5, 46, 17]), body, 0, H / 2 + 6.5, -2.4));
  } else if (spec.extra === "latch") {
    // Seguros de presión en la orilla (estuches de Neo Geo).
    for (const y of [-H * 0.2, H * 0.2]) lid.add(mesh(slab(5, 26, 3, corners(1.5), 0.8), inner, lx + W / 2 - 2.2, y, lz + half - 1.4));
  }

  // ---- Interior ----
  const floor = -half + 1.6;
  const manualW = Math.min(A.w * 0.92, W - 14), manualH = Math.min(A.h * 0.96, H - 9);
  const booklet = mesh(slab(manualW, manualH, 1.6, corners(0.6), 0.25), print(null, "matte"), lx - 0.5, 0, lz + half - 1.7);
  booklet.rotation.y = Math.PI;
  lid.add(booklet);
  const cover = mesh(sheet(manualW, manualH, 0.6), print(art.manual, "print"), lx - 0.5, 0, lz + half - 1.7 - 1.66, false);
  cover.rotation.y = Math.PI;
  lid.add(cover);
  for (const s of [-1, 1]) {
    // Pestañas que sujetan el manual.
    lid.add(mesh(slab(10, 26, 1.1, corners(3), 0.4), body, lx + (manualW / 2 - 1) * s, 0, lz + half - 5.2));
  }
  let rest: Object3D | null = null, show: Object3D | null = null;
  if (media) {
    if (media.kind === "disc") {
      const R = media.w / 2;
      const cy = media.w < 100 ? -H * 0.16 : 0;
      const cx = 1;
      const lip = mesh(new TorusGeometry(R + 2.2, 0.9, 8, 96), body, cx, cy, floor);
      root.add(lip);
      const hub = buildHub(body, 7.1, 4.2);
      hub.position.set(cx, cy, floor);
      root.add(hub);
      if (media.w < 100) {
        // Los estuches de GameCube traen un hueco para la tarjeta de memoria.
        root.add(mesh(slab(48, 34, 1.4, corners(3), 0.5), body, cx, H * 0.31, floor - 0.2));
        root.add(mesh(slab(40, 26, 0.4, corners(2), 0.15), inner, cx, H * 0.31, floor + 1.1));
      }
      rest = point(root, cx, cy, floor + 2.6);
    } else {
      const cx = 0, cy = media.h < 60 ? H * 0.16 : 0;
      // Si no cabe de frente (Neo Geo), va acostado.
      const turn = media.w > W - 16;
      const [mw, mh] = turn ? [media.h, media.w] : [media.w, media.h];
      root.add(mesh(slab(mw + 9, mh + 9, 1.8, corners(3), 0.6), body, cx, cy, floor - 0.1));
      rest = point(root, cx, cy, floor + 1.8 + media.t / 2, 0, 0, turn ? Math.PI / 2 : 0);
    }
    const zoom = media.w < 70 ? 2.1 : media.w > 150 ? 0.8 : 1;
    show = point(root, W * 0.02, 0, 62 + media.t, -0.18, -0.3, 0);
    show.scale.setScalar(zoom);
  }
  const total = 174 * D2R;
  return {
    root, closed: { w: W, h: H, d: D }, opened: { w: W * 2 + D, h: H + (spec.extra === "hang" ? 14 : 0), cx: -(W + D) / 2, cy: 0 },
    setOpen(t) { pivot.rotation.y = (-total * t) / 2; lid.rotation.y = (-total * t) / 2; },
    rest, show, media,
  };
}

// ---------- Estuche de CD ----------

export function buildJewel(spec: CaseSpec, art: CaseArt, media: Media | null): CaseModel {
  const { w: W, h: H, d: D } = spec;
  const half = D / 2;
  const root = new Group();
  const tray = plastic(spec.plastic);
  // Dos pasadas (caras de atrás y de enfrente) para que el plástico transparente tenga grosor.
  const glass = clearPlastic({ base: 0.045, rim: 0.42, rough: 0.035, tint: 0xd5dee6 });
  const add = (parent: Object3D, g: BufferGeometry, x: number, y: number, z: number, ry = 0) => {
    const m = mesh(g, glass, x, y, z, false);
    m.rotation.y = ry;
    m.renderOrder = 5;
    parent.add(m);
    return m;
  };
  const full = Math.abs(spec.art.w - (W - 1)) < 0.5;

  // ---- Base: fondo transparente, tarjeta trasera con sus dos lomos y bandeja ----
  const ih = H - 3;
  add(root, slab(W, ih, 1.2, corners(1.2), 0.4), 0, 0, -half + 1.2, Math.PI);
  const wall = loft(D - 2.6, ih, corners(0.5), [...arc(0.35, 0, 0.35, -90, 0, 2), ...arc(0.35, 0, 0.85, 0, 90, 2)], true, true, 2);
  add(root, wall, -W / 2 + 1.2, 0, -0.2, -Math.PI / 2);
  add(root, wall, W / 2 - 1.2, 0, -0.2, Math.PI / 2);
  const cardH = H - 6.5;
  const bk = mesh(sheet(W - 5, cardH), print(art.back, "matte"), 0, 0, -half + 1.3, false);
  bk.rotation.y = Math.PI;
  root.add(bk);
  const sw = D - 3.4;
  const s1 = mesh(sheet(sw, cardH), print(art.spine, "matte"), -W / 2 + 1.3, 0, -0.2, false);
  s1.rotation.y = -Math.PI / 2;
  const s2 = mesh(sheet(sw, cardH), print(art.spine2, "matte"), W / 2 - 1.3, 0, -0.2, false);
  s2.rotation.y = Math.PI / 2;
  root.add(s1, s2);

  const HG = spec.hinge || 4;           // ancho de la bisagra
  const bed = W - 4.4;                 // ancho de la bandeja
  const z0 = -half + 1.55;
  const cy = H > 150 ? -H * 0.1 : 0;   // en el estuche largo el disco va abajo
  const cx = HG / 2 - 0.6;
  const R = (media?.kind === "disc" ? media.w : 120) / 2;
  // La bandeja llega casi a los rieles: el hueco del disco (120 mm) tiene que caber entero.
  const bedH = H - 2.7;
  const bedT = Math.max(1.6, Math.min(3.2, D - 7.2));
  const well = Math.min(R + 1.2, (bed - HG) / 2 - 0.4);
  root.add(mesh(slab(bed, bedH, 1.3, corners(1), 0.3), tray, 0, 0, z0));
  root.add(mesh(plateWithHole(bed - HG, bedH, bedT, well, cx - HG / 2, cy), tray, HG / 2, 0, z0 + 1.2));
  const hub = buildHub(tray, 7.1, Math.max(3, D - 6.2));
  hub.position.set(cx, cy, z0 + 1.2);
  root.add(hub);
  if (H > 150) {
    // Bloque de espuma que rellena la parte de arriba del estuche largo.
    root.add(mesh(slab(R * 1.7, H / 2 - cy - R - 14, Math.max(3, D - 9), corners(2), 0.8), solid(0x8d8f94, 0.95, 0), cx, (H / 2 + cy + R) / 2, z0 + 1.2));
  }
  if (!full && spec.hinge) {
    // Bisagra: franja con costillas horizontales, lo más reconocible de un estuche de CD.
    const hz = D - 3.6;
    root.add(mesh(slab(HG - 1.6, cardH, hz - 0.8, corners(0.8), 0.4), tray, -W / 2 + 2 + (HG - 1.6) / 2, 0, z0));
    const n = Math.floor((cardH - 8) / 2.5);
    const ribs = new InstancedMesh(new BoxGeometry(HG - 5, 1.15, 0.9), tray, n);
    const o = new Object3D();
    for (let i = 0; i < n; i++) {
      o.position.set(-W / 2 + 2 + (HG - 1.6) / 2, -((n - 1) * 2.5) / 2 + i * 2.5, z0 + hz - 0.7);
      o.updateMatrix();
      ribs.setMatrixAt(i, o.matrix);
    }
    ribs.receiveShadow = true;
    root.add(ribs);
  }

  // ---- Tapa ----
  const lid = new Group();
  const px = -W / 2 + 3.4, pz = -half + 3.4;
  lid.position.set(px, 0, pz);
  root.add(lid);
  add(lid, slab(W, H, 1.2, corners(1.4), 0.42), -px, 0, half - 1.2 - pz);
  const rail = slab(W - 1.6, D - 2.2, 1.2, corners(0.5), 0.3, 2);
  for (const s of [-1, 1]) {
    const m = add(lid, rail, -px, s * (H / 2 - (s > 0 ? 1.2 : 0)), -0.5 - pz);
    m.rotation.set(-Math.PI / 2, 0, 0);
  }
  const A = spec.art;
  const bt = 1.1, bz = half - 1.32 - pz;
  // Hojas del folleto: un poco más chicas que la portada, para que de frente no asome su canto blanco.
  if (!full) lid.add(mesh(slab(A.w - 0.7, A.h - 0.7, bt, corners(0.5), 0.2), print(null, "matte"), A.x - px, A.y, bz - bt - 0.02));
  lid.add(mesh(sheet(A.w, A.h, 0.5), print(art.front, "print"), A.x - px, A.y, bz, false));
  const inside = mesh(sheet(A.w, A.h, 0.5), print(art.inside, "matte"), A.x - px, A.y, bz - bt - 0.08, false);
  inside.rotation.y = Math.PI;
  lid.add(inside);
  // Pestañas que detienen el folleto.
  const tab = slab(9, 5, 0.9, corners(2.2), 0.3);
  for (const sy of [-1, 1]) for (const sx of [-0.28, 0.28]) add(lid, tab, A.x - px + A.w * sx, sy * (A.h / 2 - 2.2), bz - bt - 1.1);

  let rest: Object3D | null = null, show: Object3D | null = null;
  if (media) {
    rest = point(root, cx, cy, z0 + 1.2 + Math.max(1.4, bedT - 0.6));
    show = point(root, 4, cy * 0.4, 60, -0.18, -0.3, 0);
  }
  const total = 172 * D2R;
  return {
    root, closed: { w: W, h: H, d: D }, opened: { w: W * 2, h: H, cx: -W / 2 + 2, cy: 0 },
    setOpen(t) { lid.rotation.y = -total * t; },
    rest, show, media,
  };
}
