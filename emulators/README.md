# Carpeta de emuladores

Pon aquí las versiones **portables** de cada emulador, una por subcarpeta con estos nombres exactos.
Al compilar el instalador (`npm run app:build`), todo lo que haya en esta carpeta se incluye dentro de Retro Box.

| Carpeta | Emulador | Licencia | Consolas | Ejecutable que se busca (Windows / Linux) |
|---|---|---|---|---|
| `mesen/` | Mesen 2 | GPL-3.0 | NES, SNES, Game Boy, Game Boy Color | `Mesen.exe` / `Mesen` |
| `mgba/` | mGBA | MPL-2.0 | Game Boy Advance | `mGBA.exe` / `mgba-qt` |
| `ares/` | ares | ISC | Mega Drive, Nintendo 64 | `ares.exe` / `ares` |
| `retroarch_psx/` | RetroArch + núcleo Beetle PSX HW | GPL | PlayStation | `retroarch.exe` / `retroarch` (+ `cores/mednafen_psx_hw_libretro.dll` o `.so`) |
| `pcsx2/` | PCSX2 | GPL-3.0 | PlayStation 2 | `pcsx2-qt.exe` / `pcsx2-qt` |
| `dolphin/` | Dolphin | GPL-2.0+ | GameCube, Wii | `Dolphin.exe` / `dolphin-emu` |
| `ppsspp/` | PPSSPP | GPL-2.0+ | PSP | `PPSSPPWindows64.exe` / `PPSSPPSDL` |
| `melonds/` | melonDS | GPL-3.0 | Nintendo DS | `melonDS.exe` / `melonDS` |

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
- **BIOS**: PS1 y PS2 necesitan el BIOS de tu propia consola. Configúralo una vez desde el propio emulador (PCSX2 lo pide en su primer inicio).
- Al redistribuir el instalador con emuladores dentro, incluye sus licencias (vienen en cada ZIP) y respeta las condiciones GPL
  (por ejemplo, indicar dónde obtener su código fuente).
