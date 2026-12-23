import { tk } from "./i18n";

// Novedades de cada versión (se muestran una vez después de actualizar). Texto en español dentro de t()
// al mostrarse; su inglés va en i18n/en.ts. La más nueva va primero.
export const CHANGELOG: { version: string; items: string[] }[] = [
  {
    version: "0.2.0",
    items: [
      tk("Cajas 3D como las de verdad: cada consola con sus medidas, su plástico o cartón y el lomo y la contraportada reales. Ábrelas y saca el disco o el cartucho."),
      tk("Los juegos de arcade se ven como un mueble recreativo, con su marquesina y la pantalla encendida."),
      tk("Vista de estante en la Biblioteca: tu colección parada en repisas, con sus lomos reales y a escala."),
      tk("\"Sorpréndeme\" elige por ti cuando no sabes qué jugar."),
      tk("Vitrina: tras unos minutos sin usar Retro Box, tus juegos desfilan en 3D (se ajusta en Apariencia)."),
      tk("La ficha muestra el logotipo y la ilustración del juego, y al jugar aparece su disco o cartucho."),
      tk("En el Diario, tu año jugando día por día, tus rachas y el tiempo por consola."),
      tk("Más ligero: portadas en miniatura y una Biblioteca que solo dibuja lo que se ve, aunque tengas miles de juegos."),
      tk("Con el control: LT/RT saltan de letra, el stick derecho gira la caja y al presionarlo se abre. Ahora se llega a todos los botones y, al regresar, sigues en el juego en el que ibas."),
      tk("El tema claro se lee mejor."),
    ],
  },
  {
    version: "0.1.8",
    items: [
      tk("12 consolas nuevas: Dreamcast, Saturn, Naomi, Neo Geo, CPS-1, CPS-2, CPS-3, Xbox, Xbox 360, PS3, 3DS y Wii U (todas con emuladores de código abierto)."),
      tk("Los emuladores grandes (MAME, RPCS3, Azahar, Cemu) se descargan con un botón en Ajustes → Emuladores."),
      tk("Los juegos de arcade se reconocen por el nombre de su .zip (sf2.zip, kof98.zip…) y muestran su título real."),
      tk("BIOS de Saturn, Dreamcast, Naomi, Neo Geo y Xbox, y firmware de PS3, desde Ajustes → BIOS."),
      tk("Elige en Ajustes si la caja del juego se ve en 2D o en 3D; la 3D usa el lomo real del juego."),
      tk("Edita a mano la descripción, fecha, clasificación y demás datos de un juego."),
      tk("Los .zip y .7z de juegos se descomprimen solos al escanear, y los juegos nuevos bajan sus datos y portadas."),
      tk("\"Jugar en línea\" solo aparece en juegos de más de un jugador, con guías para los emuladores nuevos."),
      tk("Botón \"Descargar juegos\" que abre la página que tú elijas."),
    ],
  },
  {
    version: "0.1.7",
    items: [
      tk("Juega en línea: en PS1 crea una partida con código y tu amigo se une escribiéndolo; guías para GameCube/Wii, PSP, NES/SNES y DS."),
      tk("Asigna los botones del control para PS1 (RetroArch), PS2 (PCSX2) y GameCube (Dolphin en Windows) desde Jugadores y controles."),
      tk("Botón \"Atrás\" y flechas para pasar al juego anterior o siguiente (también con LB/RB)."),
      tk("Mira la caja de tus juegos en 3D: presiona la carátula y elige \"Caja 3D\"."),
      tk("El carrusel muestra las imágenes completas, sin franjas negras."),
      tk("Filtra tu biblioteca por estado (En espera, Abandonado…)."),
      tk("\"Descargar portadas faltantes\" también baja las contraportadas."),
      tk("La contraportada de LaunchBox se descarga directo, sin pasos previos."),
      tk("Abre cualquier emulador desde Jugadores y controles."),
      tk("Cambia la carpeta de capturas desde el Diario."),
      tk("Íconos más claros para Consolas y Controles; barras de scroll con el estilo de la app."),
    ],
  },
  {
    version: "0.1.6",
    items: [
      tk("Califica tus juegos de 1 a 5 estrellas (con medias estrellas)."),
      tk("Marca el estado de cada juego: No empezado, Empezado, Completado, En espera o Abandonado."),
      tk("Carrusel de capturas e imágenes en la ficha de cada juego."),
      tk("Contraportadas desde LaunchBox (en Opciones del juego)."),
      tk("Diario con tus estadísticas: más jugados, actividad de 30 días e historial."),
      tk("La ficha del juego es más limpia: lo técnico está en Opciones del juego."),
      tk("Arreglado: la contraportada se veía negra al pasar el cursor."),
    ],
  },
  {
    version: "0.1.5",
    items: [
      tk("La ficha del juego aprovecha toda la pantalla."),
      tk("Presiona la carátula para verla en grande (y la contraportada)."),
      tk("Los nombres largos se desplazan solos para poder leerlos."),
      tk("Arreglado: el scroll de la biblioteca ya no regresa solo hacia arriba."),
      tk("El control solo maneja Retro Box cuando su ventana está activa."),
      tk("Botón de ajustes arriba a la derecha; idioma y tema más claros."),
      tk("Más animaciones en la interfaz."),
    ],
  },
  {
    version: "0.1.4",
    items: [
      tk("Retro Box en inglés y español."),
      tk("Las descripciones se traducen al español sin internet."),
      tk("Filtros por género y por década de salida."),
      tk("Busca la portada de cualquier juego en internet."),
      tk("Estado del control en cada emulador (Jugadores y controles)."),
    ],
  },
  {
    version: "0.1.3",
    items: [tk("Insignias oficiales de la ESRB."), tk("La barra de pistas muestra botones del control o teclas del teclado según lo que uses.")],
  },
];

/** Novedades de las versiones más nuevas que `since` (hasta `current`, incluida). */
export function changesSince(since: string, current: string) {
  const n = (v: string) => v.split(".").map((x) => parseInt(x, 10) || 0);
  const cmp = (a: string, b: string) => { const x = n(a), y = n(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };
  return CHANGELOG.filter((c) => cmp(c.version, since) > 0 && cmp(c.version, current) <= 0);
}
