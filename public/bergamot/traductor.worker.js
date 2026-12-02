// Traductor sin internet: Bergamot v0.6.0 (el motor de traducción de Firefox, MPL-2.0).
// Worker clásico. Recibe el modelo en→es como bytes (los manda la interfaz) y traduce textos de uno en uno
// para poder informar el avance. No usa SharedArrayBuffer ni hilos: funciona en WebKitGTK y WebView2.
/* global loadBergamot */
importScripts('bergamot-translator.js');

let bergamot, service, model;

function alinear(buf, align) {
  const m = new bergamot.AlignedMemory(buf.byteLength, align);
  m.getByteArrayView().set(new Uint8Array(buf));
  return m;
}

async function iniciar({ modelo, lex, vocab }) {
  const wasmBinary = await (await fetch('bergamot-translator.wasm')).arrayBuffer();
  bergamot = await new Promise((resolve, reject) => {
    const M = loadBergamot({
      wasmBinary, INITIAL_MEMORY: 41943040, print: () => {}, printErr: () => {},
      onAbort: () => reject(new Error('No se pudo cargar el traductor')),
      onRuntimeInitialized: async () => { await Promise.resolve(); resolve(M); },
    });
  });
  service = new bergamot.BlockingService({ cacheSize: 0 });
  const vocabs = new bergamot.AlignedMemoryList();
  vocabs.push_back(alinear(vocab, 64));
  // Misma configuración que usa Firefox para modelos "base".
  const config = '\n' + Object.entries({
    'beam-size': 1, normalize: '1.0', 'word-penalty': 0, 'max-length-break': 128, 'mini-batch-words': 1024,
    workspace: 128, 'max-length-factor': '2.0', 'skip-cost': true, 'cpu-threads': 0, quiet: true,
    'quiet-translation': true, 'gemm-precision': 'int8shiftAlphaAll', alignment: 'soft',
  }).map(([k, v]) => `            ${k}: ${v}\n`).join('') + '            ';
  model = new bergamot.TranslationModel('en', 'es', config, alinear(modelo, 256), alinear(lex, 64), vocabs, null);
}

function traducir(texto) {
  const msgs = new bergamot.VectorString();
  const opts = new bergamot.VectorResponseOptions();
  msgs.push_back(texto);
  opts.push_back({ qualityScores: false, alignment: false, html: false });
  const res = service.translate(model, msgs, opts);
  const out = res.get(0).getTranslatedText();
  msgs.delete(); opts.delete(); res.delete();
  return out;
}

onmessage = async ({ data: { id, tipo, args } }) => {
  try {
    if (tipo === 'iniciar') {
      await iniciar(args);
      postMessage({ id, ok: true });
    } else if (tipo === 'traducir') {
      const salida = [];
      for (let i = 0; i < args.textos.length; i++) {
        const t = args.textos[i];
        // Los textos vacíos rompen la traducción: se devuelven tal cual.
        salida.push(t.trim() ? traducir(t) : t);
        postMessage({ id, progreso: { hecho: i + 1, total: args.textos.length } });
      }
      postMessage({ id, ok: true, salida });
    }
  } catch (e) {
    postMessage({ id, error: String((e && e.message) || e) });
  }
};
