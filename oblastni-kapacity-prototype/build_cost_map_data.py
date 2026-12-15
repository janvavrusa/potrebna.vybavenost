"""Podklad cenové mapy: obyvatelé, síť cest a polohy zařízení v poli 25 metrů.

Výpočet cen běží až v prohlížeči (cost-map-core.js). Tento skript jen jednou převede
místní data do malého souboru, aby se nemusely při každém výpočtu číst desítky MB.

Použití: python build_cost_map_data.py --cache <složka s mezisoubory build_settlement_data.py>
"""
from __future__ import annotations

import argparse
import base64
import csv
import json
import math
import pickle
from collections import defaultdict
from pathlib import Path

import build_settlement_data as settlement
import build_zoning_data as zoning

ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT / "cost-map-data.js"
CELL = 25
MARGIN = 1200  # okolí za hranicí okresů, ať cesty u okraje nekončí
# Po dálnici se k zařízení nechodí, ostatní cesty jsou průchozí.
NOT_WALKABLE = {"motorway", "motorway_link", "trunk", "trunk_link", "construction", "proposed",
                "raceway", "corridor", "elevator", "platform", "bus_guideway"}
# Druhy ze sídelních dat, u kterých mapa potřebuje polohu.
KINDS = ["ms", "zs", "zus", "ss", "posta", "knihovna", "kultura", "sportoviste", "sportovni_hala",
         "policie", "urad", "pecovatelska", "denni_sluzby", "seniori", "stacionar", "divadlo",
         "vystavni", "muzeum", "bazen", "atletika", "rehabilitace", "nemocnice"]
# Jména se ukazují jen v podrobnostech bodu.
NAMED = {"ms", "zs", "zus", "ss", "knihovna", "sportovni_hala", "bazen", "nemocnice"}


class Grid:
    def __init__(self, bounds):
        west, south, east, north = bounds
        middle = math.radians((south + north) / 2)
        self.lat_step = CELL / 110574
        self.lon_step = CELL / (111320 * math.cos(middle))
        self.north = north + MARGIN / 110574
        self.west = west - MARGIN / (111320 * math.cos(middle))
        self.columns = math.ceil((east - self.west) / self.lon_step + MARGIN / CELL)
        self.rows = math.ceil((self.north - south) / self.lat_step + MARGIN / CELL)

    def place(self, lat, lon):
        return (lon - self.west) / self.lon_step, (self.north - lat) / self.lat_step

    def cell(self, lat, lon):
        x, y = map(int, self.place(lat, lon))
        return y * self.columns + x if 0 <= x < self.columns and 0 <= y < self.rows else None


def varint(values) -> str:
    """Nezáporná celá čísla po sedmi bitech v base64."""
    out = bytearray()
    for value in values:
        while value > 127:
            out.append(value & 127 | 128)
            value >>= 7
        out.append(value)
    return base64.b64encode(bytes(out)).decode("ascii")


def runs(cells) -> list[int]:
    """Střídavě délka mezery a délka souvislé řady obsazených polí."""
    result, end = [], 0
    start = previous = None
    for cell in sorted(cells):
        if previous is not None and cell == previous + 1:
            previous = cell
            continue
        if start is not None:
            result += [start - end, previous - start + 1]
            end = previous + 1
        start = previous = cell
    if start is not None:
        result += [start - end, previous - start + 1]
    return result


def load_walk(grid: Grid) -> set[int]:
    cells = set()
    for path in sorted((ROOT / "osm-data").glob("roads_*.js")):
        for _, tags, line in settlement.read_tile(path):
            if tags.get("highway") in NOT_WALKABLE or tags.get("foot") == "no":
                continue
            points = [grid.place(lat, lon) for lon, lat in settlement.decode(line, 1e6)]
            for (x1, y1), (x2, y2) in zip(points, points[1:]):
                steps = max(1, math.ceil(max(abs(x2 - x1), abs(y2 - y1)) * 2))
                for step in range(steps + 1):
                    x = int(x1 + (x2 - x1) * step / steps)
                    y = int(y1 + (y2 - y1) * step / steps)
                    if 0 <= x < grid.columns and 0 <= y < grid.rows:
                        cells.add(y * grid.columns + x)
    return cells


def load_homes(grid: Grid, cache: Path, scale) -> dict[int, float]:
    homes = defaultdict(float)
    for path in sorted((ROOT / "building-data").glob("houses_*.js")):
        for record in settlement.read_tile(path):
            residents = record[8] / 10 if len(record) > 8 else 0
            cell = grid.cell(record[1][0][0] / scale, record[1][0][1] / scale) if residents else None
            if cell is not None:
                homes[cell] += residents
    with (cache / "brno_residents.pickle").open("rb") as file:
        for lat, lon, residents in pickle.load(file):
            cell = grid.cell(lat, lon)
            if residents and cell is not None:
                homes[cell] += residents
    return homes


def load_unit_field(grid: Grid, units):
    """Pořadí sídla (+ 1) v každém poli."""
    from shapely import contains_xy, prepare
    import numpy as np
    index = {code: position for position, code in enumerate(units.codes)}
    field = np.zeros((grid.rows, grid.columns), dtype=np.int32)
    for code, shape in zip(units.ring_codes, units.shapes):
        prepare(shape)
        west, south, east, north = shape.bounds
        x1, y1 = grid.place(north, west)
        x2, y2 = grid.place(south, east)
        x1, y1, x2, y2 = max(0, int(x1)), max(0, int(y1)), min(grid.columns, int(x2) + 2), min(grid.rows, int(y2) + 2)
        lon = grid.west + (np.arange(x1, x2) + .5) * grid.lon_step
        lat = grid.north - (np.arange(y1, y2) + .5) * grid.lat_step
        inside = contains_xy(shape, *np.meshgrid(lon, lat))
        field[y1:y2, x1:x2][inside] = index[code] + 1
    return field


def rows_of(field) -> list[int]:
    """Pole po řádcích jako dvojice hodnota, počet polí."""
    import numpy as np
    flat = field.ravel()
    starts = np.concatenate([[0], np.flatnonzero(np.diff(flat)) + 1])
    lengths = np.diff(np.concatenate([starts, [flat.size]]))
    return [int(value) for pair in zip(flat[starts], lengths) for value in pair]


def load_rings(units) -> list[list[int]]:
    """Obrysy sídel s odchylkou do 5 metrů: pořadí sídla a rozdíly v stotisícinách stupně.

    Zjednodušují se najednou, sousedé proto mají stejnou čáru bez mezer a překryvů.
    """
    from shapely import coverage_simplify
    index = {code: position for position, code in enumerate(units.codes)}
    result = []
    for code, shape in zip(units.ring_codes, coverage_simplify(units.shapes, .00007)):
        for part in getattr(shape, "geoms", [shape]):
            if part.geom_type != "Polygon" or part.area < 1e-8:
                continue
            for line in (part.exterior, *part.interiors):
                flat, before = [index[code] + 1], (0, 0)
                for lon, lat in line.coords:
                    point = (round(lat * 1e5), round(lon * 1e5))
                    if point != before:
                        flat += [point[0] - before[0], point[1] - before[1]]
                        before = point
                result.append(flat)
    return result


def local_kinds(tags: dict) -> set[str]:
    """Vybavení, u kterého rozhoduje docházka v desítkách až stovkách metrů."""
    get = tags.get
    kinds = set()
    if get("access") in {"private", "no"}:
        return kinds
    if get("leisure") == "playground":
        kinds.add("hriste")
    if get("leisure") == "park":
        kinds.add("park")
    if get("highway") == "bus_stop" or get("railway") in {"tram_stop", "station", "halt"}:
        kinds.add("zastavka")
    if get("amenity") == "pharmacy":
        kinds.add("lekarna")
    if get("amenity") == "recycling":
        kinds.add("sberny_dvur" if get("recycling_type") == "centre" else "trideny_odpad")
    if get("amenity") == "fire_station":
        kinds.add("zbrojnice")
    if get("emergency") == "ambulance_station":
        kinds.add("zachranka")
    if get("amenity") in {"community_centre", "social_centre"}:
        kinds.add("klubovna")
    if get("shop") in {"convenience", "supermarket", "grocery", "general"}:
        kinds.add("potraviny")
    if get("shop") == "supermarket":
        kinds.add("supermarket")
    if get("park_ride") not in {None, "no"}:
        kinds.add("pr")
    if get("amenity") == "clinic":
        kinds.add("poliklinika")
    if get("amenity") == "veterinary":
        kinds.add("veterina")
    return kinds


def load_local(grid: Grid) -> dict[str, set[int]]:
    """Polohy z OpenStreetMap; velký park má bod i po obvodu, protože se do něj vchází z kraje."""
    places = defaultdict(set)
    for path in sorted((ROOT / "osm-data").glob("poi_*.js")):
        for record in settlement.read_tile(path):
            lat, lon, tags = record[2], record[3], record[4]
            for kind in local_kinds(tags):
                points = [(lat, lon)]
                area = record[5] if kind == "park" and len(record) > 5 else 0
                if area > 5000:
                    radius = math.sqrt(area / math.pi) * .8
                    points += [(lat + radius / 110574 * math.sin(turn * math.pi / 4),
                                lon + radius / 72600 * math.cos(turn * math.pi / 4)) for turn in range(8)]
                for point in points:
                    cell = grid.cell(*point)
                    if cell is not None:
                        places[kind].add(cell)
    return places


def load_doctors(units) -> list:
    """Ordinace praktiků a zubařů z NRPZS; kapacitu doplní aplikace podle dat VZP."""
    result = []
    path = next((ROOT / "registries/nrpzs").glob("mista-*.csv"))
    seen = set()
    for row in csv.DictReader(path.open(encoding="cp1250"), delimiter=";"):
        if row["OkresKod"] not in settlement.DISTRICTS or not row["GPS"].strip():
            continue
        care = settlement.fold(row["OborPece"])
        for kind, text in (("gp", "vseobecne prakticke"), ("pediatrician", "prakticke lekarstvi pro deti"),
                           ("dentist", "zubni lekarstvi")):
            if text in care and (kind, row["ZdravotnickeZarizeniKod"]) not in seen:
                seen.add((kind, row["ZdravotnickeZarizeniKod"]))
                result.append((kind, *map(float, row["GPS"].split())))
    return result


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--cache", type=Path, required=True)
    parser.add_argument("--output", type=Path, default=OUTPUT)
    arguments = parser.parse_args()
    units = settlement.Units()
    boxes = [shape.bounds for shape in units.shapes]
    grid = Grid((min(box[0] for box in boxes), min(box[1] for box in boxes),
                 max(box[2] for box in boxes), max(box[3] for box in boxes)))
    print(f"Pole {grid.columns} × {grid.rows}", flush=True)
    walk = load_walk(grid)
    homes = load_homes(grid, arguments.cache, units.scale)
    sites: dict = {}
    settlement.load_facilities(units, arguments.cache, sites)
    facilities = defaultdict(list)
    for (kind, _, _), (point, name, capacity) in sites.items():
        cell = grid.cell(*point)
        if kind in KINDS and cell is not None:
            facilities[kind].append([cell, round(capacity), *([name] if kind in NAMED else [])])
    for kind, lat, lon in load_doctors(units):
        cell = grid.cell(lat, lon)
        if cell is not None:
            facilities[kind].append([cell, 0])
    for kind, cells in load_local(grid).items():
        facilities[kind] = [[cell, 0] for cell in sorted(cells)]
    unit_field = load_unit_field(grid, units)
    previous, deltas = 0, []
    for cell in sorted(homes):
        deltas += [cell - previous, max(1, round(homes[cell] * 10))]
        previous = cell
    data = {"timestamp": settlement.dt.date.today().isoformat(), "cell": CELL,
            "columns": grid.columns, "rows": grid.rows,
            "north": round(grid.north, 7), "west": round(grid.west, 7),
            "latStep": grid.lat_step, "lonStep": grid.lon_step,
            "codes": units.codes, "walk": varint(runs(walk)), "homes": varint(deltas),
            "units": varint(rows_of(unit_field)), "rings": load_rings(units),
            "zoning": varint(rows_of(zoning.load_zoning(grid, units, unit_field, arguments.cache))),
            "zoningNames": [name for name, _ in zoning.CLASSES],
            "facilities": facilities}
    arguments.output.write_text("window.COST_MAP_DATA = " + json.dumps(
        data, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")
    print(f"Obyvatelé {round(sum(homes.values()))}, pole cest {len(walk)}, "
          + ", ".join(f"{kind} {len(rows)}" for kind, rows in facilities.items()))
    print(f"{arguments.output.name}: {arguments.output.stat().st_size // 1024} kB")


if __name__ == "__main__":
    main()
