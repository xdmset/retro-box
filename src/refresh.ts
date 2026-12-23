// Cada cuánto refresca la pantalla. Sirve para saber si la caja 3D va lenta: en una tele a 30 Hz,
// 33 ms por cuadro es lo normal; en un monitor de 60 Hz, no.

let ms = 1000 / 60;
/** Milisegundos entre un cuadro y otro de esta pantalla. */
export const frameTime = () => ms;

/** Mide unos cuantos cuadros vacíos. Toma uno de los más rápidos, no el promedio, por si justo hay algo pesado. */
export function measureRefresh(): Promise<void> {
  return new Promise((done) => {
    const gaps: number[] = [];
    let last = 0;
    const tick = (now: number) => {
      if (last) gaps.push(now - last);
      last = now;
      if (gaps.length < 24) { requestAnimationFrame(tick); return; }
      const fast = gaps.sort((a, b) => a - b)[6];
      // Ninguna pantalla va a menos de 24 Hz: si sale más lento, la que va atrasada es la PC.
      ms = fast > 3 && fast < 45 ? fast : 1000 / 60;
      done();
    };
    requestAnimationFrame(tick);
  });
}

/** Lo mide con la app ya en reposo, y otra vez si la ventana cambia de tamaño (quizá pasó a otra pantalla). */
export function watchRefresh() {
  let timer = window.setTimeout(measureRefresh, 2500);
  window.addEventListener("resize", () => { window.clearTimeout(timer); timer = window.setTimeout(measureRefresh, 1500); });
}
