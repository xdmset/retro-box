// Sonidos de la interfaz, sintetizados con Web Audio (sin archivos). Cortos y suaves: acompañan, no estorban.

export type Sound = "move" | "ok" | "back" | "open" | "close" | "flip" | "fav" | "launch" | "tick" | "win";

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;
let enabled = true;
let last = 0;

/** Se enciende o apaga desde Ajustes → Apariencia. */
export function setSounds(on: boolean) { enabled = on; }

function start(): AudioContext {
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = 0.9;
    master.connect(ctx.destination);
  }
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  return ctx;
}

/** Una nota con ataque suave; `to`: frecuencia a la que se desliza. */
function tone(at: number, freq: number, dur: number, gain: number, type: OscillatorType = "triangle", to = freq) {
  const c = ctx!, o = c.createOscillator(), g = c.createGain(), t = c.currentTime + at;
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (to !== freq) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master!);
  o.start(t);
  o.stop(t + dur + 0.02);
}

/** Ruido filtrado: roces y chasquidos de plástico. */
function noise(at: number, dur: number, gain: number, from: number, to = from, q = 1.2) {
  const c = ctx!, t = c.currentTime + at;
  if (!noiseBuf) {
    noiseBuf = c.createBuffer(1, c.sampleRate / 2, c.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
  s.buffer = noiseBuf;
  f.type = "bandpass";
  f.Q.value = q;
  f.frequency.setValueAtTime(from, t);
  if (to !== from) f.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + Math.min(0.01, dur / 3));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(master!);
  s.start(t, Math.random() * 0.2);
  s.stop(t + dur + 0.02);
}

const PLAY: Record<Sound, () => void> = {
  move: () => tone(0, 940, 0.045, 0.035, "sine", 780),
  ok: () => { tone(0, 660, 0.07, 0.05); tone(0.045, 990, 0.1, 0.045); },
  back: () => tone(0, 520, 0.11, 0.045, "triangle", 330),
  // Broche del estuche: dos chasquidos y el roce de la tapa.
  open: () => { noise(0, 0.03, 0.22, 3200); noise(0.045, 0.05, 0.16, 1700); noise(0.07, 0.22, 0.05, 500, 1500, 0.8); },
  close: () => { noise(0, 0.2, 0.045, 1400, 500, 0.8); noise(0.2, 0.04, 0.24, 2100); tone(0.2, 150, 0.07, 0.08, "sine", 90); },
  flip: () => noise(0, 0.2, 0.05, 420, 1900, 0.9),
  fav: () => [880, 1174.7, 1568].forEach((f, i) => tone(i * 0.06, f, 0.14, 0.04, "sine")),
  launch: () => {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(i * 0.075, f, 0.34, 0.05));
    tone(0, 65.4, 0.6, 0.12, "sine", 49);
    noise(0.05, 0.5, 0.025, 300, 5000, 0.6);
  },
  tick: () => tone(0, 1250, 0.03, 0.04, "square", 900),
  win: () => { [523.25, 783.99, 1046.5, 1318.5].forEach((f, i) => tone(i * 0.05, f, 0.5, 0.045)); },
};

export function play(kind: Sound) {
  if (!enabled) return;
  const now = performance.now();
  // Al mantener una dirección no se amontonan.
  if ((kind === "move" || kind === "tick") && now - last < 34) return;
  last = now;
  try { start(); PLAY[kind](); } catch { /* sin audio disponible */ }
}
