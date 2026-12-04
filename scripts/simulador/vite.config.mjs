// Interfaz de Retro Box en el navegador, con el backend simulado (scripts/simulador/mock.js).
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { snapshot } from "./datos.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
export default defineConfig({
  root: path.resolve(here, "..", ".."),
  plugins: [
    react(),
    {
      name: "retrobox-simulador",
      configureServer(server) {
        server.middlewares.use("/__simulador/datos.json", (_req, res) => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(snapshot)); });
      },
      transformIndexHtml(html) {
        return html.replace("<head>", `<head><script src="/@fs${path.join(here, "mock.js")}"></script>`);
      },
    },
  ],
  server: { port: 1499, strictPort: true, fs: { strict: false, allow: ["/"] } },
});
