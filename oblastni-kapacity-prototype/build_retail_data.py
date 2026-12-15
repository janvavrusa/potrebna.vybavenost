#!/usr/bin/env python3
"""Připraví komerční vybavenost Brna a Modřic ze dvou průzkumů města Brna.

1. Maloobchod a služby 2025 (Kancelář architekta města Brna, webmaps.kambrno.cz/maloobchod):
   obchody, služby, restaurace, ubytování a peněžnictví po jednotlivých provozovnách.
2. Průzkum budov 2018–2020 (data.brno.cz): doplní ubytování v budovách, kde ho
   novější průzkum provozoven nezachytil.

Výsledek brno-retail.js používá commercial-points.js; mimo tyto obce platí OpenStreetMap.

    python build_retail_data.py
"""

from __future__ import annotations

import datetime as dt
import json
import math
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT / "brno-retail.js"
SERVICES = "https://gis.brno.cz/ags1/rest/services/Hosted/"
RETAIL = SERVICES + "KAM_Maloobchod_2025/FeatureServer/1/query?"
BUILDINGS = SERVICES + "KAM_pruzkum_budov_OD_WGS_Projekt/FeatureServer/0/query?"
BOUNDARIES = "https://nominatim.openstreetmap.org/search?"
KINDS = ["food", "grocery", "shop", "services", "lodging", "finance"]
GROCERY = {"POTR - potraviny", "POTR - pečivo", "POTR - maso - uzeniny", "POTR - ovoce, zelenina",
           "POTR - cukrovinky", "POTR - cukrárna", "POTR - lahůdky", "DROG - drogerie"}
# Veřejná vybavenost a místa bez obsluhy; ty se mezi provozovny nepočítají.
IGNORED = {"bez využití", "OST - lékárna", "OSS - výdejna", "PPP - bankomat",
           "ZAB - galerie umění, muzeum"}


def request(url: str) -> dict:
    query = urllib.request.Request(url, headers={"User-Agent": "municipal-facility-planner/1.0"})
    with urllib.request.urlopen(query, timeout=90) as response:
        return json.load(response)


def rows(url: str, **parameters) -> list[dict]:
    result = []
    while True:
        answer = request(url + urllib.parse.urlencode({
            "where": "1=1", "outSR": 4326, "f": "json", "resultOffset": len(result),
            "resultRecordCount": 2000, "orderByFields": "objectid", **parameters}))
        if "error" in answer:
            raise RuntimeError(answer["error"])
        result += answer["features"]
        if not answer["features"] or not answer.get("exceededTransferLimit"):
            return result


def kind_of(attributes: dict) -> str | None:
    group = attributes["sortiment_skupina"] or ""
    if group in IGNORED or attributes["automat"] == "ano" or not group:
        return None
    prefix = group.split(" - ")[0]
    if prefix == "POH":
        return "food"
    if prefix == "UBYT":
        return "lodging"
    if group in ("PPP - banka", "PPP - pojišťovna"):
        return "finance"
    if group in GROCERY:
        return "grocery"
    return "shop" if attributes["sortiment"] == "zboží" else "services"


def metres(first, second) -> float:
    return math.hypot((first[0] - second[0]) * 111320, (first[1] - second[1]) * 72500)


def boundary(name: str) -> list:
    answer = request(BOUNDARIES + urllib.parse.urlencode({
        "city": name, "country": "Česko", "format": "json", "polygon_geojson": 1,
        "polygon_threshold": 0.0003, "limit": 1}))
    time.sleep(1.1)
    shape = answer[0]["geojson"]
    assert shape["type"] == "Polygon", shape["type"]
    return [[round(lat, 5), round(lon, 5)] for lon, lat in shape["coordinates"][0]]


def main() -> None:
    points = []
    for row in rows(RETAIL, outFields="*", returnGeometry="true"):
        attributes, geometry = row["attributes"], row.get("geometry") or {}
        kind = kind_of(attributes)
        if kind and isinstance(geometry.get("x"), (int, float)):
            points.append([round(geometry["y"], 5), round(geometry["x"], 5), KINDS.index(kind),
                           (attributes["nazev"] or "").strip(), attributes["sortiment_skupina"].split(" - ")[-1]])
    surveyed = len(points)

    lodging = [point for point in points if KINDS[point[2]] == "lodging"]
    fields = ("np1_1f", "np1_2f", "np1_3f", "np2_1f")
    for row in rows(BUILDINGS, outFields="objectid", returnGeometry="false", returnCentroid="true",
                    where=" OR ".join(f"{field}='ubytování'" for field in fields)):
        centre = row.get("centroid")
        if not centre:
            continue
        place = (centre["y"], centre["x"])
        # Jeden areál bývá víc budov a hotel z novějšího průzkumu se nesmí počítat dvakrát.
        if all(metres(place, point) > 70 for point in lodging):
            point = [round(place[0], 5), round(place[1], 5), KINDS.index("lodging"), "", "ubytování"]
            lodging.append(point)
            points.append(point)

    data = {"asOf": dt.date.today().isoformat(), "kinds": KINDS,
            "areas": [boundary(name) for name in ("Brno", "Modřice")],
            "surveyed": surveyed, "points": points}
    OUTPUT.write_text("window.BRNO_RETAIL = " + json.dumps(
        data, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")
    counts = {kind: sum(point[2] == index for point in points) for index, kind in enumerate(KINDS)}
    print(f"{OUTPUT.name}: {OUTPUT.stat().st_size // 1024} kB, {counts}, z budov {len(points) - surveyed}, "
          f"hranice {[len(area) for area in data['areas']]}")


if __name__ == "__main__":
    main()
