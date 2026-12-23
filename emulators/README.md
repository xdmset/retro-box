# Carpeta de emuladores

Pon aquí las versiones **portables** de cada emulador, una por subcarpeta con estos nombres exactos.
Al compilar el instalador (`npm run app:build`), todo lo que haya en esta carpeta se incluye dentro de Retro Box.

**Lo más fácil:** `npm run emuladores` descarga las versiones oficiales más recientes para tu sistema
(o `node scripts/fetch-emulators.mjs windows|linux`) y genera `CREDITOS.md` con versiones, licencias y código fuente.
Necesita 7-Zip (`7z`) en el PATH. El flujo de GitHub Actions lo hace solo antes de compilar.
En Linux, ares y Dolphin no tienen versión portable: Retro Box ofrece instalarlos con Flatpak desde Ajustes.

| Carpeta | Emulador | Licencia | Consolas | Ejecutable que se busca (Windows / Linux) |
|---|---|---|---|---|
| `mesen/` | Mesen 2 | GPL-3.0 | NES, SNES, Game Boy, Game Boy Color | `Mesen.exe` / `Mesen` |
| `mgba/` | mGBA | MPL-2.0 | Game Boy Advance | `mGBA.exe` / `mgba-qt` |
| `ares/` | ares | ISC | Mega Drive, Nintendo 64 | `ares.exe` / `ares` |
| `retroarch_psx/` | RetroArch + núcleos Beetle PSX HW, Beetle Saturn y Flycast | GPL | PlayStation, Saturn, Dreamcast, Naomi | `retroarch.exe` / `retroarch` (+ `cores/<núcleo>_libretro.dll` o `.so`) |
| `pcsx2/` | PCSX2 | GPL-3.0 | PlayStation 2 | `pcsx2-qt.exe` / `pcsx2-qt` |
| `dolphin/` | Dolphin | GPL-2.0+ | GameCube, Wii | `Dolphin.exe` / `dolphin-emu` |
| `ppsspp/` | PPSSPP | GPL-2.0+ | PSP | `PPSSPPWindows64.exe` / `PPSSPPSDL` |
| `melonds/` | melonDS | GPL-3.0 | Nintendo DS | `melonDS.exe` / `melonDS` |
| `xemu/` | xemu | GPL-2.0 | Xbox | `xemu.exe` / `xemu` |
| `xenia/` | Xenia Canary | BSD-3-Clause | Xbox 360 | `xenia_canary.exe` / `xenia_canary` |

Los más pesados no van en el instalador: el núcleo de MAME (Neo Geo y CPS), RPCS3 (PS3), Azahar (3DS) y Cemu (Wii U)
se descargan desde Ajustes → Emuladores.

Ejemplo en Windows:

```
emulators/
  pcsx2/pcsx2-qt.exe        (más el resto de archivos del ZIP portable)
  dolphin/Dolphin.exe
  mgba/mGBA.exe
```

Notas:

- El ejecutable puede estar hasta 3 niveles dentro de su carpeta (por ejemplo `pcsx2/PCSX2 2.4/pcsx2-qt.exe`).
- Si un emulador no está aquí, Retro Box también lo busca en el PATH, en "Archivos de programa" (Windows) o como Flatpak (Linux).
  En Ajustes → Emuladores puedes indicar una ruta exacta, o `flatpak:<id>` en Linux.
- **BIOS**: PS1, PS2, Saturn, Xbox, Neo Geo y Naomi necesitan la BIOS de tu propia consola, y PS3 su firmware. No se incluyen
  (tienen derechos de autor): se agregan en Ajustes → BIOS, que las valida y se las entrega a cada emulador.
- Al redistribuir el instalador con emuladores dentro, incluye sus licencias (vienen en cada ZIP) y respeta las condiciones GPL
  (por ejemplo, indicar dónde obtener su código fuente).
