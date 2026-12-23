// Prueba la interacción con el simulador: control, teclado, filas virtuales, estante, caja 3D y vitrina.
//   NODE_PATH=<carpeta de Playwright>/node_modules node scripts/simulador/probar.mjs   (con `npm run simulador` corriendo)
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");

const browser = await chromium.launch();
let bad = 0;
const check = (name, ok, extra) => { if (!ok) bad++; console.log(`${ok ? "✓" : "✗"} ${name}${ok || extra === undefined ? "" : ` → ${JSON.stringify(extra)}`}`); };

/** Una página nueva con sus ayudas. Cada prueba usa la suya para poder correr todas a la vez.
 *  `before(page)` prepara la página antes de cargarla. `ANIMADO=1` corre todo con las animaciones puestas y
 *  `LENTO=4` con el procesador limitado a la cuarta parte, como en una PC lenta. */
async function open(hash, before) {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  await before?.(page);
  page.on("pageerror", (e) => check(`sin errores de JS (${hash})`, false, e.message));
  await page.goto(`http://localhost:1499/#${process.env.ANIMADO ? "" : "quieto=1&"}${hash}`);
  await page.waitForSelector(".shell .screen > *", { timeout: 20000 });
  await page.waitForTimeout(700);
  if (process.env.LENTO) {
    const rate = Number(process.env.LENTO), wait = page.waitForTimeout.bind(page);
    await (await page.context().newCDPSession(page)).send("Emulation.setCPUThrottlingRate", { rate });
    // Todo tarda más, así que también se espera más antes de revisar.
    page.waitForTimeout = (ms) => wait(ms * rate * 0.8);
  }
  const pad = async (button, wait = 60) => { await page.evaluate((b) => window.emitir("pad", { button: b, pad: 0 }), button); await page.waitForTimeout(wait); };
  const raw = async (button, wait = 60) => { await page.evaluate((b) => window.emitir("pad-raw", { button: b }), button); await page.waitForTimeout(wait); };
  /** Un botón como lo manda el backend: primero en crudo y luego con su función, en eventos separados. */
  const press = async (button, wait = 60) => { await raw(button, 25); await pad(button, wait); };
  const calls = (cmd) => page.evaluate((c) => window.llamadas.filter((l) => l.cmd === c), cmd);
  const boxReady = (id) => page.waitForFunction((id) => document.querySelector(".box3d-canvas")?.dataset.game === id && document.querySelector(".box-actions .btn:not([disabled])"), id, { timeout: 25000 });
  const focus = () => page.evaluate(() => { const e = document.activeElement; return { id: e?.dataset?.gameId ?? null, cls: e?.className ?? "", text: (e?.getAttribute("aria-label") ?? e?.textContent ?? "").slice(0, 40) }; });
  /** Altura de la lista, ya que terminó de desplazarse. */
  const settled = () => page.evaluate(async () => {
    const el = document.querySelector(".grid-scroll");
    for (let y = -1, same = 0, i = 0; same < 4 && i < 60; i++) { await new Promise((r) => setTimeout(r, 60)); same = el.scrollTop === y ? same + 1 : 0; y = el.scrollTop; }
    return Math.round(el.scrollTop);
  });
  return { page, pad, raw, press, calls, boxReady, focus, settled, eval: (f, a) => page.evaluate(f, a) };
}

const tests = {
  async "retícula con 1,500 juegos"() {
    const { page, pad, raw, focus, eval: ev } = await open("s=library&n=1500");
    check("solo se dibuja lo que se ve", (await ev(() => document.querySelectorAll(".grid-scroll [data-game-id]").length)) < 90);
    await ev(() => document.querySelector(".grid-scroll [data-game-id]").focus());
    const seen = new Set([(await focus()).id]);
    for (let i = 0; i < 25; i++) { await pad("Down", 45); seen.add((await focus()).id); }
    check("el control baja 25 filas sin perder el foco", seen.size === 26, seen.size);
    const before = await ev(() => document.querySelector(".grid-scroll").scrollTop);
    check("la lista se desplaza con el foco", before > 3000, before);
    const id = (await focus()).id;
    await raw("RT", 200);
    const next = await focus();
    check("RT salta a la siguiente letra", next.id && next.id !== id, next);
    await raw("LT", 200);
    const back = (await focus()).id, y = await ev(() => document.querySelector(".grid-scroll").scrollTop);
    await pad("A", 500);
    check("A abre la ficha", await ev(() => !!document.querySelector(".game-info")));
    await pad("B", 700);
    const f = await focus(), y2 = await ev(() => document.querySelector(".grid-scroll").scrollTop);
    check("B regresa a la misma altura", Math.abs(y2 - y) < 260, [y, y2]);
    check("y al mismo juego", f.id === back, [back, f]);
    await page.close();
  },
  async "buscar, orden y filtros"() {
    const { page, pad, focus, eval: ev } = await open("s=library");
    await page.keyboard.press("/"); await page.waitForTimeout(200);
    await page.keyboard.type("metroid"); await page.waitForTimeout(200);
    const n = await ev(() => document.querySelectorAll(".grid-scroll [data-game-id]").length);
    check("la búsqueda filtra", n > 0 && n < 6, n);
    await page.fill("#search", ""); await page.waitForTimeout(150);
    await ev(() => document.querySelector(".menu-btn").focus());
    await pad("A", 200);
    check("el menú de orden se abre con el control", await ev(() => !!document.querySelector(".menu-list")));
    await pad("Down"); await pad("Down");
    await pad("A", 250);
    check("elige \"Más jugado\"", (await ev(() => document.querySelector(".menu-btn b").textContent)) === "Más jugado");
    check("y el foco vuelve al botón", (await focus()).cls.includes("menu-btn"), await focus());
    await pad("A", 200); await pad("B", 200);
    check("B cierra el menú sin salir de la Biblioteca", await ev(() => !document.querySelector(".menu-list") && !!document.querySelector(".library")));
    await page.close();
  },
  async estante() {
    const { page, pad, focus, settled, eval: ev } = await open("v=shelf&s=library");
    await ev(() => document.querySelector(".spine").focus());
    const ids = new Set();
    for (let i = 0; i < 6; i++) { ids.add((await focus()).id); await pad("Right", 60); }
    check("se recorre lomo por lomo", ids.size === 6, [...ids]);
    check("el juego enfocado se saca y dice su nombre", await ev(() => document.querySelectorAll(".spine.out").length === 1 && !!document.querySelector(".shelf-tag b")));
    await pad("Down", 200);
    check("baja a la siguiente repisa", !ids.has((await focus()).id) && !!(await focus()).id, await focus());
    const id = (await focus()).id;
    await pad("A", 500); await pad("B", 700);
    check("al volver, el mismo juego sigue afuera", (await ev(() => document.querySelector(".spine.out")?.dataset.gameId)) === id);
    // Bajando se pasa por todas las repisas: ni la barra de pistas ni nada de afuera se cruza en el camino.
    const shelves = new Set(), stray = [];
    await ev(() => { document.querySelector(".grid-scroll").scrollTop = 0; }); await page.waitForTimeout(150);
    await ev(() => document.querySelector(".spine").focus());
    const row = () => ev(() => { const e = document.activeElement; return e.closest(".vrow")?.style.top ?? `fuera: ${e.className}`; });
    const all = await ev(() => Math.ceil(document.querySelector(".vrows").offsetHeight / 310));
    for (let i = 0; i < all; i++) { const r = await row(); if (r.startsWith("fuera")) stray.push(r); else shelves.add(r); await pad("Down", 260); }
    check("Abajo recorre todas las repisas", !stray.length && shelves.size === all, [all, [...shelves], stray]);
    for (let i = 0; i < 2; i++) await pad("Up", 90);
    await pad("Up", 300);
    // De otra pantalla se regresa a donde se estaba, no al último juego abierto. Con el control…
    const at = [(await focus()).id, await settled()];
    await pad("RB", 400); const other = await ev(() => !document.querySelector(".library")); await pad("LB", 600);
    check("con LB y RB se regresa al mismo juego y a la misma altura", other && at[0] !== id && at[1] > 200 && (await focus()).id === at[0] && Math.abs((await settled()) - at[1]) < 5, [other, id, at, (await focus()).id, await settled()]);
    // …y con el mouse.
    await page.mouse.move(600, 500); await page.mouse.wheel(0, 300);
    const y = await settled();
    await page.locator(".topnav .chip").nth(1).click(); await page.waitForTimeout(300);
    await page.locator(".topnav .chip").nth(0).click(); await page.waitForTimeout(500);
    check("con el mouse se regresa a la misma altura", y > at[1] + 100 && Math.abs(y - (await settled())) < 5, [at[1], y, await settled()]);
    await page.close();
  },
  async "caja 3D"() {
    const { page, pad, raw, eval: ev } = await open("s=game&g=g00&box=3d");
    await page.waitForFunction(() => document.querySelector(".box-actions .btn:not([disabled])"), null, { timeout: 25000 });
    const label = () => ev(() => document.querySelector(".box-actions .btn").textContent);
    const a = await label();
    await raw("RS", 300);
    check("RS abre la caja", (await label()) !== a, await label());
    await page.keyboard.press("o"); await page.waitForTimeout(300);
    check("la tecla O la cierra", (await label()) === a, await label());
    await ev(() => document.querySelector(".box-actions .btn.icon").click()); await page.waitForTimeout(500);
    check("el visor se abre en 3D", await ev(() => !!document.querySelector(".viewer [data-arrows], .viewer[data-arrows]")));
    await page.keyboard.press("ArrowRight"); await pad("B", 400);
    check("B cierra solo el visor", await ev(() => !document.querySelector(".viewer") && !!document.querySelector(".game-info")));
    // Con un cuadro encima, la caja de atrás no reacciona.
    await ev(() => [...document.querySelectorAll(".game-info .btn")].find((x) => x.textContent.includes("Opciones")).click()); await page.waitForTimeout(250);
    await raw("RS", 150); await page.keyboard.press("o"); await page.waitForTimeout(150); await raw("RS", 200);
    check("con un cuadro abierto, RS y O no abren la caja de atrás", (await label()) === a, await label());
    await pad("B", 300);
    // Al cambiar el tamaño de la ventana la caja se vuelve a dibujar en ese mismo cuadro.
    await ev(() => {
      const c = document.querySelector(".box3d-canvas"); window.vacios = []; let first = true;
      new ResizeObserver(() => {
        if (first) { first = false; return; }
        const x = document.createElement("canvas"); x.width = x.height = 60; const g = x.getContext("2d"); g.drawImage(c, c.width * 0.35, c.height * 0.35, c.width * 0.3, c.height * 0.3, 0, 0, 60, 60);
        window.vacios.push(!g.getImageData(0, 0, 60, 60).data.some((v, i) => i % 4 === 3 && v > 0));
      }).observe(c.parentElement);
    });
    for (const h of [740, 700, 730]) { await page.setViewportSize({ width: 1300, height: h }); await page.waitForTimeout(150); }
    const blank = await ev(() => window.vacios);
    check("no parpadea al cambiar el tamaño", blank.length > 0 && !blank.includes(true), blank);
    await page.close();
  },
  async vitrina() {
    const { page, pad, eval: ev } = await open("s=library");
    await ev(() => window.dispatchEvent(new CustomEvent("rb-showcase"))); await page.waitForTimeout(700);
    check("la vitrina se enciende", await ev(() => !!document.querySelector(".showcase")));
    await pad("Down", 300);
    check("cualquier botón la cierra sin mover nada", await ev(() => !document.querySelector(".showcase") && !!document.querySelector(".library")));
    await ev(() => window.dispatchEvent(new CustomEvent("rb-showcase"))); await page.waitForTimeout(700);
    await pad("A", 500);
    check("A abre el juego que se está viendo", await ev(() => !document.querySelector(".showcase") && !!document.querySelector(".game-info")));
    await page.close();
  },
  async "sorpréndeme y en juego"() {
    const { page, pad, eval: ev } = await open("s=library");
    await ev(() => document.querySelector(".surprise-btn").click()); await page.waitForTimeout(5200);
    check("la ruleta termina y propone un juego", await ev(() => !!document.querySelector(".surprise-info.on h2")?.textContent));
    await pad("A", 600);
    check("A lo lanza y aparece la pantalla \"En juego\"", await ev(() => !!document.querySelector(".overlay.playing")));
    await pad("B", 200);
    check("durante el juego el control no toca Retro Box", await ev(() => !!document.querySelector(".overlay.playing")));
    await ev(() => window.cerrarJuego()); await page.waitForTimeout(500);
    check("al cerrar el emulador desaparece", await ev(() => !document.querySelector(".overlay.playing")));
    await page.close();
  },
  async "primera carpeta"() {
    const { page, eval: ev } = await open("s=library&vacia=1");
    check("sin carpetas se ve la bienvenida", await ev(() => !!document.querySelector(".empty .btn.pri")));
    await page.click(".empty .btn.pri"); await page.waitForTimeout(900);
    check("al agregar la primera carpeta aparecen los juegos", (await ev(() => document.querySelectorAll(".grid-scroll [data-game-id]").length)) > 5);
    await page.close();
  },
  async "abrir un juego"() {
    const { page, calls, eval: ev } = await open("s=game&g=g00");
    await page.dblclick(".game-info .btn.pri"); await page.waitForTimeout(500);
    check("doble clic en Jugar abre uno solo", (await calls("launch_game")).length === 1);
    check("y la pantalla \"En juego\" se queda", await ev(() => !!document.querySelector(".overlay.playing")));
    // El emulador se cierra al instante: su aviso llega antes que la respuesta de haberlo abierto.
    await ev(() => window.cerrarJuego()); await page.waitForTimeout(300);
    await ev(() => { document.querySelector(".game-info .btn.pri").click(); });
    await page.waitForFunction(() => document.querySelector(".overlay.playing")); await ev(() => window.cerrarJuego(0)); await page.waitForTimeout(400);
    check("si se cierra al instante, no se queda pegada", await ev(() => !document.querySelector(".overlay.playing")));
    await page.close();
  },
  async "vitrina sobre una ficha"() {
    const { page, press, calls, boxReady, eval: ev } = await open("s=game&g=g00&box=3d");
    await boxReady("g00");
    const title = () => ev(() => document.querySelector(".game-title")?.textContent);
    const mine = await title();
    const start = async () => { await ev(() => window.dispatchEvent(new CustomEvent("rb-showcase"))); await page.waitForFunction(() => document.querySelector(".showcase .box3d-canvas") && document.querySelector(".box3d-canvas").dataset.game !== "g00", null, { timeout: 25000 }); };
    await start();
    await press("B", 300);
    check("B cierra la vitrina y se queda en la ficha", (await title()) === mine && await ev(() => !document.querySelector(".showcase")), await title());
    await boxReady("g00");
    check("y la caja vuelve a ser la de ese juego", await ev(() => !!document.querySelector(".game .box3d-canvas")));
    await start();
    const other = await ev(() => document.querySelector(".showcase h1").textContent);
    await press("A", 600);
    check("A abre la ficha del que se veía", (await title()) === other, [await title(), other]);
    check("sin lanzarlo", (await calls("launch_game")).length === 0);
    await page.close();
  },
  async "imágenes a mano en 3D"() {
    const { page, press, calls, boxReady, eval: ev } = await open("s=game&g=g00&box=3d");
    await boxReady("g00");
    // Suelta una imagen en la ventana y espera a que quede guardada.
    const drop = async (f) => {
      const n = (await calls("set_game_image")).length;
      await ev((f) => window.emitir("tauri://drag-drop", { paths: [f], position: { x: 1, y: 1 } }), f);
      await page.waitForFunction((n) => window.llamadas.filter((l) => l.cmd === "set_game_image").length > n, n); await page.waitForTimeout(500);
    };
    const img = await ev(() => window.guardado().library.find((g) => g.id === "g02").cover);
    // Con la caja abierta, Y solo la cierra: se sigue viendo el frente.
    await page.click(".box-actions .btn"); await page.waitForTimeout(200);
    await press("Y", 300);
    await drop(img);
    check("la imagen va a la cara que se ve", (await calls("set_game_image")).at(-1)?.args.kind === "front", await calls("set_game_image"));
    await press("Y", 500);
    await drop(img);
    check("volteada, va a la contraportada", (await calls("set_game_image")).at(-1)?.args.kind === "back");
    const face = () => ev(() => document.querySelector(".box3d-host").dataset.face);
    check("y la caja se queda enseñándola", (await face()) === "back", await face());
    // La misma ruta otra vez: la dirección de la imagen cambia para no usar la copia vieja.
    const src = () => ev(() => document.querySelector(".game-bg img").src);
    const a = await src();
    await press("Y", 300); await drop(img);
    check("una portada reemplazada se vuelve a leer", (await src()) !== a || (await ev(() => !document.querySelector(".game-bg.soft"))), await src());
    await page.close();
  },
  async "perder la tarjeta de video"() {
    const { page, raw, boxReady, eval: ev } = await open("s=game&g=g00&box=3d");
    await boxReady("g00");
    await ev(() => { const c = document.querySelector(".box3d-canvas"); c.dataset.old = "1"; c.getContext("webgl2").getExtension("WEBGL_lose_context").loseContext(); });
    await page.waitForFunction(() => { const c = document.querySelector(".box3d-canvas"); return c && !c.dataset.old && c.dataset.game === "g00"; }, null, { timeout: 25000 }).catch(() => {});
    check("la caja 3D se recupera sola", await ev(() => { const c = document.querySelector(".box3d-canvas"); return !!c && !c.dataset.old && !c.getContext("webgl2").isContextLost(); }));
    // Suspender y volver muchas veces en el día no la deja sin 3D; fallar varias veces seguidas, sí.
    const lose = async () => {
      await ev(() => { const c = document.querySelector(".box3d-canvas"); c.dataset.old = "1"; c.getContext("webgl2").getExtension("WEBGL_lose_context").loseContext(); });
      return page.waitForFunction(() => { const c = document.querySelector(".box3d-canvas"); return c && !c.dataset.old && c.dataset.game === "g00"; }, null, { timeout: 9000 }).then(() => true, () => false);
    };
    const kept = [];
    for (let i = 0; i < 4; i++) { await ev(() => { const real = Date.now; const now = real() + 600000; Date.now = () => now; }); kept.push(await lose()); }
    check("perderla de vez en cuando no quita el 3D", kept.every(Boolean), kept);
    // La palanca se suelta con la ventana en segundo plano.
    await ev(() => window.emitir("pad-stick", { x: 1, y: 0, z: 0 })); await page.waitForTimeout(200);
    // El mismo módulo que cargó la app (Vite le agrega un número a la dirección cuando el archivo cambia).
    await ev(async () => { const u = performance.getEntriesByType("resource").map((r) => r.name).filter((n) => n.includes("/box3d/engine.ts")).at(-1); window.motor = (await import(u)).getStage(); });
    const yaw = () => ev(() => window.motor.yaw);
    const y0 = await yaw(); await page.waitForTimeout(150);
    check("la palanca derecha gira la caja", Math.abs((await yaw()) - y0) > 0.05);
    await ev(() => { document.hasFocus = () => false; window.emitir("pad-stick", { x: 0, y: 0, z: 0 }); });
    check("al soltarla en otra ventana deja de girar", await ev(() => !window.motor.stick.x && !window.motor.stick.y));
    await page.close();
  },
  async "ajustes y datos a mano"() {
    const { page, eval: ev } = await open("s=settings&lento=1");
    // Dos cambios seguidos, con el primero más lento: no se debe perder ninguno.
    const sw = () => ev(() => [...document.querySelectorAll('[role="switch"]')].map((x) => x.getAttribute("aria-checked")));
    const before = await sw();
    await ev(() => { const s = document.querySelectorAll('[role="switch"]'); s[0].click(); });
    await page.waitForTimeout(40);
    await ev(() => { const s = document.querySelectorAll('[role="switch"]'); s[1].click(); });
    await page.waitForTimeout(700);
    const after = await sw(), saved = await ev(() => { const l = window.llamadas.filter((x) => x.cmd === "save_settings"); return JSON.stringify(window.guardado().settings) === JSON.stringify(l.at(-1).args.settings); });
    check("dos ajustes seguidos se guardan los dos", before[0] !== after[0] && before[1] !== after[1] && saved, [before.slice(0, 2), after.slice(0, 2), saved]);
    await page.close();
    const b = await open("s=game&g=g00");
    const art = () => b.eval(() => { const m = window.guardado().meta.g00 ?? {}; return JSON.stringify([m.disc, m.cart, m.logo, m.marquee, m.fanart, m.spine, m.shots, m.back]); });
    const had = await art();
    await b.eval(() => [...document.querySelectorAll(".game-info .btn")].find((x) => x.textContent.includes("Opciones")).click()); await b.page.waitForTimeout(200);
    await b.eval(() => [...document.querySelectorAll(".opt-group .chip")].find((x) => x.textContent.includes("Editar datos")).click()); await b.page.waitForTimeout(200);
    await b.page.fill(".meta-editor textarea", "Mi propia descripción"); await b.eval(() => [...document.querySelectorAll(".meta-editor .btn.pri")].at(-1).click()); await b.page.waitForTimeout(400);
    check("editar el texto guarda el cambio", await b.eval(() => window.guardado().meta.g00.overview === "Mi propia descripción"));
    check("y conserva logotipo, disco y fondo", (await art()) === had && had.includes("/"), [had, await art()]);
    await b.page.close();
  },
  async "abrir otro mientras uno tarda"() {
    const { page, pad, calls, eval: ev } = await open("s=game&g=g00");
    await ev(() => { window.demoraAbrir = 2600; document.querySelector(".game-info .btn.pri").click(); });
    await page.waitForTimeout(1500);
    check("si tarda en abrir, se avisa", await ev(() => document.querySelector(".toast")?.textContent.startsWith("Abriendo ")));
    await ev(() => { window.demoraAbrir = 50; }); await pad("RB", 400);
    await ev(() => document.querySelector(".game-info .btn.pri").click()); await page.waitForTimeout(400);
    const l = await calls("launch_game");
    check("mientras, se puede abrir otro", l.length === 2 && l[0].args.id !== l[1].args.id && await ev(() => !!document.querySelector(".overlay.playing")), l.map((x) => x.args.id));
    await page.waitForTimeout(1200);
    check("y el que tardó no quita la pantalla del que sí abrió", await ev(() => !!document.querySelector(".overlay.playing")));
    await page.close();
  },
  async "volver a la Biblioteca"() {
    const { page, pad, focus, eval: ev } = await open("s=library");
    // Un juego de las primeras filas: al volver, el foco regresa a él aunque la lista apenas vaya entrando.
    await ev(() => { document.body.classList.add("pad-mode"); document.querySelectorAll(".grid-scroll [data-game-id]")[4].focus(); });
    const id = (await focus()).id;
    await pad("A", 500); await pad("B", 500);
    check("el foco regresa al juego que se abrió", (await focus()).id === id, [id, await focus()]);
    // Dentro de la ficha se pasa a otros juegos: al volver, el foco va al último que se vio.
    await pad("A", 400); for (let i = 0; i < 9; i++) await pad("RB", 120);
    const seen = await ev(() => document.querySelector(".game-title").textContent);
    await pad("B", 600);
    const there = await ev(() => { const e = document.activeElement, s = document.querySelector(".grid-scroll").getBoundingClientRect(), r = e.getBoundingClientRect(); return { t: e.querySelector(".slot-title")?.title, seen: r.top >= s.top - 2 && r.bottom <= s.bottom + 2 }; });
    check("si se pasó a otros con RB, regresa al último que se vio", there.t === seen && there.seen, [seen, there]);
    // Desde "Recientes" se regresa a "Recientes", no a su copia de la retícula.
    await ev(() => { document.querySelector(".grid-scroll").scrollTop = 0; }); await page.waitForTimeout(700);
    await ev(() => document.querySelectorAll(".recent-row [data-game-id]")[2].focus());
    const rec = (await focus()).id;
    await pad("A", 400); await pad("B", 600);
    check("de \"Recientes\" se regresa a \"Recientes\"", (await focus()).id === rec && await ev(() => !!document.activeElement.closest(".recent-row") && !document.querySelector(".recents.hidden")), [rec, await focus()]);
    // Bajar en cuanto aparece la lista, y no volver a tocarla.
    await pad("A", 400); await pad("B", 120);
    await page.mouse.move(700, 650); await page.mouse.wheel(0, 900); await page.waitForTimeout(1200);
    check("bajar justo al volver también esconde \"Recientes\"", await page.waitForSelector(".recents.hidden", { state: "attached", timeout: 3000 }).then(() => ev(() => document.querySelector(".grid-scroll").scrollTop > 40), () => false), await ev(() => document.querySelector(".grid-scroll").scrollTop));
    await ev(() => { document.querySelector(".grid-scroll").scrollTop = 0; });
    check("y arriba del todo reaparece", await page.waitForSelector(".recents:not(.hidden)", { timeout: 3000 }).then(() => true, () => false));
    await page.waitForTimeout(600);
    // Bajar esconde "Recientes"; una consola con pocos juegos no deja desplazarse, así que debe volver a verse.
    await page.mouse.move(700, 650); await page.mouse.wheel(0, 900);
    check("al bajar se esconde \"Recientes\"", await page.waitForSelector(".recents.hidden", { state: "attached", timeout: 3000 }).then(() => true, () => false));
    await page.waitForTimeout(600);
    await ev(() => document.querySelector('.rails [aria-label="Consolas"]').click()); await page.waitForTimeout(500);
    await ev(() => { const l = [...document.querySelectorAll(".card.console:not([disabled])")]; l.find((c) => /Wii U|Nintendo DS/.test(c.textContent) || c === l.at(-1)).click(); }); await page.waitForTimeout(900);
    check("con pocos juegos, \"Recientes\" vuelve", await ev(() => { const s = document.querySelector(".grid-scroll"); return s.scrollHeight > s.clientHeight + 2 || !document.querySelector(".recents.hidden"); }));
    await page.close();
  },
  async "elegir una consola"() {
    const { page, eval: ev } = await open("s=library");
    await page.fill("#search", "metroid"); await page.waitForTimeout(200);
    await ev(() => document.querySelector('.rails [aria-label="Consolas"]').click()); await page.waitForTimeout(400);
    const card = page.locator(".card.console:not([disabled])", { hasText: "Super Nintendo" }).or(page.locator(".card.console:not([disabled])", { hasText: "SNES" })).first();
    const n = Number(/(\d+) juego/.exec(await card.textContent())[1]);
    await card.click(); await page.waitForTimeout(500);
    check("la búsqueda anterior no esconde los juegos de la consola", (await ev(() => document.querySelectorAll(".grid-scroll [data-game-id]").length)) === n && (await ev(() => document.querySelector("#search").value)) === "", n);
    await page.fill("#search", "zzzz"); await page.waitForTimeout(200);
    await page.locator(".no-games .btn").click(); await page.waitForTimeout(300);
    check("\"Quitar filtros\" los regresa todos", await ev(() => document.querySelectorAll(".grid-scroll [data-game-id]").length > 10 && document.querySelector(".sys-chips .chip.on").textContent.startsWith("Todas")));
    await page.close();
  },
  async "mueble arcade tras un rato"() {
    // Como si la app llevara horas abierta.
    const { page, pad, eval: ev } = await open("s=library&box=3d", (p) => p.addInitScript(() => {
      const now = performance.now.bind(performance), raf = window.requestAnimationFrame.bind(window), plus = 7200000;
      performance.now = () => now() + plus;
      window.cuadros = 0;
      window.requestAnimationFrame = (f) => raf((t) => { window.cuadros++; f(t + plus); });
    }));
    const title = await ev(() => { const s = window.guardado(); const arc = new Set(["cps1", "cps2", "cps3", "naomi", "arcade"]); return s.library.find((g) => arc.has(g.system)).title; });
    await page.fill("#search", title); await page.locator(".grid-scroll [data-game-id]").first().click();
    await page.waitForFunction(() => document.querySelector(".box-actions .btn:not([disabled])"), null, { timeout: 25000 });
    await pad("Y", 900); await pad("Y", 2500);
    const frames = await ev(async () => { const a = window.cuadros; await new Promise((r) => setTimeout(r, 1500)); return window.cuadros - a; });
    check("después de voltearlo, su pantalla sigue animada", frames > 6, frames);
    await page.close();
  },
  async "sin internet"() {
    const { page, eval: ev } = await open("s=settings&sinred=1");
    await ev(() => [...document.querySelectorAll(".settings .btn")].find((b) => /metadatos/i.test(b.textContent)).click()); await page.waitForTimeout(300);
    check("si no se pudo renovar la base, lo dice", /siguen usando/.test(await ev(() => document.querySelector(".toast")?.textContent ?? "")), await ev(() => document.querySelector(".toast")?.textContent));
    await page.close();
  },
  async "avances que empezó otro"() {
    const { page, eval: ev } = await open("s=settings");
    const btn = () => ev(() => [...document.querySelectorAll(".settings .btn")].find((b) => /etadatos|Descargando base|Asignando/.test(b.textContent))?.disabled);
    await ev(() => window.emitir("meta-progress", { stage: "descarga", done: 40, total: 100 })); await page.waitForTimeout(150);
    const during = await btn();
    await ev(() => window.emitir("meta-progress", null)); await page.waitForTimeout(150);
    check("el botón de metadatos se libera al terminar la renovación automática", during === true && (await btn()) === false, [during, await btn()]);
    await page.close();
  },
  async "teclado en pantalla"() {
    const { page, pad, eval: ev } = await open("s=picker&act=1");
    await page.waitForSelector(".update-banner", { timeout: 9000 }); await page.waitForSelector(".picker input", { timeout: 5000 });
    await ev(() => document.querySelector(".picker input").focus());
    await pad("A", 300);
    check("A abre el teclado", await ev(() => !!document.querySelector(".osk")));
    await pad("Right"); await pad("Down");
    check("y las flechas se mueven en él, aunque haya un aviso y un cuadro abiertos", await ev(() => !!document.activeElement.closest(".osk")), await ev(() => document.activeElement.className));
    await page.close();
  },
  async "sin WebGL"() {
    const { page, press, calls, eval: ev } = await open("s=game&g=g00&box=3d", (p) => p.addInitScript(() => {
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...a) { return /webgl/.test(type) ? null : get.call(this, type, ...a); };
    }));
    await page.waitForSelector(".box3d-stage", { timeout: 15000 });
    check("se usa la caja sencilla", true);
    const img = await ev(() => window.guardado().library.find((g) => g.id === "g02").cover);
    await press("Y", 300);
    await ev((f) => window.emitir("tauri://drag-enter", { paths: [f], position: { x: 1, y: 1 } }), img); await page.waitForTimeout(150);
    const hint = await ev(() => document.querySelector(".drop-hint")?.textContent ?? "");
    await ev((f) => window.emitir("tauri://drag-drop", { paths: [f], position: { x: 1, y: 1 } }), img); await page.waitForTimeout(300);
    check("Y la voltea y la imagen va atrás, como dice el aviso", hint.includes("contraportada") && (await calls("set_game_image")).at(-1)?.args.kind === "back", [hint, (await calls("set_game_image")).at(-1)?.args.kind]);
    await page.close();
  },
  async "minutos de la vitrina"() {
    const { page, eval: ev } = await open("s=library", (p) => p.clock.install());
    const on = () => ev(() => !!document.querySelector(".showcase"));
    await ev(() => { document.querySelector('.topright [aria-label="Ajustes"]').click(); }); await page.waitForTimeout(300);
    await ev(() => [...document.querySelectorAll(".chip")].find((c) => c.textContent.trim() === "5 min").click()); await page.waitForTimeout(200);
    await ev(() => window.emitir("game-started", "g00")); await page.waitForTimeout(200);
    await page.clock.fastForward("01:00:00"); await page.waitForTimeout(100);
    await ev(() => window.emitir("game-ended", { id: "g00", secs: 3600, error: null })); await page.waitForTimeout(300);
    await page.clock.runFor(60_000); await page.waitForTimeout(100);
    check("al cerrar un juego no salta la vitrina", !(await on()));
    await page.clock.runFor(5 * 60_000); await page.waitForTimeout(300);
    check("sí después de los minutos elegidos", await on());
    await page.close();
  },
  async "miniatura que no se puede hacer"() {
    const { page, eval: ev } = await open("s=library", (p) => p.route("**/__mini/**", (r) => r.fulfill({ status: 404, body: "" })));
    await page.waitForTimeout(800);
    check("se usa la imagen original", await ev(() => { const l = [...document.querySelectorAll(".grid-scroll .cover.real img")].filter((i) => i.complete); return l.length > 3 && l.every((i) => i.naturalWidth > 0 && !i.src.includes("__mini")); }));
    await page.close();
  },
  async "estante con 1,500 juegos"() {
    const { page, raw, focus, eval: ev } = await open("v=shelf&s=library&n=1500");
    await ev(() => document.querySelector(".spine").focus());
    const seen = [(await focus()).id];
    for (let i = 0; i < 6; i++) {
      await raw("RT", 0);
      await page.waitForFunction((id) => { const now = document.activeElement?.dataset?.gameId; return now && now !== id; }, seen.at(-1), { timeout: 2000 }).catch(() => {});
      seen.push((await focus()).id);
    }
    check("RT lleva el foco de letra en letra", new Set(seen).size === 7 && !seen.includes(null), seen);
    // Tres veces seguidas, sin esperar a que llegue.
    const letters = await ev(() => [...document.querySelectorAll(".letters button")].map((b) => b.textContent));
    const letter = () => ev(() => (document.activeElement.getAttribute("aria-label") ?? "")[0]);
    const from = letters.indexOf(await letter());
    await ev(() => { for (let i = 0; i < 3; i++) window.emitir("pad-raw", { button: "RT" }); }); await page.waitForTimeout(600);
    check("tres toques rápidos avanzan tres letras", (await letter()) === letters[(from + 3) % letters.length], [letters.join(""), from, await letter()]);
    await page.close();
  },
};
// De cuatro en cuatro: cada página usa WebGL por software y todas juntas saturarían el equipo.
// `node probar.mjs vitrina estante` corre solo las que tengan esas palabras.
const only = process.argv.slice(2);
const queue = Object.entries(tests).filter(([n]) => !only.length || only.some((o) => n.includes(o)));
await Promise.all([0, 1, 2, 3].map(async () => {
  for (let t = queue.shift(); t; t = queue.shift()) { try { await t[1](); } catch (e) { check(t[0], false, String(e.message).split("\n")[0]); } }
}));
await browser.close();
console.log(bad ? `${bad} con problemas` : "Todo bien");
process.exit(bad ? 1 : 0);
