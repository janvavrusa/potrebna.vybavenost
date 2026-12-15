#!/usr/bin/env python3
"""Sestaví databázi budov pro okresy Brno-město a Brno-venkov.

Základem je RÚIAN (obrys, způsob využití, byty, podlaží a pozemky). Co v něm
chybí, doplní v tomto pořadí průzkum KAM Brno, OpenStreetMap, rozdíl výškových
modelů ČÚZK (povrch DMP OK minus terén DMR 5G) a odhad podle podobných domů.
U každé hodnoty zůstává zapsáno, odkud pochází.

    python -m pip install numpy pyproj shapely pillow
    python build_building_database.py --cache <složka pro stažená data>
    python render_map.py

Vstupy: ČÚZK (CC BY 4.0), ČSÚ, KAM Brno / Data.Brno, OpenStreetMap (ODbL).
"""

from __future__ import annotations

import argparse
import concurrent.futures
import csv
import datetime as dt
import io
import json
import math
import pickle
import shutil
import time
import urllib.parse
import urllib.request
import zipfile
from collections import Counter, defaultdict
from pathlib import Path
from xml.etree import ElementTree

ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT / "building-data"
OSM_DATA = ROOT / "osm-data"
TILE_LAT, TILE_LON, SCALE = 0.02, 0.03, 1_000_000
DISTRICTS = (3702, 3703)  # Brno-město, Brno-venkov
RUIAN_URL = "https://vdp.cuzk.gov.cz/vymenny_format/soucasna/{date}_OB_{code}_UKSH.xml.zip"
MUNICIPALITIES_URL = "https://ags.cuzk.gov.cz/arcgis/rest/services/RUIAN/MapServer/12/query"
CITY_PARTS_URL = "https://ags.cuzk.gov.cz/arcgis/rest/services/RUIAN/MapServer/8/query"
HEIGHT_URL = "https://ags.cuzk.gov.cz/arcgis2/rest/services/{model}/ImageServer/exportImage"
SURVEY_URL = ("https://gis.brno.cz/ags1/rest/services/Hosted/"
              "KAM_pruzkum_budov_OD_WGS_Projekt/FeatureServer/0/query")
POPULATION_URL = "https://data.csu.gov.cz/opendata/sady/OBY02A/distribuce/csv"

GML = "{http://www.opengis.net/gml/3.2}"


def download(url: str, params: dict | None = None, timeout: int = 180) -> bytes:
    if params:
        url += "?" + urllib.parse.urlencode(params)
    for attempt in range(4):
        try:
            with urllib.request.urlopen(url, timeout=timeout) as response:
                return response.read()
        except OSError:
            if attempt == 3:
                raise
            time.sleep(3 * (attempt + 1))
    raise AssertionError


def cached(path: Path, load):
    """Vrátí uložený mezivýsledek, nebo ho jednou spočítá."""
    if path.exists():
        return pickle.loads(path.read_bytes())
    value = load()
    path.write_bytes(pickle.dumps(value))
    return value


# ---------------------------------------------------------------- RÚIAN
def local_name(element) -> str:
    return element.tag.rsplit("}", 1)[-1]


def parse_rings(element, boundary="exterior"):
    """Obrysy prvku (nebo jeho vnitřní dvory) jako seznamy souřadnic S-JTSK."""
    rings = []
    for part in element.iter(GML + boundary):
        # Obrys s oblouky je zapsaný po částech, které na sebe navazují.
        ring = []
        for positions in part.iter(GML + "posList"):
            values = [float(value) for value in positions.text.split()]
            points = list(zip(values[::2], values[1::2]))
            ring += points[1:] if ring and ring[-1] == points[0] else points
        if len(ring) >= 4:
            rings.append(ring)
    return rings


def child_values(element) -> dict[str, str]:
    return {local_name(child): child.text for child in element if child.text and child.text.strip()}


def parse_municipality(path: Path, code: int):
    buildings, parcels = [], []
    with zipfile.ZipFile(path) as archive, archive.open(archive.namelist()[0]) as stream:
        for _, element in ElementTree.iterparse(stream):
            name = local_name(element)
            if name == "StavebniObjekt" and element.get(GML + "id"):
                values = child_values(element)
                parcel = next((child for child in element
                               if local_name(child) == "IdentifikacniParcela"), None)
                point = next(element.iter(GML + "pos"), None)
                buildings.append({
                    "code": int(values["Kod"]), "municipality": code,
                    "use": int(values.get("ZpusobVyuzitiKod", 0)),
                    "flats": int(values["PocetBytu"]) if "PocetBytu" in values else None,
                    "storeys": int(values["PocetPodlazi"]) if "PocetPodlazi" in values else None,
                    "year": int(values["Dokonceni"][:4]) if "Dokonceni" in values else None,
                    "area": float(values["ZastavenaPlocha"]) if "ZastavenaPlocha" in values else None,
                    "parcel": int(parcel[0].text) if parcel is not None and len(parcel) else None,
                    "point": tuple(map(float, point.text.split())) if point is not None else None,
                    "rings": parse_rings(element),
                    "holes": parse_rings(element, "interior"),
                })
                element.clear()
            elif name == "Parcela" and element.get(GML + "id"):
                values = child_values(element)
                parcels.append((int(values["Id"]), int(values.get("DruhPozemkuKod", 0)),
                                int(values.get("ZpusobyVyuzitiPozemku", 0)
                                    or values.get("ZpusobVyuzitiPozemku", 0)),
                                parse_rings(element)))
                element.clear()
    return buildings, parcels


def load_ruian(cache: Path, date: str):
    listing = json.loads(download(MUNICIPALITIES_URL, {
        "where": f"okres IN ({','.join(map(str, DISTRICTS))})",
        "outFields": "kod,nazev", "returnGeometry": "false", "f": "json"}))
    names = {item["attributes"]["kod"]: item["attributes"]["nazev"]
             for item in listing["features"]}
    folder = cache / "vfr"
    folder.mkdir(exist_ok=True)

    def fetch(code):
        path = folder / f"{code}.zip"
        if not path.exists():
            path.write_bytes(download(RUIAN_URL.format(date=date, code=code), timeout=600))

    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        list(pool.map(fetch, names))
    buildings, parcels = [], []
    with concurrent.futures.ProcessPoolExecutor() as pool:
        for found, plots in pool.map(parse_municipality,
                                     [folder / f"{code}.zip" for code in names], names):
            buildings += found
            parcels += plots
    print(f"RÚIAN: {len(names)} obcí, {len(buildings)} budov, {len(parcels)} pozemků", flush=True)
    return names, buildings, parcels


# ------------------------------------------------- výška z rozdílu modelů
def height_raster(model: str, west: int, south: int, size: int):
    import numpy

    payload = download(HEIGHT_URL.format(model=model), {
        "bbox": f"{west},{south},{west + size},{south + size}", "bboxSR": 5514, "imageSR": 5514,
        "size": f"{size},{size}", "format": "bip", "pixelType": "F32", "f": "image",
        "interpolation": "RSP_BilinearInterpolation"})
    grid = numpy.frombuffer(payload[:size * size * 4], dtype="<f4").reshape(size, size)
    return numpy.where((grid > 50) & (grid < 1500), grid, numpy.nan)


def tile_heights(job):
    """Medián a horní kvantil výšky střechy nad terénem pro budovy čtverce."""
    import numpy
    from PIL import Image, ImageDraw

    west, south, size, items = job
    surface = height_raster("dmp", west, south, size)
    difference = surface - height_raster("dmr5g", west, south, size)
    result = {}
    for index, rings in items:
        xs = [x for ring in rings for x, _ in ring]
        ys = [y for ring in rings for _, y in ring]
        left, right = max(0, int(min(xs) - west)), min(size, int(max(xs) - west) + 2)
        top, bottom = max(0, int(south + size - max(ys))), min(size, int(south + size - min(ys)) + 2)
        if right - left < 2 or bottom - top < 2:
            continue
        image = Image.new("1", (right - left, bottom - top))
        draw = ImageDraw.Draw(image)
        for ring in rings:
            draw.polygon([(x - west - left, south + size - y - top) for x, y in ring], fill=1)
        mask = numpy.array(image)
        # Krajní pixely míchají střechu s terénem, proto se u větších domů vynechají.
        inner = mask.copy()
        inner[1:] &= mask[:-1]
        inner[:-1] &= mask[1:]
        inner[:, 1:] &= mask[:, :-1]
        inner[:, :-1] &= mask[:, 1:]
        values = difference[top:bottom, left:right][inner if inner.sum() >= 12 else mask]
        values = values[~numpy.isnan(values)]
        if len(values) >= 4:
            result[index] = (float(numpy.median(values)), float(numpy.percentile(values, 90)),
                             len(values))
    return result


def load_heights(buildings, cache: Path, size: int = 1000):
    folder = cache / "heights"
    folder.mkdir(exist_ok=True)
    jobs = defaultdict(list)
    for index, item in enumerate(buildings):
        if not item["rings"]:
            continue
        x, y = item["rings"][0][0]
        jobs[(math.floor(x / size) * size, math.floor(y / size) * size)].append(
            (item["code"], item["rings"]))

    def run(entry):
        (west, south), items = entry
        return cached(folder / f"{west}_{south}.pickle",
                      lambda: tile_heights((west, south, size, items)))

    heights = {}
    with concurrent.futures.ThreadPoolExecutor(5) as pool:
        for number, part in enumerate(pool.map(run, jobs.items()), 1):
            heights.update(part)
            if number % 100 == 0:
                print(f"Výšky: {number}/{len(jobs)} čtverců", flush=True)
    return heights


# ------------------------------------------------------- průzkum KAM Brno
def load_survey():
    """Podlaží a podíl garáží v přízemí podle průzkumu budov KAM Brno."""
    fields = ["kod_ruian", "npodl", "strpodl"] + [
        field for floor, slots in ((1, 5), (2, 3)) for slot in range(1, slots + 1)
        for field in (f"np{floor}_{slot}f", f"np{floor}_{slot}f_rel")]
    records, offset = defaultdict(list), 0
    while True:
        page = json.loads(download(SURVEY_URL, {
            "where": "1=1", "outFields": ",".join(fields), "returnGeometry": "false",
            "orderByFields": "objectid", "resultOffset": offset, "resultRecordCount": 2000,
            "f": "json"}))["features"]
        for item in page:
            values = item["attributes"]
            if values.get("kod_ruian"):
                records[int(float(values["kod_ruian"]))].append(values)
        offset += len(page)
        if not page:
            return dict(records)


def load_population():
    latest = {}
    stream = io.TextIOWrapper(io.BytesIO(download(POPULATION_URL, timeout=600)), "utf-8-sig")
    for row in csv.DictReader(stream):
        if row["IndicatorType"] != "2406P" or row["POHL2"] != "0":
            continue
        code = row["UZ01234596C"]
        if code.isdigit() and (code not in latest or row["CasR"] >= latest[code][0]):
            latest[code] = (row["CasR"], int(float(row["Hodnota"])))
    return {int(code): value for code, value in latest.items()}


def collect(cache: Path, date: str):
    cache.mkdir(parents=True, exist_ok=True)
    names, buildings, parcels = cached(cache / f"ruian_{date}.pickle",
                                       lambda: load_ruian(cache, date))
    survey = cached(cache / "survey.pickle", load_survey)
    print(f"Průzkum KAM: {len(survey)} budov", flush=True)
    population = cached(cache / "population.pickle", load_population)
    heights = load_heights(buildings, cache)
    print(f"Výška změřena u {len(heights)} z {len(buildings)} budov", flush=True)
    return names, buildings, parcels, survey, population, heights


# ------------------------------------------------- učení na průzkumu KAM
USE_GROUP = {2: "dům", 3: "dům", 7: "dům", 6: "bytový dům", 8: "chata", 18: "garáž"}
STREET_USES = {15, 16, 17, 18}  # dálnice, silnice, ostatní komunikace a dopravní plocha


def group_of(use: int) -> str:
    return USE_GROUP.get(use, "ostatní")


def surveyed_storeys(records) -> int | None:
    values = [int(item["npodl"]) for item in records if int(item.get("npodl") or 0) > 0]
    return max(values) if values else None


def surveyed_garage(records) -> float | None:
    """Podíl garáží v přízemí (0–1); None, když průzkum využití neuvádí."""
    shares, known = [], False
    for item in records:
        slots = [(str(item.get(f"np1_{slot}f") or "").strip().lower(),
                  item.get(f"np1_{slot}f_rel")) for slot in range(1, 6)]
        slots = [(label, share) for label, share in slots if label]
        if not slots:
            continue
        known = True
        explicit = sum(share or 0 for _, share in slots)
        shares.append(sum((share or 0) / 100 if explicit else 1 / len(slots)
                          for label, share in slots if label == "garáž"))
    return sum(shares) / len(shares) if known else None


class StoreyModel:
    """Převod výšky na podlaží podle tabulek z průzkumu, zvlášť pro druhy staveb."""

    def fit(self, samples):
        self.tables, self.slopes = {}, {}
        groups = defaultdict(lambda: defaultdict(list))
        for group, (median, _, _), storeys in samples:
            groups[group][round(median * 2) / 2].append(storeys)
        for group, table in groups.items():
            smooth = {}
            for height in sorted(table):
                # Okolní půlmetry zmírní šum málo obsazených výšek.
                near = [value for step in (-.5, 0, .5) for value in table.get(height + step, ())]
                if len(near) >= 15:
                    smooth[height] = max(set(near), key=lambda value: (near.count(value), -value))
            # Vyšší dům nesmí mít kvůli šumu méně podlaží než nižší.
            highest = 1
            for height in smooth:
                highest = smooth[height] = max(highest, smooth[height])
            self.tables[group] = smooth
            tall = [(height, sum(values) / len(values), len(values))
                    for height, values in table.items() if height >= 5]
            weight = sum(count * height * height for height, _, count in tall)
            self.slopes[group] = (sum(count * height * mean for height, mean, count in tall) / weight
                                  if weight else 1 / 3.2)
        return self

    def predict(self, group: str, height, registered=None) -> int:
        median = height[0]
        step = round(median * 2) / 2
        detailed = self.tables.get(f"{group}/{registered}") or {}
        if step in detailed:
            return detailed[step]
        table = self.tables.get(group) or {}
        if step in table:
            return table[step]
        return max(1, round(median * self.slopes.get(group, 1 / 3.2)))


def bins(value, edges):
    return sum(value >= edge for edge in edges)


def garage_features(item) -> list[int]:
    """Znaky domu, které souvisejí s garáží uvnitř, jako čísla přihrádek."""
    height = item["height"][0] if item.get("height") else None
    registered = item["storeys"]
    raised = None if height is None or not registered else height - 3 * registered
    return [
        bins(item["street"], (.5, 2, 3, 4, 5, 6, 8, 10, 15)),
        bins(item["garage_distance"], (.5, 3, 9, 15, 25)),
        min(3, item["attached"]),
        bins(item["footprint"], (45, 60, 75, 90, 110, 130, 160, 200)),
        bins(item["width"], (5, 6, 7, 8, 9, 10, 12, 14)),
        min(5, registered or 0),
        bins(item["year"] or 0, (1, 1920, 1946, 1961, 1971, 1981, 1991, 2001, 2011)),
        0 if height is None else 1 + bins(height, (4, 5, 6, 7, 8, 9, 10, 12)),
        0 if raised is None else 1 + bins(raised, (-1, 0, 1, 2, 3, 4)),
        bins(item["driveway"], (1, 4, 10, 20)),
        min(3, item["flats"] or 0),
    ]


class GarageModel:
    """Logistická regrese pravděpodobnosti garáže v přízemí domu."""

    def matrix(self, rows):
        import numpy

        result = numpy.zeros((len(rows), self.width))
        result[:, 0] = 1
        for index, row in enumerate(rows):
            for column, value in enumerate(row):
                result[index, 1 + column * 12 + value] = 1
        return result

    def fit(self, rows, targets):
        import numpy

        self.width = 1 + 12 * len(rows[0])
        matrix, target = self.matrix(rows), numpy.array(targets, float)
        self.weights = numpy.zeros(self.width)
        penalty = numpy.eye(self.width) * 2.0
        penalty[0, 0] = 0
        for _ in range(25):
            chance = 1 / (1 + numpy.exp(-matrix @ self.weights))
            curvature = matrix.T @ (matrix * (chance * (1 - chance))[:, None]) + penalty
            step = numpy.linalg.solve(curvature + numpy.eye(self.width) * 1e-9,
                                      matrix.T @ (target - chance) - penalty @ self.weights)
            self.weights += step
            if abs(step).max() < 1e-6:
                break
        return self

    def predict(self, rows):
        import numpy

        return 1 / (1 + numpy.exp(-self.matrix(rows) @ self.weights))


# ------------------------------------------------- OpenStreetMap a okolí domu
OSM_USE = {
    "house": 7, "detached": 7, "semidetached_house": 7, "terrace": 7, "bungalow": 7,
    "residential": 3, "apartments": 6, "dormitory": 11, "hotel": 11, "garage": 18,
    "garages": 18, "carport": 18, "cabin": 8, "hut": 8, "allotment_house": 8, "shed": 19,
    "barn": 13, "farm_auxiliary": 13, "greenhouse": 21, "industrial": 12, "warehouse": 12,
    "commercial": 10, "retail": 10, "kiosk": 10, "supermarket": 10, "office": 14, "civic": 15,
    "public": 15, "school": 15, "kindergarten": 15, "university": 15, "hospital": 15,
    "church": 15, "chapel": 15, "fire_station": 15, "sports_hall": 15, "service": 16,
    "transformer_tower": 16, "storage_tank": 16, "transportation": 17, "train_station": 17,
}


def read_osm(kind: str, accept):
    seen = set()
    for path in sorted(OSM_DATA.glob(f"{kind}_*.js")):
        text = path.read_text(encoding="utf-8")
        for identity, tags, values in json.loads(text[text.index(",") + 1:text.rindex(")")]):
            if identity in seen or not accept(tags, values):
                continue
            seen.add(identity)
            lat = lon = 0
            points = []
            for index in range(0, len(values), 2):
                lat += values[index]
                lon += values[index + 1]
                points.append((lon / SCALE, lat / SCALE))
            yield tags, points


def number(value) -> int | None:
    try:
        return int(float(str(value).replace(",", "."))) or None
    except (TypeError, ValueError):
        return None


def add_osm(buildings, to_local):
    """Doplní stavby, které RÚIAN nemá, a obrysy, které mu chybí."""
    from shapely.geometry import Point, Polygon
    from shapely.strtree import STRtree

    found = []
    for tags, points in read_osm("buildings", lambda tags, values:
                                 "building" in tags and len(values) >= 8):
        shape = Polygon(to_local(points))
        found.append((tags, shape if shape.is_valid else shape.buffer(0)))
    tree = STRtree([shape for _, shape in found])
    known = []
    for item in buildings:
        if item["shape"] is None and item["point"]:
            point = Point(item["point"])
            match = next((found[index][1] for index in tree.query(point)
                          if found[index][1].contains(point)), None)
            # Bez obrysu v obou zdrojích zůstane stavba vidět jako malý čtverec.
            item["shape"] = match if match is not None and match.geom_type == "Polygon" \
                else point.buffer(5, cap_style="square")
        if item["shape"] is not None:
            known.append(item)
    ruian = STRtree([item["shape"] for item in known])
    extras = []
    for tags, shape in found:
        if shape.is_empty or shape.geom_type != "Polygon" or shape.area < 8:
            continue
        overlap = 0.0
        for index in ruian.query(shape):
            item = known[index]
            shared = item["shape"].intersection(shape).area
            overlap += shared
            if shared > .5 * min(shape.area, item["shape"].area):
                item["osm_levels"] = item.get("osm_levels") or number(tags.get("building:levels"))
                item["osm_use"] = item.get("osm_use") or OSM_USE.get(tags["building"], 0)
        if overlap > .3 * shape.area:
            continue
        extras.append({"code": 0, "municipality": 0, "use": 0, "flats": None, "storeys": None,
                       "year": None, "parcel": None, "shape": shape,
                       "osm_levels": number(tags.get("building:levels")),
                       "osm_use": OSM_USE.get(tags["building"], 0)})
    print(f"OpenStreetMap: {len(found)} staveb, z toho {len(extras)} v RÚIAN chybí", flush=True)
    return known + extras


def describe_surroundings(buildings, parcels, to_local):
    """Odstup od ulice, sousední garáže a příjezdy – podklad pro odhad parkování."""
    from shapely.geometry import LineString, Polygon
    from shapely.strtree import STRtree

    def polygon(ring):
        shape = Polygon(ring)
        return shape if shape.is_valid else shape.buffer(0)

    streets = STRtree([polygon(ring) for _, kind, use, rings in parcels
                       if kind == 14 and use in STREET_USES for ring in rings])
    drives = [LineString(to_local(points)) for _, points in read_osm(
        "roads", lambda tags, values: tags.get("service") == "driveway" and len(values) >= 4)]
    driveways = STRtree(drives)
    garages = [item for item in buildings if item["use_final"] == 18]
    garage_tree = STRtree([item["shape"] for item in garages])
    by_parcel = defaultdict(int)
    for item in garages:
        if item["parcel"]:
            by_parcel[item["parcel"]] += 1
    everything = STRtree([item["shape"] for item in buildings])
    for item in buildings:
        shape = item["shape"]
        item["footprint"] = shape.area
        if group_of(item["use_final"]) not in ("dům", "bytový dům"):
            continue
        nearest = streets.nearest(shape)
        item["street"] = shape.distance(streets.geometries[nearest])
        item["garage_distance"] = min(
            (shape.distance(garages[index]["shape"])
             for index in garage_tree.query(shape.buffer(25))), default=99)
        item["driveway"] = min((shape.distance(drives[index])
                                for index in driveways.query(shape.buffer(20))), default=99)
        item["attached"] = sum(
            1 for index in everything.query(shape.buffer(1))
            if buildings[index] is not item and buildings[index]["footprint_ok"]
            and shape.distance(buildings[index]["shape"]) < .5)
        corners = list(shape.minimum_rotated_rectangle.exterior.coords)
        item["width"] = min(math.dist(corners[0], corners[1]), math.dist(corners[1], corners[2]))
        item["own_garage"] = (item["garage_distance"] < 3
                              or by_parcel.get(item["parcel"], 0) > 0)


# ------------------------------------------------------------------- sestavení
def holdout(code: int) -> bool:
    """Pětina budov podle kódu se k učení nepoužije a slouží jen k ověření."""
    return (code * 2654435761 >> 7) % 5 == 0


def score(pairs) -> dict:
    count = len(pairs)
    errors = [guess - truth for guess, truth in pairs]
    return {
        "staveb": count,
        "presne_pct": round(100 * sum(error == 0 for error in errors) / count, 1),
        "nejvys_o_1_pct": round(100 * sum(abs(error) <= 1 for error in errors) / count, 1),
        "prumerna_chyba": round(sum(map(abs, errors)) / count, 2),
        "vychyleni": round(sum(errors) / count, 2),
    } if count else {"staveb": 0}


def estimate_storeys(buildings, survey, report):
    samples, tests = [], []
    for item in buildings:
        truth = surveyed_storeys(survey.get(item["code"], ()))
        item["surveyed"] = truth
        if truth and item.get("height"):
            row = (group_of(item["use_final"]), item["height"], truth)
            (tests if holdout(item["code"]) else samples).append((row, item))
    # U bytových domů pomáhá znát k výšce i počet podlaží z RÚIAN, u rodinných ne.
    detailed = [((f"{row[0]}/{item['storeys']}", *row[1:]), item) for row, item in samples
                if row[0] == "bytový dům" and item["storeys"]]
    model = StoreyModel().fit([row for row, _ in samples + detailed])
    results = {}
    for group in sorted({row[0] for row, _ in tests}):
        chosen = [(row, item) for row, item in tests if row[0] == group]
        registered = [(item["storeys"], row[2]) for row, item in chosen if item["storeys"]]
        levels = [(item["osm_levels"], row[2]) for row, item in chosen if item.get("osm_levels")]
        results[group] = {
            "vyska": score([(model.predict(group, row[1], item["storeys"]), row[2])
                            for row, item in chosen]),
            "ruian": score(registered), "osm": score(levels),
        }
    report["podlazi"] = results
    # Průměr podobných staveb v obci, když chybí i výška.
    typical = defaultdict(list)
    for item in buildings:
        group = group_of(item["use_final"])
        height = item.get("height")
        reliable = height and height[0] >= 2
        guess = model.predict(group, height, item["storeys"]) if reliable else None
        registered = item["storeys"] or item.get("osm_levels")
        source = 3 if item["storeys"] else 4
        if item["surveyed"]:
            item["floors"], item["floors_source"] = item["surveyed"], 1
        elif guess:
            item["floors"], item["floors_source"] = guess, 2
        elif registered:
            item["floors"], item["floors_source"] = registered, source
        else:
            item["floors"] = None
            continue
        typical[(item["municipality"], group)].append(item["floors"])
        typical[(0, group)].append(item["floors"])
    for item in buildings:
        if item["floors"] is None:
            group = group_of(item["use_final"])
            values = typical.get((item["municipality"], group)) or typical.get((0, group)) or [1]
            item["floors"] = 1 if item["code"] == 0 and group != "dům" \
                else sorted(values)[len(values) // 2]
            item["floors_source"] = 5
    report["zdroj_podlazi"] = dict(Counter(item["floors_source"] for item in buildings))
    final = [(item, item["surveyed"]) for _, item in tests]
    print(f"Podlaží ověřena na {len(final)} budovách, které model neviděl", flush=True)


def estimate_parking(buildings, survey, report):
    """Garáž uvnitř domu jako očekávaný počet stání, parkování na pozemku jako údaj."""
    report["garaze"] = {}
    for group in ("dům", "bytový dům"):
        chosen = [item for item in buildings if group_of(item["use_final"]) == group]
        train, test = [], []
        for item in chosen:
            share = surveyed_garage(survey.get(item["code"], ()))
            item["garage_share"] = share
            if share is not None and item["code"]:
                (test if holdout(item["code"]) else train).append(item)
        model = GarageModel().fit([garage_features(item) for item in train],
                                  [item["garage_share"] > 0 for item in train])

        def stalls(item):
            # Stejný přepočet jako v mapě: 20 m² na stání, u větších garáží 30 m².
            area = item["footprint"] * item["garage_share"]
            return round(area / (20 if area <= 100 else 30))

        with_garage = [item for item in train if item["garage_share"] > 0]
        per_area = sum(map(stalls, with_garage)) / sum(item["footprint"] for item in with_garage)
        chances = model.predict([garage_features(item) for item in test])
        truth = [item["garage_share"] > 0 for item in test]
        order = sorted(range(len(test)), key=lambda index: chances[index])
        ranks = sum(rank + 1 for rank, index in enumerate(order) if truth[index])
        positive = sum(truth)
        auc = (ranks - positive * (positive + 1) / 2) / (positive * (len(test) - positive))
        expected = sum(chance * per_area * item["footprint"]
                       for chance, item in zip(chances, test))
        report["garaze"][group] = {
            "overeno_staveb": len(test), "skutecny_podil_pct": round(100 * positive / len(test), 1),
            "odhadnuty_podil_pct": round(100 * float(sum(chances)) / len(test), 1),
            "auc": round(float(auc), 3),
            "spravne_ano_ne_pct": round(100 * sum((chance >= .5) == real for chance, real
                                                  in zip(chances, truth)) / len(test), 1),
            "skutecna_stani": sum(map(stalls, test)), "odhadnuta_stani": round(float(expected)),
        }
        for item, chance in zip(chosen, model.predict([garage_features(x) for x in chosen])):
            if item["garage_share"] is None:
                item["stalls"], item["stalls_source"] = chance * per_area * item["footprint"], 2
            else:
                item["stalls"], item["stalls_source"] = stalls(item), 1
            if group == "dům":
                item["plot"] = ("driveway" if item["driveway"] < 10 else
                                "garage" if item["own_garage"] else
                                "setback" if 5 <= item["street"] < 60 else None)


def distribute_residents(buildings, population, names, report):
    """Obyvatele obce rozdělí na byty; v Brně má přednost přesnější Data.Brno."""
    weights = defaultdict(float)
    for item in buildings:
        housing = item["use_final"] in (2, 3, 6, 7)
        item["weight"] = item["flats"] or (1 if housing and item["code"] else 0)
        weights[item["municipality"]] += item["weight"]
    for item in buildings:
        code = item["municipality"]
        if code in population and code != 582786 and weights[code]:
            item["residents"] = population[code][1] * item["weight"] / weights[code]
    report["obyvatele"] = {
        "obci": sum(code != 582786 for code in names),
        "obyvatel": round(sum(item.get("residents", 0) for item in buildings)),
    }


def encode_ring(points):
    """Obrys bez opakovaného posledního bodu, v rozdílech miliontin stupně."""
    output, last_lat, last_lon = [], 0, 0
    for lon, lat in points[:-1]:
        lat_i, lon_i = round(lat * SCALE), round(lon * SCALE)
        if output and lat_i == last_lat and lon_i == last_lon:
            continue
        output += [lat_i - last_lat, lon_i - last_lon]
        last_lat, last_lon = lat_i, lon_i
    return output


def signed_area(ring) -> float:
    return sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(ring, ring[1:])) / 2


def admin_areas():
    """Hranice obcí a brněnských městských částí, zjednodušené na zhruba 10 m."""
    areas = []
    for url, where in (
            (MUNICIPALITIES_URL, f"okres IN ({','.join(map(str, DISTRICTS))})"),
            (CITY_PARTS_URL, "obec=582786")):
        answer = json.loads(download(url, {
            "where": where, "outFields": "kod,nazev", "returnGeometry": "true", "outSR": 4326,
            "maxAllowableOffset": .0001, "geometryPrecision": 5, "f": "json"}))
        for item in answer["features"]:
            # Obec může mít oddělené části (Tišnov); vnější obrysy jdou po směru hodin.
            areas += [[item["attributes"]["kod"], item["attributes"]["nazev"], encode_ring(ring)]
                      for ring in item["geometry"]["rings"] if signed_area(ring) < 0]
    return areas


def write_tiles(buildings, date, report, output: Path, to_world):
    tiles = defaultdict(list)
    for item in buildings:
        shape = item["shape"].simplify(.15)
        if shape.geom_type != "Polygon" or shape.is_empty:
            continue
        rings = [encode_ring(to_world(ring.coords))
                 for ring in (shape.exterior, *shape.interiors)]
        rings = [ring for ring in rings if len(ring) >= 6]
        if not rings:
            continue
        lat, lon = rings[0][0] / SCALE, rings[0][1] / SCALE
        record = [item["code"], rings, item["use_final"], item["use_source"], item["floors"],
                  item["floors_source"], round(10 * (item["height"][0] if item.get("height") else 0)),
                  item["flats"] or 0, round(10 * item.get("residents", 0)), item.get("plot") or 0,
                  round(item.get("stalls", 0), 2), item.get("stalls_source", 0), item["year"] or 0]
        while record[-1] == 0 and len(record) > 8:
            record.pop()
        tiles[f"{math.floor(lon / TILE_LON)}_{math.floor(lat / TILE_LAT)}"].append(record)
    osm = json.loads((OSM_DATA / "manifest.json").read_text(encoding="utf-8"))
    coverage = []
    for key in osm["coverage"]:
        column, row = map(int, key.split("_"))
        west, south = round(column * osm["tileLon"], 6), round(row * osm["tileLat"], 6)
        coverage += [f"{round(west / TILE_LON) + x}_{round(south / TILE_LAT) + y}"
                     for x in range(round(osm["tileLon"] / TILE_LON))
                     for y in range(round(osm["tileLat"] / TILE_LAT))]
    staging = output.with_name(output.name + ".new")
    shutil.rmtree(staging, ignore_errors=True)
    staging.mkdir()
    for key, records in tiles.items():
        text = json.dumps(records, ensure_ascii=False, separators=(",", ":"))
        (staging / f"houses_{key}.js").write_text(
            f'window.receiveOsmTile("houses_{key}",{text});\n', encoding="utf-8")
    manifest = {
        "timestamp": dt.date.today().isoformat(), "ruian": date,
        "source": "ČÚZK (RÚIAN, DMP OK, DMR 5G; CC BY 4.0), KAM Brno / Data.Brno, ČSÚ, "
                  "OpenStreetMap contributors (ODbL)",
        "tileLat": TILE_LAT, "tileLon": TILE_LON, "scale": SCALE, "count": len(buildings),
        "areas": admin_areas(), "coverage": coverage, "tiles": sorted(tiles),
    }
    (staging / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    (staging / "overeni.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
    shutil.rmtree(output, ignore_errors=True)
    staging.rename(output)


def build(cache: Path, date: str, output: Path) -> dict:
    import pyproj
    from shapely.geometry import Polygon

    names, buildings, parcels, survey, population, heights = collect(cache, date)
    forward = pyproj.Transformer.from_crs(4326, 5514, always_xy=True)
    backward = pyproj.Transformer.from_crs(5514, 4326, always_xy=True)

    def convert(transformer):
        return lambda points: list(zip(*transformer.transform(*zip(*points))))

    for item in buildings:
        shape = None
        if item["rings"]:
            largest = max((Polygon(ring) for ring in item["rings"]), key=lambda part: part.area)
            holes = [hole for hole in item["holes"] if largest.contains(Polygon(hole))] \
                if largest.is_valid else []
            shape = Polygon(largest.exterior, holes) if largest.is_valid else largest.buffer(0)
            if shape.geom_type == "MultiPolygon":
                shape = max(shape.geoms, key=lambda part: part.area)
            if shape.is_empty or shape.geom_type != "Polygon":
                shape = None
        item["shape"] = shape
        item["height"] = heights.get(item["code"])
    report = {"datum": date, "budov_ruian": len(buildings), "vyska_zmerena": len(heights)}
    buildings = add_osm(buildings, convert(forward))
    report["budov_celkem"] = len(buildings)
    for item in buildings:
        item["footprint_ok"] = item["shape"].area >= 15
        # Kód 0 a „jiná stavba“ říkají méně než výslovný údaj OpenStreetMap.
        osm_use = item.get("osm_use") or 0
        vague = item["use"] in (0, 19)
        item["use_final"] = osm_use if vague and osm_use else item["use"] or 19
        item["use_source"] = 2 if vague and osm_use else 1 if item["use"] else 3
    describe_surroundings(buildings, parcels, convert(forward))
    estimate_storeys(buildings, survey, report)
    estimate_parking(buildings, survey, report)
    distribute_residents(buildings, population, names, report)
    report["parkovani_na_pozemku"] = dict(Counter(
        item.get("plot") or "nezjištěno" for item in buildings
        if group_of(item["use_final"]) == "dům"))
    write_tiles(buildings, date, report, output, convert(backward))
    return report


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--cache", type=Path, required=True, help="složka pro stažená data")
    parser.add_argument("--date", help="datum výměnného formátu RÚIAN, např. 20261130; "
                        "jinak konec minulého měsíce")
    parser.add_argument("--output", type=Path, default=OUTPUT)
    arguments = parser.parse_args()
    last_month = dt.date.today().replace(day=1) - dt.timedelta(days=1)
    report = build(arguments.cache, arguments.date or f"{last_month:%Y%m%d}", arguments.output)
    print(json.dumps(report, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
