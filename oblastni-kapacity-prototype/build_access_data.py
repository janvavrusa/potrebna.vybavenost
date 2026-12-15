#!/usr/bin/env python3
"""Změří z každého sídla dojezd k nejbližšímu zařízení, které pravidla vyžadují v dosahu.

Pro každou obec okresů Brno-město a Brno-venkov a každou městskou část Brna najde
nejbližší ordinaci každé odbornosti, lékárnu, záchranku, hasiče, policii, školy
a další zařízení. Uloží dobu a délku jízdy autem (OSRM nad OpenStreetMap) a dobu
jízdy hromadnou dopravou z jízdních řádů IDS JMK ve všední den ráno.
Výchozím bodem je nejhustěji obydlené místo sídla, stejné jako v settlement-data.js.

    python build_access_data.py --cache <stejná složka jako build_settlement_data.py>

Vstupy: ÚZIS NRPZS, MŠMT, MPSV, OpenStreetMap (ODbL), OSRM, KORDIS JMK.
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import json
import re
import time
from collections import defaultdict
from pathlib import Path

from build_building_database import cached, download
from build_settlement_data import (
    BRNO, DISTRICTS, OSRM_URL, REGISTRIES, ROOT, SCHOOLS, SOCIAL, Timetable, address_points, fold,
    kilometres, load_population, read_tile)

OUTPUT = ROOT / "access-data.js"
CANDIDATES = 4
# Obory podle nařízení vlády č. 307/2012 Sb.; vzory jsou stejné jako v mapě.
PROFESSIONS = {
    "Praktický lékař pro dospělé": r"vseobecne prakticke",
    "Praktický lékař pro děti a dorost": r"prakticke lekarstvi pro deti",
    "Gynekologie a porodnictví": r"^gynekologie a porodnictvi",
    "Zubní lékař": r"^zubni lekarstvi|stomatolog",
    "Diabetologie": r"diabetolog",
    "Chirurgie": r"^(?!.*(detsk|kardio|neuro|cevni|plastick|hrudni|maxilofacial|hlavy a krku)).*chirurg",
    "Neurologie": r"^neurologie",
    "Urologie": r"^urolog",
    "Oftalmologie": r"oftalmolog|^ocni",
    "Otorinolaryngologie": r"otorinolaryngolog|^orl",
    "Ortopedie": r"ortoped",
    "Radiologie a zobrazovací metody (ULZ a RTG)": r"radiologie",
    "Rehabilitační a fyzikální medicína": r"rehabilitac",
    "Fyzioterapie": r"fyzioterap",
    "Vnitřní lékařství": r"vnitrni lekarstvi",
    "Gastroenterologie": r"gastroenterolog",
    "Kardiologie": r"^(?!.*detsk).*kardiolog",
    "Pneumologie a ftizeologie": r"pneumolog",
    "Hematologie a transfuzní lékařství": r"hematolog|transfuz",
    "Revmatologie": r"^revmatolog",
    "Hemodialýza": r"hemodial",
    "Psychiatrie": r"^psychiatr|gerontopsychiatr",
    "Psychologie": r"psycholog",
    "Logopedie": r"logoped",
    "Dermatovenerologie": r"dermatovenerolog",
    "Alergologie a klinická imunologie": r"alergolog|imunolog",
    "Angiologie": r"angiolog",
    "Endokrinologie": r"endokrinolog",
    "Nefrologie": r"nefrolog",
    "Klinická onkologie": r"klinicka onkolog",
    "Dětská chirurgie": r"detska chirurg",
    "Dětská a dorostová psychiatrie": r"detska.*psychiatr",
    "Dětská neurologie": r"detska neurolog",
    "Ortodoncie": r"ortodonc",
    "Počítačová tomografie": r"pocitacov.*tomograf",
    "Dětská gynekologie": r"detska gynekolog|gynekologie deti",
    "Foniatrie a audiologie": r"foniatr|audiolog",
    "Radiační onkologie": r"radiacni onkolog",
    "Magnetická rezonance": r"magneticka rezon",
    "Nukleární medicína": r"nuklearni medic",
    "Kardiochirurgie": r"kardiochirurg",
    "Neurochirurgie": r"neurochirurg",
    "Cévní chirurgie": r"cevni chirurg",
    "Infekční lékařství": r"infekcni lekar",
    "Lékařská genetika": r"lekarska genet",
    "Plastická chirurgie": r"plasticka chirurg",
    "Geriatrie": r"^geriatr",
    "Sexuologie": r"sexuolog",
}
# Číslo jednotky požární ochrany: stanice HZS kraje mají na čtvrtém místě 0.
PROFESSIONAL_FIRE = re.compile(r"62\d0[01]\d")
# Minuty od vyhlášení poplachu do výjezdu: stanice HZS kraje, ostatní jednotky.
FIRE_DEPARTURE = {True: 2, False: 10}
FIRE_SPEED = 50  # km/h, průměrná rychlost hasičského vozidla, stejná jako ve výpočtu aplikace


def collect(cache: Path, inside, towns: dict[str, int]) -> tuple[dict[str, list], dict]:
    """Místa podle druhu: (lat, lon, název); druhá hodnota jsou počty ordinací v obcích."""
    places, present = defaultdict(dict), defaultdict(set)

    def add(kind, lat, lon, name):
        if min(abs(lat - point[0]) + abs(lon - point[1]) for point in inside) < 2.2:
            places[kind].setdefault((round(lat, 4), round(lon, 4)), str(name or "").strip())

    path = next((REGISTRIES / "nrpzs").glob("mista-*.csv"))
    rules = {name: re.compile(pattern) for name, pattern in PROFESSIONS.items()}
    for row in csv.DictReader(path.open(encoding="cp1250"), delimiter=";"):
        if not row["GPS"].strip() or row["KrajKod"] not in {"CZ064", "CZ063", "CZ071", "CZ072",
                                                           "CZ053", "CZ010"}:
            continue
        lat, lon = map(float, row["GPS"].split())
        name, kind = row["NazevCely"], row["DruhZarizeni"]
        if kind == "Lékárna":
            add("pharmacy", lat, lon, name)
        elif kind in ("Zdravotnická zachranná služba", "Výjezdová skupina záchranné služby"):
            add("ambulance", lat, lon, name)
        elif kind == "Hemodialyzační středisko" or "hemodial" in fold(name):
            add("Hemodialýza", lat, lon, name)
        elif "laborat" in fold(kind) or kind in ("Odběrová místnost", "Oční optika"):
            continue
        fields = [fold(field).strip() for field in re.split(r"[,;]", row["OborPece"])]
        for profession, rule in rules.items():
            if any(rule.search(field) for field in fields):
                add(profession, lat, lon, name)
                if row["OkresKod"] == "CZ0643" and row["Obec"] in towns:
                    present[towns[row["Obec"]], profession].add((row["GPS"], name))

    today, addressed = dt.date.today().isoformat(), []
    path = next((REGISTRIES / "isv").glob("mista-vyuky-*.csv"))
    for row in csv.DictReader(path.open(encoding="utf-8-sig"), delimiter=";"):
        kind = SCHOOLS.get(row["Druh/Typ"])
        code = row["Místo - Kód RÚIAN"] or row["Škola - Kód RÚIAN"]
        if kind in ("ms", "zs", "ss", "zus") and row["Území"] in DISTRICTS and code.isdigit():
            addressed.append((int(code), kind, row["Plný název"]))
    for service in json.loads((cache / "rpss.json").read_text(encoding="utf-8-sig"))["polozky"]:
        kind = SOCIAL.get(int(service["druhSocialniSluzby"]["id"].split("/")[1]))
        if not kind or (service.get("datumPoskytovaniDo") or "9999") < today:
            continue
        for place in service.get("zarizeni") or []:
            address = place.get("adresa") or {}
            if (place.get("poskytujeDo") or "9999") >= today and address.get("kodAdresnihoMista") \
                    and (address.get("okres") or {}).get("id") in ("Okres/3702", "Okres/3703"):
                addressed.append((address["kodAdresnihoMista"], kind, place.get("nazev")))
    points = address_points({row[0] for row in addressed}, cache)
    for address, kind, name in addressed:
        if address in points:
            add(kind, *points[address], name)

    for path in sorted((ROOT / "osm-data").glob("poi_*.js")):
        for record in read_tile(path):
            lat, lon, tags = record[2], record[3], record[4]
            name = tags.get("name") or ""
            label = fold(" ".join([name, tags.get("operator") or ""]))
            if tags.get("emergency") == "ambulance_station":
                add("ambulance", lat, lon, name)
            if tags.get("amenity") == "fire_station" and "hzsp" not in label:
                add("fire", lat, lon, name or "Hasičská stanice")
                if PROFESSIONAL_FIRE.fullmatch(tags.get("ref:CZ:jpo") or ""):
                    add("fireHzs", lat, lon, name or "Stanice HZS Jihomoravského kraje")
            if tags.get("amenity") == "police" and "mestska" not in label and "obecni" not in label:
                add("police", lat, lon, name or "Policie ČR")
            if tags.get("recycling_type") == "centre" or tags.get("amenity") == "waste_transfer_station":
                add("wasteYard", lat, lon, name or "Sběrný dvůr")
    counts = defaultdict(dict)
    for (code, profession), items in present.items():
        counts[code][profession] = len(items)
    return {kind: [(*point, name) for point, name in items.items()]
            for kind, items in places.items()}, counts


def drive(origins, targets) -> dict:
    """Jízda autem ze sídla do vybraných míst; nejvýš 90 cílů v jednom dotazu."""
    result = {}
    for number, (code, origin) in enumerate(origins.items()):
        wanted = targets[code]
        for start in range(0, len(wanted), 90):
            part = wanted[start:start + 90]
            points = ";".join(f"{lon:.5f},{lat:.5f}" for lat, lon in [origin, *part])
            answer = json.loads(download(OSRM_URL + points, {
                "annotations": "duration,distance", "sources": "0",
                "destinations": ";".join(map(str, range(1, len(part) + 1)))}))
            for point, seconds, metres in zip(part, answer["durations"][0], answer["distances"][0]):
                if seconds is not None:
                    result[code, point] = (round(seconds / 60, 1), round(metres / 1000, 1))
            time.sleep(1.05)
        if number % 25 == 0:
            print(f"Jízda autem: {number} z {len(origins)} sídel", flush=True)
    return result


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--cache", type=Path, required=True)
    cache = parser.parse_args().cache
    text = (ROOT / "settlement-data.js").read_text(encoding="utf-8")
    units = json.loads(text[text.index("{"):text.rindex(";")])["units"]
    origins = {unit["code"]: tuple(unit["point"]) for unit in units if unit.get("inside")}
    cached(cache / "population.pickle", load_population)
    names = [unit["name"] for unit in units if unit.get("inside")]
    places, present = collect(cache, list(origins.values()), {
        unit["name"]: unit["code"] for unit in units
        if unit.get("inside") and names.count(unit["name"]) == 1})
    for kind, items in places.items():
        print(f"{kind}: {len(items)}", flush=True)
    missing = [name for name in PROFESSIONS if name not in places]
    if missing:
        print("Bez poskytovatele v okolí:", ", ".join(missing))

    nearest = {code: {kind: sorted(items, key=lambda item: kilometres(origin, item[:2]))[:CANDIDATES]
                      for kind, items in places.items()} for code, origin in origins.items()}
    # Zbrojnice dobrovolných hasičů se vybírá z už změřených nejbližších stanic.
    professional = {item[:2] for item in places["fireHzs"]}
    for kinds in nearest.values():
        kinds["fireJsdh"] = [item for item in kinds["fire"] if item[:2] not in professional]
    targets = {code: sorted({item[:2] for items in kinds.values() for item in items})
               for code, kinds in nearest.items()}
    car = cached(cache / "access_car.pickle", lambda: drive(origins, targets))
    timetable = Timetable((cache / "gtfs.zip").read_bytes())

    def ride_all():
        starts = {code: timetable.near(origin) for code, origin in origins.items()}
        result = {}
        for kind, items in places.items():
            goals = {stop for item in items for stop in timetable.near(item[:2])}
            times = timetable.shortest(goals)
            for code, stops in starts.items():
                # Zastávka u domu je zároveň u cíle: dojde se pěšky.
                found = [0 if stop in goals else times[stop] for stop in stops
                         if stop in goals or stop in times]
                if found:
                    result[code, kind] = round(min(found) / 60)
        return result
    ride = cached(cache / "access_ride.pickle", ride_all)

    kinds, names, rows, fire = [*places, "fireJsdh"], [], {}, {}
    index = {}
    for code in origins:
        row = []
        for kind in kinds:
            options = [(*car[code, item[:2]], item[2]) for item in nearest[code][kind]
                       if (code, item[:2]) in car]
            if not options:
                row.append(0)
                continue
            minutes, distance, name = min(options)
            position = index.setdefault(name, len(names))
            if position == len(names):
                names.append(name)
            row.append([position, minutes, distance, ride.get((code, kind))])
        rows[code] = row
        stations = {item[:2] for kind in ("fire", "fireHzs") for item in nearest[code][kind]}
        fire[code] = sorted(round(car[code, point][1] / FIRE_SPEED * 60 + FIRE_DEPARTURE[point in professional], 1)
                            for point in stations if (code, point) in car)
    data = {"asOf": dt.date.today().isoformat(), "timetable": timetable.day.isoformat(),
            "brno": BRNO, "kinds": kinds, "names": names, "units": rows,
            "fire": fire, "present": present}
    OUTPUT.write_text("window.ACCESS_DATA = "
                      + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n",
                      encoding="utf-8")
    print(f"{OUTPUT.name}: {OUTPUT.stat().st_size // 1024} kB")


if __name__ == "__main__":
    main()
