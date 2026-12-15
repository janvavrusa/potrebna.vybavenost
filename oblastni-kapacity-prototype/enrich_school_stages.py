#!/usr/bin/env python3
"""Zjistí, které základní školy mají jen 1. nebo jen 2. stupeň.

Rejstřík škol MŠMT rozsah ročníků v otevřených datech neuvádí. JakouŠkolu.cz
ale zveřejňuje průměrnou velikost třídy zvlášť za 1. a 2. stupeň, takže stupeň
bez tříd škola nemá. Pracuje se stránkami škol ze souboru
registries/jakouskolu_jihomoravsky.csv a výsledek ukládá do
registries/school_stages.csv.
"""

from __future__ import annotations

import csv
import re
import time
import urllib.request
from pathlib import Path

REGISTRIES = Path(__file__).resolve().parent / "registries"
SCHOOLS = REGISTRIES / "jakouskolu_jihomoravsky.csv"
OUTPUT = REGISTRIES / "school_stages.csv"
DISTRICTS = {"Brno-město", "Brno-venkov", ""}
PAUSE = 0.6


def stages_from_page(page: str) -> str:
    """Vrátí „1“, „2“ nebo „12“; prázdný text, když stránka stupně neuvádí."""
    text = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", page))
    return "".join(sorted(set(re.findall(r"průměr ([12])\. stupně", text))))


def main() -> None:
    with SCHOOLS.open(encoding="utf-8-sig", newline="") as source:
        schools = [row for row in csv.DictReader(source, delimiter=";")
                   if row["type_code"] == "B00" and row["district"] in DISTRICTS]
    known = {}
    if OUTPUT.is_file():
        with OUTPUT.open(encoding="utf-8-sig", newline="") as source:
            known = {row["izo"]: row for row in csv.DictReader(source, delimiter=";")}
    for school in schools:
        if school["izo"] in known:
            continue
        request = urllib.request.Request(
            school["source_url"], headers={"User-Agent": "Mozilla/5.0 (SchoolStages/1.0)"})
        try:
            with urllib.request.urlopen(request, timeout=45) as response:
                stages = stages_from_page(response.read().decode("utf-8"))
        except OSError as error:
            print(f"{school['school_name']}: {error}")
            continue
        known[school["izo"]] = {"izo": school["izo"], "school_name": school["school_name"],
                                "stages": stages, "source_url": school["source_url"]}
        time.sleep(PAUSE)
    with OUTPUT.open("w", encoding="utf-8-sig", newline="") as target:
        writer = csv.DictWriter(target, ["izo", "school_name", "stages", "source_url"],
                                delimiter=";", lineterminator="\n")
        writer.writeheader()
        writer.writerows(sorted(known.values(), key=lambda row: row["izo"]))
    counts = {value: sum(row["stages"] == value for row in known.values())
              for value in ("12", "1", "2", "")}
    print(f"Základních škol {len(known)}: oba stupně {counts['12']}, jen první {counts['1']}, "
          f"jen druhý {counts['2']}, neuvedeno {counts['']}")


if __name__ == "__main__":
    main()
