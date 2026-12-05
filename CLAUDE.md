# Retro Box — guía para Claude Code

Launcher retro multiconsola, **offline**, para **Windows y Linux**. Tauri 2 (Rust) + React 19 + Vite + TypeScript.
Los comentarios van en **español (México)**. La interfaz es bilingüe (español/inglés, switch en Ajustes → Apariencia): todo texto visible se escribe en español dentro de `t("…")` (`src/i18n/index.ts`) y su inglés va en `src/i18n/en.ts` con la frase en español como clave; variables con `{nombre}`. `npm run i18n` revisa que no falte ninguna (también corre en CI). Los mensajes del backend se escriben en español y se traducen al llegar al frontend con plantillas en `src/i18n/backend.ts` (`tb()`, aplicado en `api.ts`).

## Comandos

```bash
npm install
npm run app:dev            # app con recarga en vivo
npm run app:build          # instaladores en src-tauri/target/release/bundle/
npm run emuladores         # descarga los emuladores oficiales en emulators/ (RETROBOX_SOLO=clave para uno solo)
npx tsc --noEmit           # revisar tipos del frontend
npm run i18n               # revisar que cada t("…") tenga su inglés
npm run simulador          # la interfaz en el navegador con backend simulado (scripts/simulador/, puerto 1499)
cd src-tauri && cargo test # pruebas del backend (deben pasar todas)
```

Dependencias de Linux (Debian/Ubuntu): `libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev libudev-dev libayatana-appindicator3-dev`.
Windows: Rust MSVC + Build Tools de C++. El "Control inteligente de aplicaciones" de Windows 11 bloquea la compilación (error 4551); hay que desactivarlo.

Versiones fijadas: el crate `tauri` resuelve a 2.12.x, así que `@tauri-apps/api` está fijado en `~2.12.5` y `@tauri-apps/cli` en `~2.12.6`. Si se actualiza uno, actualizar el otro (Tauri exige que coincidan).

## Arquitectura

- `src-tauri/src/systems.rs`: 25 consolas, detección por extensión → carpeta (`PS2`, `SNES`…) → cabecera del disco (ISO GC/Wii/PS1/PS2/PSP/Xbox/Xbox 360/Wii U, RVZ, BIN, CHD por su etiqueta de metadatos: `CHGD` = Dreamcast). Un `.cue` sin carpeta se identifica leyendo su pista (`SEGA SEGASATURN`, `SEGA SEGAKATANA`, "HIGH-DENSITY AREA"). Arcade: `arcade_sets.json` (generado con `scripts/arcade-sets.py` desde `mame -listxml`; set → [consola, título]) reconoce `sf2.zip`, `kof98.zip`…; las BIOS (`neogeo.zip`, `naomi.zip`…) no son juegos. `clean_title`, `region` (entiende `(USA)`, `NTSC-U`, `PAL`…), `disc_info` (`[CD1]`, `(Disc 2)`, `(Disc 1 of 3)`, `Disco 2`).
- `library.rs`: escaneo, agrupación de varios discos en un juego (`Game.discs`, conserva el id del disco 1), búsqueda local de portadas/contraportadas (sufijos `-back`, `-full`, `(back)`, `-contraportada`…, subcarpetas `back`/`contraportadas`), imágenes elegidas a mano (`<stem>-front/-back` en la caché).
- `emulators.rs`: emuladores de código abierto: Mesen 2, mGBA, ares, PCSX2, Dolphin, PPSSPP, melonDS, xemu (Xbox), Xenia Canary (360), RPCS3 (PS3), Azahar (3DS), Cemu (Wii U) y RetroArch con núcleos (`EmuDef.core`): Beetle PSX HW, Beetle Saturn, Flycast (Dreamcast/Naomi) y MAME actual (Neo Geo/CPS; FinalBurn Neo y mame2003-plus descartados por licencia no comercial). Las variantes de RetroArch comparten el programa de `emulators/retroarch_psx/`; los núcleos se buscan también en `<emulators>/cores/`. Búsqueda: `emulators/<clave>/` (junto al exe, recursos del instalador o carpeta de datos) → PATH → Archivos de programa → Flatpak. Plantillas de argumentos con fichas `{rom}`, `{fs}`, `{core}`, `{ares_system}`; cada ficha se sustituye dentro de un solo argumento (rutas con espacios).
- `covers.rs`: portadas frontales de libretro-thumbnails. El servidor `thumbnails.libretro.com` responde 404 al listar carpetas, así que se usa como respaldo el repositorio de GitHub `libretro-thumbnails/<Consola_con_guiones_bajos>` (API git/trees + raw.githubusercontent, siguiendo enlaces simbólicos). Coincidencia por título limpio + región + disco (`best_match`). Fotos de consolas desde la imagen principal del artículo de Wikipedia; `remove_background` quita el fondo liso (relleno desde los bordes + huecos cerrados, orillas suavizadas, recorte) y se guarda como `<id>.png`. Las descargadas antes se limpian una vez al arrancar (marca `consoles/.sin-fondo`).
- `bios.rs`: BIOS de PS1/PS2 en `<datos>/bios/ps1|ps2`. Las demás (`EXTRAS`: Saturn por MD5, Dreamcast/Xbox por tamaño, arcade por nombre del .zip) van en `bios/ps1/` (es la carpeta "system" de RetroArch: Saturn en la raíz, `dc/` para Flycast, `mame/bios/` para MAME) y Xbox en `bios/xbox/`. Se identifican por contenido (512 KB + "System ROM Version … A/E/J" en PS1; 4 MB + ROMVER del ROMDIR en PS2), no por nombre. PS1 se guarda como `scph5500/5501/5502.bin`; las regiones que faltan reciben una copia de "respaldo". Al lanzar: RetroArch recibe `--appendconfig=<datos>/retroarch-retrobox.cfg` con `system_directory`; a PCSX2 se le copia a su carpeta `bios` y se pone `[Filenames] BIOS` en su `PCSX2.ini` si está vacío. Sin BIOS → error claro que manda a Ajustes → BIOS (con guía en `components/Bios.tsx`).
- `gamepad.rs`: gilrs → eventos `pad` (A/B/X/Y/flechas/LB/RB/Start/Select) con repetición; se pausa mientras hay un juego abierto. La lista de controles vive en `AppState.pads` y la interfaz la pide al arrancar con `get_pads` (gilrs no manda "conectado" de los controles que ya estaban puestos); se revisa cada segundo.
- `controls.rs`: antes de lanzar, si hay control conectado y el emulador no tiene uno asignado: PCSX2 → asignaciones `SDL-0/...` en `[Pad1]` (se agregan junto a las de teclado; el INI admite claves repetidas); Dolphin (solo Windows) → `[GCPad1]` con `XInput/0/Gamepad` si estaba en teclado. RetroArch recibe `joypad_autoconfig_dir` con los perfiles `autoconfig/` incluidos (Linux/udev no reconoce mandos sin ellos). Mesen 2 y PPSSPP asignan solos; mGBA, melonDS y ares necesitan índices/GUID de SDL impredecibles → se configuran en el propio emulador.
- `metadata.rs`: descripción, ESRB, fecha, género y estudio desde LaunchBox Games DB (`Metadata.zip` público, ~110 MB, sin llave). Se lee el XML en streaming, se guarda solo lo de nuestras 13 consolas en `<datos>/metadatos/indice.json` (~29 MB) y se asigna por título normalizado + nombres alternos (`Data.meta`). Se rebaja si tiene más de 30 días; al escanear, los juegos nuevos toman sus metadatos solos.
- Metadatos también traen de LaunchBox hasta 6 imágenes por juego (`GameMeta.shots`: capturas, título, un fondo) y la contraportada (`back`, prefiere Norteamérica); índice `indice-v2.json`. Las imágenes se bajan al verlas a `<datos>/metadatos/imagenes/` (`game_images`) y luego funcionan sin internet; `download_back` guarda la contraportada como imagen manual.
- Datos personales: `Data.user` (calificación 0–5 de media en media y estado: pendiente/jugando/completado/en_espera/abandonado; al jugar uno "pendiente" pasa a "jugando") y `Data.sessions` (historial, máx. 5000) para las estadísticas del Diario (`components/JournalStats.tsx`).
- `translator.rs` + `src/translate.ts` + `public/bergamot/`: traducción sin internet de las descripciones (inglés → español) con Bergamot v0.6.0, el motor de Firefox (WASM + JS van en la app; el paquete npm `@browsermt/bergamot-translator` da basura en WebKitGTK, no usarlo). El modelo en→es v2.x (~37 MB) se baja del registro de Firefox Remote Settings a `<datos>/traduccion/enes/` verificando SHA-256; la interfaz lo pide como bytes (`translator_file`, `ipc::Response`) y lo pasa a un Web Worker. Requiere `'wasm-unsafe-eval'` en la CSP. Lo traducido se guarda en `Data.meta_es`.
- Actualizaciones: `tauri-plugin-updater` con `latest.json` de la última versión publicada en GitHub Releases. Firma con la llave `~/.tauri/retrobox.key` (secreto `TAURI_SIGNING_PRIVATE_KEY` del repo; sin él, CI compila sin archivos de actualización usando `tauri.sin-actualizaciones.conf.json`). Windows y AppImage se instalan solos; .deb/.rpm abren la página de descarga. Solo llegan las versiones **publicadas** (los borradores no); el trabajo `publicar` de `build.yml` publica la versión solo cuando Windows y Linux compilaron y su `latest.json` coincide con la etiqueta. Al sacar una versión: subir `version` en `tauri.conf.json`, `package.json` y `Cargo.toml`, y escribir sus novedades en `src/changelog.ts` con `tk("…")` (se muestran una vez tras actualizar; `Settings.last_version`).
- `netplay.rs`: juego en línea con código para juegos de RetroArch (PS1). Anfitrión: `--host` + `netplay_use_mitm_server` (servidor de enlace, sin abrir puertos), anunciado en el lobby público como `RetroBox-<CÓDIGO>` con el código como `netplay_password`. Invitado: busca ese nombre en `http://lobby.libretro.com/list/` y abre con `--connect=<mitm_ip> --port --mitm-session`. Probado: el anfitrión aparece en el lobby con su sesión de enlace; la unión no se ha probado entre dos equipos. Otras consolas: guías en `components/Online.tsx` (Dolphin con código Traversal, PPSSPP ad hoc con socom.cc, Mesen 2 por IP, melonDS con red virtual).
- Asignar botones (`controls.rs` `targets`/`full_map`/`apply_map`, `components/PadMapper.tsx`): PCSX2, RetroArch/PS1 y Dolphin (solo Windows). RetroArch: archivo de remapeo del RetroPad `<datos>/retroarch-remaps/Beetle PSX HW/Beetle PSX HW.rmp` (`input_player1_btn_<origen> = "<destino>"`), cargado con `input_remapping_directory` + `auto_remaps_enable` en el `--appendconfig` (probado: RetroArch dice "Core-specific remap found"); se guarda en `Settings.pad_map` y se escribe al guardar y al abrir cada juego. `gamepad.rs` emite `pad-raw` con el botón físico ("A", "LB", "LT"…); mientras se espera un botón, `capture.active` pausa la navegación.
- Navegación: `state.tsx` guarda historial (`back`, botón "Atrás", B/Esc) y la lista con la que se abrió la ficha (`openGame(id, lista)`, `stepGame`, flechas y LB/RB en la ficha).
- `standalone.rs`: descarga desde Ajustes de los emuladores que no van en el instalador por tamaño (núcleo MAME ~300 MB, RPCS3, Azahar, Cemu; también sirve para los demás) a `<datos>/emulators/`; el instalador solo trae RetroArch + núcleos PSX/Saturn/Flycast, xemu y Xenia. xemu: `-config_path <datos>/xemu/xemu.toml` con las BIOS y el disco duro legal de `xemu-dashboard` (se baja al abrir el primer juego). RPCS3: revisa `dev_flash` y abre `--installfw` con el PS3UPDAT.PUP oficial (página de Sony).
- Juegos en carpeta (`library.rs` `folder_game`): PS3 (`PS3_GAME/USRDIR/EBOOT.BIN`, título del PARAM.SFO) y Wii U (`code/*.rpx`, título de `meta/meta.xml`); no se recorren por dentro. Xbox 360 `default.xex` toma el nombre de su carpeta.
- `extract.rs`: al escanear (si `auto_extract`), los .zip/.7z con juegos de consola se extraen en una carpeta con su nombre y se borra el comprimido; los de arcade (carpetas arcade/neogeo/cps/naomi… o sin archivos de consola) no se tocan. Con `auto_fetch`, tras escanear se bajan metadatos, portadas y contraportadas de los juegos nuevos (`state.tsx`).
- Metadatos a mano: `set_game_meta` + `Data.meta_manual` (las descargas de LaunchBox no los pisan; `merge_meta`). Índice `indice-v4.json` (con las consolas nuevas; arcade se busca en su consola y luego en "Arcade"; el v3 se sigue usando hasta bajar el nuevo) con lomos (`GameMeta.spine`, `game_spine`) para la caja 3D (`Settings.box_view` "2d"/"3d").
- Descargas de juegos: Retro Box NO descarga ROMs; solo hay un botón que abre en el navegador el enlace que el usuario escribe (`Settings.downloads_url`, `open_downloads`).
- `store.rs`: todo se guarda en `retrobox.json` en la carpeta de datos (`%APPDATA%\com.retrobox.app` / `~/.local/share/com.retrobox.app`).
- `lib.rs`: comandos de Tauri. `launch_game` lanza el emulador, cuenta el tiempo y emite `game-started`/`game-ended`. Para PS1 con varios discos genera un `.m3u` en `<datos>/m3u/` y comprueba que exista el núcleo.

Frontend (`src/`):
- `state.tsx`: contexto global (snapshot del backend + acciones).
- `App.tsx`: estructura (reloj, nav, botones laterales, barra de pistas), entrada unificada control/teclado y teclado en pantalla.
- `nav.ts`: navegación espacial por foco, modo control (`body.pad-mode`), sonidos con Web Audio.
- `components/Cover.tsx`: con portada real, la caja toma la proporción de la imagen y la muestra completa (sin franjas encima: tapaban el logo de consola y el ESRB). Sin portada, arte generado con el formato de cada consola (franja superior, lomo, franja inferior, marco N64, cartucho NES).
- `components/Meta.tsx`, `components/Updates.tsx`, `components/Bios.tsx`: metadatos (ficha del juego + Ajustes), aviso/sección de actualizaciones, BIOS y su guía.
- `components/Box3D.tsx`: caja del juego en 3D (frente, contraportada, lomo, cantos; grosor por consola) dentro del visor de carátulas (`CoverViewer`). `GameUser.tsx`: estrellas, estado y carrusel (tira de imágenes a su proporción natural).
- `components/Keyboard.tsx`: teclado en pantalla (A escribe, B borra, X espacio, Y mayús, Start acepta, Select cancela).
- `screens/`: Library (es la pantalla de inicio), Journal (Diario), Game, Settings, Profile, Players, Consoles.

## Decisiones de diseño (pedidas por el usuario)

- Estilo retro-moderno tipo consola, negro/blanco con tema claro y oscuro; un solo acento cian para el foco. Tipografías locales (@fontsource): Chakra Petch, Inter, Press Start 2P.
- La Biblioteca es el inicio; botón de inicio con icono de casa; botón de ajustes con engrane.
- Retícula de 7 columnas aprox., cajas sin recuadro, alineadas abajo. Filtro por consola en fila con flechas (sin puntos de color).
- "Recientes" se oculta al hacer scroll en la retícula.
- Diario estilo Cemu: tarjeta grande + cajas de igual altura, etiquetas de tiempo arriba, fondo con la portada del juego enfocado.
- Nada de logotipos de marcas en ilustraciones propias. Excepción pedida: la clasificación usa las insignias oficiales de la ESRB (`src/assets/esrb/`, versión 2013, dominio público en Wikimedia Commons), igual que en las portadas.
- Solo emuladores de código abierto (DuckStation descartado por su licencia).

## Pendiente / ideas

- Probar con emuladores reales los argumentos de Mesen 2/MesenCE, ares y melonDS (no verificados contra cada versión).
- Mesen 2 continúa como MesenCE; revisar nombre del ejecutable si cambia.
- Probar navegación con un control físico (solo se probó con teclado).
- Revisión visual: `npm run simulador` + `scripts/simulador/revisar.mjs` (Playwright instalado aparte, p. ej. en `~/.cache/retrobox-dev/pw`; ver el encabezado del script).
- Asignar botones: mGBA, melonDS y ares usan índices/GUID crudos de SDL que gilrs no da (habría que usar SDL en el backend).
- Consolas de 0.1.8 sin probar con emuladores reales: argumentos de xemu/RPCS3/Azahar/Cemu/Xenia, núcleos Saturn/Flycast/MAME, juego en red de RetroArch con esos núcleos, controles de RPCS3/Azahar/Cemu (se asignan en el emulador).
- No implementar descarga de ROMs desde sitios de terceros (derechos de autor); el usuario lo pidió (vimm.net) y se rechazó.
- Firma de código para distribuir el instalador en Windows sin advertencias.
- Probar el instalador con emuladores incluidos en Windows (el script `scripts/fetch-emulators.mjs` solo se probó en Linux) y revisar si Mesen 2 en Windows pide el runtime de .NET.
