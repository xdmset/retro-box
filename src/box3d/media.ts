// Lo que va dentro de la caja: discos, UMD y cartuchos. Con la foto real se usa su silueta para darle
// volumen; sin foto, se modela la forma de cada cartucho con una etiqueta hecha con la portada.
import { BoxGeometry, BufferGeometry, Color, CylinderGeometry, Group, InstancedMesh, Mesh, Object3D, Path, RingGeometry, Shape, Vector2, type Material, type Texture } from "three";
import { corners, extrude, roundedShape, sheet, slab } from "./geometry";
import { clearPlastic, discLabel, discUnder, print, solid } from "./materials";
import type { CartId } from "./specs";

export interface Media {
  /** Objeto centrado en el origen, con el frente hacia +z. */
  object: Group;
  w: number;
  h: number;
  t: number;
  kind: "disc" | "cart";
}

const at = <T extends Object3D>(o: T, x: number, y: number, z: number): T => { o.position.set(x, y, z); return o; };
export const mesh = (g: BufferGeometry, m: Material | Material[], x = 0, y = 0, z = 0, shadow = true): Mesh => {
  const o = at(new Mesh(g, m), x, y, z);
  o.castShadow = shadow;
  o.receiveShadow = true;
  return o;
};

/** Disco óptico de `d` mm: arte arriba, difracción abajo, centro transparente y canto brillante. */
export function buildDisc(label: Texture, d: number, under: string): Media {
  const R = d / 2, g = new Group();
  const metal = discUnder(under);
  // Cara grabada por los dos lados (arriba se ve donde el arte es transparente).
  g.add(mesh(new RingGeometry(19, R - 0.6, 128, 1), metal, 0, 0, -0.5));
  g.add(mesh(new RingGeometry(19, R - 0.6, 128, 1), metal, 0, 0, 0.45));
  g.add(mesh(new RingGeometry(0.1, R, 128, 1), discLabel(label), 0, 0, 0.6));
  const clear = clearPlastic({ base: 0.12, rim: 0.5 });
  const hub = mesh(new RingGeometry(7.5, 19.2, 64, 1), clear, 0, 0, 0.5, false);
  hub.renderOrder = 1;
  g.add(hub);
  const back = mesh(new RingGeometry(7.5, 19.2, 64, 1), clear, 0, 0, -0.52, false);
  back.rotation.y = Math.PI;
  g.add(back);
  const rim = mesh(new CylinderGeometry(R, R, 1.15, 128, 1, true), solid(0xc4cad3, 0.12, 1));
  rim.rotation.x = Math.PI / 2;
  g.add(rim);
  return { object: g, w: d, h: d, t: 1.2, kind: "disc" };
}

/** Cartucho a partir de la foto real recortada: la silueta se extruye y la foto queda al frente. */
export function buildCartFromArt(art: Texture, points: Vector2[], ratio: number, shell: string, size: { w: number; h: number; t: number }): Media {
  // Se respeta la proporción de la foto dentro de las medidas reales.
  const h = size.h, w = Math.min(size.w * 1.15, h * ratio);
  const k = w / (h * ratio);
  const H = h * k, W = w;
  const s = new Shape(points.map((p) => new Vector2((p.x - 0.5) * W, (p.y - 0.5) * H)));
  const g = new Group();
  const geo = extrude(s, size.t, Math.min(1.1, size.t * 0.18), [-W / 2, -H / 2, W, H]);
  const front = print(art, "matte");
  front.clearcoat = 0.35;
  front.clearcoatRoughness = 0.25;
  g.add(mesh(geo, [front, solid(new Color(shell), 0.5)], 0, 0, -size.t / 2));
  return { object: g, w: W, h: H, t: size.t, kind: "cart" };
}

export const CART_SIZE: Record<CartId | "umd", { w: number; h: number; t: number }> = {
  nes: { w: 120, h: 134, t: 17 }, snes: { w: 136, h: 88, t: 20 }, n64: { w: 116, h: 76, t: 18.5 }, gb: { w: 57, h: 65, t: 8 }, gbc: { w: 57, h: 65, t: 8 },
  gba: { w: 57, h: 35, t: 8.5 }, md: { w: 110, h: 70, t: 17 }, nds: { w: 33, h: 35, t: 3.8 }, n3ds: { w: 33, h: 35, t: 3.8 }, aes: { w: 186, h: 141, t: 32 }, umd: { w: 65, h: 64, t: 4.2 },
};

type Label = { x: number; y: number; w: number; h: number; r: number };
/** Dónde va la etiqueta de cada cartucho (centro y tamaño, en mm). */
export const LABEL: Record<CartId | "umd", Label> = {
  nes: { x: 20, y: 18, w: 68, h: 88, r: 1.5 }, snes: { x: 0, y: 9, w: 92, h: 52, r: 3 }, n64: { x: 0, y: 5, w: 64, h: 50, r: 6 }, gb: { x: 0, y: -4, w: 43, h: 38, r: 2 }, gbc: { x: 0, y: -4, w: 43, h: 38, r: 2 },
  gba: { x: 0, y: -1, w: 43, h: 23, r: 2 }, md: { x: 0, y: 6, w: 80, h: 48, r: 2.5 }, nds: { x: 0, y: 2.5, w: 28, h: 24, r: 1 }, n3ds: { x: 0, y: 2.5, w: 28, h: 24, r: 1 }, aes: { x: 0, y: 34, w: 84, h: 62, r: 3 }, umd: { x: 0, y: 0, w: 56, h: 56, r: 28 },
};
const SHELL: Record<CartId | "umd", number> = { nes: 0x8b8a90, snes: 0xb4b3bb, n64: 0x7f8187, gb: 0x9a9ba3, gbc: 0x2a2a30, gba: 0x3a3b44, md: 0x131316, nds: 0x2c2d33, n3ds: 0xd9dbe0, aes: 0x17171b, umd: 0xe4e6ea };

function cartShape(id: CartId | "umd"): Shape {
  const { w, h } = CART_SIZE[id];
  const x = w / 2, y = h / 2;
  const s = new Shape();
  switch (id) {
    case "nes": {
      // Hombros abajo: la parte que entra a la consola es un poco más angosta.
      s.moveTo(-x + 5, -y); s.lineTo(x - 5, -y); s.lineTo(x - 5, -y + 9); s.lineTo(x, -y + 9);
      s.lineTo(x, y - 2); s.quadraticCurveTo(x, y, x - 2, y); s.lineTo(-x + 2, y); s.quadraticCurveTo(-x, y, -x, y - 2);
      s.lineTo(-x, -y + 9); s.lineTo(-x + 5, -y + 9); s.closePath();
      return s;
    }
    case "snes": {
      s.moveTo(-x + 9, -y); s.lineTo(x - 9, -y); s.lineTo(x - 9, -y + 7); s.lineTo(x, -y + 7);
      s.lineTo(x, y - 5); s.quadraticCurveTo(x, y, x - 5, y); s.lineTo(-x + 5, y); s.quadraticCurveTo(-x, y, -x, y - 5);
      s.lineTo(-x, -y + 7); s.lineTo(-x + 9, -y + 7); s.closePath();
      return s;
    }
    case "n64": {
      // Techo curvo y esquinas muy redondas.
      s.moveTo(-x, -y); s.lineTo(x, -y); s.lineTo(x, y - 24);
      s.bezierCurveTo(x, y - 9, x - 10, y - 4, x - 24, y - 2.5); s.quadraticCurveTo(0, y + 1, -x + 24, y - 2.5);
      s.bezierCurveTo(-x + 10, y - 4, -x, y - 9, -x, y - 24); s.closePath();
      return s;
    }
    case "md": {
      s.moveTo(-x + 4, -y); s.lineTo(x - 4, -y); s.lineTo(x, -y + 10); s.lineTo(x, y - 16);
      s.quadraticCurveTo(x, y - 3, x - 14, y - 2); s.quadraticCurveTo(0, y + 1.5, -x + 14, y - 2);
      s.quadraticCurveTo(-x, y - 3, -x, y - 16); s.lineTo(-x, -y + 10); s.closePath();
      return s;
    }
    case "gb":
    case "gbc": {
      s.moveTo(-x + 1.5, -y); s.lineTo(x - 1.5, -y); s.quadraticCurveTo(x, -y, x, -y + 1.5); s.lineTo(x, y - 5.5); s.lineTo(x - 5, y - 5.5); s.lineTo(x - 5, y);
      s.lineTo(-x + 1.5, y); s.quadraticCurveTo(-x, y, -x, y - 1.5); s.lineTo(-x, -y + 1.5); s.quadraticCurveTo(-x, -y, -x + 1.5, -y);
      return s;
    }
    case "gba": {
      s.moveTo(-x + 2, -y); s.lineTo(x - 2, -y); s.lineTo(x - 2, y - 9); s.lineTo(x, y - 8); s.lineTo(x, y - 2.5); s.quadraticCurveTo(x, y, x - 3, y);
      s.lineTo(-x + 3, y); s.quadraticCurveTo(-x, y, -x, y - 2.5); s.lineTo(-x, y - 8); s.lineTo(-x + 2, y - 9); s.closePath();
      return s;
    }
    case "nds":
    case "n3ds": {
      s.moveTo(-x + 1, -y); s.lineTo(x - 3, -y); s.lineTo(x, -y + 3); s.lineTo(x, y - 1);
      if (id === "n3ds") { s.lineTo(x + 1.6, y - 1); s.lineTo(x + 1.6, y); } else s.lineTo(x, y);
      s.lineTo(-x + 1, y); s.quadraticCurveTo(-x, y, -x, y - 1); s.lineTo(-x, -y + 1); s.quadraticCurveTo(-x, -y, -x + 1, -y);
      return s;
    }
    case "umd": return roundedShape(w, h, [22, 22, 7, 7], 10);
    default: return roundedShape(w, h, corners(3));
  }
}

/** Cartucho modelado con su forma típica y una etiqueta. */
export function buildCart(id: CartId | "umd", label: Texture): Media {
  const { w, h, t } = CART_SIZE[id];
  const g = new Group();
  const shell = solid(SHELL[id], id === "umd" ? 0.3 : 0.55, id === "umd" ? 0.6 : 0.12);
  g.add(mesh(extrude(cartShape(id), t, Math.min(1.4, t * 0.2), [-w / 2, -h / 2, w, h]), shell, 0, 0, -t / 2));
  const L = LABEL[id];
  const dark = solid(new Color(SHELL[id]).multiplyScalar(0.72), 0.6, 0.1);
  // Hueco de la etiqueta: un marco apenas más oscuro alrededor.
  if (id === "umd") {
    const disc = mesh(new RingGeometry(0.1, L.w / 2, 96), print(label, "print"), 0, 0, t / 2 + 0.05);
    g.add(disc);
    const win = mesh(new RingGeometry(L.w / 2 - 0.4, L.w / 2 + 1.4, 96), solid(0x9aa0a8, 0.2, 1), 0, 0, t / 2 + 0.07);
    g.add(win);
    return { object: g, w, h, t, kind: "cart" };
  }
  g.add(mesh(sheet(L.w + 2.4, L.h + 2.4, L.r + 1), dark, L.x, L.y, t / 2 + 0.03));
  const lab = print(label, "matte");
  lab.clearcoat = 0.5;
  lab.clearcoatRoughness = 0.2;
  g.add(mesh(sheet(L.w, L.h, L.r), lab, L.x, L.y, t / 2 + 0.09));
  const bars = (n: number, bw: number, bh: number, x: number, y0: number, step: number) => {
    const im = new InstancedMesh(new BoxGeometry(bw, bh, 1.2), dark, n);
    const o = new Object3D();
    for (let i = 0; i < n; i++) { o.position.set(x, y0 - i * step, t / 2); o.updateMatrix(); im.setMatrixAt(i, o.matrix); }
    im.castShadow = false;
    im.receiveShadow = true;
    g.add(im);
  };
  if (id === "nes") {
    bars(6, 33, 9.5, -39.5, 55, 14.2);
    const tri = new Shape([new Vector2(-9, 5), new Vector2(9, 5), new Vector2(0, -6)]);
    g.add(mesh(extrude(tri, 0.8, 0.2, [-9, -6, 18, 11]), dark, 0, -h / 2 + 18, t / 2 - 0.2));
  } else if (id === "snes") {
    bars(7, 13, 3.2, -57, 22, 7); bars(7, 13, 3.2, 57, 22, 7);
    bars(2, 86, 3, 0, -26, 6.5);
  } else if (id === "n64") {
    bars(3, 74, 2, 0, -25, 4.4);
  } else if (id === "gb" || id === "gbc") {
    g.add(mesh(slab(44, 7.5, 0.7, corners(3.5), 0.25), dark, -1.5, h / 2 - 7.4, t / 2 - 0.25));
  } else if (id === "gba") {
    g.add(mesh(slab(40, 4, 0.5, corners(2), 0.2), dark, 0, h / 2 - 4.2, t / 2 - 0.2));
  } else if (id === "md") {
    bars(3, 92, 1.6, 0, -23, 3.6);
  } else if (id === "aes") {
    bars(5, 120, 3, 0, -52, 7.5);
  }
  return { object: g, w, h, t, kind: "cart" };
}

/** Botón central que sujeta el disco (rosetón con pétalos). */
export function buildHub(m: Material, r = 7.2, t = 4.5): Group {
  const g = new Group();
  const base = mesh(new CylinderGeometry(17, 17.6, 1.2, 48), m, 0, 0, 0.6);
  base.rotation.x = Math.PI / 2;
  g.add(base);
  const petal = new BoxGeometry(2.6, 2.4, t);
  const im = new InstancedMesh(petal, m, 10);
  const o = new Object3D();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    o.position.set(Math.cos(a) * (r - 1.4), Math.sin(a) * (r - 1.4), t / 2);
    o.rotation.z = a;
    o.updateMatrix();
    im.setMatrixAt(i, o.matrix);
  }
  im.castShadow = im.receiveShadow = true;
  g.add(im);
  return g;
}

/** Placa con un hueco redondo (la cama del disco en un estuche de CD).
 *  En los estuches cuadrados el disco mide casi lo mismo que la bandeja: ahí, como en los de verdad,
 *  el hueco se abre arriba y abajo, y quedan dos piezas con el canto curvo. */
export function plateWithHole(w: number, h: number, t: number, r: number, cx: number, cy: number): BufferGeometry {
  const box: [number, number, number, number] = [-w / 2, -h / 2, w, h];
  const ring = (from: number, to: number) => Array.from({ length: 65 }, (_, i) => { const a = from + ((to - from) * i) / 64; return new Vector2(cx + Math.cos(a) * r, cy + Math.sin(a) * r); });
  if (h / 2 - Math.abs(cy) - r > 1.6) {
    const s = roundedShape(w, h, corners(1), 3);
    s.holes.push(new Path(ring(0, -Math.PI * 2).slice(0, -1)));
    return extrude(s, t, 0.35, box);
  }
  const a = Math.asin((h / 2 - 1.6) / r), dx = Math.cos(a) * r;
  const right = new Shape([new Vector2(cx + dx, -h / 2), new Vector2(w / 2, -h / 2), new Vector2(w / 2, h / 2), new Vector2(cx + dx, h / 2), ...ring(a, -a)]);
  const left = new Shape([new Vector2(cx - dx, h / 2), new Vector2(-w / 2, h / 2), new Vector2(-w / 2, -h / 2), new Vector2(cx - dx, -h / 2), ...ring(Math.PI + a, Math.PI - a)]);
  return extrude([left, right], t, 0.3, box);
}
