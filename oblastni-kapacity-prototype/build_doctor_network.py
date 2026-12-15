#!/usr/bin/env python3
"""Připraví průměrný počet lékařů na obyvatele podle Zprávy o síti VZP ČR.

Pro každou odbornost uloží počet smluvních pracovišť a úvazků za celou republiku,
Jihomoravský kraj a jeho obvody. VZP vede skupinu 1 po správních obvodech obcí
s rozšířenou působností, skupiny 2 a 3 po okresech, skupiny 4 a 5 jen po krajích.
Počty obyvatel stejných celků jsou z ČSÚ, příslušnost obcí z registru RÚIAN.

    python -m pip install pdfplumber
    python build_doctor_network.py --cache <složka pro stažená data>
"""

from __future__ import annotations

import argparse
import html
import json
import re
import time
from collections import defaultdict
from pathlib import Path

from build_building_database import cached, download, load_population

ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT / "doctor-network.js"
PAGE_URL = "https://www.vzp.cz/poskytovatele/smluvni-vztahy/zprava-o-siti"
SERVICE = "https://ags.cuzk.gov.cz/arcgis/rest/services/RUIAN/MapServer"
REGION = "Jihomoravský kraj"
REGION_CODE = 116
DISTRICTS = {3702: "Brno-město", 3703: "Brno-venkov"}
LINK = re.compile(r'href="(https://[^"]*zprava_o_siti_(\d{4})_(\d\d)_(\d\d)_a_(\d)_(\d\d)\.pdf)"[^>]*>([^<]+)<')


def fetch(path: Path, url: str) -> Path:
    if not path.exists():
        path.write_bytes(download(url))
        time.sleep(.5)
    return path


def number(words) -> float:
    return float("".join(words).replace("\xa0", "").replace(",", ".") or 0)


def read_report(path: Path) -> dict:
    """Řádky tabulky podle celku; sloupce se poznají podle polohy na stránce."""
    import pdfplumber
    rows, totals, staff, region = {}, {}, "lékařů", ""
    with pdfplumber.open(path) as document:
        for page_index, page in enumerate(document.pages):
            lines = defaultdict(list)
            for word in page.extract_words():
                lines[round(word["top"])].append((word["x0"], word["text"]))
            for top in sorted(lines):
                words = sorted(lines[top])
                text = " ".join(value for _, value in words)
                if page_index == 0 and text.startswith("² Počet úvazků"):
                    staff = text.removeprefix("² Počet úvazků ").rstrip(".")
                for key, label in (("places", "Počet pracovišť"), ("fte", "Počet úvazků²")):
                    if page_index == 0 and text.startswith(label) and key not in totals:
                        totals[key] = number(v for x, v in words if 270 <= x < 360 and v[0].isdigit())
                name = " ".join(value for x, value in words if x < 200)
                places = [v for x, v in words if 235 <= x < 268]
                fte = [v for x, v in words if 341 <= x < 378]
                heading = re.fullmatch(r"(?:.+ kraj|Kraj Vysočina)", text)
                if heading:
                    region = text
                elif name and words[0][0] > 96 and places and fte and any(x > 480 for x, _ in words):
                    if all(re.fullmatch(r"[\d\xa0,]+", v) for v in places + fte):
                        rows[name] = (region, number(places), number(fte))
    return {"rows": rows, "totals": totals, "staff": staff}


def query(layer: int, fields: str, where: str = "1=1") -> list[dict]:
    items, offset = [], 0
    while True:
        answer = json.loads(download(f"{SERVICE}/{layer}/query", {
            "where": where, "outFields": fields, "returnGeometry": "false",
            "orderByFields": "kod", "resultOffset": offset, "f": "json"}))
        items += [feature["attributes"] for feature in answer["features"]]
        if not answer.get("exceededTransferLimit"):
            return items
        offset += len(answer["features"])


def load_units():
    districts = {item["kod"]: (item["nazev"], item["vusc"]) for item in query(15, "kod,nazev,vusc")}
    orp_names = {item["kod"]: item["nazev"] for item in query(14, "kod,nazev")}
    orp_of_pou = {item["kod"]: item["orp"] for item in query(13, "kod,orp")}
    return [(item["kod"], item["nazev"], *districts.get(item["okres"], ("Praha", 0)),
             orp_names[orp_of_pou[item["pou"]]]) for item in query(12, "kod,nazev,okres,pou")]


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--cache", type=Path, required=True)
    cache = parser.parse_args().cache
    cache.mkdir(parents=True, exist_ok=True)
    page = fetch(cache / "index.html", PAGE_URL).read_text(encoding="utf-8")
    links = {(group, order): (url, "-".join(date), html.unescape(name).strip())
             for url, *date, group, order, name in LINK.findall(page)}
    if not links:
        raise RuntimeError("Na stránce VZP nejsou odkazy na zprávu o síti.")

    population = cached(cache / "population.pickle", load_population)
    units = cached(cache / "units.pickle", load_units)
    people = {"cz": 0, "region": 0, "district": defaultdict(int), "orp": defaultdict(int)}
    orp_of = {}
    for code, _, district, region_code, orp in units:
        count = population.get(code, ("", 0))[1]
        people["cz"] += count
        if region_code == REGION_CODE:
            people["region"] += count
            people["district"][district] += count
            people["orp"][orp] += count
            if district in DISTRICTS.values():
                orp_of[code] = [district, orp]

    professions = {}
    for (group, order), (url, _, name) in sorted(links.items()):
        report = read_report(fetch(cache / url.rsplit("/", 1)[1], url))
        rows, totals = report["rows"], report["totals"]
        summed = sum(row[2] for row in rows.values())
        if abs(summed - totals["fte"]) > max(1, totals["fte"] * .004):
            raise RuntimeError(f"{name}: součet řádků {summed:.1f} nesouhlasí s celkem {totals['fte']}")
        local = {key: [int(places), fte] for key, (region, places, fte) in rows.items()
                 if region == REGION and key != REGION}
        if group in "45":
            region_total = [int(rows[REGION][1]), rows[REGION][2]] if REGION in rows else [0, 0]
            local = {}
        else:
            region_total = [sum(row[0] for row in local.values()),
                            round(sum(row[1] for row in local.values()), 1)]
        professions[f"{group}_{order}"] = {
            "name": name, "group": int(group), "staff": report["staff"], "url": url,
            "unit": {"1": "orp", "2": "district", "3": "district"}.get(group, "region"),
            "cz": [int(totals["places"]), totals["fte"]], "region": region_total, "local": local}
        print(f"{group}_{order} {name}: {len(rows)} řádků, ČR {totals['fte']}, kraj {region_total}, "
              + ", ".join(f"{key} {value}" for key, value in local.items() if key.startswith("Brno")))

    output = {"asOf": next(iter(links.values()))[1], "source": PAGE_URL, "regionName": REGION,
              "people": people, "unitsOf": orp_of, "professions": professions}
    OUTPUT.write_text("window.DOCTOR_NETWORK = "
                      + json.dumps(output, ensure_ascii=False, separators=(",", ":")) + ";\n",
                      encoding="utf-8")
    print(OUTPUT, OUTPUT.stat().st_size, {key: value for key, value in people.items()})
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
