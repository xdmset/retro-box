// Revisa la interfaz del simulador a varios tamaños: textos partidos, desbordes y errores de JS; con --capturas
// guarda una imagen por pantalla. Necesita Playwright (no es dependencia del proyecto):
//   npm i --prefix /tmp/pw playwright && npx --prefix /tmp/pw playwright install chromium-headless-shell
//   NODE_PATH=/tmp/pw/node_modules node scripts/simulador/revisar.mjs <carpeta> [1280x720,…] ["s=game,l=en&s=settings,…"] [--capturas]
// (con el simulador corriendo: npm run simulador)
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const out = process.argv[2] ?? ".";
const sizes = (process.argv[3] || "1100x700,1366x768,1920x1080").split(",");
const routes = (process.argv[4] || "s=library,s=journal,s=game,s=settings,s=players,s=consoles").split(",");
const shots = process.argv.includes("--capturas");
const browser = await chromium.launch();
const all = [];
for (const size of sizes) {
  const [w, h] = size.split("x").map(Number);
  for (const r of routes) {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    page.on("pageerror", (e) => all.push(`${size} ${r} ERROR JS: ${e.message}`));
    await page.goto(`http://localhost:1499/#quieto=1&${r}`);
    await page.waitForSelector(".shell .screen > *", { timeout: 20000 });
    await page.waitForTimeout(2600);
    const issues = await page.evaluate(() => {
      const res = [];
      const name = (el) => { const c = typeof el.className === "string" && el.className ? "." + el.className.trim().split(/\s+/).join(".") : ""; const t = (el.innerText || "").trim().replace(/\s+/g, " ").slice(0, 40); return `${el.tagName.toLowerCase()}${c}${t ? ` "${t}"` : ""}`; };
      for (const el of document.querySelectorAll(".shell *")) {
        const cs = getComputedStyle(el);
        if (cs.display === "none" || cs.visibility === "hidden" || el.closest("svg") || el.classList.contains("sr") || el.closest(".marquee")) continue;
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        if (r.right > innerWidth + 1 && !el.closest(".recent-row, .sys-chips, .jrow, .jrow-wrap, [class*=scroll], .grid, .console-grid, .carousel")) res.push(`sale de la ventana: ${name(el)}`);
        const card = el.parentElement?.closest(".card-s, .dialog, .side-panel, .pad-card, .emu, .console, .pill.status, .hints, .topnav, .clock, .update-banner, .kpi");
        if (card) { const c = card.getBoundingClientRect(); if (r.right > c.right + 2 || r.left < c.left - 2) res.push(`se sale de ${name(card).split(" ")[0]}: ${name(el)}`); }
        if (!(cs.writingMode.startsWith("vertical") || el.closest(".cover-title, .guide-body, p, .boot, .changes"))) for (const n of el.childNodes) {
          if (n.nodeType !== 3 || n.textContent.trim().length < 3) continue;
          const range = document.createRange(); range.selectNodeContents(n);
          const lines = new Set([...range.getClientRects()].filter((q) => q.width > 0).map((q) => Math.round(q.top))).size;
          if (lines >= 2 && (n.textContent.trim().split(/\s+/).length <= 3 || r.width < 120)) res.push(`texto partido en ${lines} líneas: ${name(el)}`);
        }
      }
      return [...new Set(res)];
    });
    issues.forEach((i) => all.push(`${size} ${r} → ${i}`));
    if (shots) await page.screenshot({ path: `${out}/${r.replace(/[=&,/]/g, "-").slice(0, 80)}_${size}.png` });
    await page.close();
  }
}
await browser.close();
console.log(all.length ? all.join("\n") : "Sin problemas");
