// Motor de la caja 3D: una sola escena WebGL que se muda entre la ficha y el visor. Dibuja solo cuando
// algo se mueve (en reposo no gasta GPU) y baja la calidad si el equipo no alcanza.
import {
  Color, CustomBlending, DirectionalLight, DoubleSide, Group, MathUtils, Mesh, NeutralToneMapping, Object3D, OneFactor, OrthographicCamera, PCFShadowMap, PerspectiveCamera, PlaneGeometry, Quaternion,
  Scene, ShaderMaterial, SRGBColorSpace, Vector2, Vector3, WebGLRenderer, WebGLRenderTarget, ZeroFactor, type Texture,
} from "three";
import { frameTime } from "../refresh";
import { build, forgetImages, type BoxInput, type Built } from "./build";
import { disposeShared, studio } from "./materials";

const HERO_YAW = 0.5, HERO_PITCH = 0.1;
const TAU = Math.PI * 2;

/** Resorte amortiguado: llega suave a su destino, con un rebote apenas visible. */
class Spring {
  v: number;
  to: number;
  vel = 0;
  constructor(v: number, private k = 90, private c = 16) { this.v = this.to = v; }
  step(dt: number) {
    // Pasos cortos para que sea estable aunque se pierdan cuadros.
    const n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n;
    for (let i = 0; i < n; i++) { this.vel += (this.k * (this.to - this.v) - this.c * this.vel) * h; this.v += this.vel * h; }
    return !this.rest;
  }
  get rest() { return Math.abs(this.to - this.v) < 0.0004 && Math.abs(this.vel) < 0.002; }
  set(v: number) { this.v = this.to = v; this.vel = 0; }
}

/** Lo que se dibuja en el piso se desvanece antes de la orilla del lienzo (si no, se vería el corte del rectángulo). */
const EDGE = `uniform vec2 res; float edge(){ vec2 p = gl_FragCoord.xy / res;
  return smoothstep( 0.0, 0.3, min( p.x, 1.0 - p.x ) ) * smoothstep( 0.0, 0.2, p.y ); }`;

/** Sombra de contacto: se mira el modelo desde abajo, se guarda qué tan cerca está del piso y se difumina. */
class Contact {
  readonly plane: Mesh;
  private a: WebGLRenderTarget;
  private b: WebGLRenderTarget;
  private cam: OrthographicCamera;
  private depth: ShaderMaterial;
  private blur: ShaderMaterial;
  private quad: Mesh;
  private quadScene = new Scene();
  private quadCam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  constructor(size: number, res: number) {
    this.a = new WebGLRenderTarget(res, res, { depthBuffer: true });
    this.b = new WebGLRenderTarget(res, res, { depthBuffer: false });
    this.cam = new OrthographicCamera(-size / 2, size / 2, size / 2, -size / 2, 0, 1.5);
    this.cam.rotation.x = Math.PI / 2;
    this.depth = new ShaderMaterial({
      side: DoubleSide, depthWrite: true, depthTest: true, blending: CustomBlending, blendSrc: OneFactor, blendDst: ZeroFactor,
      vertexShader: "varying float vD;\nvoid main(){\nvec3 transformed = position;\n#include <project_vertex>\nvD = gl_Position.z * 0.5 + 0.5;\n}",
      fragmentShader: "varying float vD; void main(){ float s = 1.0 - clamp( vD, 0.0, 1.0 ); gl_FragColor = vec4( 0.0, 0.0, 0.0, s * s * 0.95 ); }",
    });
    this.blur = new ShaderMaterial({
      uniforms: { t: { value: null }, d: { value: new Vector2() } }, depthTest: false, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: ZeroFactor,
      vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }",
      fragmentShader: `uniform sampler2D t; uniform vec2 d; varying vec2 vUv; void main(){
        float s = 0.0;
        s += texture2D( t, vUv - 4.0 * d ).a * 0.051; s += texture2D( t, vUv - 3.0 * d ).a * 0.0918; s += texture2D( t, vUv - 2.0 * d ).a * 0.12245;
        s += texture2D( t, vUv - 1.0 * d ).a * 0.1531; s += texture2D( t, vUv ).a * 0.1633; s += texture2D( t, vUv + 1.0 * d ).a * 0.1531;
        s += texture2D( t, vUv + 2.0 * d ).a * 0.12245; s += texture2D( t, vUv + 3.0 * d ).a * 0.0918; s += texture2D( t, vUv + 4.0 * d ).a * 0.051;
        gl_FragColor = vec4( 0.0, 0.0, 0.0, s ); }`,
    });
    this.quad = new Mesh(new PlaneGeometry(2, 2), this.blur);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
    const m = new ShaderMaterial({
      uniforms: { t: { value: this.a.texture }, k: { value: 0.75 }, res: { value: new Vector2(1, 1) } }, transparent: true, depthWrite: false,
      vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }",
      fragmentShader: `${EDGE} uniform sampler2D t; uniform float k; varying vec2 vUv; void main(){ gl_FragColor = vec4( 0.0, 0.0, 0.0, texture2D( t, vUv ).a * k * edge() ); }`,
    });
    this.plane = new Mesh(new PlaneGeometry(size, size), m);
    this.plane.rotation.x = -Math.PI / 2;
    // La cámara mira hacia arriba: la imagen queda volteada en z respecto al piso.
    this.plane.scale.y = -1;
    m.side = DoubleSide;
    this.plane.renderOrder = -1;
  }
  set strength(v: number) { (this.plane.material as ShaderMaterial).uniforms.k.value = v; }
  render(r: WebGLRenderer, scene: Scene, model: Object3D, floor: number) {
    this.plane.position.y = floor;
    this.cam.position.set(0, floor, 0);
    const env = scene.environment, sh = r.shadowMap.autoUpdate;
    scene.environment = null;
    r.shadowMap.autoUpdate = false;
    this.plane.visible = false;
    const hidden = scene.children.filter((o) => o !== model && o.visible);
    hidden.forEach((o) => { o.visible = false; });
    scene.overrideMaterial = this.depth;
    model.visible = true;
    r.setRenderTarget(this.a);
    r.clear();
    r.render(scene, this.cam);
    scene.overrideMaterial = null;
    hidden.forEach((o) => { o.visible = true; });
    this.plane.visible = true;
    for (const px of [2.6, 1.1]) {
      const s = px / this.a.width;
      this.pass(r, this.a, this.b, s, 0);
      this.pass(r, this.b, this.a, 0, s);
    }
    r.setRenderTarget(null);
    scene.environment = env;
    r.shadowMap.autoUpdate = sh;
  }
  private pass(r: WebGLRenderer, from: WebGLRenderTarget, to: WebGLRenderTarget, x: number, y: number) {
    this.blur.uniforms.t.value = from.texture;
    (this.blur.uniforms.d.value as Vector2).set(x, y);
    r.setRenderTarget(to);
    r.clear();
    r.render(this.quadScene, this.quadCam);
  }
  dispose() {
    this.a.dispose(); this.b.dispose(); this.depth.dispose(); this.blur.dispose();
    this.quad.geometry.dispose(); this.plane.geometry.dispose(); (this.plane.material as ShaderMaterial).dispose();
  }
}

export interface StageState { open: boolean; canOpen: boolean; arcade: boolean; ready: boolean; face: "front" | "back" }
export interface HostOptions {
  /** Visor a pantalla completa: rueda para acercar, gira solo y no regresa a su lugar. */
  viewer: boolean;
  onState?: (s: StageState) => void;
  /** Se perdió la tarjeta de video. Este motor ya no sirve: hay que pedir otro con `getStage`. */
  onFail?: () => void;
}
/** Un lugar donde se ve la caja (ficha, visor o vitrina). Cada uno recuerda la suya, porque el lienzo es uno solo. */
interface Host { el: HTMLElement; o: HostOptions; dark: boolean; input: BoxInput | null }

/** Charco de luz en el piso: separa las cajas negras del fondo oscuro y deja ver la sombra. */
function pool(size: number): Mesh<PlaneGeometry, ShaderMaterial> {
  const m = new Mesh(new PlaneGeometry(size, size), new ShaderMaterial({
    uniforms: { c: { value: new Color(0xffffff) }, k: { value: 0.2 }, res: { value: new Vector2(1, 1) } }, transparent: true, depthWrite: false,
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }",
    fragmentShader: `${EDGE} uniform vec3 c; uniform float k; varying vec2 vUv;
      // Ruido mínimo para que el degradado no haga franjas.
      float n( vec2 p ) { return fract( sin( dot( p, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ); }
      void main(){ float r = length( vUv ); float a = pow( max( 0.0, 1.0 - r ), 2.2 ) * k * edge(); a += ( n( gl_FragCoord.xy ) - 0.5 ) / 255.0 * step( 0.004, a ); gl_FragColor = vec4( c, a ); #include <colorspace_fragment>
      }`.replace("gl_FragColor = vec4( c, a ); #include", "gl_FragColor = vec4( c, a );\n#include"),
  }));
  m.rotation.x = -Math.PI / 2;
  m.renderOrder = -2;
  return m;
}

const still = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

export class BoxStage {
  readonly canvas = document.createElement("canvas");
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera(24, 1, 0.1, 60);
  private holder = new Group();
  private env: Texture;
  private contact: Contact;
  private glow = pool(9);
  private key: DirectionalLight;
  private built: Built | null = null;
  private scale = 1;
  private hosts: Host[] = [];
  private ro: ResizeObserver;
  private raf = 0;
  private last = 0;
  private token = 0;
  private currentId = "";
  /** Lo que se está mostrando (o armando), para no volver a armar lo mismo. */
  private shown = "";
  private gone = false;
  private listeners: (() => void)[] = [];

  // Pose.
  private yaw = HERO_YAW;
  private yawVel = 0;
  private pitch = HERO_PITCH;
  private pitchVel = 0;
  private open = new Spring(0, 46, 13);
  private lift = new Spring(0, 38, 11);
  private zoom = new Spring(1, 120, 20);
  private px = new Spring(0, 60, 14);
  private py = new Spring(0, 60, 14);
  private enter = new Spring(1, 34, 10);
  private spin = 0;
  private spinVel = 0;
  private face: "front" | "back" = "front";
  private drag: { x: number; y: number; id: number; t: number; media: boolean; t0: number; far: number } | null = null;
  private touched = 0;
  /** Va de regreso a su mejor ángulo sin esperar (al voltearla). */
  private homing = false;
  private stick = { x: 0, y: 0, z: 0 };

  // Calidad adaptable.
  private dpr = Math.min(window.devicePixelRatio || 1, 2);
  private slow = 0;
  private frames = 0;
  private refit = false;

  constructor() {
    this.renderer = new WebGLRenderer({ canvas: this.canvas, alpha: true, antialias: true });
    if (!this.renderer.getContext()) throw new Error("sin WebGL");
    const r = this.renderer;
    r.outputColorSpace = SRGBColorSpace;
    r.toneMapping = NeutralToneMapping;
    r.toneMappingExposure = 1;
    r.setClearColor(0x000000, 0);
    r.shadowMap.enabled = true;
    r.shadowMap.type = PCFShadowMap;
    this.canvas.className = "box3d-canvas";
    this.env = studio(r);
    this.scene.environment = this.env;
    this.scene.environmentIntensity = 0.92;
    this.key = new DirectionalLight(0xffffff, 1.35);
    this.key.position.set(-2.6, 3.6, 5);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(1024, 1024);
    const c = this.key.shadow.camera;
    c.left = c.bottom = -2.6; c.right = c.top = 2.6; c.near = 1; c.far = 14;
    this.key.shadow.bias = -0.0006;
    this.key.shadow.normalBias = 0.012;
    this.key.shadow.radius = 5;
    this.scene.add(this.key, this.holder);
    this.contact = new Contact(7, 256);
    this.scene.add(this.contact.plane, this.glow);
    // Cambiar el tamaño borra el lienzo: se vuelve a dibujar en el momento para que no parpadee.
    this.ro = new ResizeObserver(() => { this.resize(); this.draw(); this.wake(); });
    this.canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); this.lost(); });
    this.bind();
  }

  // ---------- Montaje ----------

  attach(el: HTMLElement, o: HostOptions) {
    this.hosts = this.hosts.filter((h) => h.el !== el);
    this.hosts.push({ el, o, dark: true, input: null });
    this.mount();
  }
  detach(el: HTMLElement) {
    this.hosts = this.hosts.filter((h) => h.el !== el);
    this.mount();
  }
  get attached() { return this.hosts.length > 0; }
  /** Dónde está montada ahora (el visor se pone encima de la ficha). */
  get element(): HTMLElement | null { return this.host?.el ?? null; }
  private get host() { return this.hosts[this.hosts.length - 1] ?? null; }
  private mount() {
    this.ro.disconnect();
    const h = this.host;
    if (!h) { this.canvas.remove(); cancelAnimationFrame(this.raf); this.raf = 0; return; }
    if (this.canvas.parentElement !== h.el) h.el.appendChild(this.canvas);
    this.ro.observe(h.el);
    if (!h.o.viewer) this.zoom.to = 1;
    this.touched = performance.now();
    this.resize();
    // Al cerrar la vitrina (u otro lugar), la ficha recupera su caja.
    if (h.input && h.input.id !== this.currentId) this.clear();
    this.paintFloor();
    this.sync();
    this.draw();
    this.wake();
    this.emit();
  }
  /** Quita la caja que se está viendo. */
  private clear() {
    this.token++;
    this.shown = this.currentId = "";
    this.holder.clear();
    this.built?.dispose();
    this.built = null;
    this.renderer.clear();
  }
  /** Arma la caja del lugar que está al frente, si no es la que ya se ve. */
  private sync() {
    const input = this.host?.input;
    if (!input) return;
    const key = JSON.stringify(input);
    if (key === this.shown) return;
    this.shown = key;
    this.load(input).catch((e) => { if (this.shown === key) this.shown = ""; console.warn("Caja 3D:", e); });
  }
  private resize() {
    const el = this.host?.el;
    if (!el) return;
    const w = Math.max(1, el.clientWidth), h = Math.max(1, el.clientHeight);
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(w, h, false);
    for (const m of [this.glow, this.contact.plane]) this.renderer.getDrawingBufferSize((m.material as ShaderMaterial).uniforms.res.value as Vector2);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }
  private get canOpen() { const m = this.built; return !!m && (!!m.model.media || m.spec.kind === "cabinet"); }
  private emit() {
    const m = this.built;
    this.host?.o.onState?.({ open: this.open.to > 0.5, canOpen: this.canOpen, arcade: m?.spec.kind === "cabinet", ready: !!m, face: this.face });
  }
  /** El sistema quitó la tarjeta de video (se reinició el controlador, se suspendió el equipo…). */
  private lost() {
    if (this.gone) return;
    const hs = this.hosts;
    forget(this);
    this.dispose();
    hs.forEach((h) => h.o.onFail?.());
  }

  /** Tema claro u oscuro del lugar `el`: en el oscuro el piso recibe un poco de luz del color del juego. */
  setDark(el: HTMLElement, dark: boolean) {
    const h = this.hosts.find((x) => x.el === el);
    if (!h) return;
    h.dark = dark;
    if (h !== this.host) return;
    this.paintFloor();
    this.wake();
  }
  private paintFloor() {
    const u = this.glow.material.uniforms, dark = this.host?.dark ?? true;
    const c = new Color(this.built?.pal.vivid ?? 0xffffff);
    (u.c.value as Color).copy(c.lerp(new Color(0xffffff), dark ? 0.55 : 0.35));
    u.k.value = dark ? 0.3 : 0.28;
  }

  /** Caja que debe mostrar el lugar `el`. Si hay otro encima, se arma cuando le toque. */
  show(el: HTMLElement, input: BoxInput) {
    const h = this.hosts.find((x) => x.el === el);
    if (!h) return;
    const first = !h.input;
    h.input = input;
    if (h !== this.host) return;
    // Recién montado: que no se asome la caja que tenía el lugar anterior.
    if (first && this.currentId && input.id !== this.currentId) { this.clear(); this.emit(); }
    this.sync();
  }

  /** Cambia de juego (o completa el mismo con su lomo, disco… sin mover la pose). */
  private async load(o: BoxInput) {
    const t = ++this.token;
    const same = o.id === this.currentId;
    const b = await build(o, this.renderer, still());
    if (t !== this.token) { b.dispose(); return; }
    const old = this.built;
    this.currentId = o.id;
    this.built = b;
    this.canvas.dataset.game = o.id;
    const { model } = b;
    this.holder.clear();
    if (old) old.dispose();
    this.scale = 2 / Math.max(model.closed.w, model.closed.h);
    model.root.scale.setScalar(this.scale);
    this.holder.add(model.root);
    if (model.media) this.holder.add(model.media.object);
    if (!same) {
      this.open.set(0); this.lift.set(0); this.spin = 0; this.spinVel = 0; this.zoom.set(1);
      this.face = "front";
      this.homing = false;
      this.yawVel = this.pitchVel = 0;
      this.pitch = HERO_PITCH;
      // Entra girando desde el lomo.
      this.yaw = still() ? HERO_YAW : HERO_YAW - 2.1;
      this.enter.set(still() ? 1 : 0);
      this.enter.to = 1;
      this.touched = performance.now();
    }
    this.paintFloor();
    this.place();
    this.wake();
    this.emit();
    // Prepara los programas de GPU antes del primer cuadro para que no haya tirón al entrar.
    try { await this.renderer.compileAsync(this.scene, this.camera); } catch { /* se compilan al dibujar */ }
    this.wake();
  }

  // ---------- Acciones ----------

  setOpen(v: boolean) {
    if (!this.built) return;
    if (v && this.face === "back") this.face = "front";
    this.open.to = v ? 1 : 0;
    if (!v) this.lift.to = 0;
    this.touched = performance.now();
    this.yaw = MathUtils.euclideanModulo(this.yaw + Math.PI, TAU) - Math.PI;
    this.wake();
    this.emit();
  }
  toggleOpen() { this.setOpen(this.open.to < 0.5); }
  flip() {
    if (this.open.to > 0.5) this.setOpen(false);
    else this.turnTo(this.face === "front" ? "back" : "front");
  }
  /** Gira hasta mostrar la portada o la contraportada. */
  turnTo(face: "front" | "back") {
    if (this.open.to > 0.5) this.setOpen(false);
    this.face = face;
    this.yawVel = this.pitchVel = 0;
    this.homing = true;
    this.touched = performance.now();
    this.wake();
    this.emit();
  }
  /** Gira con las flechas del teclado. */
  nudge(dx: number, dy = 0) {
    this.homing = false;
    this.yawVel += dx * 2.4;
    this.pitchVel += dy * 1.8;
    this.touched = performance.now();
    this.wake();
  }
  /** Palanca derecha del control: giro continuo; los gatillos acercan. */
  setStick(x: number, y: number, z = 0) { this.stick = { x, y, z }; if (x || y || z) { this.touched = performance.now(); this.wake(); } }
  zoomBy(k: number) { this.zoom.to = MathUtils.clamp(this.zoom.to * k, 0.8, 3.2); this.touched = performance.now(); this.wake(); }

  private bind() {
    const c = this.canvas;
    c.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      c.setPointerCapture(e.pointerId);
      this.drag = { x: e.clientX, y: e.clientY, id: e.pointerId, t: performance.now(), media: this.overMedia(e), t0: performance.now(), far: 0 };
      this.yawVel = this.pitchVel = 0;
      this.homing = false;
      c.classList.add("grab");
    });
    c.addEventListener("pointermove", (e) => {
      const d = this.drag;
      if (!d) return;
      const now = performance.now(), dt = Math.max(1, now - d.t) / 1000;
      const dx = e.clientX - d.x, dy = e.clientY - d.y;
      d.x = e.clientX; d.y = e.clientY; d.t = now;
      d.far += Math.abs(dx) + Math.abs(dy);
      if (d.media) {
        this.spinVel = this.spinVel * 0.6 + (dx * 0.012 / dt) * 0.4;
        this.spin += dx * 0.012;
      } else {
        const k = 0.0085 / Math.sqrt(this.zoom.v);
        this.yaw += dx * k;
        this.pitch = MathUtils.clamp(this.pitch + dy * k, -1.15, 1.15);
        this.yawVel = this.yawVel * 0.55 + ((dx * k) / dt) * 0.45;
        this.pitchVel = this.pitchVel * 0.55 + ((dy * k) / dt) * 0.45;
      }
      this.touched = now;
      this.wake();
    });
    const end = (e: PointerEvent) => {
      if (!this.drag) return;
      if (performance.now() - this.drag.t > 90) this.yawVel = this.pitchVel = 0;
      // Un clic sin arrastrar abre o cierra la caja.
      const click = e.type === "pointerup" && this.drag.far < 6 && performance.now() - this.drag.t0 < 400;
      this.drag = null;
      if (click && this.canOpen) this.toggleOpen();
      this.touched = performance.now();
      c.classList.remove("grab");
      this.wake();
    };
    c.addEventListener("pointerup", end);
    c.addEventListener("pointercancel", end);
    c.addEventListener("wheel", (e) => {
      if (!this.host?.o.viewer) return;
      e.preventDefault();
      this.zoomBy(Math.exp(-e.deltaY * 0.0014));
    }, { passive: false });
    // La caja sigue un poco al mouse, aunque no esté encima de ella.
    const on = (t: Window | Document, n: string, f: (e: Event) => void) => { t.addEventListener(n, f, { passive: true }); this.listeners.push(() => t.removeEventListener(n, f)); };
    on(window, "pointermove", (ev) => {
      if (!this.host || still()) return;
      const e = ev as PointerEvent;
      this.px.to = (e.clientX / window.innerWidth) * 2 - 1;
      this.py.to = (e.clientY / window.innerHeight) * 2 - 1;
      this.wake();
    });
    on(document, "visibilitychange", () => { if (!document.hidden) this.wake(); });
    on(window, "focus", () => this.wake());
  }

  private overMedia(e: PointerEvent): boolean {
    const m = this.built?.model.media;
    if (!m || this.lift.v < 0.6 || m.kind !== "disc") return false;
    const r = this.canvas.getBoundingClientRect();
    const p = m.object.getWorldPosition(new Vector3()).project(this.camera);
    const x = r.left + ((p.x + 1) / 2) * r.width, y = r.top + ((1 - p.y) / 2) * r.height;
    const edge = new Vector3(m.w / 2, 0, 0).applyMatrix4(m.object.matrixWorld).project(this.camera);
    const rad = Math.abs(((edge.x - p.x) / 2) * r.width);
    return Math.hypot(e.clientX - x, e.clientY - y) < rad;
  }

  // ---------- Cuadro a cuadro ----------

  wake() {
    if (this.raf || !this.host || !this.built || document.hidden) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  private frame = (now: number) => {
    this.raf = 0;
    if (!this.host || !this.built || document.hidden) return;
    const real = now - this.last;
    const dt = Math.min(0.05, Math.max(0.001, real / 1000));
    this.last = now;
    if (this.refit) { this.refit = false; this.resize(); }
    const busy = this.step(dt, now);
    this.draw();
    if (busy) {
      this.tune(real);
      this.raf = requestAnimationFrame(this.frame);
    }
  };

  private draw() {
    if (!this.built || !this.host) return;
    this.place();
    this.contact.render(this.renderer, this.scene, this.holder, this.floor);
    this.renderer.render(this.scene, this.camera);
  }

  /** Si varios cuadros seguidos van lentos, baja la resolución y luego quita la sombra propia. */
  private tune(ms: number) {
    if (++this.frames < 12) return;
    this.slow = this.slow * 0.94 + (ms > Math.max(30, frameTime() * 1.6) ? 1 : 0) * 0.06;
    if (this.slow < 0.6) return;
    this.slow = 0;
    this.frames = 0;
    if (this.dpr > 1) this.dpr = 1;
    else if (this.key.castShadow) { this.key.castShadow = false; }
    else if (this.dpr > 0.65) this.dpr = 0.65;
    // El cambio se hace al empezar el siguiente cuadro (ahora borraría el que se acaba de dibujar).
    this.refit = true;
  }

  private step(dt: number, now: number): boolean {
    const calm = still();
    const m = this.built!.model;
    let busy = false;
    const idle = (now - this.touched) / 1000;
    const viewer = !!this.host?.o.viewer;

    if (this.stick.x || this.stick.y || this.stick.z) {
      this.yaw += this.stick.x * dt * 3;
      this.pitch = MathUtils.clamp(this.pitch + this.stick.y * dt * 2.2, -1.15, 1.15);
      if (this.stick.z) this.zoom.to = MathUtils.clamp(this.zoom.to * Math.exp(this.stick.z * dt * 1.2), 0.8, 3.2);
      this.touched = now;
      this.homing = false;
      busy = true;
    }
    if (!this.drag) {
      // Inercia al soltar.
      if (Math.abs(this.yawVel) > 0.01 || Math.abs(this.pitchVel) > 0.01) {
        this.yaw += this.yawVel * dt;
        this.pitch = MathUtils.clamp(this.pitch + this.pitchVel * dt, -1.15, 1.15);
        const f = Math.exp(-2.6 * dt);
        this.yawVel *= f; this.pitchVel *= f;
        busy = true;
      }
      const opened = this.open.to > 0.5;
      // Regresa a su mejor ángulo (en el visor se queda donde la dejaron, salvo al abrir o voltear).
      const wait = opened ? 1.4 : viewer ? 5 : 1.6;
      if (idle > wait || this.homing || this.enter.v < 0.999) {
        const home = opened ? (m.media ? 0.16 : 0) : (this.face === "back" ? Math.PI - HERO_YAW * 0.9 : HERO_YAW);
        const near = home + Math.round((this.yaw - home) / TAU) * TAU;
        const k = 1 - Math.exp(-dt * (this.homing ? 6 : this.enter.v < 0.999 ? 3.4 : 2.6));
        const dy = near - this.yaw, dp = (opened ? 0.26 : HERO_PITCH) - this.pitch;
        this.yaw += dy * k;
        this.pitch += dp * k;
        if (Math.abs(dy) > 0.0015 || Math.abs(dp) > 0.0015) busy = true; else this.homing = false;
      }
    } else busy = true;

    const lifted = this.open.v > 0.62 && this.open.to > 0.5;
    this.lift.to = lifted ? 1 : 0;
    // Al cerrar, el disco baja antes que la tapa.
    const hold = this.open.to < 0.5 && this.lift.v > 0.25;
    for (const s of [this.zoom, this.px, this.py, this.enter, this.lift]) busy = s.step(dt) || busy;
    if (hold) busy = true; else busy = this.open.step(dt) || busy;

    // El disco gira despacio mientras flota.
    if (this.lift.v > 0.02 && m.media) {
      if (m.media.kind === "disc") {
        const want = this.lift.to ? 0.7 : 0;
        this.spinVel += (want - this.spinVel) * (1 - Math.exp(-dt * 0.9));
        this.spin += this.spinVel * dt;
      }
      if (idle < 40) busy = true;
    }
    if (m.tick && idle < 90) busy = m.tick(now, dt) || busy;
    // Vaivén suave los primeros segundos sin tocarla; después descansa y deja de dibujar.
    if (!calm && idle < 24 && !this.drag) busy = true;
    return busy;
  }

  private floor = -1.05;
  private q = new Quaternion();
  private q2 = new Quaternion();
  private v = new Vector3();
  private v2 = new Vector3();

  private place() {
    const b = this.built;
    if (!b) return;
    const { model } = b, S = this.scale;
    const now = performance.now(), idle = (now - this.touched) / 1000;
    const arcade = b.spec.kind === "cabinet";
    const o = MathUtils.clamp(this.open.v, 0, 1.04), e = this.enter.v;
    const sway = still() ? 0 : MathUtils.smoothstep(idle, 1.8, 4) * (1 - MathUtils.smoothstep(idle, 18, 24));
    const tt = now / 1000;
    const yaw = this.yaw + this.px.v * 0.13 + Math.sin(tt * 0.7) * 0.07 * sway;
    let pitch = this.pitch + this.py.v * 0.06 + Math.sin(tt * 0.53) * 0.018 * sway;
    if (arcade) pitch = MathUtils.clamp(pitch, -0.05, 0.5);
    this.holder.rotation.set(pitch, yaw, 0, "XYZ");
    this.holder.position.y = (arcade ? 0 : Math.sin(tt * 0.9) * 0.012 * sway) + (1 - e) * 0.12;
    this.holder.scale.setScalar(0.82 + 0.18 * e);

    model.setOpen(MathUtils.clamp(o, 0, 1));
    const k = arcade ? 0 : MathUtils.clamp(o, 0, 1);
    model.root.position.set(-model.opened.cx * S * k, -model.opened.cy * S * k, 0);

    // Disco o cartucho: de su lugar a flotar enfrente.
    if (model.media && model.rest && model.show) {
      const l = MathUtils.clamp(this.lift.v, 0, 1.1), obj = model.media.object;
      obj.visible = o > 0.01;
      model.root.updateMatrixWorld(true);
      const inv = this.holder.matrixWorld.clone().invert();
      this.holder.updateMatrixWorld(true);
      inv.copy(this.holder.matrixWorld).invert();
      model.rest.getWorldPosition(this.v).applyMatrix4(inv);
      model.show.getWorldPosition(this.v2).applyMatrix4(inv);
      const carton = b.spec.kind === "carton";
      if (carton) {
        // Sale derecho por la boca y luego se acomoda a un lado.
        const out = MathUtils.smoothstep(l, 0, 0.5), go = MathUtils.smoothstep(l, 0.42, 1);
        const right = b.spec.open === "right";
        const travel = ((right ? model.media.w : model.media.h) + 16) * S;
        const x = this.v.x + (right ? travel * out : 0), y = this.v.y + (right ? 0 : travel * out);
        obj.position.set(MathUtils.lerp(x, this.v2.x, go), MathUtils.lerp(y, this.v2.y, go), MathUtils.lerp(this.v.z, this.v2.z, go));
        this.q.setFromEuler(model.rest.rotation); this.q2.setFromEuler(model.show.rotation);
        obj.quaternion.slerpQuaternions(this.q, this.q2, go);
        obj.scale.setScalar(S * MathUtils.lerp(1, model.show.scale.x, go));
      } else {
        const s = MathUtils.smoothstep(l, 0, 1) + Math.max(0, l - 1);
        obj.position.lerpVectors(this.v, this.v2, s);
        obj.position.y += Math.sin(Math.min(1, l) * Math.PI) * 0.1;
        this.q.setFromEuler(model.rest.rotation); this.q2.setFromEuler(model.show.rotation);
        obj.quaternion.slerpQuaternions(this.q, this.q2, s);
        obj.scale.setScalar(S * MathUtils.lerp(1, model.show.scale.x, s));
      }
      if (l > 0.02) obj.position.y += Math.sin(tt * 1.3) * 0.012 * l;
      if (model.media.kind === "disc") obj.rotateZ(-this.spin);
    }

    // Cámara: encuadra la caja cerrada o abierta.
    const c = model.closed, op = model.opened;
    const w = MathUtils.lerp(c.w * 0.96 + c.d * 0.62, op.w, o) * S, h = MathUtils.lerp(c.h + c.d * 0.34, op.h * (arcade ? 1 : 1.1), o) * S;
    const tan = Math.tan((this.camera.fov * Math.PI) / 360);
    const margin = arcade ? 1.06 : MathUtils.lerp(1.2, 1.1, o);
    const dist = (Math.max(h / (2 * tan), w / (2 * tan * this.camera.aspect)) * margin) / this.zoom.v + (c.d * S) / 2 + (arcade ? 0 : 0.3 * o);
    const cy = arcade ? MathUtils.lerp(0, op.cy * S, o) : 0;
    this.camera.position.set(0, cy + dist * 0.07 * (1 - o * (arcade ? 0.6 : 0)), dist);
    this.camera.lookAt(0, cy, 0);
    // El piso baja si la caja está muy inclinada, para que la sombra no la atraviese.
    const hh = (c.h * S) / 2, dd = ((k > 0.5 ? c.w : c.d) * S) / 2;
    this.floor = -(hh * Math.cos(pitch) + dd * Math.abs(Math.sin(pitch))) - (arcade ? 0.002 : 0.07);
    this.contact.strength = arcade ? 0.9 : 0.72;
    this.glow.position.y = this.floor - 0.004;
  }

  // ---------- Cierre ----------

  /** Suelta la GPU por completo (al abrir un juego o tras un rato sin usarse). */
  dispose() {
    this.gone = true;
    this.hosts = [];
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.token++;
    this.ro.disconnect();
    this.listeners.forEach((f) => f());
    this.built?.dispose();
    this.built = null;
    this.contact.dispose();
    this.glow.geometry.dispose();
    this.glow.material.dispose();
    this.env.dispose();
    disposeShared();
    forgetImages();
    this.canvas.remove();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}

let stage: BoxStage | null = null;
let broken = false;
let worked = false;
/** Cuándo falló la tarjeta de video. (Con la fecha: el otro reloj se detiene al suspender el equipo.) */
let troubles: number[] = [];
let timer = 0;

/** Al suspender y volver es normal perderla una vez. Si falla varias veces seguidas, ya no se insiste. */
function trouble() {
  const now = Date.now();
  troubles = [...troubles.filter((t) => now - t < 120000), now];
  if (troubles.length > 3) broken = true;
}

/** El motor `s` se quedó sin tarjeta de video: el próximo que lo pida estrena uno. */
function forget(s: BoxStage) {
  if (stage === s) stage = null;
  trouble();
}
/** ¿Vale la pena volver a pedir el motor? */
export const mayRecover = () => !broken;

/** El motor compartido. Lanza un error si el equipo no tiene WebGL 2. */
export function getStage(): BoxStage {
  window.clearTimeout(timer);
  if (broken) throw new Error("sin WebGL");
  if (!stage) {
    // Si antes sí funcionaba, quizá la tarjeta todavía no despierta: se puede volver a intentar.
    try { stage = new BoxStage(); worked = true; } catch (e) { if (worked) trouble(); else broken = true; throw e; }
  }
  return stage;
}

/** Avisa que nadie lo usa: si en un minuto nadie lo pide, se libera la GPU. */
export function idleStage() {
  window.clearTimeout(timer);
  timer = window.setTimeout(() => { if (stage && !stage.attached) { stage.dispose(); stage = null; } }, 60000);
}

/** Libera la GPU ya mismo (al abrir un juego). */
export function releaseStage() {
  window.clearTimeout(timer);
  if (stage) { stage.dispose(); stage = null; }
}
