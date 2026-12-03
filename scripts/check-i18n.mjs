#!/usr/bin/env node
// Revisa que cada t("…") del frontend tenga traducción en src/i18n/en.ts y avisa de las que sobran.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "src");
const files = [];
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(tsx?|jsx?)$/.test(e.name) && !p.includes(`${path.sep}i18n${path.sep}`)) files.push(p);
  }
})(root);

const used = new Map();
const re = /\btk?\(\s*(["'`])((?:\\.|(?!\1).)*)\1/gs;
for (const f of files) {
  // Sin comentarios (los // al inicio de línea o tras un espacio, y los /* … */).
  const src = fs.readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");
  for (const m of src.matchAll(re)) {
    if (m[1] === "`" && m[2].includes("${")) { console.error(`✗ ${path.relative(root, f)}: t() con plantilla \`\${}\` (usa {variables}): ${m[2].slice(0, 60)}`); process.exitCode = 1; continue; }
    const key = m[2].replace(/\\(["'`\\])/g, "$1").replace(/\\n/g, "\n");
    used.set(key, path.relative(root, f));
  }
}
const enSrc = fs.readFileSync(path.join(root, "i18n", "en.ts"), "utf8");
const { EN } = await import("data:text/javascript," + encodeURIComponent(enSrc.replace(/export const EN: Record<string, string> =/, "export const EN =")));
const missing = [...used].filter(([k]) => !(k in EN));
const unused = Object.keys(EN).filter((k) => !used.has(k));
for (const [k, f] of missing) console.error(`✗ falta traducción (${f}): ${JSON.stringify(k)}`);
for (const k of unused) console.warn(`· sin uso: ${JSON.stringify(k)}`);
console.log(`${used.size} textos · ${missing.length} sin traducir · ${unused.length} sin uso`);
if (missing.length) process.exitCode = 1;
