// Geometría de las cajas: rectángulos redondeados con perfil (cantos suaves), láminas y contornos.
import { BufferGeometry, ExtrudeGeometry, Float32BufferAttribute, Shape, ShapeGeometry, Vector2 } from "three";

/** Radios de las esquinas: arriba-izquierda, arriba-derecha, abajo-derecha, abajo-izquierda. */
export type Corners = [number, number, number, number];
export const corners = (r: number): Corners => [r, r, r, r];

interface P { x: number; y: number; nx: number; ny: number }

/** Contorno (sentido antihorario visto de frente) metido `inset` hacia adentro. Siempre da el mismo número de puntos. */
function outline(w: number, h: number, r: Corners, inset: number, seg: number): P[] {
  const out: P[] = [];
  // Abajo-derecha, arriba-derecha, arriba-izquierda, abajo-izquierda.
  const c: [number, number, number, number][] = [[1, -1, r[2], -90], [1, 1, r[1], 0], [-1, 1, r[0], 90], [-1, -1, r[3], 180]];
  for (const [sx, sy, rad, from] of c) {
    const k = Math.max(rad, inset);
    const cx = sx * (w / 2 - k), cy = sy * (h / 2 - k);
    const rr = Math.max(rad - inset, 0);
    for (let i = 0; i <= seg; i++) {
      const a = ((from + (90 * i) / seg) * Math.PI) / 180;
      out.push({ x: cx + rr * Math.cos(a), y: cy + rr * Math.sin(a), nx: Math.cos(a), ny: Math.sin(a) });
    }
  }
  return out;
}

/** Un anillo del perfil: cuánto se mete, a qué profundidad está y hacia dónde mira (fuera, frente). */
export interface Ring { i: number; z: number; n: [number, number] }

/** Cuarto de círculo para redondear un canto. `from`/`to` en grados: 0 = pared, 90 = cara de enfrente. */
export function arc(r: number, i0: number, z0: number, from: number, to: number, steps = 4): Ring[] {
  const out: Ring[] = [];
  for (let k = 0; k <= steps; k++) {
    const a = ((from + ((to - from) * k) / steps) * Math.PI) / 180;
    out.push({ i: i0 + r * (1 - Math.cos(a)), z: z0 + r * Math.sin(a), n: [Math.cos(a), Math.sin(a)] });
  }
  return out;
}

/** Une los anillos en una superficie. `start`/`end`: tapa plana en el primer y último anillo. */
export function loft(w: number, h: number, r: Corners, rings: Ring[], start: boolean, end: boolean, seg = 8): BufferGeometry {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  const put = (x: number, y: number, z: number, nx: number, ny: number, nz: number) => {
    pos.push(x, y, z); nor.push(nx, ny, nz); uv.push(x / w + 0.5, y / h + 0.5);
    return pos.length / 3 - 1;
  };
  const loops = rings.map((g) => outline(w, h, r, g.i, seg).map((p) => put(p.x, p.y, g.z, p.nx * g.n[0], p.ny * g.n[0], g.n[1])));
  for (let k = 0; k + 1 < loops.length; k++) {
    const a = loops[k], b = loops[k + 1];
    for (let j = 0; j < a.length; j++) {
      const j2 = (j + 1) % a.length;
      idx.push(a[j], a[j2], b[j2], a[j], b[j2], b[j]);
    }
  }
  const cap = (g: Ring, front: boolean) => {
    const c = put(0, 0, g.z, 0, 0, front ? 1 : -1);
    const l = outline(w, h, r, g.i, seg).map((p) => put(p.x, p.y, g.z, 0, 0, front ? 1 : -1));
    for (let j = 0; j < l.length; j++) {
      const j2 = (j + 1) % l.length;
      if (front) idx.push(c, l[j], l[j2]); else idx.push(c, l[j2], l[j]);
    }
  };
  if (start) cap(rings[0], false);
  if (end) cap(rings[rings.length - 1], true);
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** Placa maciza con los cantos redondeados, de z=0 a z=t. */
export function slab(w: number, h: number, t: number, r: Corners, bevel: number, seg = 8): BufferGeometry {
  const b = Math.min(bevel, t / 2 - 1e-5);
  const back = arc(b, 0, b, -90, 0, 3);
  const front = arc(b, 0, t - b, 0, 90, 3);
  return loft(w, h, r, [...back, ...front], true, true, seg);
}

/** Media caja hueca (abierta hacia -z): tapa de grosor `t`, paredes de grosor `wall` y fondo `depth`. */
export function cup(w: number, h: number, depth: number, r: Corners, t: number, wall: number, bevel: number, seg = 8): BufferGeometry {
  const inner: Ring[] = [
    { i: wall, z: depth - t, n: [-1, 0] },
    { i: wall, z: 0, n: [-1, 0] },
    { i: wall, z: 0, n: [0, -1] },
    { i: 0.12, z: 0, n: [0, -1] },
  ];
  const outer = [...arc(0.12, 0, 0.12, -90, 0, 2), ...arc(bevel, 0, depth - bevel, 0, 90, 5)];
  return loft(w, h, r, [...inner, ...outer], true, true, seg);
}

/** Marco (placa con hueco): sirve para rieles y paredes sueltas. */
export function frame(w: number, h: number, depth: number, r: Corners, wall: number, bevel: number, seg = 6): BufferGeometry {
  const rings: Ring[] = [
    { i: wall, z: depth, n: [-1, 0] }, { i: wall, z: 0, n: [-1, 0] },
    { i: wall, z: 0, n: [0, -1] }, { i: bevel, z: 0, n: [0, -1] },
    ...arc(bevel, 0, bevel, -90, 0, 2), ...arc(bevel, 0, depth - bevel, 0, 90, 2),
    { i: wall, z: depth, n: [0, 1] },
  ];
  return loft(w, h, r, rings, false, false, seg);
}

export function roundedShape(w: number, h: number, r: Corners, seg = 8): Shape {
  const s = new Shape();
  outline(w, h, r, 0, seg).forEach((p, i) => (i ? s.lineTo(p.x, p.y) : s.moveTo(p.x, p.y)));
  s.closePath();
  return s;
}

/** Lámina plana con esquinas redondeadas y la textura completa (0–1). */
export function sheet(w: number, h: number, r = 0): BufferGeometry {
  const g = new ShapeGeometry(roundedShape(w, h, corners(r), r ? 5 : 1));
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / w + 0.5, p.getY(i) / h + 0.5);
  return g;
}

/** Extruye un contorno con cantos suaves; el frente queda en z = t. La textura cubre `box` (x, y, ancho, alto). */
export function extrude(shape: Shape | Shape[], t: number, bevel: number, box: [number, number, number, number]): BufferGeometry {
  const b = Math.min(bevel, t / 2 - 1e-4);
  const g = new ExtrudeGeometry(shape, { depth: t - b * 2, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 3, curveSegments: 10 });
  g.translate(0, 0, b);
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) - box[0]) / box[2], (p.getY(i) - box[1]) / box[3]);
  return g;
}

/** Contorno de la parte opaca de una imagen (cartucho recortado), en coordenadas 0–1 con el origen abajo.
 *  `mask[y*w+x]` = 1 donde hay imagen. Devuelve `null` si no hay una figura clara. */
export function traceMask(mask: Uint8Array, w: number, h: number): Vector2[] | null {
  const at = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] === 1;
  let sx = -1, sy = -1;
  outer: for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (at(x, y)) { sx = x; sy = y; break outer; }
  if (sx < 0) return null;
  // Recorrido de Moore por el borde de la figura.
  const dirs = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
  const pts: Vector2[] = [];
  let x = sx, y = sy, d = 6;
  for (let guard = 0; guard < w * h; guard++) {
    pts.push(new Vector2(x, y));
    let found = false;
    for (let k = 0; k < 8; k++) {
      const nd = (d + 6 + k) % 8;
      const nx = x + dirs[nd][0], ny = y + dirs[nd][1];
      if (at(nx, ny)) { x = nx; y = ny; d = nd; found = true; break; }
    }
    if (!found || (x === sx && y === sy)) break;
  }
  if (pts.length < 24) return null;
  const simple = simplify(pts, 0.75);
  if (simple.length < 4) return null;
  return simple.map((p) => new Vector2((p.x + 0.5) / w, 1 - (p.y + 0.5) / h));
}

/** Simplifica una línea quitando los puntos que se desvían menos de `eps` (Ramer–Douglas–Peucker). */
function simplify(p: Vector2[], eps: number): Vector2[] {
  const keep = new Uint8Array(p.length);
  keep[0] = keep[p.length - 1] = 1;
  const stack: [number, number][] = [[0, p.length - 1]];
  // Es una figura cerrada: se parte en el punto más lejano del inicio.
  let far = 0, best = 0;
  p.forEach((q, i) => { const dd = q.distanceToSquared(p[0]); if (dd > best) { best = dd; far = i; } });
  keep[far] = 1;
  stack.length = 0;
  stack.push([0, far], [far, p.length - 1]);
  while (stack.length) {
    const [a, b] = stack.pop()!;
    if (b - a < 2) continue;
    const ax = p[a].x, ay = p[a].y, dx = p[b].x - ax, dy = p[b].y - ay;
    const len = Math.hypot(dx, dy) || 1;
    let m = -1, md = eps;
    for (let i = a + 1; i < b; i++) {
      const dd = Math.abs((p[i].x - ax) * dy - (p[i].y - ay) * dx) / len;
      if (dd > md) { md = dd; m = i; }
    }
    if (m >= 0) { keep[m] = 1; stack.push([a, m], [m, b]); }
  }
  return p.filter((_, i) => keep[i]);
}
