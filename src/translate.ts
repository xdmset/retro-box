// Traducción sin internet de las descripciones (inglés → español) con Bergamot en un Web Worker.
// El modelo lo descarga el backend (`download_translator`) y se lo pasa al worker como bytes.
import { invoke } from "@tauri-apps/api/core";

let worker: Worker | null = null;
let ready: Promise<void> | null = null;
let seq = 0;

type Msg = { id: number; ok?: boolean; error?: string; salida?: string[]; progreso?: { hecho: number; total: number } };

function call(tipo: string, args: unknown, transfer: Transferable[] = [], onProgress?: (done: number, total: number) => void) {
  const w = worker!;
  return new Promise<Msg>((resolve, reject) => {
    const id = ++seq;
    const h = ({ data }: MessageEvent<Msg>) => {
      if (data.id !== id) return;
      if (data.progreso) { onProgress?.(data.progreso.hecho, data.progreso.total); return; }
      w.removeEventListener("message", h);
      if (data.error) reject(new Error(data.error));
      else resolve(data);
    };
    w.addEventListener("message", h);
    w.postMessage({ id, tipo, args }, transfer);
  });
}

/** Carga el motor y el modelo una sola vez (unos 300 ms; el modelo ocupa ~40 MB de memoria). */
function start(): Promise<void> {
  if (ready) return ready;
  worker = new Worker("/bergamot/traductor.worker.js");
  ready = (async () => {
    const [modelo, lex, vocab] = await Promise.all(
      ["model.enes.intgemm.alphas.bin", "lex.50.50.enes.s2t.bin", "vocab.enes.spm"].map((name) => invoke<ArrayBuffer>("translator_file", { name })),
    );
    await call("iniciar", { modelo, lex, vocab }, [modelo, lex, vocab]);
  })().catch((e) => {
    // Si falla, la próxima vez se vuelve a intentar desde cero.
    worker?.terminate();
    worker = null;
    ready = null;
    throw e;
  });
  return ready;
}

/** Traduce varios textos; `onProgress(hechos, total)` después de cada uno. */
export async function translateMany(texts: string[], onProgress?: (done: number, total: number) => void): Promise<string[]> {
  await start();
  const r = await call("traducir", { textos: texts }, [], onProgress);
  return r.salida ?? [];
}

/** Libera la memoria del traductor (cuando ya no se va a usar). */
export function stopTranslator() {
  worker?.terminate();
  worker = null;
  ready = null;
}
