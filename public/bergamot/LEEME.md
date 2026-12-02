# Traductor sin internet (Bergamot)

- `bergamot-translator.wasm` y `bergamot-translator.js`: motor Bergamot **v0.6.0**, la misma compilación que usa
  Firefox (licencia MPL-2.0). WASM del CDN de Firefox Remote Settings (colección `translations-wasm`,
  sha256 `f38ef807636a7c994afedaab7ff8ffe0d590d21897f05139f747b80fd7bbe926`); el JS de
  `toolkit/components/translations/bergamot-translator/` de mozilla-central. Código fuente:
  https://github.com/mozilla/translations y https://github.com/browsermt/bergamot-translator
- `traductor.worker.js`: worker propio de Retro Box.
- El modelo inglés → español no va aquí: se descarga desde Ajustes (ver `src-tauri/src/translator.rs`).
