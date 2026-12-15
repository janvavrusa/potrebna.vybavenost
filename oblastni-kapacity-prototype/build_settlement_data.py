#!/usr/bin/env python3
"""Připraví data o sídlech pro metodiku Centra osídlení ČR (MMR a ÚÚR, 2024).

Pro každou obec okresů Brno-město a Brno-venkov a každou městskou část Brna
uloží počet obyvatel, dojezd do ostatních center, obyvatele spádového okolí
a počet zařízení, která katalog v kapitole 5 doporučuje.

    python -m pip install shapely numpy openpyxl
    python build_settlement_data.py --cache <složka pro stažená data>

Dojezd hromadnou dopravou je z jízdních řádů IDS JMK (GTFS) ve všední den ráno.
Kde spojení v jízdních řádech není, platí podle metodiky dvojnásobek jízdy autem
(OSRM nad OpenStreetMap).

Vstupy: ČÚZK (CC BY 4.0), ČSÚ, KORDIS JMK, OSRM, OpenStreetMap (ODbL), MŠMT,
ÚZIS NRPZS, MPSV; další registry viz survey_places.py. Školy a zdravotnictví se
čtou ze složky registries. Zařízení patří sídlu, v jehož hranici (RÚIAN) leží.
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import io
import json
import math
import re
import time
import unicodedata
import zipfile
from collections import Counter, defaultdict
from pathlib import Path

import survey_places as survey
from build_building_database import cached, download, load_population

ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT / "settlement-data.js"
REGISTRIES = ROOT / "registries"
SERVICE = "https://ags.cuzk.gov.cz/arcgis/rest/services/RUIAN/MapServer"
RESIDENTS_URL = ("https://gis.brno.cz/ags1/rest/services/"
                 "ODAE/ODAE_T_ROB/FeatureServer/0/query")
GTFS_URL = "https://kordis-jmk.cz/gtfs/gtfs.zip"
SOCIAL_URL = "https://data.mpsv.cz/od/soubory/rpss/rpss.json"
OSRM_URL = "https://router.project-osrm.org/table/v1/driving/"
BRNO = 582786
DISTRICTS = ("CZ0642", "CZ0643")
WINDOW = (6 * 3600, 9 * 3600)  # odjezdy ve všední den mezi 6. a 9. hodinou
NEIGHBOUR_KM = 25
CENTERS = {  # kapitola 3 metodiky; dvojcentra jsou zapsaná oběma městy
    "A1": "Praha", "A2": "Brno",
    "A3": "České Budějovice, Hradec Králové, Chomutov, Jihlava, Karlovy Vary, Liberec, Olomouc, "
          "Opava, Ostrava, Pardubice, Plzeň, Ústí nad Labem, Zlín",
    "B": "Děčín, Frýdek-Místek, Cheb, Jablonec nad Nisou, Karviná, Kladno, Kolín, Kutná Hora, "
         "Mladá Boleslav, Most, Prostějov, Přerov, Tábor, Teplice",
    "C": "Benešov, Beroun, Blansko, Břeclav, Česká Lípa, Česká Třebová, Ústí nad Orlicí, "
         "Český Těšín, Havířov, Havlíčkův Brod, Hodonín, Chrudim, Jičín, Jindřichův Hradec, Kadaň, "
         "Klášterec nad Ohří, Klatovy, Kopřivnice, Krnov, Kroměříž, Litoměřice, Louny, Mělník, "
         "Náchod, Nový Jičín, Nymburk, Poděbrady, Pelhřimov, Písek, Příbram, Rakovník, Sokolov, "
         "Strakonice, Svitavy, Šumperk, Trutnov, Třebíč, Třinec, Uherské Hradiště, "
         "Valašské Meziříčí, Vsetín, Vyškov, Znojmo, Žatec, Žďár nad Sázavou",
    "D": "Aš, Bohumín, Boskovice, Brandýs nad Labem-Stará Boleslav, Bruntál, Český Krumlov, "
         "Domažlice, Dvůr Králové nad Labem, Hranice, Jeseník, Kralupy nad Vltavou, Litvínov, "
         "Lysá nad Labem, Milovice, Mariánské Lázně, Neratovice, Orlová, Ostrov, Otrokovice, "
         "Prachatice, Rokycany, Rožnov pod Radhoštěm, Rumburk, Varnsdorf, Rychnov nad Kněžnou, "
         "Říčany, Slaný, Tachov, Turnov, Uherský Brod, Vrchlabí, Vysoké Mýto, Choceň",
}


def fold(value) -> str:
    text = unicodedata.normalize("NFKD", str(value or ""))
    return "".join(ch for ch in text if not unicodedata.combining(ch)).lower()


def kilometres(a, b) -> float:
    return math.hypot((a[0] - b[0]) * 111.32,
                      (a[1] - b[1]) * 111.32 * math.cos(math.radians(a[0])))


def query(layer: int, where: str, fields: str, **extra) -> list[dict]:
    features, offset = [], 0
    while True:
        answer = json.loads(download(f"{SERVICE}/{layer}/query", {
            "where": where, "outFields": fields, "outSR": 4326, "orderByFields": "kod",
            "resultOffset": offset, "f": "json", **extra}))
        if "features" not in answer:
            raise RuntimeError(answer)
        features += answer["features"]
        if not answer.get("exceededTransferLimit"):
            return features
        offset += len(answer["features"])


def ring_centre(ring) -> tuple[float, float]:
    area = lat = lon = 0.0
    for (x0, y0), (x1, y1) in zip(ring, ring[1:] + ring[:1]):
        cross = x0 * y1 - x1 * y0
        area += cross
        lon += (x0 + x1) * cross
        lat += (y0 + y1) * cross
    return (lat / 3 / area, lon / 3 / area) if area else (ring[0][1], ring[0][0])


# ------------------------------------------------------------------ sídla
def load_municipalities():
    """Všechny obce ČR s těžištěm hlavního obrysu."""
    result = {}
    for item in query(12, "1=1", "kod,nazev,okres", returnGeometry="true",
                      maxAllowableOffset=.002, geometryPrecision=4):
        rings = item.get("geometry", {}).get("rings") or []
        if rings:
            values = item["attributes"]
            result[values["kod"]] = (values["nazev"], values["okres"],
                                     ring_centre(max(rings, key=len)))
    return result


def read_tile(path: Path) -> list:
    text = path.read_text(encoding="utf-8")
    return json.loads(text[text.index('",') + 2:text.rindex(")")])


def decode(values, scale):
    points, lat, lon = [], 0, 0
    for index in range(0, len(values), 2):
        lat += values[index]
        lon += values[index + 1]
        points.append((lon / scale, lat / scale))
    return points


class Units:
    """Obce dvou okresů; Brno je rozdělené na městské části."""

    def __init__(self):
        from shapely import STRtree, make_valid
        from shapely.geometry import Polygon
        manifest = json.loads((ROOT / "building-data/manifest.json").read_text(encoding="utf-8"))
        self.ring_codes, self.names, shapes = [], {}, []
        for code, name, ring in manifest["areas"]:
            if code == BRNO:
                continue
            self.ring_codes.append(code)
            self.names[code] = name
            shapes.append(make_valid(Polygon(decode(ring, manifest["scale"]))))
        self.shapes = shapes
        self.tree = STRtree(shapes)
        self.codes = list(self.names)
        self.parts = {code for code in self.codes if self.names[code].startswith("Brno-")}
        self.scale = manifest["scale"]
        self.last = None  # naposledy hledané místo, podle něj se zapíše poloha zařízení

    def outline(self, code) -> list[list[int]]:
        """Zjednodušený obrys pro malou mapu, dvojice šířka a délka v desetitisícinách stupně."""
        rings = []
        for ring_code, shape in zip(self.ring_codes, self.shapes):
            simple = shape.simplify(.0012) if ring_code == code else None
            if simple is None:
                continue
            # Obec se dvěma částmi má po opravě tvaru víc ploch.
            for part in getattr(simple, "geoms", [simple]):
                if part.geom_type == "Polygon" and part.area > 1e-6:
                    rings.append([round(value * 1e4) for lon, lat in part.exterior.coords[:-1]
                                  for value in (lat, lon)])
        return rings

    def find(self, lat, lon):
        from shapely.geometry import Point
        self.last = (lat, lon)
        found = self.tree.query(Point(lon, lat), predicate="intersects")
        return self.ring_codes[found[0]] if len(found) else None


def load_brno_residents():
    """Adresní body obyvatel Brna z Data.Brno; stejný zdroj má i mapa."""
    points, offset = [], 0
    while True:
        answer = json.loads(download(RESIDENTS_URL, {
            "where": "1=1", "outFields": "OBJECTID,count_vek", "outSR": 4326,
            "orderByFields": "OBJECTID", "resultOffset": offset, "resultRecordCount": 1000,
            "f": "geojson"}))
        for item in answer["features"]:
            geometry = item["geometry"]
            place = geometry["coordinates"]
            place = place[0] if geometry["type"] == "MultiPoint" else place
            points.append((place[1], place[0], item["properties"]["count_vek"] or 0))
        if len(answer["features"]) < 1000:
            return points
        offset += 1000


def settle(units: Units, population, brno_residents):
    """Obyvatelé a nejhustěji obydlené místo každého sídla."""
    cells, totals = defaultdict(lambda: defaultdict(float)), defaultdict(float)

    def add(lat, lon, residents):
        code = units.find(lat, lon) if residents > 0 else None
        if code is not None:
            totals[code] += residents
            cells[code][round(lat / .002), round(lon / .003)] += residents
    for path in sorted((ROOT / "building-data").glob("houses_*.js")):
        for record in read_tile(path):
            add(record[1][0][0] / units.scale, record[1][0][1] / units.scale,
                record[8] / 10 if len(record) > 8 else 0)
    for lat, lon, residents in brno_residents:
        add(lat, lon, residents)
    places = {}
    for code in units.codes:
        grid = cells[code]
        if not grid:
            raise RuntimeError(f"{units.names[code]}: žádní obyvatelé")
        row, column = max(grid, key=lambda key: sum(
            grid.get((key[0] + y, key[1] + x), 0) for y in (-1, 0, 1) for x in (-1, 0, 1)))
        places[code] = {
            "name": units.names[code], "point": (row * .002, column * .003),
            "people": round(totals[code]) if code in units.parts else population[code][1]}
    counted = sum(places[code]["people"] for code in units.parts)
    print(f"Městské části dohromady: {counted}, Brno podle ČSÚ: {population[BRNO][1]}", flush=True)
    return places


# ------------------------------------------------------------------ dojezd
def car_minutes(sources, targets) -> dict:
    """Jízda autem bez kolony podle OSRM; klíč (odkud, kam), hodnota (minuty, km)."""
    result = {}
    source_codes, target_codes = list(sources), list(targets)
    for s in range(0, len(source_codes), 50):
        for t in range(0, len(target_codes), 50):
            rows, columns = source_codes[s:s + 50], target_codes[t:t + 50]
            points = [sources[code] for code in rows] + [targets[code] for code in columns]
            text = download(OSRM_URL + ";".join(f"{lon:.5f},{lat:.5f}" for lat, lon in points), {
                "annotations": "duration,distance",
                "sources": ";".join(map(str, range(len(rows)))),
                "destinations": ";".join(map(str, range(len(rows), len(points))))})
            answer = json.loads(text)
            for i, origin in enumerate(rows):
                for j, target in enumerate(columns):
                    duration = answer["durations"][i][j]
                    if duration is not None:
                        result[origin, target] = (round(duration / 60, 1),
                                                  round(answer["distances"][i][j] / 1000, 1))
            time.sleep(1.1)
    return result


def seconds(text: str) -> int:
    hours, minutes, rest = text.split(":")
    return int(hours) * 3600 + int(minutes) * 60 + int(rest)


class Timetable:
    """Jízdní řády jednoho všedního dne; nejkratší cesta včetně přestupů."""

    def __init__(self, data: bytes):
        archive = zipfile.ZipFile(io.BytesIO(data))

        def rows(name):
            return csv.DictReader(io.TextIOWrapper(archive.open(name), "utf-8-sig"))
        calendar = list(rows("calendar.txt"))
        changes = defaultdict(list)
        for row in rows("calendar_dates.txt"):
            changes[row["date"]].append((row["service_id"], row["exception_type"]))
        first = max(dt.date.today(), dt.datetime.strptime(
            min(row["start_date"] for row in calendar), "%Y%m%d").date())
        # První běžný školní den: úterý až čtvrtek mimo prázdniny a svátky.
        day = first
        while (day.weekday() not in (1, 2, 3) or day.month in (7, 8)
               or (day.month, day.day) >= (12, 21) or (day.month, day.day) <= (1, 5)
               or len(changes[day.strftime("%Y%m%d")]) > 50):
            day += dt.timedelta(days=1)
        stamp = day.strftime("%Y%m%d")
        name = ("monday", "tuesday", "wednesday", "thursday", "friday")[day.weekday()]
        active = {row["service_id"] for row in calendar
                  if row[name] == "1" and row["start_date"] <= stamp <= row["end_date"]}
        for service, kind in changes[stamp]:
            (active.add if kind == "1" else active.discard)(service)
        self.day = day
        self.stops = {row["stop_id"]: (float(row["stop_lat"]), float(row["stop_lon"]),
                                       row["stop_name"]) for row in rows("stops.txt")}
        trips = {row["trip_id"] for row in rows("trips.txt") if row["service_id"] in active}
        self.connections, previous = [], None
        for row in rows("stop_times.txt"):
            if row["trip_id"] not in trips:
                continue
            arrival, departure = seconds(row["arrival_time"]), seconds(row["departure_time"])
            # pickup_type 1 a drop_off_type 1 znamenají, že se tu nenastupuje / nevystupuje.
            if previous and previous[0] == row["trip_id"] \
                    and WINDOW[0] <= previous[2] <= WINDOW[1] + 5400:
                self.connections.append((previous[2], arrival, previous[1], row["stop_id"],
                                         row["trip_id"], previous[3], row["drop_off_type"] != "1"))
            previous = (row["trip_id"], row["stop_id"], departure, row["pickup_type"] != "1")
        self.connections.sort(reverse=True)
        self.walks = defaultdict(list)
        for row in rows("transfers.txt"):
            if row["transfer_type"] == "2" and not row["from_trip_id"]:
                self.walks[row["to_stop_id"]].append(
                    (row["from_stop_id"], int(row["min_transfer_time"] or 120)))

    def near(self, point, radius=.8, spare=3):
        found = sorted((kilometres(point, stop[:2]), key) for key, stop in self.stops.items())
        close = [key for distance, key in found if distance <= radius]
        return close or [key for distance, key in found[:spare] if distance <= 3]

    def shortest(self, targets) -> dict:
        """Nejkratší doba z každé zastávky do cíle, od nástupu po výstup."""
        infinity = float("inf")
        target = set(targets)
        profiles = defaultdict(list)  # zastávka: (odjezd, příjezd), odjezdy klesají
        on_trip = {}
        shortest = {}
        for departure, arrival, origin, stop, trip, boards, leaves in self.connections:
            best = on_trip.get(trip, infinity)
            if leaves:
                if stop in target:
                    best = min(best, arrival)
                else:
                    for ready, reach in reversed(profiles[stop]):
                        if ready >= arrival:
                            best = min(best, reach)
                            break
            if best == infinity:
                continue
            on_trip[trip] = best
            if not boards:
                continue
            if departure <= WINDOW[1]:
                length = best - departure
                if length < shortest.get(origin, infinity):
                    shortest[origin] = length
            for place, walk in ((origin, 60), *self.walks[origin]):
                profile = profiles[place]
                if not profile or best < profile[-1][1]:
                    profile.append((departure - walk, best))
        return shortest


def transit_minutes(timetable: Timetable, places, targets) -> dict:
    origins = {code: timetable.near(point) for code, point in places.items()}
    result = {}
    for code, point in targets.items():
        goal = timetable.near(point)
        if not goal:
            continue
        times = timetable.shortest(goal)
        for origin, stops in origins.items():
            found = [times[stop] for stop in stops if stop in times]
            if found and origin != code:
                result[origin, code] = round(min(found) / 60)
    return result


# ------------------------------------------------------------------ zařízení
SCHOOLS = {"A00": "ms", "B00": "zs", "C00": "ss", "E00": "vos", "F10": "zus", "D00": "konzervator"}
SOCIAL = {4: "pecovatelska", 9: "denni_sluzby", 10: "denni_sluzby", 11: "stacionar",
          12: "stacionar", 13: "seniori", 14: "seniori"}
FOOD = {"restaurant", "pub", "cafe", "fast_food", "bar", "biergarten", "food_court"}
BASIC_SHOPS = {"convenience", "supermarket", "general", "greengrocer", "bakery", "butcher",
               "mall", "department_store"}
EXTRA_SHOPS = {"clothes", "shoes", "electronics", "furniture", "hardware", "doityourself",
               "chemist", "sports", "books", "stationery", "toys", "houseware", "bicycle",
               "jewelry", "optician", "gift", "computer", "garden_centre", "pet", "florist"}
CRAFTS = {"hairdresser", "beauty", "tailor", "shoe_repair", "dry_cleaning", "laundry",
          "car_repair", "locksmith", "photo", "watches", "repair", "sewing"}
HIGHER_COURT = re.compile(r"krajsky soud|nejvyssi|ustavni soud|vrchni soud|magistrat|krajsky urad"
                          r"|ministerstv|verejny ochrance")


def osm_kinds(tags: dict) -> set[str]:
    """Položky katalogu, které objekt z OpenStreetMap dokládá."""
    get = tags.get
    amenity, shop, name = get("amenity"), get("shop"), fold(get("name"))
    kinds = set()
    if amenity in FOOD:
        kinds.add("stravovani")
    if amenity == "post_office":
        kinds.add("posta")
    if amenity == "library":
        kinds.add("knihovna")
        if re.search(r"moravska zemska|univerzitni|vedecka|akademie ved", name):
            kinds.add("vedecka_knihovna")
    if amenity == "fire_station" or get("emergency") == "fire_station":
        kinds.add("zbrojnice")
    if amenity == "police":
        kinds.add("policie")
    if amenity == "bank" or get("office") == "insurance":
        kinds.add("banky")
    if amenity in {"community_centre", "theatre", "arts_centre", "cinema", "events_venue",
                   "social_centre"}:
        kinds.add("kultura")
    if amenity == "theatre" or (amenity == "arts_centre" and "filharmonie" in name):
        kinds.add("divadlo")
    if amenity in {"conference_centre", "exhibition_centre"} or "kongres" in name:
        kinds.add("kongres")
    if amenity == "university":
        kinds.add("univerzita")
    if amenity == "bus_station" or get("railway") in {"station", "halt"}:
        kinds.add("terminal")
    if get("tourism") in {"museum", "gallery"} or amenity == "exhibition_centre":
        kinds.add("vystavni")
    if get("tourism") == "museum":
        kinds.add("muzeum")
    if get("leisure") in {"pitch", "sports_centre", "sports_hall", "stadium", "track"}:
        kinds.add("sportoviste")
    if survey.osm_sports_hall(tags):
        kinds.add("sportovni_hala")
    elif survey.GYM_NAME.search(name) and not shop and amenity not in FOOD:
        kinds.add("telocvicna")
    if get("leisure") == "stadium" and "athletics" in str(get("sport")):
        kinds.add("atletika")
    if get("access") not in {"private", "no"} and (
            get("leisure") == "water_park" and (get("building") or re.search(r"aquapark|lazne\b", name))
            or get("leisure") == "swimming_pool" and (get("covered") == "yes" or get("indoor") == "yes")
            or get("leisure") in {"sports_centre", "sports_hall"} and "swimming" in str(get("sport"))
            and "koupaliste" not in name) and re.search(survey.POOL_NAME.pattern + "|wellness|tesla", name):
        kinds.add("bazen")
    if survey.is_hall_with_seats(tags):
        kinds.add("hala_tribuna")
    if shop in BASIC_SHOPS:
        kinds.add("obchod")
    if shop in EXTRA_SHOPS:
        kinds.add("obchod_sirsi")
    if shop in {"mall", "department_store"}:
        kinds.add("obchodni_dum")
    if shop in CRAFTS or get("craft"):
        kinds.add("remesla")
    if get("tourism") in {"guest_house", "hostel", "apartment"}:
        kinds.add("penzion")
    if get("tourism") in {"hotel", "motel"}:
        kinds.add("hotel")
        if re.match(r"[45]", str(get("stars") or "")):
            kinds.add("hotel_vyssi")
    if amenity == "courthouse" or amenity == "townhall" or get("office") == "government":
        kinds.add("urad_vyssi" if HIGHER_COURT.search(name) else "urad")
        if amenity == "courthouse" and not HIGHER_COURT.search(name):
            kinds.add("soud")
    if get("office") == "research" or amenity == "research_institute":
        kinds.add("vyzkum")
    if get("amenity") == "marketplace":
        kinds.add("trh")
    return kinds


def address_points(codes, cache: Path) -> dict:
    """Souřadnice adresních míst RÚIAN podle kódu."""
    def load():
        result, wanted = {}, sorted(codes)
        for start in range(0, len(wanted), 80):
            part = ",".join(map(str, wanted[start:start + 80]))
            for item in query(1, f"kod IN ({part})", "kod"):
                point = item["geometry"]
                result[item["attributes"]["kod"]] = (point["y"], point["x"])
        return result
    return cached(cache / "addresses.pickle", load)


def service_capacity(service: dict) -> float:
    """Registrovaná kapacita služby: lůžka, u služeb bez lůžek klienti."""
    totals = defaultdict(int)
    for form in service.get("formy") or []:
        for row in form.get("kapacity") or []:
            totals[row["typ"]["id"].split("/")[1]] += row.get("pocet") or 0
    return totals["luzka"] or totals["klient"]


# Druhy, které v Brně a Modřicích lépe zachytí průzkum provozoven než OpenStreetMap.
SURVEYED = {"obchod", "obchod_sirsi", "stravovani", "banky", "remesla"}


def load_facilities(units: Units, cache: Path, sites: dict | None = None) -> tuple[dict, dict]:
    """Počet zařízení podle sídla a položky katalogu, až tři názvy a známá kapacita.

    Každé zařízení se přiřadí sídlu, v jehož hranici leží. Druhý výsledek vysvětluje
    odhady a u chybějících zařízení nejbližší nález. Do sites se zapíšou polohy zařízení
    pro cenovou mapu (build_cost_map_data.py): (druh, klíč) -> [místo, název, kapacita].
    """
    notes = defaultdict(dict)
    found = defaultdict(lambda: defaultdict(dict))
    capacities = defaultdict(lambda: defaultdict(float))

    def add(code, kind, key, name):
        if code is not None:
            found[code][kind].setdefault(key, name or "")
            if sites is not None and units.last:
                sites.setdefault((kind, code, key), [units.last, name or "", 0])

    today = dt.date.today().isoformat()
    addressed, areas = [], {}
    path = next((REGISTRIES / "isv").glob("mista-vyuky-*.csv"))
    rows = list(csv.DictReader(path.open(encoding="utf-8-sig"), delimiter=";"))
    buildings = Counter(row["IZO"] for row in rows)
    registered = defaultdict(float)
    for row in rows:
        registered[row["IZO"]] = max(registered[row["IZO"]], float(row["Kapacita"] or 0))
    for row in rows:
        kind = SCHOOLS.get(row["Druh/Typ"])
        if kind and row["Území"] in DISTRICTS:
            code = row["Místo - Kód RÚIAN"] or row["Škola - Kód RÚIAN"]
            if code.isdigit():
                # Rejstřík uvádí kapacitu celé školy jen u první budovy, rozdělí se rovným dílem.
                addressed.append((int(code), kind, (kind, code), row["Plný název"],
                                  registered[row["IZO"]] / buildings[row["IZO"]]))
    social = cache / "rpss.json"
    if not social.exists():
        social.write_bytes(download(SOCIAL_URL, timeout=600))
    for service in json.loads(social.read_text(encoding="utf-8-sig"))["polozky"]:
        kind = SOCIAL.get(int(service["druhSocialniSluzby"]["id"].split("/")[1]))
        if not kind or (service.get("datumPoskytovaniDo") or "9999") < today:
            continue
        active = {}
        for place in service.get("zarizeni") or []:
            address = place.get("adresa") or {}
            if (place.get("poskytujeDo") or "9999") >= today and address.get("kodAdresnihoMista"):
                active.setdefault(address["kodAdresnihoMista"], place)
        for place in active.values():
            address = place["adresa"]
            if (address.get("okres") or {}).get("id") in ("Okres/3702", "Okres/3703"):
                code = address["kodAdresnihoMista"]
                # Novou adresu RÚIAN ještě nemusí znát, registr k ní uvádí obec a městskou část.
                area = address.get("mestskyObvodMestskaCast") or address.get("obec")
                if area:
                    areas[code] = int(area["id"].split("/")[1])
                addressed.append((code, kind, (kind, code), place.get("nazev"),
                                  service_capacity(service) / len(active)))
    addressed += survey.school_programmes(cache)
    seats = survey.registered_seats(cache)
    points = address_points({row[0] for row in addressed} | {code for code, _ in seats}, cache)
    missing = 0
    for address, kind, key, name, capacity in addressed:
        if address in points:
            code = units.find(*points[address])
        else:
            missing += 1
            units.last = None
            code = areas.get(address) if areas.get(address) in units.names else None
        add(code, kind, key, name)
        if code is not None:
            capacities[code][kind] += capacity
            if sites is not None and (kind, code, key) in sites:
                sites[kind, code, key][2] += capacity
    print(f"Školy a sociální služby: {len(addressed)} záznamů, podle obce přiřazeno {missing}", flush=True)

    path = next((REGISTRIES / "nrpzs").glob("mista-*.csv"))
    for row in csv.DictReader(path.open(encoding="cp1250"), delimiter=";"):
        if row["OkresKod"] not in DISTRICTS or not row["GPS"].strip():
            continue
        lat, lon = map(float, row["GPS"].split())
        code = units.find(lat, lon)
        kind, care = row["DruhZarizeni"], fold(row["OborPece"])
        name, key = row["NazevCely"], row["ZdravotnickeZarizeniKod"]
        if "vseobecne prakticke" in care or "prakticke lekarstvi pro deti" in care:
            add(code, "lekar", key, name)
        if kind.startswith(("Samostatná ordinace lékaře spec", "Poskytovatel amb")) \
                or "gynekologa" in kind:
            add(code, "specialista", key, name)
        if "fyzioterapeut" in care or "rehabilitacni" in care:
            add(code, "rehabilitace", key, name)
        if kind in ("Nemocnice", "Fakultní nemocnice"):
            add(code, "nemocnice", (round(lat, 2), round(lon, 2)), name)
        if kind == "Fakultní nemocnice":
            add(code, "nemocnice_vyuka", (round(lat, 2), round(lon, 2)), name)
        if kind in ("Psychiatrická nemocnice", "Rehabilitační ústav", "Specializovaná nemocnice",
                    "Léčebna pro dlouhodobě nemocné (LDN)", "Nemocnice následné péče"):
            add(code, "lecebna", (round(lat, 2), round(lon, 2)), name)

    surveyed_codes = {code for code in units.codes if code in units.parts or units.names[code] == "Modřice"}
    retail = survey.retail_units(cache)
    sports = {"sportovni_hala": survey.city_halls(cache), "bazen": survey.city_pools(cache),
              "atletika": survey.city_athletics(cache)
              + [(lat, lon, "") for lat, lon, _ in survey.athletic_ovals(cache)]}
    for index, row in enumerate(retail):
        kind = survey.retail_kind(row)
        if kind in sports:
            sports[kind].append((*row["point"], row["name"]))
        elif kind:
            add(units.find(*row["point"]), kind, ("kam", index), row["name"])
    for index, (lat, lon, name) in enumerate(survey.special_libraries(cache)):
        add(units.find(lat, lon), "odborna_knihovna", index, name)
    venues = [(*row, units.find(row[0], row[1])) for row in survey.venue_capacities(cache)]
    for lat, lon, name, count, code in venues:
        if count >= survey.STADIUM_SEATS:
            add(code, "stadion_velky", name, f"{name} ({count} míst)")
    inside = [row for row in venues if row[4] in units.parts]
    if inside:
        largest = max(inside, key=lambda row: row[3])
        notes["brno"]["stadion_velky"] = (f"Největší stadion v provozu je {largest[2]} s {largest[3]} místy, "
                                          "zdroj Wikidata.")
        # Nové stavby se počítají až po otevření, do té doby jsou jen v poznámce.
        coming = [row for row in survey.future_venues(cache) if units.find(row[0], row[1]) in units.parts]
        if coming:
            notes["brno"]["stadion_velky"] += " Staví se " + ", ".join(
                f"{row[2]} s {row[3]} místy (otevření {row[4][:4]})" for row in coming) + "."
    for lat, lon, name in survey.main_branches(retail):
        add(units.find(lat, lon), "hlavni_pobocka", name, name)
    for address, name in seats:
        if address in points:
            add(units.find(*points[address]), "hlavni_pobocka", name, f"{name} (sídlo firmy)")

    places, shops, streets = defaultdict(list), list(retail), []
    for path in sorted((ROOT / "osm-data").glob("poi_*.js")):
        for record in read_tile(path):
            lat, lon, tags = record[2], record[3], record[4]
            kinds = osm_kinds(tags)
            if tags.get("addr:street"):
                streets.append(((lat, lon), tags["addr:street"]))
            unit = survey.osm_unit(tags, (lat, lon))
            if not kinds and not unit:
                continue
            code = units.find(lat, lon)
            if code in surveyed_codes:
                kinds -= SURVEYED
            elif unit:
                shops.append(unit)
            for kind in kinds:
                if kind in sports:
                    sports[kind].append((lat, lon, tags.get("name") or ""))
                    continue
                # Stejné zařízení bývá v OSM bodem i obrysem budovy.
                name = tags.get("name") or ""
                if any(kilometres((lat, lon), point) < (.12 if other == name else .02)
                       for point, other in places[code, kind] if other == name or not name):
                    continue
                places[code, kind].append(((lat, lon), name))
                add(code, kind, record[1], name)
    for kind, rows in sports.items():
        # Pojmenované záznamy mají přednost, ostatní se spojí s nejbližším.
        for lat, lon, name in survey.merge_places(
                sorted(rows, key=lambda row: not row[2]), 300 if kind == "atletika" else survey.SAME_PLACE_M):
            add(units.find(lat, lon), kind, (lat, lon), name)
    for code, kinds in found.items():
        if "telocvicna" in kinds and not kinds.get("sportovni_hala"):
            notes[code]["sportovni_hala"] = ("V sídle je sokolovna nebo orlovna s tělocvičnou. Halu na míčové "
                                             "sporty nenahrazuje, proto se nepočítá.")
    for lat, lon, name, count, code in venues:
        # Stejná hala může být v mapě i ve Wikidatech pod jiným názvem.
        if survey.HALL_SEATS <= count < survey.STADIUM_SEATS and any(
                kilometres((lat, lon), point) < .25 for point, _ in places[code, "hala_tribuna"]):
            continue
        if count >= survey.HALL_SEATS and re.search(r"hal[ay]\b|arena", fold(name)) \
                and not any(word in fold(name) for word in ("fotbal", "srbska", "hostan")):
            add(code, "hala_tribuna", ("seats", name), f"{name} ({count} míst)")

    for zone in survey.retail_zones(shops, streets):
        shares = Counter(units.find(*unit["point"]) for unit in zone["members"])
        for code, count in shares.items():
            if count >= survey.ZONE_UNITS:
                label = zone["name"] or "bez názvu"
                add(code, "zona", (zone["name"], id(zone)), f"{label} ({count} provozoven)")
    return {code: {kind: [len(items), list(dict.fromkeys(filter(None, items.values())))[:3],
                          *([round(capacities[code][kind])] if capacities[code][kind] else [])]
                   for kind, items in kinds.items()} for code, kinds in found.items()}, dict(notes)


def transit_lines(timetable: Timetable, places) -> dict:
    """Počet odjezdů mezi 6. a 9. hodinou; ukazuje uzlovou polohu."""
    departures = defaultdict(int)
    for departure, _, origin, *_ in timetable.connections:
        if departure <= WINDOW[1]:
            departures[origin] += 1
    return {code: sum(departures[stop] for stop in timetable.near(place["point"]))
            for code, place in places.items()}


def build(cache: Path) -> dict:
    cache.mkdir(parents=True, exist_ok=True)
    population = cached(cache / "population.pickle", load_population)
    municipalities = cached(cache / "municipalities.pickle", load_municipalities)
    units = Units()
    places = settle(units, population,
                    cached(cache / "brno_residents.pickle", load_brno_residents))
    print(f"Sídla: {len(places)}", flush=True)

    centers = []
    for category, names in CENTERS.items():
        for name in names.split(", "):
            found = [code for code, item in municipalities.items() if item[0] == name]
            code = max(found, key=lambda value: population[value][1])
            centers.append({"code": code, "name": name, "category": category,
                            "people": population[code][1], "point": municipalities[code][2]})
    middle = places[next(code for code in places if places[code]["name"] == "Brno-střed")]["point"]
    for center in centers:
        if center["code"] == BRNO:
            center["point"] = middle

    # Sousední obce mimo okresy patří do spádu také, jen u nich stačí těžiště.
    inside = {code: place["point"] for code, place in places.items()}
    outside = {}
    for code, (name, _, point) in municipalities.items():
        if code == BRNO or code in inside or code not in population:
            continue
        if min(kilometres(point, other) for other in inside.values()) <= NEIGHBOUR_KM:
            outside[code] = point
    print(f"Okolní obce: {len(outside)}", flush=True)

    nearby = [center for center in centers
              if min(kilometres(center["point"], point) for point in inside.values()) < 120]
    targets = {code: point for code, point in inside.items() if places[code]["people"] >= 1000}
    targets |= {code: point for code, point in outside.items() if population[code][1] >= 2000}
    targets |= {f"C{center['code']}": center["point"] for center in nearby}
    everyone = {**inside, **outside}
    car = cached(cache / "car.pickle", lambda: car_minutes(everyone, targets))
    print(f"Jízda autem: {len(car)} dvojic", flush=True)

    feed = cache / "gtfs.zip"
    if not feed.exists():
        feed.write_bytes(download(GTFS_URL, timeout=600))
    timetable = Timetable(feed.read_bytes())
    print(f"Jízdní řády {timetable.day}: {len(timetable.connections)} úseků", flush=True)
    transit = cached(cache / "transit.pickle",
                     lambda: transit_minutes(timetable, everyone, targets))
    lines = transit_lines(timetable, places)
    facilities, notes = load_facilities(units, cache)

    rows, index = [], {}
    for code in [*inside, *outside]:
        index[code] = len(rows)
        place = places.get(code)
        name = place["name"] if place else municipalities[code][0]
        people = place["people"] if place else population[code][1]
        lat, lon = everyone[code]
        rows.append({"code": code, "name": name, "people": people,
                     "point": [round(lat, 4), round(lon, 4)], **({
                         "inside": True, "departures": lines[code], "outline": units.outline(code),
                         "found": facilities.get(code, {}),
                         **({"notes": notes[code]} if code in notes else {})} if place else {})})

    def travel(origin, target):
        drive, ride = car.get((origin, target)), transit.get((origin, target))
        return [drive[0] if drive else None, drive[1] if drive else None, ride]

    # Dojezd jen do hodiny, dál spád podle metodiky nesahá.
    reach = [[index[origin], index[target], *travel(origin, target)]
             for origin in everyone for target in targets
             if origin != target and not str(target).startswith("C")
             and (car.get((origin, target)) or (999,))[0] <= 35]
    center_rows = [{**{key: center[key] for key in ("code", "name", "category", "people")},
                    "point": [round(value, 4) for value in center["point"]]}
                   for center in centers]
    center_reach = {}
    for position, center in enumerate(centers):
        for origin in inside:
            time_row = travel(origin, f"C{center['code']}")
            if time_row[0] is not None and time_row[0] <= 120:
                center_reach.setdefault(str(index[origin]), []).append([position, *time_row])
    return {
        "timestamp": dt.date.today().isoformat(), "timetable": timetable.day.isoformat(),
        "populationYear": population[BRNO][0], "brno": {"code": BRNO, "people": population[BRNO][1], "notes": notes.get("brno", {})},
        "units": rows, "reach": reach, "centers": center_rows, "centerReach": center_reach,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--cache", type=Path, required=True)
    parser.add_argument("--output", type=Path, default=OUTPUT)
    arguments = parser.parse_args()
    data = build(arguments.cache)
    arguments.output.write_text(
        "window.SETTLEMENT_DATA = " + json.dumps(data, ensure_ascii=False, separators=(",", ":"))
        + ";\n", encoding="utf-8")
    print(f"{arguments.output.name}: {arguments.output.stat().st_size // 1024} kB")


if __name__ == "__main__":
    main()
