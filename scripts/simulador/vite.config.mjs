// Interfaz de Retro Box en el navegador, con el backend simulado (scripts/simulador/mock.js).
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { snapshot } from "./datos.mjs";

/** Miniaturas como las del protocolo `mini` de la app (con ImageMagick; si no está, la imagen completa). */
const minis = new Map();
function mini(req, res) {
  const url = new URL(req.url, "http://x"), file = decodeURIComponent(url.pathname), key = `${file}|${url.searchParams.get("w")}`;
  const w = Math.min(2000, Math.max(16, Number(url.searchParams.get("w")) || 480));
  const send = (buf) => { res.setHeader("content-type", "image/webp"); res.setHeader("access-control-allow-origin", "*"); res.end(buf); };
  if (minis.has(key)) return send(minis.get(key));
  execFile("magick", [file, "-resize", `${w}x${w * 4}>`, "webp:-"], { encoding: "buffer", maxBuffer: 2 ** 26 }, (e, out) => {
    if (e || !out.length) { try { res.end(fs.readFileSync(file)); } catch { res.statusCode = 404; res.end(); } return; }
    minis.set(key, out);
    send(out);
  });
}

const here = path.dirname(fileURLToPath(import.meta.url));
export default defineConfig({
  root: path.resolve(here, "..", ".."),
  plugins: [
    react(),
    {
      name: "retrobox-simulador",
      configureServer(server) {
        server.middlewares.use("/__mini", mini);
        server.middlewares.use("/__simulador/datos.json", (_req, res) => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(snapshot)); });
      },
      transformIndexHtml(html) {
        return html.replace("<head>", `<head><script src="/@fs${path.join(here, "mock.js")}"></script>`);
      },
    },
  ],
  server: { port: 1499, strictPort: true, fs: { strict: false, allow: ["/"] } },
});
