import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Configuración recomendada por Tauri: puerto fijo y sin limpiar la consola.
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    // No vigilar ROMs, emuladores ni el código de Rust (Tauri ya vigila este último).
    watch: { ignored: ["**/roms/**", "**/emulators/**", "**/src-tauri/**"] },
  },
  envPrefix: ["VITE_", "TAURI_ENV_"],
  build: {
    target: "es2022",
    sourcemap: false,
  },
});
