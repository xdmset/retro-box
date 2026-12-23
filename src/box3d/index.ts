// Puerta de entrada al motor 3D: three.js pesa, así que solo se carga cuando se ve la primera caja.
import type * as Engine from "./engine";

let loading: Promise<typeof Engine> | null = null;

export function loadEngine(): Promise<typeof Engine> {
  loading ??= import("./engine").catch((e) => { loading = null; throw e; });
  return loading;
}

/** Suelta la memoria de video (al abrir un juego, para dejársela al emulador). */
export function releaseEngine() {
  loading?.then((m) => m.releaseStage()).catch(() => {});
}

export type { BoxInput } from "./build";
export type { BoxStage, StageState } from "./engine";
