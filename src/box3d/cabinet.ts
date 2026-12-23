// Mueble de arcade: los juegos de recreativa no traían caja, así que se muestran en su mueble, con la
// marquesina encendida, el arte de la portada en los costados y las capturas en una pantalla de tubo.
import {
  BoxGeometry, CanvasTexture, Color, CylinderGeometry, DoubleSide, Group, MeshPhysicalMaterial, Object3D, PlaneGeometry, PointLight, RingGeometry, Shape, ShapeGeometry, ShaderMaterial, SphereGeometry, SRGBColorSpace, Vector2, type Texture,
} from "three";
import { corners, extrude, slab } from "./geometry";
import { solid } from "./materials";
import { mesh } from "./media";
import { point, type CaseModel } from "./cases";
import { canvas, LABEL_FONT, sizeOf, TITLE_FONT, type Img, type Palette } from "./textures";

const W = 660, H = 1750, D = 820, SIDE = 20;
// Perfil visto de lado: [profundidad desde atrás, altura desde el piso].
const PROFILE: [number, number][] = [
  [40, 0], [640, 0], [640, 770], [815, 885], [806, 958], [512, 1062], [566, 1500], [694, 1556], [712, 1722], [668, 1750], [120, 1750], [0, 1560], [0, 60],
];
const loc = ([z, y]: [number, number]): [number, number] => [z - D / 2, y - H / 2];

/** Costado: franjas de color y la portada del juego. `flip`: la portada va volteada (el lado derecho se ve en espejo). */
function sideArt(pal: Palette, front: Img | null, flip: boolean): HTMLCanvasElement {
  const S = 1024, [c, g] = canvas((S * D) / H, S);
  const w = c.width;
  g.fillStyle = "#0d0d12";
  g.fillRect(0, 0, w, S);
  const stripes: [string, number, number][] = [[pal.vivid, 0.6, 0.075], [pal.dark, 0.69, 0.05], ["#f3f3f1", 0.755, 0.018]];
  g.save();
  for (const [color, y, t] of stripes) {
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(0, S * (y + 0.12)); g.lineTo(w, S * (y - 0.1)); g.lineTo(w, S * (y - 0.1 + t)); g.lineTo(0, S * (y + 0.12 + t));
    g.fill();
  }
  g.restore();
  if (front) {
    const [iw, ih] = sizeOf(front);
    const bw = w * 0.56, bh = Math.min(S * 0.42, (bw * ih) / iw), rw = (bh * iw) / ih;
    const x = w * 0.36 - rw / 2 + w * 0.02, y = S * 0.15;
    g.fillStyle = "#f3f3f1";
    g.fillRect(x - 5, y - 5, rw + 10, bh + 10);
    if (flip) { g.translate(x * 2 + rw, 0); g.scale(-1, 1); }
    g.drawImage(front, x, y, rw, bh);
  }
  return c;
}

/** Marquesina dibujada con el título (si no hay foto de la real). */
export function drawMarquee(title: string, pal: Palette): HTMLCanvasElement {
  const [c, g] = canvas(1248, 332);
  const l = g.createLinearGradient(0, 0, c.width, c.height);
  l.addColorStop(0, pal.dark); l.addColorStop(0.5, pal.vivid); l.addColorStop(1, pal.dark);
  g.fillStyle = l;
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = "rgba(0,0,0,.35)";
  for (let y = 0; y < c.height; y += 8) g.fillRect(0, y, c.width, 3);
  let px = 150;
  g.textAlign = "center";
  g.textBaseline = "middle";
  const s = title.toUpperCase();
  g.font = `700 ${px}px ${TITLE_FONT}`;
  px = Math.min(px, (px * c.width * 0.9) / g.measureText(s).width);
  g.font = `700 ${Math.max(46, px)}px ${TITLE_FONT}`;
  g.lineWidth = Math.max(6, px * 0.09);
  g.lineJoin = "round";
  g.strokeStyle = "rgba(0,0,0,.75)";
  g.strokeText(s, c.width / 2, c.height / 2, c.width * 0.94);
  g.fillStyle = "#fff";
  g.fillText(s, c.width / 2, c.height / 2, c.width * 0.94);
  return c;
}

/** Pantalla "INSERTA MONEDA" para cuando no hay capturas. */
export function drawAttract(title: string, coin: string, pal: Palette): HTMLCanvasElement {
  const [c, g] = canvas(640, 480);
  g.fillStyle = "#07070c";
  g.fillRect(0, 0, 640, 480);
  const r = g.createRadialGradient(320, 250, 20, 320, 250, 360);
  r.addColorStop(0, pal.vivid); r.addColorStop(1, "rgba(0,0,0,0)");
  g.globalAlpha = 0.5;
  g.fillStyle = r;
  g.fillRect(0, 0, 640, 480);
  g.globalAlpha = 1;
  g.textAlign = "center";
  g.fillStyle = "#fff";
  let px = 34;
  g.font = `400 ${px}px ${LABEL_FONT}`;
  // El título se parte en renglones que quepan.
  const words = title.toUpperCase().split(/\s+/), lines: string[] = [];
  let cur = "";
  for (const w of words) { const n = cur ? `${cur} ${w}` : w; if (g.measureText(n).width > 560 && cur) { lines.push(cur); cur = w; } else cur = n; }
  lines.push(cur);
  if (lines.length > 4) { px = 24; g.font = `400 ${px}px ${LABEL_FONT}`; }
  lines.slice(0, 5).forEach((t, i) => g.fillText(t, 320, 200 - (lines.length - 1) * px * 0.8 + i * px * 1.6, 600));
  g.fillStyle = "#ffd23f";
  g.font = `400 20px ${LABEL_FONT}`;
  g.fillText(coin, 320, 380, 600);
  return c;
}

export function buildCabinet(o: { pal: Palette; front: Img | null; marquee: Texture; shots: Texture[]; still: boolean }): CaseModel {
  const root = new Group();
  const trim = new Color(o.pal.vivid);
  const black = solid(0x101014, 0.5, 0.3);
  const panel = solid(0x1b1b21, 0.42, 0.35);
  const inside = solid(0x0c0c10, 0.6, 0.1);
  inside.side = DoubleSide;
  const side = (flip: boolean) => {
    const t = new CanvasTexture(sideArt(o.pal, o.front, flip));
    t.colorSpace = SRGBColorSpace;
    t.anisotropy = 4;
    t.userData.own = true;
    return new MeshPhysicalMaterial({ map: t, roughness: 0.4, clearcoat: 0.6, clearcoatRoughness: 0.2 });
  };

  // ---- Costados con moldura de color en el canto ----
  const s = new Shape(PROFILE.map((p) => new Vector2(...loc(p))));
  const geo = extrude(s, SIDE, 3, [-D / 2, -H / 2, D, H]);
  const molding = solid(trim, 0.35, 0.6);
  const L = mesh(geo, [side(false), molding]);
  L.rotation.y = -Math.PI / 2;
  // Al girar, el frente del mueble (z del perfil) queda hacia +z del mundo; el costado izquierdo mira hacia -x.
  L.position.set(-W / 2 + SIDE, 0, 0);
  root.add(L);
  const R = mesh(geo, [side(true), molding]);
  R.rotation.y = -Math.PI / 2;
  R.scale.z = -1;
  R.position.set(W / 2 - SIDE, 0, 0);
  root.add(R);

  // Por dentro los costados son negros (la extrusión repite el arte en las dos caras).
  for (const x of [-W / 2 + SIDE + 0.6, W / 2 - SIDE - 0.6]) {
    const m = mesh(new ShapeGeometry(s), inside, x, 0, 0);
    m.rotation.y = -Math.PI / 2;
    root.add(m);
  }

  // ---- Paneles entre los costados ----
  const inner = W - SIDE * 2;
  /** Panel entre dos puntos del perfil. Devuelve un grupo cuyo +z sale del panel. */
  const strip = (a: number, b: number, mat = black, inset = 6) => {
    const [z0, y0] = loc(PROFILE[a]), [z1, y1] = loc(PROFILE[b]);
    const len = Math.hypot(z1 - z0, y1 - y0);
    const g = new Group();
    g.position.set(0, (y0 + y1) / 2, (z0 + z1) / 2);
    // El eje +y local va de a → b; la normal queda hacia afuera del mueble.
    g.rotation.x = -Math.atan2(-(z1 - z0), y1 - y0) ;
    g.add(mesh(slab(inner, len + 2, 10, corners(1), 1, 2), mat, 0, 0, -10 - inset));
    root.add(g);
    return { g, len, z: -inset };
  };
  const door = strip(1, 2);
  strip(2, 3);
  const lip = strip(3, 4, panel);
  const deck = strip(4, 5, panel, 2);
  const bezel = strip(5, 6, black, 26);
  const speaker = strip(6, 7, panel, 10);
  const mq = strip(7, 8, black, 4);
  strip(8, 9); strip(9, 10); strip(10, 11); strip(11, 12);

  // ---- Marquesina encendida ----
  const mqMat = new MeshPhysicalMaterial({ map: o.marquee, emissiveMap: o.marquee, emissive: 0xffffff, emissiveIntensity: 0.95, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.05 });
  mq.g.add(mesh(new PlaneGeometry(inner - 14, mq.len - 12), mqMat, 0, 0, mq.z + 1.5, false));
  const lamp = new PointLight(trim.clone().lerp(new Color(0xffffff), 0.65), 0, 1.1, 2);
  lamp.position.set(0, 1500 - H / 2, 760 - D / 2);
  root.add(lamp);

  // ---- Bocinas ----
  const grille = solid(0x050507, 0.9, 0);
  for (const sx of [-1, 1]) for (let i = 0; i < 5; i++) speaker.g.add(mesh(new BoxGeometry(110, 5, 1.5), grille, sx * 190, -26 + i * 13, speaker.z + 0.6, false));

  // ---- Pantalla de tubo ----
  const sw = 540, sh = 405;
  const screenMat = new ShaderMaterial({
    uniforms: { a: { value: o.shots[0] }, b: { value: o.shots[0] }, k: { value: 0 }, time: { value: 0 }, on: { value: 1 } },
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `uniform sampler2D a; uniform sampler2D b; uniform float k; uniform float time; uniform float on; varying vec2 vUv;
      vec3 shot( sampler2D t, vec2 p ) { return texture2D( t, p ).rgb; }
      void main() {
        // Curvatura del tubo.
        vec2 q = vUv * 2.0 - 1.0;
        q *= 1.0 + 0.035 * dot( q.yx, q.yx );
        vec2 p = q * 0.5 + 0.5;
        // Encendido: la imagen se abre desde una línea al centro.
        float open = smoothstep( 0.0, 1.0, on );
        p.y = ( p.y - 0.5 ) / max( open, 0.01 ) + 0.5;
        vec3 c = mix( shot( a, p ), shot( b, p ), k );
        c = pow( c, vec3( 1.08 ) ) * 1.35;
        float line = 0.82 + 0.18 * sin( p.y * 240.0 * 6.28318 );
        float roll = 0.96 + 0.04 * sin( p.y * 7.0 - time * 2.2 );
        c *= line * roll;
        float vig = smoothstep( 1.55, 0.55, length( q ) );
        c *= 0.35 + 0.65 * vig;
        c += vec3( 0.02, 0.025, 0.035 );
        vec2 e = smoothstep( vec2( 0.0 ), vec2( 0.012 ), p ) * smoothstep( vec2( 0.0 ), vec2( 0.012 ), 1.0 - p );
        gl_FragColor = vec4( c * e.x * e.y, 1.0 );
        #include <colorspace_fragment>
      }`,
  });
  // Vidrio ligeramente abombado.
  const glass = new PlaneGeometry(sw, sh, 24, 18);
  const gp = glass.attributes.position;
  for (let i = 0; i < gp.count; i++) {
    const x = gp.getX(i) / (sw / 2), y = gp.getY(i) / (sh / 2);
    gp.setZ(i, 12 * (1 - x * x) * (1 - y * y));
  }
  glass.computeVertexNormals();
  bezel.g.add(mesh(glass, screenMat, 0, 4, bezel.z + 1, false));
  // Marco del monitor.
  const fr = solid(0x0a0a0d, 0.35, 0.5);
  const bar = (w: number, h: number, x: number, y: number) => bezel.g.add(mesh(slab(w, h, 9, corners(3), 2, 3), fr, x, y, bezel.z));
  bar(inner - 2, 22, 0, sh / 2 + 12); bar(inner - 2, 22, 0, -sh / 2 - 4); bar(44, sh + 20, -(sw / 2 + 18), 4); bar(44, sh + 20, sw / 2 + 18, 4);
  const glow = new PointLight(0xcfe3ff, 0, 1, 2);
  glow.position.set(0, 1230 - H / 2, 760 - D / 2);
  root.add(glow);

  // ---- Panel de control: dos palancas y seis botones por jugador ----
  const chrome = solid(0xb9bec6, 0.22, 1);
  const tones = [trim, new Color(0xf3f3f1), new Color(0x5ce1e6)];
  const top = deck.z + 0.4;
  for (const p of [-1, 1]) {
    const base = p * 160;
    const ring = mesh(new RingGeometry(9, 24, 32), chrome, base - 92, 6, top + 0.4, false);
    deck.g.add(ring);
    const stick = mesh(new CylinderGeometry(4.6, 4.6, 58, 16), chrome, base - 92, 6, top + 29);
    stick.rotation.x = Math.PI / 2;
    deck.g.add(stick, mesh(new SphereGeometry(17, 24, 18), solid(p < 0 ? 0xd8262f : 0x2b6cff, 0.2, 1), base - 92, 6, top + 62));
    for (let i = 0; i < 6; i++) {
      const col = i % 3, row = (i / 3) | 0;
      const x = base - 22 + col * 44, y = 32 - row * 50 + (col === 1 ? 9 : 0);
      const cup = mesh(new CylinderGeometry(19, 19, 5, 28), fr, x, y, top + 2);
      cup.rotation.x = Math.PI / 2;
      const b = mesh(new CylinderGeometry(14, 14.6, 9, 28), solid(tones[(col + row) % 3], 0.25, 0.9), x, y, top + 6);
      b.rotation.x = Math.PI / 2;
      deck.g.add(cup, b);
    }
  }
  for (const x of [-34, 34]) {
    const b = mesh(new CylinderGeometry(11, 11, 8, 24), solid(0xf3f3f1, 0.25, 0.9), x, 105, top + 4);
    b.rotation.x = Math.PI / 2;
    deck.g.add(b);
  }
  lip.g.add(mesh(new BoxGeometry(inner, 6, 2), molding, 0, 0, lip.z + 1.2, false));

  // ---- Puerta de monedas con las ranuras iluminadas ----
  const dy = 40;
  door.g.add(mesh(slab(270, 330, 8, corners(8), 2.5, 5), panel, 0, dy, door.z));
  const lit = new MeshPhysicalMaterial({ color: 0x3a0d05, emissive: 0xff5a1f, emissiveIntensity: 1.5, roughness: 0.3 });
  for (const x of [-60, 60]) {
    door.g.add(mesh(slab(74, 96, 6, corners(6), 2, 4), fr, x, dy + 70, door.z + 8));
    door.g.add(mesh(slab(44, 52, 3, corners(4), 1, 3), lit, x, dy + 76, door.z + 13));
    door.g.add(mesh(new BoxGeometry(6, 34, 2), black, x, dy + 76, door.z + 17, false));
    door.g.add(mesh(slab(60, 46, 4, corners(5), 1.5, 3), fr, x, dy - 90, door.z + 8));
  }

  const sc = new Object3D();
  bezel.g.add(sc);
  sc.position.set(0, 4, bezel.z);
  root.updateMatrixWorld(true);
  const center = sc.getWorldPosition(point(root, 0, 0, 0).position.clone());
  const tilt = Math.atan2(566 - 512, 1500 - 1062);

  let i = 0, since = 0, on = o.still ? 1 : 0, t = 0;
  const u = screenMat.uniforms;
  return {
    root, closed: { w: W, h: H, d: D },
    opened: { w: sw * 1.12, h: sh * 1.18, cx: 0, cy: center.y },
    setOpen() {}, rest: null, show: null, media: null,
    tick(_now, dt) {
      t += dt;
      u.time.value = t;
      if (on < 1) { on = Math.min(1, on + dt * 1.6); u.on.value = on * on; }
      // Las luces miden distancias en la escena ya reducida, no en milímetros.
      lamp.intensity = 0.24 * on;
      glow.intensity = 0.2 * on;
      if (o.shots.length > 1 && !o.still) {
        since += dt;
        if (since > 4.2) { u.k.value = Math.min(1, u.k.value + dt * 2.4); if (u.k.value >= 1) { i = (i + 1) % o.shots.length; u.a.value = o.shots[i]; u.k.value = 0; u.b.value = o.shots[(i + 1) % o.shots.length]; since = 0; } }
        else u.b.value = o.shots[(i + 1) % o.shots.length];
      }
      return !o.still;
    },
    tilt,
  } as CaseModel & { tilt: number };
}
