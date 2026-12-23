// Simula el backend de Tauri para ver la interfaz en un navegador normal (npm run simulador).
// Parámetros en la URL (#a=b&c=d):
//   s=pantalla  settings · game · options · journal · profile · players · consoles · guide · power · filters · picker · viewer · box3d · online · mapper
//               playing (en juego) · showcase (vitrina) · surprise (juego al azar)
//   l=en (inglés) · t=light (tema claro) · pads=0 (sin control) · new=1 (aviso de novedades) · long=1 (reciente con nombre largo)
//   n=2000 (repite los juegos hasta llegar a esa cantidad) · v=grid|shelf|list (vista de la Biblioteca)
//   vacia=1 (sin carpetas: al agregar una aparecen los juegos) · lento=1 (el primer guardado de ajustes tarda más)
//   act=1 (hay una versión nueva) · sinred=1 (no se puede renovar la base de metadatos)
//   box=3d (caja 3D en la ficha) · spine=ruta (lomo de la caja) · g=gXX (juego a abrir con s=game) · shots=ruta1|ruta2 (imágenes para el carrusel)
(function () {
  const params = new URLSearchParams(location.hash.slice(1));
  let snap = null, hidden = null, saves = 0, open = null;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const ready = fetch("/__simulador/datos.json").then((r) => r.json()).then((s) => {
    snap = s;
    if (params.get("t") === "light") snap.data.settings.theme = "light";
    if (params.get("l") === "en") snap.data.settings.lang = "en";
    snap.data.settings.last_version = params.get("new") ? "0.0.1" : "999.0.0";
    if (params.get("box") === "3d") snap.data.settings.box_view = "3d";
    if (params.get("lineas")) snap.data.settings.scanlines = true;
    // Cada captura empieza igual, sin lo que se haya elegido en la anterior.
    Object.keys(localStorage).filter((k) => k.startsWith("rb.")).forEach((k) => localStorage.removeItem(k));
    if (params.get("v")) localStorage.setItem("rb.lib.view", JSON.stringify(params.get("v")));
    const n = Number(params.get("n") || 0), base = snap.data.library.length;
    for (let i = base; i < n; i++) {
      const g = snap.data.library[i % base], id = `x${i}`;
      snap.data.library.push({ ...g, id, title: `${g.title} ${Math.floor(i / base) + 1}` });
      if (snap.data.meta[g.id]) snap.data.meta[id] = snap.data.meta[g.id];
    }
    if (params.get("vacia")) { hidden = snap.data.library; snap.data.library = []; snap.data.settings.rom_dirs = []; }
    if (params.get("long")) { snap.data.library[1].cover = snap.data.library[0].cover; snap.data.stats.g01.last_played = 9999999999; }
  });
  let cb = 0;
  // Eventos del backend: `emitir("pad", { button: "A", pad: 0 })` desde la consola o desde probar.mjs.
  const callbacks = new Map(), listeners = [];
  // Lo que la interfaz le ha pedido al backend, y cómo quedaron guardados los datos.
  window.llamadas = [];
  window.guardado = () => snap.data;
  window.emitir = (event, payload) => listeners.filter((l) => l.event === event).forEach((l) => callbacks.get(l.handler)?.({ event, id: l.id, payload }));
  window.cerrarJuego = (secs = 60) => { const id = open; open = null; window.emitir("game-ended", { id, secs, error: null }); };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: "main" }, currentWebview: { windowLabel: "main", label: "main" } },
    transformCallback: (f) => { callbacks.set(++cb, f); return cb; }, unregisterCallback() {},
    convertFileSrc: (p, proto) => (proto === "mini" ? "/__mini" : "/@fs") + encodeURI(p).replace(/[?#]/g, encodeURIComponent),
    async invoke(cmd, args) {
      await ready;
      if (!cmd.startsWith("plugin:")) window.llamadas.push({ cmd, args });
      switch (cmd) {
        case "get_state": return structuredClone(snap);
        case "plugin:dialog|open": return "/juegos";
        case "scan_library": if (hidden) { snap.data.library = hidden; hidden = null; } return structuredClone(snap.data.library);
        case "set_game_meta": if (args.meta) snap.data.meta[args.id] = args.meta; else delete snap.data.meta[args.id]; return null;
        case "set_game_image": { const g = snap.data.library.find((x) => x.id === args.id); if (args.kind === "back") g.back = args.src; else g.cover = args.src; return { ...g }; }
        case "get_pads": return params.get("pads") === "0" ? [] : [{ id: 0, name: "Xbox Series Controller", guid: "x" }];
        case "list_screenshots": return [];
        case "download_console_images": return snap.console_images;
        case "save_settings": if (params.get("lento") && !saves++) await wait(400); snap.data.settings = args.settings; return snap.emulators;
        case "plugin:event|listen": listeners.push({ event: args.event, handler: args.handler, id: ++cb }); return cb;
        case "plugin:event|unlisten": { const i = listeners.findIndex((l) => l.id === args.eventId); if (i >= 0) listeners.splice(i, 1); return null; }
        case "plugin:app|version": return "999.0.0";
        case "plugin:updater|check": return params.get("act") ? { rid: 1, currentVersion: "999.0.0", version: "999.1.0", body: "" } : null;
        case "translator_status": return { ready: false, bytes: 0 };
        case "game_art": {
          const m = snap.data.meta[args.id] ?? {};
          return Object.fromEntries(args.kinds.map((k) => [k, (k === "spine" && params.get("spine")) || m[k]]).filter(([, v]) => v));
        }
        case "local_spines": return Object.fromEntries(Object.entries(snap.data.meta).filter(([, m]) => m.spine).map(([id, m]) => [id, m.spine]));
        // Como el de verdad: avisa que abrió antes de contestar, y no deja abrir dos.
        case "launch_game":
          await wait(window.demoraAbrir ?? 120);
          if (open) throw "Ya hay un juego abierto.";
          open = args.id;
          window.emitir("game-started", args.id);
          await wait(30);
          return "Emulador de prueba";
        case "game_images": return params.get("shots") ? params.get("shots").split("|") : (snap.data.meta[args.id]?.shots ?? []).filter((x) => x.length > 1);
        case "set_game_user": return { rating: args.rating, status: args.status };
        case "netplay_code": return "K7Q2ZP";
        case "ps3_status": return { found: true, firmware: false };
        case "pad_map_get": return [["Cross", "A"], ["Circle", "B"], ["Square", "X"], ["Triangle", "Y"], ["L1", "LB"], ["R1", "RB"], ["L2", "LT"], ["R2", "RT"], ["Start", "Start"], ["Select", "Back"]];
        case "controls_status": return [
          { key: "mesen", name: "Mesen 2", consoles: "NES · SNES · Game Boy", mode: "auto", ready: null, found: true },
          { key: "pcsx2", name: "PCSX2", consoles: "PlayStation 2", mode: "retrobox", ready: false, found: true },
          { key: "mgba", name: "mGBA", consoles: "Game Boy Advance", mode: "manual", ready: null, found: true }];
        case "cover_candidates": return ["Parasite Eve (USA)", "Parasite Eve (Japan)", "Parasite Eve II (USA)"].map((n) => ({ name: n, url: "https://raw.githubusercontent.com/libretro-thumbnails/Sony_-_PlayStation/HEAD/Named_Boxarts/" + encodeURIComponent(n) + ".png" }));
        case "download_metadata": return { found: 40, total: snap.data.library.length, warning: params.get("sinred") ? "No se pudo conectar con LaunchBox: sin conexión" : null };
        default: return null;
      }
    },
  };
  const s = params.get("s");
  const en = params.get("l") === "en";
  const click = (sel, txt) => { const el = [...document.querySelectorAll(sel)].find((e) => !txt || e.textContent.includes(txt)); el?.click(); return !!el; };
  // Abre la ficha de un juego aunque su caja no esté dibujada (la Biblioteca solo dibuja lo que se ve).
  const openGame = (id) => {
    if (click(`[data-game-id="${id}"]`)) return;
    const input = document.getElementById("search"), game = snap.data.library.find((g) => g.id === id);
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, game.title);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    setTimeout(() => click(`[data-game-id="${id}"]`), 150);
  };
  const go = () => {
    if (!document.querySelector(".shell .screen > *")) return setTimeout(go, 50);
    const rail = { settings: ["Ajustes", "Settings"], profile: ["Perfil", "Profile"], consoles: ["Consolas", "Consoles"], players: ["Jugadores", "Players"], guide: ["Ajustes", "Settings"] }[s];
    if (rail) click(`:is(.rails, .topright) [aria-label="${rail[en ? 1 : 0]}"]`);
    if (s === "journal") click(".topnav .chip", en ? "Journal" : "Diario");
    if (["game", "options", "playing", "viewer", "box3d", "online", "picker"].includes(s)) openGame(params.get("g") || "g00");
    if (s === "options" || s === "picker") setTimeout(() => click(".game-info .btn", en ? "Game options" : "Opciones del juego"), 400);
    if (s === "guide") setTimeout(() => click("button", en ? "How to get" : "Cómo conseguir"), 300);
    if (s === "power") click(".rails.right .rail:nth-child(2)");
    if (s === "playing") { setTimeout(() => click(".game-info .btn.pri"), 700); }
    if (s === "showcase") setTimeout(() => window.dispatchEvent(new CustomEvent("rb-showcase")), 300);
    if (s === "surprise") setTimeout(() => click(".surprise-btn"), 200);
    if (s === "filters") setTimeout(() => click(".toolbar .chip", en ? "Filters" : "Filtros"), 200);
    if (s === "picker") setTimeout(() => click(".opt-group .chip", en ? "Search online" : "Buscar en internet"), 700);
    if (s === "viewer" || s === "box3d") { setTimeout(() => (document.querySelector(".flip-stage") ?? document.querySelector(".box-actions .btn.icon"))?.click(), 600); }
    if (s === "online") { setTimeout(() => click(".game-info .btn", en ? "Play online" : "Jugar en línea"), 500); }
    if (s === "mapper") { click(`.rails [aria-label="${en ? "Players" : "Jugadores"}"]`); setTimeout(() => click(".emu-ctl .chip", en ? "Map buttons" : "Asignar botones"), 900); }
    if (s === "box3d") setTimeout(() => click(".viewer-bar .chip", "3D"), 1000);
  };
  // Sin animaciones si se pide (#quieto=1): las capturas salen con el estado final.
  if (params.get("quieto")) {
    const st = document.createElement("style");
    st.textContent = "*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;transition:none!important}";
    document.documentElement.appendChild(st);
  }
  if (s) setTimeout(go, 200);
})();
