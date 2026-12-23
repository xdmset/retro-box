// Materiales y luces: plástico satinado, funda transparente, poliestireno de los estuches de CD,
// cartón impreso y la cara grabada de los discos (difracción arcoíris). Todo generado por código.
import {
  BackSide, BoxGeometry, CanvasTexture, Color, DataTexture, DoubleSide, FrontSide, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshBasicMaterial,
  MeshPhysicalMaterial, PMREMGenerator, RepeatWrapping, RGBAFormat, Scene, ShaderMaterial, SphereGeometry, Vector2, type Side, type Texture, type WebGLRenderer,
} from "three";
import type { PlasticId } from "./specs";

/** Estudio fotográfico: cuarto oscuro con cajas de luz. De aquí salen todos los reflejos. */
export function studio(renderer: WebGLRenderer): Texture {
  const scene = new Scene();
  // Domo: piso oscuro, horizonte medio y techo algo más claro.
  const dome = new Mesh(
    new SphereGeometry(20, 32, 24),
    new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      vertexShader: "varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `varying vec3 vP; void main(){
        float y = vP.y;
        vec3 c = mix(vec3(0.16, 0.165, 0.18), vec3(0.62, 0.64, 0.68), smoothstep(-0.6, 0.9, y));
        // El lado de la cámara es más claro: la cara que se ve recibe luz pareja.
        c += vec3(0.42) * smoothstep(-0.2, 1.0, vP.z);
        gl_FragColor = vec4(c, 1.0);
      }`,
    }),
  );
  scene.add(dome);
  const box = new BoxGeometry(1, 1, 1);
  const mats: MeshBasicMaterial[] = [];
  const panel = (x: number, y: number, z: number, w: number, h: number, power: number, tint = 0xffffff) => {
    const m = new MeshBasicMaterial({ color: new Color(tint).multiplyScalar(power) });
    mats.push(m);
    const p = new Mesh(box, m);
    p.position.set(x, y, z);
    p.scale.set(w, h, 0.05);
    p.lookAt(0, 0, 0);
    scene.add(p);
  };
  panel(-7, 6.5, 6, 5, 4, 9);              // principal: arriba a la izquierda
  panel(8.5, 2, 4.5, 1.3, 9, 7);           // tira vertical a la derecha
  panel(-9.5, 0.5, -1.5, 1.1, 8, 6, 0xdfeaff); // tira fría a la izquierda, por atrás
  panel(0, 9.5, -1, 7, 3, 5);              // techo
  panel(5, 3, -9, 6, 3, 5, 0xfff1de);      // contraluz cálido
  panel(-5, 3, -9, 4, 4, 4, 0xe4efff);
  const pm = new PMREMGenerator(renderer);
  const tex = pm.fromScene(scene, 0.012, 0.1, 100).texture;
  pm.dispose();
  box.dispose();
  mats.forEach((m) => m.dispose());
  dome.geometry.dispose();
  (dome.material as ShaderMaterial).dispose();
  return tex;
}

// ---------- Texturas de relieve ----------

/** Mapa de normales a partir de una función de altura (se repite sin costura si la función lo hace). */
function normalFrom(size: number, height: (x: number, y: number) => number, strength: number): DataTexture {
  const H = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) H[y * size + x] = height(x / size, y / size);
  const d = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const l = H[y * size + ((x + size - 1) % size)], r = H[y * size + ((x + 1) % size)];
    const b = H[((y + size - 1) % size) * size + x], t = H[((y + 1) % size) * size + x];
    let nx = (l - r) * strength, ny = (b - t) * strength, nz = 1;
    const k = 1 / Math.hypot(nx, ny, nz);
    nx *= k; ny *= k; nz *= k;
    const i = (y * size + x) * 4;
    d[i] = (nx * 0.5 + 0.5) * 255; d[i + 1] = (ny * 0.5 + 0.5) * 255; d[i + 2] = (nz * 0.5 + 0.5) * 255; d[i + 3] = 255;
  }
  const tex = new DataTexture(d, size, size, RGBAFormat);
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

const cache = new Map<string, DataTexture>();
function relief(name: "film" | "grain" | "paper"): DataTexture {
  let t = cache.get(name);
  if (t) return t;
  if (name === "film") {
    // Ondas suaves: así se ven los reflejos en la funda de plástico de un estuche.
    const w = Array.from({ length: 9 }, () => ({ a: Math.round(rnd() * 5 - 2.5), b: Math.round(rnd() * 5 - 2.5), p: rnd() * 6.28, k: 0.4 + rnd() * 0.6 }));
    t = normalFrom(128, (x, y) => w.reduce((s, o) => s + o.k * Math.sin(6.2832 * (o.a * x + o.b * y) + o.p), 0) * 0.5, 0.55);
  } else {
    const n = 128, g = Array.from({ length: n * n }, rnd);
    const at = (x: number, y: number) => g[(((y % n) + n) % n) * n + (((x % n) + n) % n)];
    const soft = name === "paper";
    t = normalFrom(n, (x, y) => {
      const i = Math.floor(x * n), j = Math.floor(y * n);
      return soft ? (at(i, j) + at(i + 1, j) + at(i, j + 1) + at(i + 1, j + 1)) / 4 : at(i, j);
    }, soft ? 0.35 : 0.5);
  }
  cache.set(name, t);
  return t;
}

function repeated(t: DataTexture, x: number, y: number): DataTexture {
  const c = t.clone() as DataTexture;
  c.repeat.set(x, y);
  c.needsUpdate = true;
  c.userData.own = true;   // copia de este material: se libera con él
  return c;
}

// ---------- Plásticos ----------

const PLASTIC: Record<PlasticId, { color: number; rough: number; coat: number; glow?: number }> = {
  black: { color: 0x0c0c0e, rough: 0.42, coat: 0.35 },
  navy: { color: 0x10184a, rough: 0.4, coat: 0.35 },
  white: { color: 0xe9ebee, rough: 0.4, coat: 0.3 },
  green: { color: 0x2f8f12, rough: 0.34, coat: 0.45, glow: 0x0d3300 },
  lime: { color: 0x7cc21a, rough: 0.3, coat: 0.5, glow: 0x223d00 },
  cerulean: { color: 0x0b86cf, rough: 0.32, coat: 0.45, glow: 0x00273f },
  clear: { color: 0xd7dde3, rough: 0.28, coat: 0.6, glow: 0x15181b },
  smoke: { color: 0x26282c, rough: 0.34, coat: 0.45 },
  blue: { color: 0x1c4f97, rough: 0.32, coat: 0.5, glow: 0x020a18 },
};

/** Plástico inyectado con grano fino. */
export function plastic(id: PlasticId, scale = 6): MeshPhysicalMaterial {
  const p = PLASTIC[id];
  return new MeshPhysicalMaterial({
    color: p.color, roughness: p.rough, metalness: 0, clearcoat: p.coat, clearcoatRoughness: 0.32,
    normalMap: repeated(relief("grain"), scale, scale), normalScale: new Vector2(0.09, 0.09),
    emissive: p.glow ?? 0x000000, envMapIntensity: 1,
  });
}

export const plasticColor = (id: PlasticId): number => PLASTIC[id].color;

/** Color liso satinado (cartuchos, mueble de arcade…). */
export function solid(color: number | Color, rough = 0.5, coat = 0.15): MeshPhysicalMaterial {
  return new MeshPhysicalMaterial({ color, roughness: rough, metalness: 0, clearcoat: coat, clearcoatRoughness: 0.4, normalMap: repeated(relief("grain"), 4, 4), normalScale: new Vector2(0.12, 0.12) });
}

/** Papel impreso. `gloss`: "film" detrás de una funda brillante · "print" cartón barnizado · "matte" folleto. */
export function print(map: Texture | null, gloss: "film" | "print" | "matte", side: Side = FrontSide): MeshPhysicalMaterial {
  const m = new MeshPhysicalMaterial({ map, color: 0xffffff, roughness: gloss === "matte" ? 0.62 : 0.55, metalness: 0, side });
  if (gloss === "film") {
    m.clearcoat = 1;
    m.clearcoatRoughness = 0.09;
    m.clearcoatNormalMap = relief("film");
    m.clearcoatNormalScale = new Vector2(0.1, 0.1);
  } else if (gloss === "print") {
    m.clearcoat = 0.55;
    m.clearcoatRoughness = 0.3;
    m.normalMap = repeated(relief("paper"), 5, 5);
    m.normalScale = new Vector2(0.05, 0.05);
  }
  return m;
}

/** Plástico transparente: casi invisible de frente, con brillos y orillas que sí se ven. */
export function clearPlastic(o: { tint?: number; base?: number; rim?: number; rough?: number; side?: Side; film?: boolean } = {}): MeshPhysicalMaterial {
  const m = new MeshPhysicalMaterial({
    color: o.tint ?? 0xcfd8df, roughness: o.rough ?? 0.05, metalness: 0, transparent: true, opacity: o.base ?? 0.05,
    depthWrite: false, side: o.side ?? FrontSide, envMapIntensity: 1.1,
  });
  if (o.film) {
    m.normalMap = relief("film");
    m.normalScale = new Vector2(0.12, 0.12);
  }
  const rim = (o.rim ?? 0.4).toFixed(3);
  // El brillo suma opacidad: con mezcla normal, los reflejos de algo transparente casi no se verían.
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace(
      "#include <opaque_fragment>",
      `float rbEdge = pow( 1.0 - saturate( abs( dot( normal, geometryViewDir ) ) ), 2.5 ) * ${rim};
       float rbSpec = max( totalSpecular.r, max( totalSpecular.g, totalSpecular.b ) );
       float rbBody = clamp( opacity + rbEdge, 0.0, 1.0 );
       float rbA = clamp( rbBody + rbSpec * 0.85, 0.0, 1.0 );
       outgoingLight = ( totalDiffuse * rbBody + totalSpecular ) / max( rbA, 0.001 );
       diffuseColor.a = rbA;
       #include <opaque_fragment>`,
    );
  };
  m.customProgramCacheKey = () => `rb-clear-${rim}-${o.film ? 1 : 0}`;
  return m;
}

// ---------- Discos ----------

const UNDER: Record<string, { base: number; k: number }> = {
  silver: { base: 0xc9ced6, k: 0.75 }, black: { base: 0x121216, k: 0.4 }, violet: { base: 0x8d8fb8, k: 0.7 }, gold: { base: 0xcdbf97, k: 0.7 }, blue: { base: 0x8f9fc4, k: 0.55 },
};

/** Añade la difracción de los surcos (el arcoíris radial) a un material metálico. El disco está en el plano XY local. */
function diffraction(m: MeshPhysicalMaterial, k: number, key: string) {
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vRbT; varying float vRbR;")
      .replace("#include <beginnormal_vertex>", "#include <beginnormal_vertex>\nvRbR = length( position.xy ); vRbT = normalMatrix * normalize( vec3( -position.y, position.x, 0.0 ) + vec3( 1e-6 ) );");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>
        varying vec3 vRbT; varying float vRbR;
        vec3 rbBump( vec3 x ) { vec3 y = 1.0 - x * x; return max( y, vec3( 0.0 ) ); }
        // Red de difracción simplificada (Jos Stam, GPU Gems): color según el ángulo entre luz, vista y surco.
        vec3 rbDiffract( vec3 L, vec3 V, vec3 N, vec3 T, float d ) {
          vec3 H = L + V;
          float u = dot( T, H ) * d;
          float w = dot( N, H );
          float e = 0.55 * u / max( w, 0.05 );
          float env = exp( - e * e * 0.012 );
          u = abs( u );
          vec3 c = vec3( 0.0 );
          for ( int n = 1; n < 8; n ++ ) {
            float y = 2.0 * u / float( n ) - 1.0;
            c += rbBump( vec3( 4.0 * ( y - 0.75 ), 4.0 * ( y - 0.5 ), 4.0 * ( y - 0.25 ) ) ) / ( 1.0 + float( n ) * 0.35 );
          }
          return c * env * max( dot( N, L ), 0.0 );
        }`)
      .replace("#include <opaque_fragment>", `
        {
          vec3 rbV = normalize( vViewPosition );
          vec3 rbN = normalize( normal );
          vec3 rbT = normalize( vRbT );
          vec3 rb = rbDiffract( normalize( vec3( -0.55, 0.65, 0.6 ) ), rbV, rbN, rbT, 5.2 ) * 0.9;
          rb += rbDiffract( normalize( vec3( 0.8, 0.1, 0.55 ) ), rbV, rbN, rbT, 5.2 ) * 0.7;
          rb += rbDiffract( normalize( vec3( -0.2, -0.7, 0.7 ) ), rbV, rbN, rbT, 5.2 ) * 0.35;
          outgoingLight += rb * ${k.toFixed(3)} * smoothstep( 0.18, 0.24, vRbR );
        }
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => `rb-disc-${key}`;
}

/** Cara grabada del disco. */
export function discUnder(kind: string): MeshPhysicalMaterial {
  const u = UNDER[kind] ?? UNDER.silver;
  const m = new MeshPhysicalMaterial({ color: u.base, metalness: 0.9, roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.03, side: DoubleSide });
  diffraction(m, u.k, `u${kind}`);
  return m;
}

/** Cara impresa: tinta mate-satinada con una capa fina de barniz. */
export function discLabel(map: Texture): MeshPhysicalMaterial {
  return new MeshPhysicalMaterial({ map, transparent: true, alphaTest: 0.02, metalness: 0.12, roughness: 0.34, clearcoat: 0.7, clearcoatRoughness: 0.12, side: DoubleSide });
}

/** Sombra suave dibujada (para lo que flota dentro del estuche). */
export function softShadow(): CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const r = g.createRadialGradient(64, 64, 6, 64, 64, 64);
  r.addColorStop(0, "rgba(0,0,0,.62)");
  r.addColorStop(0.55, "rgba(0,0,0,.28)");
  r.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  return new CanvasTexture(c);
}

/** Libera los relieves compartidos (al cerrar el motor). */
export function disposeShared() {
  cache.forEach((t) => t.dispose());
  cache.clear();
}
