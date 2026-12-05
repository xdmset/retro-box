// Simula el backend de Tauri para ver la interfaz en un navegador normal (npm run simulador).
// Parámetros en la URL (#a=b&c=d):
//   s=pantalla  settings · game · options · journal · profile · players · consoles · guide · power · filters · picker · viewer · box3d · online · mapper
//   l=en (inglés) · t=light (tema claro) · pads=0 (sin control) · new=1 (aviso de novedades) · long=1 (reciente con nombre largo)
//   box=3d (caja 3D en la ficha) · spine=ruta (lomo de la caja) · g=gXX (juego a abrir con s=game) · shots=ruta1|ruta2 (imágenes para el carrusel)
(function () {
  const params = new URLSearchParams(location.hash.slice(1));
  let snap = null;
  const ready = fetch("/__simulador/datos.json").then((r) => r.json()).then((s) => {
    snap = s;
    if (params.get("t") === "light") snap.data.settings.theme = "light";
    if (params.get("l") === "en") snap.data.settings.lang = "en";
    snap.data.settings.last_version = params.get("new") ? "0.0.1" : "999.0.0";
    if (params.get("box") === "3d") snap.data.settings.box_view = "3d";
    if (params.get("long")) { snap.data.library[1].cover = snap.data.library[0].cover; snap.data.stats.g01.last_played = 9999999999; }
  });
  let cb = 0;
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: "main" }, currentWebview: { windowLabel: "main", label: "main" } },
    transformCallback: () => ++cb, unregisterCallback() {},
    convertFileSrc: (p) => "/@fs" + encodeURI(p),
    async invoke(cmd, args) {
      await ready;
      switch (cmd) {
        case "get_state": return snap;
        case "get_pads": return params.get("pads") === "0" ? [] : [{ id: 0, name: "Xbox Series Controller", guid: "x" }];
        case "list_screenshots": return [];
        case "download_console_images": return snap.console_images;
        case "save_settings": return snap.emulators;
        case "plugin:event|listen": return ++cb;
        case "plugin:app|version": return "999.0.0";
        case "plugin:updater|check": return null;
        case "translator_status": return { ready: false, bytes: 0 };
        case "game_spine": return params.get("spine") || null;
        case "game_images": return (params.get("shots") || "").split("|").filter(Boolean);
        case "set_game_user": return { rating: args.rating, status: args.status };
        case "netplay_code": return "K7Q2ZP";
        case "ps3_status": return { found: true, firmware: false };
        case "pad_map_get": return [["Cross", "A"], ["Circle", "B"], ["Square", "X"], ["Triangle", "Y"], ["L1", "LB"], ["R1", "RB"], ["L2", "LT"], ["R2", "RT"], ["Start", "Start"], ["Select", "Back"]];
        case "controls_status": return [
          { key: "mesen", name: "Mesen 2", consoles: "NES · SNES · Game Boy", mode: "auto", ready: null, found: true },
          { key: "pcsx2", name: "PCSX2", consoles: "PlayStation 2", mode: "retrobox", ready: false, found: true },
          { key: "mgba", name: "mGBA", consoles: "Game Boy Advance", mode: "manual", ready: null, found: true }];
        case "cover_candidates": return ["Parasite Eve (USA)", "Parasite Eve (Japan)", "Parasite Eve II (USA)"].map((n) => ({ name: n, url: "https://raw.githubusercontent.com/libretro-thumbnails/Sony_-_PlayStation/HEAD/Named_Boxarts/" + encodeURIComponent(n) + ".png" }));
        default: return null;
      }
    },
  };
  const s = params.get("s");
  const en = params.get("l") === "en";
  const click = (sel, txt) => { const el = [...document.querySelectorAll(sel)].find((e) => !txt || e.textContent.includes(txt)); el?.click(); return !!el; };
  const go = () => {
    if (!document.querySelector(".shell .screen > *")) return setTimeout(go, 50);
    const rail = { settings: ["Ajustes", "Settings"], profile: ["Perfil", "Profile"], consoles: ["Consolas", "Consoles"], players: ["Jugadores", "Players"], guide: ["Ajustes", "Settings"] }[s];
    if (rail) click(`.rails [aria-label="${rail[en ? 1 : 0]}"]`);
    if (s === "journal") click(".topnav .chip", en ? "Journal" : "Diario");
    if (s === "game" || s === "options") click(`[data-game-id="${params.get("g") || "g00"}"]`);
    if (s === "options") setTimeout(() => click(".game-info .btn", en ? "Game options" : "Opciones del juego"), 400);
    if (s === "guide") setTimeout(() => click("button", en ? "How to get" : "Cómo conseguir"), 300);
    if (s === "power") click(".rails.right .rail:nth-child(2)");
    if (s === "filters") setTimeout(() => click(".toolbar .chip", en ? "Filters" : "Filtros"), 200);
    if (s === "picker") { click('[data-game-id="g00"]'); setTimeout(() => click(".opt-group .chip", en ? "Search online" : "Buscar en internet"), 400); }
    if (s === "viewer" || s === "box3d") { click('[data-game-id="g00"]'); setTimeout(() => document.querySelector(".flip-stage")?.click(), 600); }
    if (s === "online") { click(`[data-game-id="${params.get("g") || "g00"}"]`); setTimeout(() => click(".game-info .btn", en ? "Play online" : "Jugar en línea"), 500); }
    if (s === "mapper") { click(`.rails [aria-label="${en ? "Players" : "Jugadores"}"]`); setTimeout(() => click(".emu-ctl .chip", en ? "Map buttons" : "Asignar botones"), 900); }
    if (s === "box3d") setTimeout(() => click(".viewer-bar .chip", "3D"), 1000);
  };
  // Sin animaciones si se pide (#quieto=1): las capturas salen con el estado final.
  if (params.get("quieto")) {
    const st = document.createElement("style");
    st.textContent = "*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;transition:none!important}";
    document.documentElement.appendChild(st);
  }
  if (s) setTimeout(go, 1500);
})();
