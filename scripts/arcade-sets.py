#!/usr/bin/env python3
"""Genera src-tauri/src/arcade_sets.json: para cada set de arcade (nombre del .zip) su sistema y título.

Se arma con la lista oficial de MAME (`mameXXXXlx.zip`, la salida de `mame -listxml`, del release de
github.com/mamedev/mame). Así Retro Box sabe que `sf2.zip` es "Street Fighter II: The World Warrior" de
CPS-1 sin depender del nombre de la carpeta. Uso:

    python3 scripts/arcade-sets.py ruta/a/mame0289.xml
"""
import json, sys, xml.etree.ElementTree as ET

SOURCES = {
    "snk/neogeo.cpp": "neogeo",
    "capcom/cps1.cpp": "cps1", "capcom/cps1bl_5205.cpp": "cps1", "capcom/cps1bl_pic.cpp": "cps1",
    "capcom/cps2.cpp": "cps2",
    "capcom/cps3.cpp": "cps3",
    "sega/naomi.cpp": "naomi", "sega/dc_atomiswave.cpp": "naomi",
}

def main(path):
    sets, bios = {}, []
    for _, el in ET.iterparse(path):
        if el.tag != "machine":
            continue
        system = SOURCES.get(el.get("sourcefile", ""))
        if system and el.get("runnable", "yes") != "no":
            name = el.get("name")
            if el.get("isbios") == "yes":
                bios.append(name)
            else:
                desc = (el.findtext("description") or name).strip()
                sets[name] = [system, desc]
        el.clear()
    out = {"mame": path.split("/")[-1].replace(".xml", ""), "bios": sorted(bios), "sets": dict(sorted(sets.items()))}
    with open("src-tauri/src/arcade_sets.json", "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    print(f"{len(sets)} sets, {len(bios)} BIOS")

main(sys.argv[1])
