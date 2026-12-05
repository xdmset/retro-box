// Mensajes que llegan del backend (Rust) en español: errores de comandos, avisos al cerrar un juego,
// resultados de BIOS… Se traducen aquí, en un solo lugar, con plantillas: {x} toma cualquier texto.
// Si un mensaje no coincide con ninguna plantilla se muestra tal cual.
import { getLang } from "./index";

const TEMPLATES: [string, string][] = [
  // Juegos y emuladores
  ["Ya hay un juego abierto.", "A game is already running."],
  ["No se encontró el juego. Vuelve a escanear la biblioteca.", "Game not found. Scan your library again."],
  ["No se encontró el juego.", "Game not found."],
  ["El archivo del juego ya no está en su carpeta. Vuelve a escanear la biblioteca.", "The game file is no longer in its folder. Scan your library again."],
  ["Consola desconocida.", "Unknown console."],
  ["Consola no válida.", "Invalid console."],
  ["Emulador desconocido.", "Unknown emulator."],
  ["{a} está desactivado. Actívalo en Ajustes.", "{a} is disabled. Turn it on in Settings."],
  ["No se encontró {a}. Ponlo en la carpeta \"emulators/{b}\" o indica su ruta en Ajustes.", "{a} was not found. Put it in the \"emulators/{b}\" folder or set its path in Settings."],
  ["No se encontró {a}.", "{a} was not found."],
  ["No se pudo crear la lista de discos: {a}", "Couldn't create the disc list: {a}"],
  ["No se pudo abrir {a}: {b}", "Couldn't open {a}: {b}"],
  ["{a} se cerró al iniciar (código {b}). Revisa la ROM, el BIOS o los argumentos en Ajustes.", "{a} closed right after starting (code {b}). Check the ROM, the BIOS or the arguments in Settings."],
  ["Falta el núcleo de RetroArch \"{a}\". Descárgalo en Ajustes → Emuladores.", "The RetroArch core \"{a}\" is missing. Download it in Settings → Emulators."],
  ["No se encontró {a}. Descárgalo en Ajustes → Emuladores.", "{a} was not found. Download it in Settings → Emulators."],
  ["Retro Box no puede descargar este emulador; instálalo a mano.", "Retro Box can't download this emulator; install it yourself."],
  ["La última versión de {a} no trae un archivo para este sistema.", "The latest {a} release has no file for this system."],
  ["No se pudo descargar el emulador: {a}", "Couldn't download the emulator: {a}"],
  ["No se pudo descargar el disco duro de Xbox. Revisa tu conexión.", "Couldn't download the Xbox hard drive. Check your connection."],
  ["Falta la BIOS de Saturn. Agrégala en Ajustes → BIOS (ahí mismo hay una guía).", "The Saturn BIOS is missing. Add it in Settings → BIOS (there's a guide there)."],
  ["Falta la BIOS de Xbox. Agrégala en Ajustes → BIOS (ahí mismo hay una guía).", "The Xbox BIOS is missing. Add it in Settings → BIOS (there's a guide there)."],
  ["Falta el firmware de PS3. Instálalo en Ajustes → BIOS (ahí mismo hay una guía).", "The PS3 firmware is missing. Install it in Settings → BIOS (there's a guide there)."],
  ["No se encontró RPCS3. Descárgalo en Ajustes → Emuladores.", "RPCS3 was not found. Download it in Settings → Emulators."],
  ["No se pudo abrir RPCS3: {a}", "Couldn't open RPCS3: {a}"],
  ["Falta el núcleo de PS1. Abre RetroArch → Online Updater → Core Downloader → \"Sony - PlayStation (Beetle PSX HW)\".", "The PS1 core is missing. Open RetroArch → Online Updater → Core Downloader → \"Sony - PlayStation (Beetle PSX HW)\"."],
  ["Este emulador no está en Flatpak.", "This emulator isn't available on Flatpak."],
  ["Flatpak no está instalado en este equipo.", "Flatpak isn't installed on this computer."],
  ["Flatpak no pudo instalar {a}: {b}", "Flatpak couldn't install {a}: {b}"],
  ["No se pudo configurar el control en PCSX2: {a}", "Couldn't set up the controller in PCSX2: {a}"],
  ["No se pudo configurar el control en Dolphin: {a}", "Couldn't set up the controller in Dolphin: {a}"],
  // BIOS
  ["Falta la BIOS de PS1. Agrégala en Ajustes → BIOS (ahí mismo hay una guía).", "The PS1 BIOS is missing. Add it in Settings → BIOS (there's a guide there)."],
  ["Falta la BIOS de PS2. Agrégala en Ajustes → BIOS (ahí mismo hay una guía).", "The PS2 BIOS is missing. Add it in Settings → BIOS (there's a guide there)."],
  ["{a}: Mide lo mismo que una BIOS de PS1, pero no lo es (no tiene la firma de Sony).", "{a}: It's the size of a PS1 BIOS, but it isn't one (it lacks Sony's signature)."],
  ["{a}: Mide lo mismo que una BIOS de PS2, pero no lo es (no tiene su directorio interno).", "{a}: It's the size of a PS2 BIOS, but it isn't one (it lacks its internal directory)."],
  ["{a}: No es una BIOS de PS1 (512 KB) ni de PS2 (4 MB): el archivo mide {b} KB. Si viene en un .zip, descomprímelo primero.", "{a}: Not a PS1 (512 KB) or PS2 (4 MB) BIOS: the file is {b} KB. If it's inside a .zip, extract it first."],
  ["No se pudo leer el archivo: {a}", "Couldn't read the file: {a}"],
  ["No se pudo guardar la BIOS: {a}", "Couldn't save the BIOS: {a}"],
  ["BIOS de PS1 v{a} ({b}) lista.", "PS1 BIOS v{a} ({b}) ready."],
  ["BIOS de PS1 ({a}) lista.", "PS1 BIOS ({a}) ready."],
  ["BIOS de PS1 v{a} lista (no indica su región; se usará para todas).", "PS1 BIOS v{a} ready (no region stated; it will be used for all)."],
  ["BIOS de PS1 lista (no indica su región; se usará para todas).", "PS1 BIOS ready (no region stated; it will be used for all)."],
  ["BIOS de PS2 v{a} ({b}) lista.", "PS2 BIOS v{a} ({b}) ready."],
  ["BIOS de PS2 ({a}) lista.", "PS2 BIOS ({a}) ready."],
  ["No se pudo crear la carpeta de BIOS de PCSX2: {a}", "Couldn't create PCSX2's BIOS folder: {a}"],
  ["No se pudo copiar la BIOS a PCSX2: {a}", "Couldn't copy the BIOS to PCSX2: {a}"],
  ["No se pudo guardar la configuración de PCSX2: {a}", "Couldn't save PCSX2's settings: {a}"],
  ["BIOS de {a} ({b}) lista.", "{a} BIOS ({b}) ready."],
  ["v{a} · usa la BIOS de {b}", "v{a} · uses the {b} BIOS"],
  ["usa la BIOS de {a}", "uses the {a} BIOS"],
  // Regiones (etiquetas de BIOS)
  ["Japón", "Japan"],
  ["EE. UU.", "USA"],
  ["Europa", "Europe"],
  ["Asia", "Asia"],
  ["China", "China"],
  ["Taiwán", "Taiwan"],
  ["región desconocida", "unknown region"],
  ["EE. UU. / Europa", "USA / Europe"],
  ["Flash", "Flash"],
  ["otra región", "another region"],
  ["Cualquier región", "Any region"],
  // Portadas e imágenes
  ["Tipo de imagen no válido", "Invalid image type"],
  ["Elige una imagen PNG, JPG o WEBP.", "Choose a PNG, JPG or WEBP image."],
  ["No se pudo copiar la imagen: {a}", "Couldn't copy the image: {a}"],
  ["No se pudo guardar la portada: {a}", "Couldn't save the cover: {a}"],
  ["La descarga de portadas está desactivada en Ajustes.", "Cover downloads are turned off in Settings."],
  ["Sin conexión con libretro-thumbnails. Revisa tu internet.", "Can't reach libretro-thumbnails. Check your internet connection."],
  ["Sin conexión con GitHub. Revisa tu internet.", "Can't reach GitHub. Check your internet connection."],
  ["libretro-thumbnails respondió {a}", "libretro-thumbnails replied {a}"],
  ["libretro-thumbnails no devolvió la lista de portadas", "libretro-thumbnails didn't return the cover list"],
  ["GitHub respondió {a}", "GitHub replied {a}"],
  ["El repositorio no tiene carpeta Named_Boxarts", "The repository has no Named_Boxarts folder"],
  ["No se pudo obtener la lista de portadas. Revisa tu conexión.", "Couldn't get the cover list. Check your connection."],
  ["No se pudo descargar esa portada. Revisa tu conexión.", "Couldn't download that cover. Check your connection."],
  ["No se pudieron descargar las imágenes. Revisa tu conexión a internet.", "Couldn't download the images. Check your internet connection."],
  // Metadatos
  ["No se pudo conectar con LaunchBox: {a}", "Couldn't connect to LaunchBox: {a}"],
  ["LaunchBox respondió {a}", "LaunchBox replied {a}"],
  ["Se cortó la descarga: {a}", "The download was interrupted: {a}"],
  ["El archivo descargado está dañado: {a}", "The downloaded file is damaged: {a}"],
  ["El archivo de LaunchBox no trae Metadata.xml", "The LaunchBox file has no Metadata.xml"],
  ["No se pudo leer la base de LaunchBox: {a}", "Couldn't read the LaunchBox database: {a}"],
  ["La base de LaunchBox no trajo juegos de tus consolas.", "The LaunchBox database had no games for your consoles."],
  ["Primero descarga los metadatos.", "Download the metadata first."],
  ["El índice de metadatos está dañado: {a}", "The metadata index is damaged: {a}"],
  // Traductor
  ["No se pudo descargar el traductor: {a}", "Couldn't download the translator: {a}"],
  ["El archivo del traductor está dañado. Vuelve a intentarlo.", "The translator file is damaged. Try again."],
  ["Primero descarga el traductor.", "Download the translator first."],
  // Datos del juego
  ["Estado no válido.", "Invalid status."],
  ["No hay contraportada en LaunchBox para este juego.", "LaunchBox has no back cover for this game."],
  ["No se pudo descargar la contraportada. Revisa tu conexión.", "Couldn't download the back cover. Check your connection."],
  ["Este emulador no permite asignar botones desde Retro Box.", "This emulator doesn't support button mapping from Retro Box."],
  // Juego en línea
  ["No se pudo conectar con el lobby de RetroArch. Revisa tu internet.", "Couldn't reach the RetroArch lobby. Check your internet connection."],
  ["No encontré una partida con ese código. Revisa que tu amigo ya esté jugando (tarda unos segundos en aparecer) y que el código sea correcto.", "No game found with that code. Make sure your friend is already playing (it takes a few seconds to show up) and the code is right."],
  ["El juego en línea con código solo funciona por ahora con juegos de PS1 (RetroArch). Para otras consolas mira la guía de juego en línea.", "Online play with a code only works with PS1 games (RetroArch) for now. For other consoles, see the online play guide."],
  ["No se pudo guardar el remapeo de RetroArch: {a}", "Couldn't save the RetroArch remap: {a}"],
  ["Primero escribe el enlace de tu página de descargas en Ajustes.", "First enter your downloads page link in Settings."],
  // Otros
  ["Enlace no permitido.", "Link not allowed."],
  ["No se pudo abrir el navegador: {a}", "Couldn't open the browser: {a}"],
  ["No se pudo guardar: {a}", "Couldn't save: {a}"],
];

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const COMPILED = TEMPLATES.map(([es, en]) => {
  const names: string[] = [];
  const pattern = es.split(/(\{\w+\})/).map((part) => {
    const m = part.match(/^\{(\w+)\}$/);
    if (m) { names.push(m[1]); return "(.+?)"; }
    return escape(part);
  }).join("");
  return { re: new RegExp(`^${pattern}$`, "s"), names, en };
});

/** Traduce un mensaje del backend al idioma actual (en español lo deja igual). */
export function tb(msg: string): string {
  if (getLang() !== "en" || !msg) return msg;
  for (const c of COMPILED) {
    const m = msg.match(c.re);
    if (m) {
      let out = c.en;
      c.names.forEach((n, i) => { out = out.replace(`{${n}}`, tb(m[i + 1])); });
      return out;
    }
  }
  // Listas ("Japón, EE. UU.") se traducen elemento por elemento.
  if (msg.includes(", ")) {
    const parts = msg.split(", ");
    const tr = parts.map(tb);
    if (tr.some((p, i) => p !== parts[i])) return tr.join(", ");
  }
  return msg;
}
