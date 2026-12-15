"""Územní plány obcí kolem Brna v poli cenové mapy: plochy z územně analytických podkladů.

Městský úřad Šlapanice zveřejňuje v ÚAP svého obvodu (39 obcí kolem Brna) plochy převzaté
z územních plánů obcí: zastavěné území a zastavitelné plochy podle účelu. Skript je
stáhne z veřejné mapové služby úřadu a dopíše do hotového cost-map-data.js tam,
kde druh plochy zatím chybí (Brno má vlastní plán z obrázku KAM, ten zůstane).

Zdroj: https://www.slapanice.cz/gis (Výkres záměrů území, ÚAP 2016).
Údaje jsou výtah k orientaci, závazné znění je v územním plánu každé obce.

Použití: python -X utf8 build_zoning_obce.py
"""
from __future__ import annotations

import base64
import json
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "cost-map-data.js"
CACHE = ROOT / "building-data" / "uap-slapanice"
SERVICE = ("https://services5.arcgis.com/8F7J7ODVYrBts9AD/arcgis/rest/services/"
           + urllib.parse.quote("Záměry_území_WFL1") + "/FeatureServer")
CHANGE = 32  # stejné číslo jako v build_zoning_data.py a cost-map.js
# Pořadí kreslení: zastavěné území dřív, zastavitelné plochy ho přepíšou.
# Čísla druhů: 3 veřejná vybavenost, 7 výroba, 11 veřejná prostranství (jako v plánu Brna),
# 19 zastavěné území obce, 20 zastavitelná plocha obce (bydlení, smíšené, rekreace a další).
LAYERS = [
    (308, "zastavene", 19),
    (228, "zastavitelne-ostatni", 20 + CHANGE),
    (205, "zastavitelne-vybavenost", 3),
    (206, "zastavitelne-vyroba", 7),
    (207, "zastavitelne-prostranstvi", 11),
]
NEW_NAMES = ["zastavěné území obce", "zastavitelná plocha obce"]
COLORS = {  # barvy druhů pro vrstvu územního plánu v mapě, stejné jako legenda plánu Brna
    1: "#ffa5a5", 2: "#ff8b00", 3: "#ff5a9f", 4: "#cc99ff", 5: "#ddc8ff", 6: "#ffff00", 7: "#a0a0a0",
    8: "#d7d7d7", 9: "#4682b4", 10: "#ffe1ff", 11: "#ffffdc", 12: "#8cc400", 13: "#ffca4f", 14: "#b2a80a",
    15: "#72b288", 16: "#c2f0c2", 17: "#e3e6b9", 18: "#99ccff", 19: "#f2c6b4", 20: "#ff8f7a",
}


def fetch(layer: int, name: str) -> list:
    """Plochy jedné vrstvy v zeměpisných souřadnicích; stažené zůstanou ve složce."""
    CACHE.mkdir(parents=True, exist_ok=True)
    path = CACHE / f"{name}.json"
    if not path.exists():
        features, offset = [], 0
        while True:
            query = urllib.parse.urlencode({"where": "1=1", "outFields": "KODOBCE,DATUM", "outSR": 4326,
                                            "resultOffset": offset, "resultRecordCount": 1000, "f": "json"})
            with urllib.request.urlopen(f"{SERVICE}/{layer}/query?{query}", timeout=120) as response:
                page = json.load(response)
            features += page.get("features", [])
            if not page.get("exceededTransferLimit"):
                break
            offset += len(page["features"])
        path.write_text(json.dumps(features), encoding="utf-8")
    return json.loads(path.read_text(encoding="utf-8"))


def read_numbers(text: str) -> list[int]:
    values, value, shift = [], 0, 0
    for byte in base64.b64decode(text):
        value |= (byte & 127) << shift
        if byte & 128:
            shift += 7
            continue
        values.append(value)
        value, shift = 0, 0
    return values


def varint(values) -> str:
    out = bytearray()
    for value in values:
        while value > 127:
            out.append(value & 127 | 128)
            value >>= 7
        out.append(value)
    return base64.b64encode(bytes(out)).decode("ascii")


def read_field(text: str, size: int):
    import numpy as np
    numbers = read_numbers(text)
    return np.repeat(np.array(numbers[0::2], dtype=np.uint8), numbers[1::2])[:size].copy()


def rows_of(flat) -> list[int]:
    import numpy as np
    starts = np.concatenate([[0], np.flatnonzero(np.diff(flat)) + 1])
    lengths = np.diff(np.concatenate([starts, [flat.size]]))
    return [int(value) for pair in zip(flat[starts], lengths) for value in pair]


def main() -> None:
    import numpy as np
    from PIL import Image, ImageDraw
    text = DATA.read_text(encoding="utf-8")
    prefix = "window.COST_MAP_DATA = "
    data = json.loads(text[len(prefix):].rstrip().rstrip(";"))
    columns, rows = data["columns"], data["rows"]
    size = columns * rows
    units = read_field(data["units"], size)
    zoning = read_field(data["zoning"], size)
    # Druhy 19 a víc i obce z minulého běhu se počítají znovu.
    names = data["zoningNames"][:18]
    zoning[(zoning % CHANGE >= 19) | (zoning >= 19 + CHANGE)] = 0
    planned = np.zeros(size, dtype=bool)  # pole Brna, která mají druh z plánu KAM
    planned[zoning > 0] = True
    picture = Image.new("L", (columns, rows), 0)
    draw = ImageDraw.Draw(picture)
    counts, towns = {}, set()

    def place(lon, lat):
        return (lon - data["west"]) / data["lonStep"], (data["north"] - lat) / data["latStep"]

    for layer, name, kind in LAYERS:
        features = fetch(layer, name)
        counts[name] = len(features)
        for feature in features:
            towns.add(feature["attributes"].get("KODOBCE"))
            for ring in feature.get("geometry", {}).get("rings", []):
                if len(ring) > 2:
                    draw.polygon([place(lon, lat) for lon, lat in ring], fill=kind)
    drawn = np.asarray(picture).ravel()
    fill = (drawn > 0) & ~planned & (units > 0)
    zoning[fill] = drawn[fill]
    data["zoning"] = varint(rows_of(zoning))
    data["zoningNames"] = names + NEW_NAMES
    data["zoningColors"] = [COLORS[number] for number in range(1, len(data["zoningNames"]) + 1)]
    data["zoningSource"] = {"towns": len(towns - {None}), "date": "ÚAP ORP Šlapanice 2016",
                            "url": "https://www.slapanice.cz/gis"}
    DATA.write_text(prefix + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")
    print("Plochy:", counts, "obcí", len(towns - {None}), "nových polí", int(fill.sum()))


if __name__ == "__main__":
    main()
