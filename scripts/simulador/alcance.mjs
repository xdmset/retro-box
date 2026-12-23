// Revisa que con el control se pueda llegar a todos los botones de cada pantalla, en varios tamaños de ventana.
//   NODE_PATH=<carpeta de Playwright>/node_modules node scripts/simulador/alcance.mjs [palabras]   (con `npm run simulador` corriendo)
// Desde cada elemento prueba las cuatro direcciones y luego recorre ese mapa a partir del foco inicial.
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");

const sizes = { "1024×600": { width: 1024, height: 600 }, "1280×800": { width: 1280, height: 800 }, "1366×768": { width: 1366, height: 768 }, "1920×1080": { width: 1920, height: 1080 }, "2560×1440": { width: 2560, height: 1440 } };
const click = (sel, text) => (page) => page.evaluate(([s, t]) => {
  const l = [...document.querySelectorAll(s)];
  l.find((x) => x.textContent.includes(t) || x.getAttribute("aria-label")?.includes(t)).click();
}, [sel, text]);
/** El juego en línea con código solo existe en PS1. */
const online = async (page) => {
  const title = await page.evaluate(() => { const d = window.guardado(); return d.library.find((g) => g.system === "ps1" && (d.meta[g.id]?.players ?? 2) > 1).title; });
  await page.fill("#search", title);
  await page.locator(".grid-scroll [data-game-id]").first().click();
  await page.locator(".game-info .btn", { hasText: "Jugar en línea" }).click();
  await page.waitForSelector(".online-tabs");
};
/** Nombre, dirección en el simulador y qué hacer antes de revisar. */
const screens = [
  ["Biblioteca", "s=library"], ["Biblioteca en lista", "s=library&v=list"], ["Biblioteca en estante", "s=library&v=shelf"], ["Filtros", "s=filters"],
  ["Ajustes", "s=settings"], ["Diario", "s=journal"], ["Ficha 3D", "s=game&g=g00&box=3d"], ["Ficha 2D", "s=game&g=g05&box=2d"], ["Visor", "s=viewer&g=g00"],
  ["Opciones del juego", "s=game&g=g00", click(".game-info .btn", "Opciones")], ["En línea", "s=library", online], ["Guía de BIOS", "s=guide"], ["Salir", "s=power"],
  ["Consolas", "s=library", click(".rails button", "Consolas")], ["Jugadores", "s=library", click(".rails button", "Jugadores")], ["Perfil", "s=library", click(".rails button", "Perfil")],
  ["Asignar botones", "s=mapper", (p) => p.waitForSelector(".mapper-row")], ["Sorpréndeme", "s=surprise", (p) => p.waitForSelector(".surprise .btn.pri:not([disabled])")],
];

/** Dentro de la página: mapa de a dónde lleva cada dirección y lo que quedó fuera de él. */
async function explore() {
  const { focusFirst, move } = await import("/src/nav.ts");
  const modals = document.querySelectorAll("[data-modal]");
  const seen = (el) => {
    if (el.closest('[data-nonav],[aria-hidden="true"]')) return false;
    const b = el.getBoundingClientRect(), s = getComputedStyle(el);
    return b.width > 1 && b.height > 1 && s.visibility !== "hidden" && Number(s.opacity) > 0.05;
  };
  const list = () => [...(modals[modals.length - 1] ?? document).querySelectorAll('button:not([disabled]), a[href], input:not([type="file"]), select, textarea, [data-nav]')].filter(seen);
  const say = (e) => `${String(e.className).split(" ").slice(0, 2).join(".")} «${(e.getAttribute("aria-label") ?? e.textContent ?? "").trim().slice(0, 28)}»`;
  document.activeElement?.blur();
  focusFirst();
  const first = document.activeElement, to = new Map(), stuck = [];
  for (const el of list()) {
    if (!el.isConnected) continue;
    const out = new Set();
    for (const dir of ["Up", "Down", "Left", "Right"]) {
      el.focus({ preventScroll: true });
      el.scrollIntoView({ block: "nearest", behavior: "instant" });
      move(dir);
      if (document.activeElement !== el) out.add(document.activeElement);
    }
    to.set(el, out);
    if (!out.size) stuck.push(el);
  }
  const reached = new Set([first]), queue = [first];
  while (queue.length) for (const el of to.get(queue.pop()) ?? []) if (!reached.has(el)) { reached.add(el); queue.push(el); }
  // Lo que ya no existe se volvió a dibujar durante la revisión.
  const left = [...to.keys()].filter((el) => el.isConnected);
  return { n: left.length, lost: left.filter((el) => !reached.has(el)).map(say), stuck: left.length > 1 ? stuck.filter((el) => el.isConnected).map(say) : [] };
}

const only = process.argv.slice(2);
const list = screens.flatMap(([name, hash, before]) => Object.entries(sizes).map(([size, viewport]) => ({ name: `${name} (${size})`, hash, before, viewport }))).filter((x) => !only.length || only.some((o) => x.name.includes(o)));
const total = list.length;
let bad = 0;
const browser = await chromium.launch();
await Promise.all([0, 1, 2, 3, 4].map(async () => {
  for (let x = list.shift(); x; x = list.shift()) {
    const page = await browser.newPage({ viewport: x.viewport });
    try {
      await page.goto(`http://localhost:1499/#quieto=1&${x.hash}`);
      await page.waitForSelector(".shell .screen > *", { timeout: 20000 });
      await page.waitForTimeout(800);
      if (x.before) { await x.before(page); await page.waitForTimeout(400); }
      const r = await page.evaluate(explore);
      if (r.lost.length || r.stuck.length || r.n < 2) bad++;
      if (r.n < 2) console.log(`✗ ${x.name}: solo ${r.n} elementos`);
      if (r.lost.length) console.log(`✗ ${x.name}: no se alcanza ${r.lost.join(" | ")}`);
      if (r.stuck.length) console.log(`✗ ${x.name}: sin salida ${r.stuck.join(" | ")}`);
    } catch (e) { bad++; console.log(`✗ ${x.name}: ${String(e.message).split("\n")[0]}`); }
    await page.close();
  }
}));
await browser.close();
console.log(bad ? `${bad} de ${total} con problemas` : `Todo se alcanza (${total} pantallas)`);
process.exit(bad ? 1 : 0);
