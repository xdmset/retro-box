// Datos de prueba para el simulador: consolas reales (de systems.rs), 16 juegos con títulos largos,
// metadatos, sesiones, calificaciones… Si tienes Retro Box instalado, usa tus portadas y fotos de consolas.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const datos = path.join(os.homedir(), process.platform === "win32" ? "AppData/Roaming" : ".local/share", "com.retrobox.app");

const rs = fs.readFileSync(path.join(root, "src-tauri/src/systems.rs"), "utf8");
const systems = [...rs.matchAll(/SystemDef \{ id: "(\w+)", label: "([^"]+)", family: "([^"]+)", handheld: (\w+), fmt: "(\w+)".*?libretro: "([^"]+)", emulator: "(\w+)"/g)]
  .map((m) => ({ id: m[1], label: m[2], family: m[3], handheld: m[4] === "true", fmt: m[5], libretro: m[6], emulator: m[7] }));

// Una portada real si existe (cualquiera de tu caché), para ver juegos con imagen.
const coversDir = path.join(datos, "covers");
let cover = null;
try {
  for (const d of fs.readdirSync(coversDir)) {
    const f = fs.readdirSync(path.join(coversDir, d)).find((x) => /\.(png|jpe?g)$/i.test(x) && !/-back/i.test(x));
    if (f) { cover = path.join(coversDir, d, f); break; }
  }
} catch {}

const titles = [
  ["Parasite Eve", "ps1", true], ["The Legend of Zelda: Ocarina of Time - Master Quest Edition", "n64", false], ["Super Mario World", "snes", false],
  ["Metal Gear Solid 3: Snake Eater", "ps2", false], ["Pokémon Edición Esmeralda", "gba", false], ["Sonic the Hedgehog 2", "md", false],
  ["Super Smash Bros. Melee", "gc", false], ["Final Fantasy Tactics: The War of the Lions", "psp", false], ["Mario Kart DS", "nds", false],
  ["Tetris", "gb", false], ["Castlevania: Symphony of the Night", "ps1", true], ["Kirby's Adventure", "nes", false], ["Wii Sports", "wii", false],
  ["Pokémon Cristal", "gbc", false], ["Crash Bandicoot", "ps1", false], ["Shadow of the Colossus", "ps2", false],
  ["Shenmue", "dc", false], ["NiGHTS into Dreams...", "saturn", false], ["Street Fighter III: 3rd Strike", "cps3", false], ["The King of Fighters '98", "neogeo", false],
  ["Halo: Combat Evolved", "xbox", false], ["Halo 3", "x360", false], ["Demon's Souls", "ps3", false], ["Super Mario 3D Land", "n3ds", false], ["Mario Kart 8", "wiiu", false],
];
// RETROBOX_ARTE=<carpeta>: arma la biblioteca con imágenes reales para revisar cajas, lomos, discos y logotipos.
//   <carpeta>/<consola>__<Juego>__front.png   ·   <carpeta>/lb/<consola>__<Juego>__<back|spine|disc|cart|logo|marquee|fanart|shotN>.png
const arte = process.env.RETROBOX_ARTE;
const real = new Map();
if (arte) {
  const clave = (s) => s.normalize("NFD").replace(/_+(USA|World|Japan|Europe|Disc|Eur|En|U|D)(_.*)?$/g, "").replace(/[^a-z0-9]/gi, "").toLowerCase().replace(/^the|legendofzeldathe/, "").slice(0, 11);
  const leer = (dir) => fs.readdirSync(dir).map((f) => [f, f.match(/^([a-z0-9]+)__(.+)__([a-z]+)(\d*)\.(png|jpe?g|webp)$/i)]).filter(([, m]) => m);
  for (const dir of [arte, path.join(arte, "lb")]) for (const [f, m] of leer(dir)) {
    const id = `${m[1]}|${clave(m[2])}`;
    const o = real.get(id) ?? { system: m[1] === "arcade" ? "cps2" : m[1], title: m[2].replace(/_+(USA|World|Japan|Europe).*$/, "").replace(/___/g, " - ").replace(/__/g, ": ").replace(/_/g, " ").trim(), shots: [] };
    if (m[3] === "shot") o.shots.push(path.join(dir, f)); else o[m[3]] ??= path.join(dir, f);
    real.set(id, o);
  }
  titles.length = 0;
  for (const o of real.values()) if (systems.some((s) => s.id === o.system)) titles.push([o.title, o.system, o]);
}
const now = Math.floor(Date.now() / 1000);
const games = titles.map(([title, system, c], i) => ({
  id: `g${String(i).padStart(2, "0")}`, title, stem: title, system, path: `/juegos/${title}.bin`, size: 123456789, region: "USA",
  added_at: now - i * 1000, cover: c?.system ? c.front ?? null : c ? cover : null, back: c?.back ?? null, discs: [],
}));
const stats = {}, sessions = [];
games.slice(0, 9).forEach((g, i) => {
  stats[g.id] = { play_secs: (9 - i) * 4000, last_played: now - i * 90000, launches: 9 - i };
});
for (let d = 0, r = 7; d < 340; d++) { r = (r * 48271) % 2147483647; if (r % 100 < (d % 90 < 45 ? 62 : 24)) sessions.push({ id: games[r % 9].id, start: now - d * 86400 - 3600, secs: 300 + (r % 11000) }); }
sessions.sort((a, b) => a.start - b.start);

const meta = {
  g00: { name: "Parasite Eve", overview: "An ordinary day in New York for rookie police officer Aya Brea. Christmas Eve is the present day, and you've decided to visit the opera theater. Now this is where the fireworks begin. Suddenly audience members are set on fire, toasted completely, and it appears that the lead vocal is the source of this burning terror.", esrb: "M - Mature", release: "1998-03-29", genres: "Horror, Role-Playing", developer: "Square", publisher: "Squaresoft", players: 1, rating: 4.3, shots: ["x"], back: "x" },
};
Object.entries({ g01: ["Action, Adventure", "1998-11-21", "E - Everyone"], g02: ["Platform", "1990-11-21", ""], g03: ["Shooter, Stealth", "2004-11-17", "M - Mature"], g04: ["Adventure, Role-Playing", "2004-09-16", "E - Everyone"], g05: ["Platform", "1992-11-21", ""], g06: ["Fighting", "2001-12-03", "T - Teen"], g07: ["Role-Playing, Strategy", "2007-10-09", "T - Teen"] })
  .forEach(([id, [genres, release, esrb]]) => { meta[id] = { name: "x", overview: "Texto de prueba.", esrb, release, genres, developer: "Dev", publisher: "Pub", players: 1, rating: 4, shots: [], back: null }; });

// Con imágenes reales, cada juego trae las suyas (rutas completas: el backend simulado las devuelve tal cual).
if (arte) titles.forEach(([title, , o], i) => {
  const id = `g${String(i).padStart(2, "0")}`;
  meta[id] = { ...meta.g00, genres: ["Action", "Adventure", "Platform", "Fighting", "Role-Playing"][i % 5], release: `${1986 + (i * 7) % 28}-0${1 + (i % 9)}-15`, name: title, back: null, shots: o.shots, players: 2, spine: o.spine, disc: o.disc, cart: o.cart, logo: o.logo, marquee: o.marquee, fanart: o.fanart };
});

let console_images = {};
try {
  const cd = path.join(datos, "consoles");
  console_images = Object.fromEntries(fs.readdirSync(cd).filter((f) => !f.startsWith(".")).map((f) => [f.split(".")[0], path.join(cd, f)]));
} catch {}

const emu = (key, name, license, consoles, flatpak, found, extra = {}) => ({ key, name, license, consoles, default_args: "{fs} {rom}", config: { enabled: true, path: "", args: "" }, found: found ? `/x/${key}` : null, flatpak, downloadable: false, core: "", core_ok: false, ...extra });
export const snapshot = {
  data: {
    settings: { rom_dirs: ["/home/usuario/Documentos/juegos"], theme: "dark", box_view: "2d", showcase: 0, scanlines: false, sounds: false, start_fullscreen: false, covers: { libretro: true, own: true }, own_covers_dir: null, screenshots_dir: null, emulators: {}, lang: "es", last_version: "0.0.0" },
    library: games, stats, favorites: ["g00", "g03"], profile: { name: "Jugador Uno", color: 0, photo: null }, game_opts: {},
    meta, meta_es: {}, user: { g00: { rating: 4.5, status: "completado" }, g02: { rating: 3, status: "jugando" } }, sessions,
  },
  systems, meta_base: "lista",
  emulators: [emu("mesen", "Mesen 2", "GPL-3.0", "NES · SNES · Game Boy", null, true), emu("mgba", "mGBA", "MPL-2.0", "Game Boy Advance", "io.mgba.mGBA", true), emu("ares", "ares", "ISC", "Mega Drive · N64", "dev.ares.ares", false), emu("retroarch_psx", "RetroArch + Beetle PSX", "GPL", "PlayStation", "org.libretro.RetroArch", true), emu("pcsx2", "PCSX2", "GPL-3.0", "PlayStation 2", "net.pcsx2.PCSX2", true), emu("dolphin", "Dolphin", "GPL-2.0+", "GameCube · Wii", "org.DolphinEmu.dolphin-emu", false), emu("ppsspp", "PPSSPP", "GPL-2.0+", "PSP", "org.ppsspp.PPSSPP", true), emu("melonds", "melonDS", "GPL-3.0", "Nintendo DS", "net.kuribo64.melonDS", true),
    emu("retroarch_saturn", "RetroArch + Beetle Saturn", "GPL-2.0", "Saturn", "org.libretro.RetroArch", true, { core: "mednafen_saturn_libretro", core_ok: true, downloadable: true }),
    emu("retroarch_dc", "RetroArch + Flycast", "GPL-2.0", "Dreamcast · Naomi", "org.libretro.RetroArch", true, { core: "flycast_libretro", core_ok: true, downloadable: true }),
    emu("retroarch_mame", "RetroArch + MAME", "GPL-2.0+", "Neo Geo · CPS-1 · CPS-2 · CPS-3", "org.libretro.RetroArch", true, { core: "mame_libretro", core_ok: false, downloadable: true }),
    emu("xemu", "xemu", "GPL-2.0", "Xbox", "app.xemu.xemu", true, { downloadable: true }),
    emu("xenia", "Xenia Canary", "BSD-3-Clause", "Xbox 360", null, true, { downloadable: true }),
    emu("rpcs3", "RPCS3", "GPL-2.0", "PlayStation 3", "net.rpcs3.RPCS3", false, { downloadable: true }),
    emu("azahar", "Azahar", "GPL-2.0+", "Nintendo 3DS", "org.azahar_emu.Azahar", false, { downloadable: true }),
    emu("cemu", "Cemu", "MPL-2.0", "Wii U", "info.cemu.Cemu", false, { downloadable: true })],
  data_dir: "/home/usuario/.local/share/com.retrobox.app", platform: "linux", console_images,
  bios: { ps1: [{ label: "Japón", status: "respaldo", detail: "v3.0 · usa la BIOS de EE. UU." }, { label: "EE. UU.", status: "ok", detail: "v3.0 · scph5501.bin" }, { label: "Europa", status: "falta", detail: "scph5502.bin" }], ps2: [{ label: "Cualquier región", status: "falta", detail: "scph…bin" }],
    others: [
      { id: "saturn", name: "Saturn", slots: [{ label: "Japón", status: "falta", detail: "sega_101.bin" }, { label: "EE. UU. / Europa", status: "ok", detail: "mpr-17933.bin" }] },
      { id: "dc", name: "Dreamcast", slots: [{ label: "BIOS", status: "opcional", detail: "dc_boot.bin" }, { label: "Flash", status: "opcional", detail: "dc_flash.bin" }] },
      { id: "neogeo", name: "Neo Geo", slots: [{ label: "neogeo.zip", status: "falta", detail: "neogeo.zip" }] },
      { id: "xbox", name: "Xbox", slots: [{ label: "MCPX (mcpx_1.0.bin)", status: "falta", detail: "mcpx_1.0.bin" }, { label: "Flash", status: "falta", detail: "flash.bin" }] },
    ] },
};
