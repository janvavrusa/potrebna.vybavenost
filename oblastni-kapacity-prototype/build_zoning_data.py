"""Územní plán Brna v poli cenové mapy: druh plochy odečtený z barev mapových dlaždic.

Kancelář architekta města Brna zveřejňuje návrh územního plánu jen jako obrázek.
Každé pole 25 m dostane druh plochy podle barvy, která v něm převažuje, a plochy
změn se poznají podle bílého šrafování. Obce mimo Brno takovou službu nemají.

Závazné znění plánu je na webu města, tento výtah slouží jen k orientaci.
"""
from __future__ import annotations

import concurrent.futures
import io
import math
import urllib.request
from pathlib import Path

SERVICE = "https://gis.brno.cz/ags1/rest/services/Hosted/KAM_up_navrh_wgs/MapServer/tile"
ZOOM = 15
# Pořadí odpovídá číslu druhu v datech (od jedné); názvy a barvy podle legendy plánu.
CLASSES = [
    ("bydlení", (255, 165, 165)), ("smíšené obytné", (255, 139, 0)), ("veřejná vybavenost", (255, 90, 159)),
    ("komerční vybavenost", (204, 153, 255)), ("nákupní centra a zvláštní areály", (221, 200, 255)),
    ("sport", (255, 255, 0)), ("výroba a skladování", (160, 160, 160)), ("lehká výroba", (215, 215, 215)),
    ("technická infrastruktura", (70, 130, 180)), ("dopravní infrastruktura", (255, 225, 255)),
    ("veřejná prostranství", (255, 255, 220)), ("městská zeleň", (140, 196, 0)), ("rekreace", (255, 202, 79)),
    ("zahrádky", (178, 168, 10)), ("krajinná zeleň", (114, 178, 136)), ("les", (194, 240, 194)),
    ("zemědělské plochy", (227, 230, 185)), ("voda", (153, 204, 255)),
]
HOUSING = (1, 2)
CHANGE = 32  # přičte se k ploše pro bydlení, kde plán počítá s novou výstavbou nebo přestavbou


def tile_at(lat: float, lon: float) -> tuple[float, float]:
    count = 2 ** ZOOM
    return ((lon + 180) / 360 * count,
            (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * count)


def load_picture(bounds, cache: Path):
    """Jeden obrázek plánu pro celé Brno; stažené dlaždice zůstanou ve složce."""
    from PIL import Image
    folder = cache / "zoning"
    folder.mkdir(exist_ok=True)
    west, south, east, north = bounds
    x1, y1 = map(int, tile_at(north, west))
    x2, y2 = map(int, tile_at(south, east))

    def load(place):
        path = folder / f"{ZOOM}-{place[0]}-{place[1]}.png"
        if not path.exists():
            with urllib.request.urlopen(f"{SERVICE}/{ZOOM}/{place[1]}/{place[0]}", timeout=60) as response:
                path.write_bytes(response.read())
        return place, Image.open(io.BytesIO(path.read_bytes())).convert("RGBA")

    picture = Image.new("RGBA", ((x2 - x1 + 1) * 256, (y2 - y1 + 1) * 256))
    with concurrent.futures.ThreadPoolExecutor(3) as pool:
        for (x, y), tile in pool.map(load, [(x, y) for x in range(x1, x2 + 1) for y in range(y1, y2 + 1)]):
            picture.paste(tile, ((x - x1) * 256, (y - y1) * 256))
    return picture, x1, y1


def load_zoning(grid, units, unit_field, cache: Path):
    """Druh plochy v každém poli Brna, 0 = neznámý."""
    import numpy as np
    shapes = [shape for code, shape in zip(units.ring_codes, units.shapes) if code in units.parts]
    boxes = [shape.bounds for shape in shapes]
    picture, left, top = load_picture((min(box[0] for box in boxes), min(box[1] for box in boxes),
                                       max(box[2] for box in boxes), max(box[3] for box in boxes)), cache)
    pixels = np.asarray(picture)
    colors = pixels[..., :3].astype(np.int32)
    nearest = np.zeros(colors.shape[:2], dtype=np.uint8)
    distance = np.full(colors.shape[:2], 2000, dtype=np.int32)  # nejvýš 45 stupňů od barvy legendy
    for number, (_, color) in enumerate(CLASSES, 1):
        gap = ((colors - np.array(color)) ** 2).sum(axis=2)
        closer = gap < distance
        nearest[closer] = number
        distance[closer] = gap[closer]
    nearest[pixels[..., 3] < 128] = 0
    # Bílá čára šrafy i s rozmazaným okrajem; ulice jsou nažloutlé a doprava nafialovělá.
    white = ((colors.min(axis=2) > 200) & (abs(colors[..., 1] - colors[..., 2]) < 14)
             & (pixels[..., 3] > 128))

    part = np.zeros(len(units.codes) + 1, dtype=bool)
    part[[index + 1 for index, code in enumerate(units.codes) if code in units.parts]] = True
    rows, columns = np.nonzero(part[unit_field])
    lat = grid.north - (rows + .5) * grid.lat_step
    lon = grid.west + (columns + .5) * grid.lon_step
    count = 2 ** ZOOM
    x = (((lon + 180) / 360 * count) - left) * 256
    y = (((1 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2 * count) - top) * 256

    def total(mask, half):
        """Součet masky v okolí každého pole přes součtovou tabulku."""
        table = np.pad(mask.astype(np.int32).cumsum(0).cumsum(1), ((1, 0), (1, 0)))
        low_y, high_y = (np.clip((y + side).astype(int), 0, mask.shape[0]) for side in (-half, half))
        low_x, high_x = (np.clip((x + side).astype(int), 0, mask.shape[1]) for side in (-half, half))
        return table[high_y, high_x] - table[low_y, high_x] - table[high_y, low_x] + table[low_y, low_x]

    # Kde barvu zakrývá popisek nebo šrafa, rozhodne širší okolí.
    winner = np.zeros(len(x), dtype=np.int32)
    for half in (5, 12, 26):
        votes = np.stack([total(nearest == number, half) for number in range(1, len(CLASSES) + 1)])
        winner = np.where((winner == 0) & (votes.max(axis=0) >= half * 4), votes.argmax(axis=0) + 1, winner)
        if half == 12:
            # Plocha změny je bíle šrafovaná, v ostatních plochách bílá skoro není.
            share = total(white, half) / np.maximum(1, votes.max(axis=0) + total(white, half))
    # Popisky mají bílý okraj, proto rozhoduje průměr sousedních polí pro bydlení, ne jedno pole.
    housing = np.isin(winner, HOUSING)
    white_share, weight = np.zeros(unit_field.shape), np.zeros(unit_field.shape)
    white_share[rows[housing], columns[housing]] = share[housing]
    weight[rows[housing], columns[housing]] = 1
    near = [(dy, dx) for dy in range(-2, 3) for dx in range(-2, 3)]
    mean = (sum(np.roll(white_share, step, (0, 1)) for step in near)
            / np.maximum(1, sum(np.roll(weight, step, (0, 1)) for step in near)))
    field = np.zeros(unit_field.shape, dtype=np.int32)
    field[rows, columns] = winner + np.where(housing & (mean[rows, columns] > .19), CHANGE, 0)
    return field
