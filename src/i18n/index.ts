// Idioma de la interfaz. Los textos se escriben en español dentro de t("…"); el diccionario `en.ts`
// tiene su traducción al inglés con la misma frase en español como clave.
//
//   t("Juegos recientes")                       → "Recent games" en inglés
//   t("{n} juegos", { n: 3 })                   → "3 games"
//
// `npm run i18n` revisa que cada t("…") tenga su traducción.
import { EN } from "./en";

export type Lang = "es" | "en";
let lang: Lang = "es";

export function setLang(l: string | undefined) {
  lang = l === "en" ? "en" : "es";
  document.documentElement.lang = lang;
}

export function getLang(): Lang {
  return lang;
}

/** Locale para fechas y números. */
export function locale(): string {
  return lang === "en" ? "en-US" : "es-MX";
}

export function t(es: string, vars?: Record<string, string | number>): string {
  let s = lang === "en" ? EN[es] ?? es : es;
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
  return s;
}

/** Marca un texto para traducir más tarde con t(texto) (tablas, listas). No traduce: solo lo registra
 *  para que `npm run i18n` revise que tenga su inglés. */
export const tk = (es: string) => es;
