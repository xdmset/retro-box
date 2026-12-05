#!/usr/bin/env node
// Descarga las versiones oficiales y portables de los emuladores en emulators/<clave>/ para que
// el instalador de Retro Box los incluya. Uso:
//
//   node scripts/fetch-emulators.mjs            (sistema actual)
//   node scripts/fetch-emulators.mjs windows    (o linux)
//
// RETROBOX_EMU_DIR cambia la carpeta de salida y RETROBOX_SOLO=clave1,clave2 baja solo esos (útil para probar).
// Necesita 7-Zip en el PATH (7z, 7za o 7zz). Si existe GITHUB_TOKEN se usa para no topar el límite de la API.
// Cada emulador guarda su versión en emulators/<clave>/.version; si ya está la última, no se vuelve a bajar.
// En Linux, ares y Dolphin no publican binarios portables: Retro Box los instala con Flatpak desde Ajustes.
// Los pesados (núcleo de MAME ~300 MB, RPCS3, Azahar, Cemu) no van en el instalador: se bajan desde Ajustes
// (src-tauri/src/standalone.rs) para que las actualizaciones no pesen de más.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const OS = process.argv[2] ?? (process.platform === "win32" ? "windows" : "linux");
if (!["windows", "linux"].includes(OS)) {
  console.error(`Sistema no soportado: ${OS} (usa windows o linux)`);
  process.exit(1);
}
const ROOT = process.env.RETROBOX_EMU_DIR ? path.resolve(process.env.RETROBOX_EMU_DIR) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "emulators");
const TMP = path.join(ROOT, ".descargas");
const SEVEN = ["7z", "7za", "7zz"].find((b) => spawnSync(b, ["i"], { stdio: "ignore" }).status === 0);
if (!SEVEN) {
  console.error("Falta 7-Zip (7z) en el PATH.");
  process.exit(1);
}

// ---------- utilidades ----------

const headers = { "User-Agent": "retro-box-build", ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}) };

async function json(url) {
  const r = await fetch(url, { headers });
  if (!r.ok) throw new Error(`${url} → ${r.status}`);
  return r.json();
}

async function text(url) {
  const r = await fetch(url, { headers: { "User-Agent": "retro-box-build" } });
  if (!r.ok) throw new Error(`${url} → ${r.status}`);
  return r.text();
}

/** Última versión publicada en GitHub y el archivo que coincide con el patrón. */
async function github(repo, pattern) {
  const rel = await json(`https://api.github.com/repos/${repo}/releases/latest`);
  const asset = rel.assets.find((a) => pattern.test(a.name));
  if (!asset) throw new Error(`${repo} ${rel.tag_name}: no hay archivo que coincida con ${pattern}`);
  return { version: rel.tag_name, url: asset.browser_download_url, file: asset.name };
}

/** Última versión estable de RetroArch en el buildbot de libretro. */
async function retroarch(platform) {
  const html = await text("https://buildbot.libretro.com/stable/");
  const versions = [...html.matchAll(/href="\/stable\/(\d+(?:\.\d+)+)\/"/g)].map((m) => m[1]);
  const cmp = (a, b) => { const x = a.split(".").map(Number), y = b.split(".").map(Number); for (let i = 0; i < Math.max(x.length, y.length); i++) { if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0); } return 0; };
  const v = versions.sort(cmp).at(-1);
  return { version: v, url: `https://buildbot.libretro.com/stable/${v}/${platform}/x86_64/RetroArch.7z`, file: `RetroArch-${platform}.7z` };
}

/** Última versión de Dolphin (las etiquetas son como 2609, 2609a, 2609b). */
async function dolphin() {
  const tags = (await json("https://api.github.com/repos/dolphin-emu/dolphin/tags?per_page=50")).map((t) => t.name).filter((n) => /^\d{4}[a-z]?$/.test(n));
  tags.sort((a, b) => parseInt(a) - parseInt(b) || a.localeCompare(b));
  const v = tags.at(-1);
  return { version: v, url: `https://dl.dolphin-emu.org/releases/${v}/dolphin-${v}-x64.7z`, file: `dolphin-${v}-x64.7z` };
}

async function download(url, file) {
  const dst = path.join(TMP, file);
  if (fs.existsSync(dst)) return dst;
  process.stdout.write(`  ↓ ${url}\n`);
  const r = await fetch(url, { headers: { "User-Agent": "retro-box-build" }, redirect: "follow" });
  if (!r.ok) throw new Error(`${url} → ${r.status}`);
  fs.writeFileSync(dst + ".part", Buffer.from(await r.arrayBuffer()));
  fs.renameSync(dst + ".part", dst);
  return dst;
}

function extract(archive, dir, exclude = []) {
  const r = spawnSync(SEVEN, ["x", "-y", archive, `-o${dir}`, ...exclude.map((e) => `-xr!${e}`)], { stdio: ["ignore", "ignore", "inherit"] });
  if (r.status !== 0) throw new Error(`No se pudo descomprimir ${archive}`);
}

function find(dir, test) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isFile() && test(e.name)) return p;
    if (e.isDirectory()) { const f = find(p, test); if (f) return f; }
  }
  return null;
}

function findDir(dir, name) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    const p = path.join(dir, e.name);
    if (e.name === name) return p;
    const f = findDir(p, name);
    if (f) return f;
  }
  return null;
}

/** Copia un ejecutable (AppImage o binario) con el nombre que busca Retro Box. */
function place(src, dir, name) {
  const dst = path.join(dir, name);
  fs.copyFileSync(src, dst);
  fs.chmodSync(dst, 0o755);
}

/** Descomprime y deja dentro un único ejecutable de Linux con el nombre indicado. */
async function unpackExe(src, dir, name, test) {
  const work = path.join(TMP, `x-${name}`);
  fs.rmSync(work, { recursive: true, force: true });
  extract(await download(src.url, src.file), work);
  const exe = find(work, test);
  if (!exe) throw new Error(`No encontré el ejecutable de ${name} en ${src.file}`);
  place(exe, dir, name);
  fs.rmSync(work, { recursive: true, force: true });
}

// Núcleos de libretro que van junto a RetroArch: PS1 (Beetle PSX HW), Saturn (Beetle Saturn) y Dreamcast/Naomi (Flycast).
const CORES = ["mednafen_psx_hw_libretro", "mednafen_saturn_libretro", "flycast_libretro"];

// ---------- emuladores ----------
// Cada uno: clave (carpeta), nombre, licencia, código fuente y cómo instalarlo en cada sistema.

const EMULATORS = [
  {
    key: "mesen", name: "Mesen 2", license: "GPL-3.0", source: "https://github.com/SourMesen/Mesen2",
    windows: { get: () => github("SourMesen/Mesen2", /_Windows\.zip$/), install: async (s, d) => extract(await download(s.url, s.file), d) },
    linux: { get: () => github("SourMesen/Mesen2", /_Linux_x64\.zip$/), install: (s, d) => unpackExe(s, d, "Mesen", (n) => n === "Mesen") },
  },
  {
    key: "mgba", name: "mGBA", license: "MPL-2.0", source: "https://github.com/mgba-emu/mgba",
    windows: { get: () => github("mgba-emu/mgba", /-win64\.7z$/), install: async (s, d) => extract(await download(s.url, s.file), d) },
    linux: { get: () => github("mgba-emu/mgba", /-appimage-x64\.appimage$/), install: async (s, d) => place(await download(s.url, s.file), d, "mgba-qt") },
  },
  {
    key: "ares", name: "ares", license: "ISC", source: "https://github.com/ares-emulator/ares",
    windows: { get: () => github("ares-emulator/ares", /^ares-windows-x64\.zip$/), install: async (s, d) => extract(await download(s.url, s.file), d) },
  },
  {
    key: "retroarch_psx", name: "RetroArch + Beetle PSX HW + Beetle Saturn + Flycast", license: "GPL-3.0 (RetroArch) · GPL-2.0 (Beetle PSX, Beetle Saturn, Flycast)", source: "https://github.com/libretro/RetroArch · https://github.com/libretro/beetle-psx-libretro · https://github.com/libretro/beetle-saturn-libretro · https://github.com/flyinghead/flycast",
    windows: {
      get: () => retroarch("windows"),
      install: async (s, d) => {
        // Sin "assets" (íconos del menú, ~150 MB): RetroArch funciona igual y Retro Box abre los juegos directo.
        extract(await download(s.url, s.file), d, ["assets"]);
        const exe = find(d, (n) => n.toLowerCase() === "retroarch.exe");
        if (!exe) throw new Error("No encontré retroarch.exe");
        const cores = path.join(path.dirname(exe), "cores");
        fs.mkdirSync(cores, { recursive: true });
        for (const core of CORES) extract(await download(`https://buildbot.libretro.com/nightly/windows/x86_64/latest/${core}.dll.zip`, `${core}-windows.zip`), cores);
      },
    },
    linux: {
      get: () => retroarch("linux"),
      install: async (s, d) => {
        // Además del AppImage se conservan los perfiles de control (autoconfig): con el controlador udev de
        // Linux, RetroArch no reconoce ningún mando sin ellos. Retro Box se los indica con --appendconfig.
        const work = path.join(TMP, "x-retroarch");
        fs.rmSync(work, { recursive: true, force: true });
        extract(await download(s.url, s.file), work, ["assets"]);
        const exe = find(work, (n) => n.endsWith(".AppImage"));
        if (!exe) throw new Error("No encontré el AppImage de RetroArch");
        place(exe, d, "retroarch");
        const auto = findDir(work, "autoconfig");
        if (!auto) throw new Error("No encontré los perfiles de control (autoconfig) de RetroArch");
        fs.cpSync(auto, path.join(d, "autoconfig"), { recursive: true });
        fs.rmSync(work, { recursive: true, force: true });
        const cores = path.join(d, "cores");
        fs.mkdirSync(cores, { recursive: true });
        for (const core of CORES) extract(await download(`https://buildbot.libretro.com/nightly/linux/x86_64/latest/${core}.so.zip`, `${core}-linux.zip`), cores);
      },
    },
  },
  {
    key: "pcsx2", name: "PCSX2", license: "GPL-3.0", source: "https://github.com/PCSX2/pcsx2",
    windows: { get: () => github("PCSX2/pcsx2", /-windows-x64-Qt\.7z$/), install: async (s, d) => extract(await download(s.url, s.file), d) },
    linux: { get: () => github("PCSX2/pcsx2", /-linux-appimage-x64-Qt\.AppImage$/), install: async (s, d) => place(await download(s.url, s.file), d, "pcsx2-qt") },
  },
  {
    key: "dolphin", name: "Dolphin", license: "GPL-2.0+", source: "https://github.com/dolphin-emu/dolphin",
    windows: { get: dolphin, install: async (s, d) => extract(await download(s.url, s.file), d) },
  },
  {
    key: "ppsspp", name: "PPSSPP", license: "GPL-2.0+", source: "https://github.com/hrydgard/ppsspp",
    windows: { get: () => github("hrydgard/ppsspp", /-Windows-x64\.zip$/), install: async (s, d) => extract(await download(s.url, s.file), d) },
    linux: { get: () => github("hrydgard/ppsspp", /-anylinux-x86_64\.AppImage$/), install: async (s, d) => place(await download(s.url, s.file), d, "PPSSPPSDL") },
  },
  {
    key: "melonds", name: "melonDS", license: "GPL-3.0", source: "https://github.com/melonDS-emu/melonDS",
    windows: { get: () => github("melonDS-emu/melonDS", /-windows-x86_64\.zip$/), install: async (s, d) => extract(await download(s.url, s.file), d) },
    linux: { get: () => github("melonDS-emu/melonDS", /-appimage-x86_64\.zip$/), install: (s, d) => unpackExe(s, d, "melonDS", (n) => n.endsWith(".AppImage")) },
  },
  {
    key: "xemu", name: "xemu", license: "GPL-2.0", source: "https://github.com/xemu-project/xemu",
    windows: { get: () => github("xemu-project/xemu", /^xemu-[\d.]+-windows-x86_64\.zip$/), install: async (s, d) => extract(await download(s.url, s.file), d) },
    linux: { get: () => github("xemu-project/xemu", /^xemu-[\d.]+-x86_64\.AppImage$/), install: async (s, d) => place(await download(s.url, s.file), d, "xemu") },
  },
  {
    key: "xenia", name: "Xenia Canary", license: "BSD-3-Clause", source: "https://github.com/xenia-canary/xenia-canary",
    windows: { get: () => github("xenia-canary/xenia-canary", /^xenia_canary_windows\.7z$/), install: async (s, d) => extract(await download(s.url, s.file), d) },
    linux: {
      get: () => github("xenia-canary/xenia-canary", /^xenia_canary_linux\.AppImage$/),
      // portable.txt: guarda la configuración junto al programa, como en Windows.
      install: async (s, d) => { place(await download(s.url, s.file), d, "xenia_canary"); fs.writeFileSync(path.join(d, "portable.txt"), ""); },
    },
  },
];

// ---------- principal ----------

fs.mkdirSync(TMP, { recursive: true });
const done = [];
let failed = 0;
const SOLO = process.env.RETROBOX_SOLO?.split(",");
for (const emu of EMULATORS) {
  if (SOLO && !SOLO.includes(emu.key)) continue;
  const how = emu[OS];
  const dir = path.join(ROOT, emu.key);
  if (!how) {
    console.log(`· ${emu.name}: sin versión portable para ${OS} (se instala con Flatpak desde Ajustes)`);
    continue;
  }
  try {
    const src = await how.get();
    const stamp = path.join(dir, ".version");
    if (fs.existsSync(stamp) && fs.readFileSync(stamp, "utf8").trim() === `${OS} ${src.version}`) {
      console.log(`✓ ${emu.name} ${src.version} (ya estaba)`);
    } else {
      console.log(`→ ${emu.name} ${src.version}`);
      fs.rmSync(dir, { recursive: true, force: true });
      fs.mkdirSync(dir, { recursive: true });
      await how.install(src, dir);
      fs.writeFileSync(stamp, `${OS} ${src.version}\n`);
    }
    done.push({ ...emu, version: src.version, url: src.url });
  } catch (e) {
    failed++;
    console.error(`✗ ${emu.name}: ${e.message}`);
  }
}
fs.rmSync(TMP, { recursive: true, force: true });

// Créditos y licencias: las licencias GPL piden indicar dónde obtener el código fuente.
const credits = [
  "# Emuladores incluidos en Retro Box",
  "",
  "Retro Box incluye estos emuladores de código abierto sin modificarlos. Cada uno conserva su licencia;",
  "los textos completos vienen dentro de su carpeta o en su repositorio. El código fuente de la versión",
  "incluida está en el enlace de cada uno (etiqueta de la versión indicada).",
  "",
  "| Emulador | Versión | Licencia | Código fuente | Descarga original |",
  "|---|---|---|---|---|",
  ...done.map((e) => `| ${e.name} | ${e.version} | ${e.license} | ${e.source} | ${e.url} |`),
  "",
  "Las BIOS de las consolas no se incluyen: tienen derechos de autor. Cada usuario agrega la suya en Ajustes → BIOS.",
  "",
];
fs.writeFileSync(path.join(ROOT, "CREDITOS.md"), credits.join("\n"));
console.log(`\nListo: ${done.length} emuladores en ${ROOT}${failed ? ` · ${failed} con error` : ""}`);
process.exit(failed ? 1 : 0);
