# Retro Box

Launcher retro multiconsola para **Windows y Linux** que funciona **sin internet**. Reconoce tus juegos, los muestra en
cajas 3D como las de verdad, cuenta tu tiempo de juego y abre cada uno con un emulador de código abierto.

**[Descargar la última versión](https://github.com/xdmset/retro-box/releases/latest)** · se actualiza sola en Windows y con AppImage.

Hecho con **Tauri 2** (Rust), **React 19** y **three.js**. Interfaz en español e inglés.

## Qué hace

- **Biblioteca de 25 consolas**: escanea tus carpetas y reconoce la consola por la extensión, por el nombre de la carpeta
  (`PS2`, `SNES`, `GameCube`…) o leyendo el propio disco. Junta los juegos de varios discos y descomprime los .zip y .7z.
- **Cajas 3D**: cada consola con las medidas, el plástico o el cartón de la real, y con el lomo y la contraportada del juego.
  Se giran, se abren y se les saca el disco o el cartucho. Los de arcade son un mueble con su marquesina.
- **Tres vistas**: retícula, lista y un **estante** con los lomos reales a escala. Con miles de juegos sigue fluida.
- **Portadas y datos**: portadas de libretro-thumbnails y descripción, clasificación ESRB, fecha, capturas y arte de
  LaunchBox Games DB. Se bajan una vez y quedan en tu PC; también puedes usar tus escaneos o escribir los datos a mano.
- **Diario**: tiempo jugado, tu año día por día, rachas, más jugados y tus capturas de pantalla.
- **Para elegir y presumir**: "Sorpréndeme" escoge un juego al azar y la vitrina los hace desfilar cuando no usas la PC.
- **Con control o teclado**: toda la interfaz se maneja sin mouse, y tu control se configura solo en los emuladores que lo permiten.
- **En línea**: partidas con código en PS1 y guías paso a paso para las demás consolas.

## Controles

| Control | Teclado | Acción |
|---|---|---|
| Cruceta / stick izquierdo | Flechas | Moverse |
| A | Enter | Abrir / aceptar |
| B | Esc | Atrás |
| X | F | Favorito |
| Y | G o / | Buscar; en un juego, girar la caja |
| LB / RB | Q / E | Biblioteca ↔ Diario; en un juego, el anterior o el siguiente |
| LT / RT | — | Saltar de letra en la Biblioteca; acercar la caja a pantalla completa |
| Stick derecho | Flechas (caja a pantalla completa) | Girar la caja 3D |
| Presionar el stick derecho | O | Abrir y cerrar la caja |
| Start | — | Jugar el juego seleccionado |
| Select | — | Tema claro/oscuro |
| — | F11 | Pantalla completa |

## Emuladores

Todos son de código abierto. La mayoría viene en el instalador; los demás se agregan con un botón desde
**Ajustes → Emuladores**, donde también puedes cambiar la ruta y los argumentos de cada uno. Si ya los tienes instalados,
Retro Box los busca en el PATH, en "Archivos de programa" o en Flatpak.

| Consolas | Emulador | Cómo se consigue |
|---|---|---|
| NES, SNES, Game Boy, Game Boy Color | Mesen 2 | Incluido |
| Game Boy Advance | mGBA | Incluido |
| Nintendo DS | melonDS | Incluido |
| PlayStation | RetroArch + Beetle PSX | Incluido |
| PlayStation 2 | PCSX2 | Incluido |
| PSP | PPSSPP | Incluido |
| Saturn | RetroArch + Beetle Saturn | Incluido |
| Dreamcast, Naomi | RetroArch + Flycast | Incluido |
| Xbox | xemu | Incluido |
| Xbox 360 | Xenia Canary | Incluido |
| Mega Drive, N64 | ares | Incluido en Windows; en Linux, con Flatpak |
| GameCube, Wii | Dolphin | Incluido en Windows; en Linux, con Flatpak |
| Neo Geo, CPS-1, CPS-2, CPS-3 | RetroArch + MAME | Se descarga desde Ajustes |
| PlayStation 3 | RPCS3 | Se descarga desde Ajustes |
| Nintendo 3DS | Azahar | Se descarga desde Ajustes |
| Wii U | Cemu | Se descarga desde Ajustes |

PS1, PS2, Saturn, Xbox, Neo Geo y Naomi necesitan la BIOS de tu propia consola, y PS3 su firmware oficial. No se incluyen:
se agregan en **Ajustes → BIOS**, que trae una guía.

## Desarrollo

Requisitos comunes: [Node.js 20+](https://nodejs.org) y [Rust](https://rustup.rs).

**Windows 10/11**: instala "Desktop development with C++" de Visual Studio Build Tools. WebView2 ya viene en Windows 10/11.

**Linux (Debian/Ubuntu)**:

```bash
sudo apt install libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev libudev-dev libayatana-appindicator3-dev
```

Luego:

```bash
npm install
npm run app:dev      # abre la app con recarga en vivo
npm run app:build    # genera los instaladores
```

Los instaladores quedan en `src-tauri/target/release/bundle/`:

- Windows: `nsis/Retro Box_<versión>_x64-setup.exe` y `msi/Retro Box_<versión>_x64_en-US.msi`
- Linux: `deb/…amd64.deb`, `rpm/…x86_64.rpm` y `appimage/…amd64.AppImage`

Cada sistema compila su propio instalador. El flujo **Compilar Retro Box** (pestaña Actions) hace los dos: al subir una
etiqueta como `v0.2.0` compila en Windows y en Linux y, si todo sale bien, publica la versión.

Pruebas del backend: `cd src-tauri && cargo test`. Para ver y probar la interfaz en el navegador, sin compilar: `npm run simulador`.

## Dónde se guardan tus datos

`retrobox.json` (biblioteca, tiempo jugado, favoritos, ajustes), las portadas descargadas y tu foto de perfil:

- Windows: `%APPDATA%\com.retrobox.app\`
- Linux: `~/.local/share/com.retrobox.app/`

## Estructura

```
src/                  Interfaz (React)
  screens/            Biblioteca, Diario, Juego, Ajustes, Perfil, Jugadores, Consolas
  components/         Portadas, estante, vitrina, teclado en pantalla…
  box3d/              Cajas 3D: medidas reales, geometría, discos y cartuchos
  nav.ts              Navegación con control/teclado
src-tauri/src/
  systems.rs          Consolas y detección (extensión, carpeta, cabecera del disco)
  library.rs          Escaneo y portadas locales
  metadata.rs         Descripción, fecha, ESRB e imágenes de LaunchBox
  thumbs.rs           Miniaturas
  emulators.rs        Emuladores, búsqueda del ejecutable y armado del comando
  gamepad.rs          Lectura de controles (gilrs)
  store.rs            Datos guardados
  lib.rs              Comandos: escanear, jugar, portadas, perfil…
emulators/            Emuladores portables que se incluyen en el instalador
```

## Aviso legal

Retro Box no incluye juegos, BIOS ni portadas. Usa ROMs y BIOS de tus propios juegos y consolas. Las portadas descargadas son
para uso personal; no las redistribuyas dentro del instalador.
