# Retro Box

Launcher retro multiconsola para **Windows y Linux**, sin internet. Organiza tus ROMs con cajas que respetan el formato
de cada consola, cuenta tu tiempo de juego y abre cada juego con un emulador de código abierto.

Hecho con **Tauri 2** (Rust) + **React 19** + **Vite**.

## Qué hace

- **Biblioteca**: escanea tus carpetas y reconoce la consola por la extensión, por el nombre de la carpeta
  (`PS2`, `SNES`, `GameCube`…) o leyendo la cabecera del disco (ISO de GameCube/Wii/PS1/PS2/PSP, RVZ, BIN).
  Tiene búsqueda, orden (A–Z, recientes, más jugado, nuevos), filtro por consola y favoritos.
- **Cajas por formato**: PS2/PSP/GameCube/Wii con franja superior, PS1/Mega Drive/GBA/DS con lomo, SNES con franja inferior,
  N64 con marco y NES como cartucho. Si hay portada real se muestra dentro del marco.
- **Portadas**: tus escaneos (mismo nombre que la ROM, `-back` o `-full` para la contraportada) o descarga automática del
  frente desde libretro-thumbnails, una sola vez. Después todo funciona sin conexión.
- **Jugar**: abre el emulador en pantalla completa, muestra "En juego" y al cerrarse guarda el tiempo jugado.
- **Diario**: juegos recientes con su tiempo y tus capturas de pantalla.
- **Control**: navega toda la interfaz con un control (XInput/DirectInput en Windows, evdev en Linux) o con el teclado.
- **Perfil** con foto, **tema claro/oscuro**, líneas de TV opcionales y sonidos de interfaz.

## Controles

| Control | Teclado | Acción |
|---|---|---|
| Cruceta / stick | Flechas | Moverse |
| A | Enter | Abrir / aceptar |
| B | Esc | Atrás |
| X | — | Favorito |
| Y | — | Buscar (girar caja en un juego) |
| LB / RB | — | Biblioteca ↔ Diario |
| Start | — | Jugar el juego seleccionado |
| Select | — | Tema claro/oscuro |
| — | F11 | Pantalla completa |

## Emuladores

Todos son de código abierto y se pueden incluir en el instalador. Pon sus versiones portables en `emulators/`
(ver `emulators/README.md`). Si no están ahí, Retro Box los busca en el PATH, en "Archivos de programa" o en Flatpak.
En **Ajustes → Emuladores** puedes cambiar la ruta y los argumentos de cada uno.

| Consola | Emulador | Comando por defecto |
|---|---|---|
| NES, SNES, Game Boy | Mesen 2 | `{rom} --fullscreen` |
| Game Boy Advance | mGBA | `-f {rom}` |
| Mega Drive, N64 | ares | `--fullscreen --system "<consola>" {rom}` |
| PlayStation | RetroArch + Beetle PSX | `-f -L <núcleo> {rom}` |
| PlayStation 2 | PCSX2 | `-fullscreen -batch -- {rom}` |
| GameCube, Wii | Dolphin | `-b -C Dolphin.Display.Fullscreen=True -e {rom}` |
| PSP | PPSSPP | `--fullscreen {rom}` |
| Nintendo DS | melonDS | `-f {rom}` |

Si una versión de un emulador cambia sus opciones de línea de comandos, ajústalas en Ajustes sin recompilar.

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

- Windows: `nsis/Retro Box_0.1.0_x64-setup.exe` y `msi/Retro Box_0.1.0_x64_en-US.msi`
- Linux: `deb/…amd64.deb`, `rpm/…x86_64.rpm` y `appimage/…amd64.AppImage`

Cada sistema compila su propio instalador. Para obtener los dos sin tener ambas PCs, sube el proyecto a GitHub y ejecuta
el flujo **Compilar Retro Box** (pestaña Actions) o sube una etiqueta `v0.1.0`: compila en Windows y Linux y deja los instaladores
como borrador de release.

Pruebas del backend: `cd src-tauri && cargo test`.

## Dónde se guardan tus datos

`retrobox.json` (biblioteca, tiempo jugado, favoritos, ajustes), las portadas descargadas y tu foto de perfil:

- Windows: `%APPDATA%\com.retrobox.app\`
- Linux: `~/.local/share/com.retrobox.app/`

## Estructura

```
src/                  Interfaz (React)
  screens/            Biblioteca, Diario, Juego, Ajustes, Perfil, Jugadores, Consolas
  components/Cover    Caja con el formato de cada consola
  nav.ts              Navegación con control/teclado
src-tauri/src/
  systems.rs          Consolas y detección (extensión, carpeta, cabecera del disco)
  library.rs          Escaneo y portadas locales
  emulators.rs        Emuladores, búsqueda del ejecutable y armado del comando
  gamepad.rs          Lectura de controles (gilrs)
  store.rs            Datos guardados
  lib.rs              Comandos: escanear, jugar, portadas, perfil…
emulators/            Emuladores portables que se incluyen en el instalador
```

## Aviso legal

Retro Box no incluye juegos, BIOS ni portadas. Usa ROMs y BIOS de tus propios juegos y consolas. Las portadas descargadas son
para uso personal; no las redistribuyas dentro del instalador.
