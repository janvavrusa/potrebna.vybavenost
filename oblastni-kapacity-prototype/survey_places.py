#!/usr/bin/env python3
"""Dohledá zařízení, která mapa ani registry škol a zdravotnictví samy neodlišují.

Pro celé území sídel z build_settlement_data.py doplní:

* nástavbové, maturitní a odborné obory z rejstříku škol (MŠMT, RSSZ),
* knihovny se specializovaným fondem z evidence knihoven (MK ČR),
* kapacitu stadionů a hal (Wikidata),
* sportovní haly a kryté bazény z brněnského seznamu sportovišť a délku atletických oválů z mapy,
* sídla bank a pojišťoven (ARES) a odhad hlavní pobočky každé větší značky,
* obchody a služby z průzkumu Kanceláře architekta města Brna,
* zóny obchodu a služeb odhadnuté z hustoty provozoven v parteru a nákupních centrech.

Nic nespouští samo, volá ho build_settlement_data.py.
"""

from __future__ import annotations

import datetime as dt
import io
import json
import math
import re
import time
import unicodedata
import urllib.parse
import urllib.request
from collections import Counter, defaultdict
from pathlib import Path

SCHOOL_REGISTER = ("https://lkod-ftp.msmt.gov.cz/00022985/4a8c7e25-aeb0-45e2-9ac0-b17b7b304259/"
                   "RSSZ-Jihomoravsky-kraj.jsonld")
LIBRARY_PAGE = "https://www.mkcr.cz/evidence-knihoven-341.html"
ARES = "https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/ekonomicke-subjekty/vyhledat"
WIKIDATA = "https://www.wikidata.org/w/api.php?"
GEOCODER = "https://nominatim.openstreetmap.org/search?"
RETAIL = ("https://gis.brno.cz/ags1/rest/services/Hosted/KAM_Maloobchod_2025/"
          "FeatureServer/1/query?")
BRNO = 582786
BRNO_CENTRE = (49.19497, 16.60836)  # náměstí Svobody
# Zóna: provozovny nejvýš 50 m od sebe, aspoň 10 provozoven a z toho 4 obchody.
ZONE_STEP_M = 50
ZONE_UNITS = 10
ZONE_SHOPS = 4
MAIN_BRANCH_MINIMUM = 3  # značka s tolika pobočkami má ve městě i hlavní pobočku
CITY_SPORTS = ("https://services6.arcgis.com/fUWVlHWZNxUvTUh8/arcgis/rest/services/sportoviste/"
               "FeatureServer/0/query?")
OVERPASS = ("https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter")
SAME_PLACE_M = 150
SAME_NAME_M = 600  # jedna hala bývá v různých zdrojích pod různými názvy
OVAL_AREA_M2 = 7500  # ovál 330 m ohraničuje zhruba 7 800 m², školní ovály jsou menší
STADIUM_SEATS = 15000
HALL_SEATS = 300
VACANT = {"bez využití", "OSS - výdejna", "PPP - bankomat"}
GROCERY = {"POTR - potraviny", "POTR - pečivo", "POTR - maso - uzeniny", "POTR - ovoce - zelenina",
           "POTR - lahůdky"}
FOOD = {"restaurant", "pub", "cafe", "fast_food", "bar", "biergarten", "food_court", "ice_cream"}
SERVICE_SHOPS = {"hairdresser", "beauty", "tailor", "dry_cleaning", "laundry", "car_repair",
                 "massage", "tattoo", "travel_agency", "copyshop", "shoe_repair", "optician"}
# Slovo hala nebo aréna mají v názvu i podniky bez hrací plochy pro míčové sporty.
HALL_NAME = re.compile(r"\bhal[ay]\b|\barena\b|sportovni centrum s halou")
NOT_A_HALL = re.compile(r"hokej|krasobrus|krasohal|kluzist|zimni|led|tenis|stolni|sportpoint|badminton|xarena|squash|boulder|lezec"
                        r"|kynolog|jezdeck|laser|bike|kart|curling|veterin|restaur|obcerstv|vstupen|baseball"
                        r"|fotbal|shipex|srbsk|fitness|gym\b|bowling|troopers|bazen|aquapark|beach|sport bar"
                        r"|arena brno|slatina arena|jump|trznic|prodej|vystav")
# Obecná slova v názvu, podle kterých se dvě místa spojit nedají.
COMMON_WORDS = {"sport", "halov", "mests", "plave", "stadi", "bazen", "kryty", "kryta", "atlet", "arena", "areal",
                "skola", "lazne", "rekre", "sokol", "orlov"}
GYM_NAME = re.compile(r"sokolovn|orlovn")
POOL_NAME = re.compile(r"bazen|aquapark|lazne|plaveck|sportareal druzstevni|kravi hora")
NOT_A_POOL = re.compile(r"koupaliste|riviera|technika|brnenske bazen|bazeny v brne|fitness|sauna|beach|kociank")
BALL_SPORTS = {"basketball", "volleyball", "handball", "floorball", "futsal", "multi"}
HALL_SPORTS = ("ice_hockey", "basketball", "volleyball", "handball", "floorball", "futsal")


def fold(value) -> str:
    text = unicodedata.normalize("NFKD", str(value or ""))
    return "".join(ch for ch in text if not unicodedata.combining(ch)).lower()


def metres(a, b) -> float:
    return math.hypot((a[0] - b[0]) * 111320, (a[1] - b[1]) * 111320 * math.cos(math.radians(a[0])))


def request(url: str, body: dict | None = None, timeout: int = 180) -> bytes:
    headers = {"User-Agent": "municipal-facility-planner/1.0", "Accept": "*/*"}
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        headers["Content-Type"] = "application/json"
    for attempt in range(4):
        try:
            query = urllib.request.Request(url, data=data, headers=headers)
            with urllib.request.urlopen(query, timeout=timeout) as response:
                return response.read()
        except urllib.error.HTTPError as error:
            if error.code != 429 or attempt == 3:
                raise
            time.sleep(15 * (attempt + 1))
    raise RuntimeError(url)


def saved(path: Path, load) -> object:
    """Stažená data se drží jako JSON, aby šla zkontrolovat očima."""
    if not path.exists():
        path.write_text(json.dumps(load(), ensure_ascii=False), encoding="utf-8")
    return json.loads(path.read_text(encoding="utf-8"))


# ------------------------------------------------------------------ školy podle oborů
def school_programmes(cache: Path) -> list[tuple]:
    """(kód adresy, druh, klíč, název, kapacita oborů) pro školy dvou okresů."""
    register = saved(cache / "rssz.json", lambda: json.loads(request(SCHOOL_REGISTER, timeout=400)))
    result = []
    for subject in register["list"]:
        for school in subject["skolyAZarizeni"]:
            programmes = [row for row in school.get("obory") or [] if not row["dobihajiciObor"]]
            places = [place["adresa"] for place in school.get("mistaVyuky") or []
                      if place["adresa"].get("okres") in ("Brno-město", "Brno-venkov")]
            if not programmes or not places:
                continue
            limit = max((row["nejvyssiPovolenyPocet"] or 0 for row in school["kapacity"]), default=0)
            kinds = {
                "maturita": [row for row in programmes if re.search(r"-[KML]/", row["kod"])],
                "nastavba": [row for row in programmes if re.search(r"-L/5", row["kod"])],
                "akademie": [row for row in programmes if row["kod"] == "63-41-M/02"],
            }
            if school["druh"] in ("C00", "E00") and "akademi" in fold(subject["uplnyNazev"]):
                kinds["akademie"] = kinds["akademie"] or programmes
            for kind, rows in kinds.items():
                capacity = sum(row.get("kapacita") or 0 for row in rows)
                for address in places if rows else []:
                    code = address["kodRUIAN"]
                    if code:
                        result.append((int(code), kind, (kind, int(code)), subject["uplnyNazev"],
                                       min(capacity, limit or capacity) / len(places)))
    return result


# ------------------------------------------------------------------ knihovny
def special_libraries(cache: Path) -> list[tuple]:
    def load():
        import openpyxl
        page = request(LIBRARY_PAGE).decode("utf-8", "replace")
        links = re.findall(r'href="([^"]+evidence-knihoven-(\d{2})(\d{2})(\d{4})-\d+\.xlsx)"', page)
        link = max(links, key=lambda row: (row[3], row[2], row[1]))[0]
        book = openpyxl.load_workbook(io.BytesIO(request("https://www.mkcr.cz" + link)), read_only=True)
        rows = []
        for row in list(book.worksheets[0].iter_rows(values_only=True, max_col=37))[1:]:
            if row[18] in ("Brno-město", "Brno-venkov") and row[31] == "A" \
                    and "specializovan" in fold(row[13]):
                found = []
                for question in (f"{row[15]}, {row[17]}", f"{row[11]}, {row[17]}"):
                    found = json.loads(request(GEOCODER + urllib.parse.urlencode({
                        "q": question, "format": "json", "limit": 1, "countrycodes": "cz"})))
                    time.sleep(1.1)
                    if found:
                        break
                if found:
                    rows.append([float(found[0]["lat"]), float(found[0]["lon"]), row[11]])
        return rows
    return [tuple(row) for row in saved(cache / "libraries.json", load)]


# ------------------------------------------------------------------ stadiony a haly
def venue_capacities(cache: Path) -> list[tuple]:
    """(lat, lon, název, míst) sportovišť, která jsou v provozu."""
    def load():
        ids = []
        while True:
            answer = json.loads(request(WIKIDATA + urllib.parse.urlencode({
                "action": "query", "list": "search", "srlimit": 500, "sroffset": len(ids), "format": "json",
                "srsearch": "haswbstatement:P17=Q213 haswbstatement:P1083 haswbstatement:P625"})))
            ids += [row["title"] for row in answer["query"]["search"]]
            time.sleep(2)
            if "continue" not in answer:
                break
        rows = []
        for start in range(0, len(ids), 50):
            answer = json.loads(request(WIKIDATA + urllib.parse.urlencode({
                "action": "wbgetentities", "ids": "|".join(ids[start:start + 50]),
                "props": "claims|labels", "languages": "cs|en", "format": "json"})))
            time.sleep(2)
            for entity in answer["entities"].values():
                claims = {key: [row["mainsnak"]["datavalue"]["value"] for row in value
                                if "datavalue" in row["mainsnak"]]
                          for key, value in entity["claims"].items()}
                point = claims["P625"][0]
                labels = entity["labels"]
                rows.append({"point": [point["latitude"], point["longitude"]],
                             "name": (labels.get("cs") or labels.get("en") or {}).get("value", ""),
                             "seats": max(int(float(value["amount"])) for value in claims["P1083"]),
                             "kinds": [value["id"] for value in claims.get("P31", []) + claims.get("P641", [])],
                             "closed": bool(claims.get("P3999") or claims.get("P576")),
                             "opened": next((value["time"][1:11] for value in claims.get("P1619", [])), "")})
        return rows
    sport = {"Q1076486", "Q483110", "Q641226", "Q1154710", "Q1763828", "Q3498109", "Q41466", "Q2736"}
    today = dt.date.today().isoformat()
    return [(*row["point"], row["name"], row["seats"]) for row in saved(cache / "venues.json", load)
            if sport & set(row["kinds"]) and not row["closed"] and row["opened"] <= today]


def future_venues(cache: Path) -> list[tuple]:
    """(lat, lon, název, míst, otevření) stadionů a hal, které se teprve staví."""
    today = dt.date.today().isoformat()
    return [(*row["point"], row["name"], row["seats"], row["opened"])
            for row in json.loads((cache / "venues.json").read_text(encoding="utf-8"))
            if row["opened"] > today and not row["closed"]]


def is_sports_hall(name: str) -> bool:
    plain = fold(name)
    return bool(HALL_NAME.search(plain)) and not NOT_A_HALL.search(plain)


def osm_sports_hall(tags: dict) -> bool:
    """Krytá hala pro míčové sporty; sokolovny, fitness a haly na jeden jiný sport sem nepatří."""
    name, sports = fold(tags.get("name")), set(re.split(r"\s*;\s*", tags.get("sport") or ""))
    if NOT_A_HALL.search(name) or GYM_NAME.search(name) or tags.get("amenity") or tags.get("shop"):
        return False
    other = sports - {""} and not sports & BALL_SPORTS
    if other:
        return False
    building = tags.get("building")
    # Budova sports_hall u školy je tělocvična, halu prozradí název nebo samostatné sportoviště.
    return is_sports_hall(name) and bool(building or tags.get("leisure")) \
        or tags.get("leisure") == "sports_hall" and bool(building or sports & BALL_SPORTS) \
        or tags.get("leisure") == "sports_centre" and bool(building) \
        and bool(sports & {"handball", "floorball", "futsal"})


def city_sports(cache: Path) -> list[dict]:
    """Seznam sportovišť a klubů Data.Brno; stejné místo se v něm opakuje."""
    def load():
        answer = json.loads(request(CITY_SPORTS + urllib.parse.urlencode({
            "where": "1=1", "outFields": "typ_sportoviste_nazev,nazev,adresa,popis", "outSR": 4326,
            "resultRecordCount": 2000, "f": "json"})))
        return [{"point": [row["geometry"]["y"], row["geometry"]["x"]],
                 "type": row["attributes"]["typ_sportoviste_nazev"] or "",
                 **{key: (row["attributes"][name] or "").strip()
                    for key, name in (("name", "nazev"), ("address", "adresa"), ("text", "popis"))}}
                for row in answer["features"] if row.get("geometry")]
    return saved(cache / "city_sports.json", load)


def merge_places(rows: list[tuple], distance: float = SAME_PLACE_M) -> list[tuple]:
    """Záznamy stejného místa spojí v jeden; jméno se bere z prvního, které ho uvádí."""
    def words(name):
        return {word[:5] for word in re.findall(r"[a-z]{5,}", fold(name))} - COMMON_WORDS
    merged = []
    for lat, lon, name in rows:
        near = [(metres((lat, lon), row[:2]), row) for row in merged]
        same = next((row for gap, row in near if gap < distance
                     or gap < SAME_NAME_M and words(name) & words(row[2])), None)
        if same:
            same[2] = same[2] or name
        else:
            merged.append([lat, lon, name])
    return [tuple(row) for row in merged]


def city_halls(cache: Path) -> list[tuple]:
    return [(*row["point"], row["name"]) for row in city_sports(cache)
            if row["address"] and is_sports_hall(row["name"])]


def city_pools(cache: Path) -> list[tuple]:
    return [(*row["point"], row["name"]) for row in city_sports(cache)
            if row["type"] == "Koupaliště, bazén" and row["address"]
            and POOL_NAME.search(fold(row["name"])) and not NOT_A_POOL.search(fold(row["name"]))]


def city_athletics(cache: Path) -> list[tuple]:
    return [(*row["point"], row["name"]) for row in city_sports(cache) if row["address"]
            and re.search(r"atletick\w* stadion|stadion ac |stadion vut", fold(row["name"]))]


def convex_area(points: list[tuple]) -> float:
    """Plocha v m² ohraničená dráhou; rovinka na sprint vyjde skoro nulová."""
    lat0 = points[0][0]
    flat = sorted({((lon - points[0][1]) * 111320 * math.cos(math.radians(lat0)), (lat - lat0) * 111320)
                   for lat, lon in points})

    def half(sequence):
        chain = []
        for x, y in sequence:
            while len(chain) > 1 and (chain[-1][0] - chain[-2][0]) * (y - chain[-2][1]) \
                    <= (chain[-1][1] - chain[-2][1]) * (x - chain[-2][0]):
                chain.pop()
            chain.append((x, y))
        return chain[:-1]
    hull = half(flat) + half(flat[::-1])
    return abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(hull, hull[1:] + hull[:1]))) / 2


def athletic_ovals(cache: Path, box=(48.85, 15.95, 49.55, 17.1)) -> list[tuple]:
    """(lat, lon, plocha) atletických drah, které ohraničují ovál aspoň 330 m."""
    def load():
        area = ",".join(map(str, box))
        text = (f'[out:json][timeout:120];(way["leisure"="track"]({area});'
                f'relation["leisure"="track"]({area}););out geom;')
        for attempt in range(8):
            try:
                url = OVERPASS[attempt % len(OVERPASS)] + "?" + urllib.parse.urlencode({"data": text})
                elements = json.loads(request(url))["elements"]
                break
            except (OSError, ValueError):
                time.sleep(10)
        else:
            raise RuntimeError("Overpass neodpovídá")
        rows = []
        for item in elements:
            lines = [item] if item["type"] == "way" else item["members"]
            points = [[point["lat"], point["lon"]] for line in lines for point in line.get("geometry") or []]
            if points:
                rows.append({"tags": item["tags"], "points": points})
        return rows
    result = []
    for row in saved(cache / "tracks.json", load):
        sport = row["tags"].get("sport") or ""
        if sport and not re.search(r"athletics|running|multi", sport):
            continue
        size = convex_area(row["points"]) if len(row["points"]) > 2 else 0
        middle = [sum(values) / len(values) for values in zip(*row["points"])]
        if OVAL_AREA_M2 <= size <= 25000 and not any(metres(middle, other[:2]) < SAME_PLACE_M for other in result):
            result.append((*middle, size))
    return result


# ------------------------------------------------------------------ obchody, banky, zóny
def retail_units(cache: Path) -> list[dict]:
    """Všechny provozovny Brna a Modřic z průzkumu KAM 2025."""
    def load():
        result = []
        while True:
            answer = json.loads(request(RETAIL + urllib.parse.urlencode({
                "where": "1=1", "outSR": 4326, "f": "json", "resultOffset": len(result),
                "outFields": "nazev,sortiment_skupina,sortiment,objekt,lokace,automat",
                "resultRecordCount": 2000, "orderByFields": "objectid"})))
            result += answer["features"]
            if not answer["features"] or not answer.get("exceededTransferLimit"):
                return result
    rows = []
    for feature in saved(cache / "retail.json", load):
        values = feature["attributes"]
        group = values["sortiment_skupina"] or ""
        if group in VACANT or not group or values["automat"] == "ano" or not feature.get("geometry"):
            continue
        place = feature["geometry"]
        rows.append({"point": (place["y"], place["x"]), "name": (values["nazev"] or "").strip(),
                     "group": group, "goods": values["sortiment"] == "zboží",
                     "building": values["objekt"], "site": (values["lokace"] or "").strip()})
    return rows


def retail_kind(row: dict) -> str | None:
    group, prefix = row["group"], row["group"].split(" - ")[0]
    if prefix == "POH":
        return "stravovani"
    if group in GROCERY:
        return "obchod"
    if group in ("PPP - banka", "PPP - pojišťovna"):
        return "banky"
    if prefix in ("KS", "SRV") and group != "SRV - automyčka":
        return "remesla"
    if group == "ZAB - galerie umění, muzeum":
        return "vystavni"
    if group == "SC - sportovní hala":
        # Skupina obsahuje i bazény, fitness a laserové arény, halu prozradí až název.
        return "sportovni_hala" if is_sports_hall(row["name"]) else None
    if prefix in ("POTR", "OST") and group in ("POTR - tabák, trafika", "OST - lékárna", "OST - zastavárna"):
        return None
    return "obchod_sirsi" if row["goods"] else None


BRANDS = (("cpp", "Česká podnikatelská pojišťovna"), ("ceska podnikatelska", "Česká podnikatelská pojišťovna"),
          ("creditas", "Banka Creditas"), ("vseobecna zdravotni", "VZP"), ("vzp", "VZP"),
          ("ministerstva vnitra", "ZP ministerstva vnitra"), ("zp mv", "ZP ministerstva vnitra"))
NOT_A_BANK = re.compile(r"mincovn|posta|euronet|e-on|monet$|poradens|kancelar")


def brand(name: str) -> str:
    plain = fold(name)
    return next((label for part, label in BRANDS if part in plain), name)


def main_branches(rows: list[dict]) -> list[tuple]:
    """Značka s několika pobočkami má hlavní pobočku; bere se ta nejblíž centru města."""
    branches = defaultdict(list)
    for row in rows:
        if row["group"] in ("PPP - banka", "PPP - pojišťovna") and row["name"] \
                and not NOT_A_BANK.search(fold(row["name"])):
            branches[brand(row["name"])].append(row["point"])
    return [(*min(points, key=lambda point: metres(point, BRNO_CENTRE)), name)
            for name, points in sorted(branches.items(), key=lambda item: -len(item[1]))
            if len(points) >= MAIN_BRANCH_MINIMUM]


def registered_seats(cache: Path) -> list[tuple]:
    """Banky a pojišťovny, které mají v Brně přímo sídlo: (kód adresy, název)."""
    def load():
        result = []
        for codes in (["6419", "64190"], ["6511", "6512", "65110", "65120"]):
            answer = json.loads(request(ARES, {"start": 0, "pocet": 200, "czNace": codes,
                                               "sidlo": {"kodObce": BRNO}}))
            result += answer["ekonomickeSubjekty"]
        return result
    return [(row["sidlo"]["kodAdresnihoMista"], row["obchodniJmeno"])
            for row in saved(cache / "ares.json", load)
            if re.search(r"bank|pojistovn|zalozna", fold(row["obchodniJmeno"]))
            and "likvidac" not in fold(row["obchodniJmeno"]) and row["sidlo"].get("kodAdresnihoMista")]


def retail_zones(units: list[dict], streets: list[tuple]) -> list[dict]:
    """Shluky provozoven. unit = {point, goods, site}; streets = (bod, ulice) pro pojmenování."""
    grid = defaultdict(list)
    step = ZONE_STEP_M / 111320
    cell = lambda point: (int(point[0] / step), int(point[1] / step / 1.53))
    for index, unit in enumerate(units):
        grid[cell(unit["point"])].append(index)
    by_site = defaultdict(list)
    for index, unit in enumerate(units):
        if unit.get("site"):
            by_site[unit["site"]].append(index)
    seen, zones = set(), []
    for start in range(len(units)):
        if start in seen:
            continue
        seen.add(start)
        group = [start]
        for index in group:
            row, column = cell(units[index]["point"])
            near = [other for y in (-1, 0, 1) for x in (-1, 0, 1) for other in grid[row + y, column + x]
                    if metres(units[index]["point"], units[other]["point"]) <= ZONE_STEP_M]
            for other in [*near, *by_site[units[index].get("site") or ""]]:
                if other not in seen:
                    seen.add(other)
                    group.append(other)
        members = [units[index] for index in group]
        if len(members) >= ZONE_UNITS and sum(unit["goods"] for unit in members) >= ZONE_SHOPS:
            zones.append({"members": members, "name": zone_name(members, streets)})
    return sorted(zones, key=lambda zone: -len(zone["members"]))


def zone_name(members: list[dict], streets: list[tuple]) -> str:
    sites = Counter(unit["site"] for unit in members if unit.get("site"))
    if sites and sites.most_common(1)[0][1] * 2 >= len(members):
        return sites.most_common(1)[0][0]
    nearby = Counter()
    for unit in members:
        close = [(metres(unit["point"], point), street) for point, street in streets
                 if abs(point[0] - unit["point"][0]) < .0008 and abs(point[1] - unit["point"][1]) < .0012]
        if close:
            nearby[min(close)[1]] += 1
    return nearby.most_common(1)[0][0] if nearby else ""


def osm_unit(tags: dict, point: tuple) -> dict | None:
    """Provozovna z OpenStreetMap pro obce, kam průzkum KAM nesahá."""
    shop = tags.get("shop")
    if shop in ("vacant", "no") or tags.get("disused") == "yes":
        return None
    if shop or tags.get("amenity") in FOOD | {"bank", "pharmacy"} or tags.get("craft"):
        return {"point": point, "goods": bool(shop) and shop not in SERVICE_SHOPS, "site": ""}
    return None


def is_hall_with_seats(tags: dict) -> bool:
    """Krytá hala nebo zimní stadion s hledištěm podle značek v mapě."""
    name = fold(tags.get("name"))
    if not tags.get("building"):
        return False
    if re.search(r"zimni stadion|hokejova hala", name):
        return True
    return tags.get("leisure") == "stadium" and any(sport in (tags.get("sport") or "") for sport in HALL_SPORTS)
