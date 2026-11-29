#!/usr/bin/env python3
"""Match OSM school candidates to the official Czech school register."""

from __future__ import annotations

import argparse
import csv
import io
import json
import re
import unicodedata
from pathlib import Path
from typing import Any


ROOT = Path(__file__).resolve().parent
DEFAULT_REPORT = ROOT / "export-report-final.json"
DEFAULT_ISV = ROOT / "registries" / "isv" / "mista-vyuky-2026-11.csv"


def ascii_fold(value: Any) -> str:
    text = "" if value is None else str(value)
    normalized = unicodedata.normalize("NFKD", text)
    text = "".join(ch for ch in normalized if not unicodedata.combining(ch))
    text = text.lower().replace("st.", "sv.")
    text = re.sub(r"[^a-z0-9]+", " ", text)
    return " ".join(text.split())


def parse_capacity(value: Any) -> int | None:
    if value is None:
        return None
    match = re.search(r"\d+", str(value).replace(" ", ""))
    if not match:
        return None
    return int(match.group())


def load_places(path: Path) -> list[dict[str, Any]]:
    text = path.read_text(encoding="utf-8-sig", errors="replace")
    reader = csv.DictReader(io.StringIO(text), delimiter=";")
    places: dict[str, dict[str, Any]] = {}
    for row in reader:
        place_id = (row.get("ID místa (p_izo)") or "").strip()
        if not place_id:
            continue
        capacity = parse_capacity(row.get("Kapacita"))
        place = places.setdefault(
            place_id,
            {
                "place_id": place_id,
                "school_name": (row.get("Plný název") or "").strip(),
                "facility_name": (row.get("Název") or "").strip(),
                "type_code": (row.get("Druh/Typ") or "").strip(),
                "capacity": capacity,
                "municipality": (row.get("Místo - Obec") or row.get("Místo") or "").strip(),
                "street": (row.get("Místo - Ulice") or "").strip(),
                "house_number": (row.get("Místo - Č. p.") or "").strip(),
                "orientation_number": (row.get("Místo - Č. or.") or "").strip(),
                "ruian_code": (row.get("Místo - Kód RÚIAN") or "").strip(),
                "school_ruian_code": (row.get("Škola - Kód RÚIAN") or "").strip(),
                "source": "Rejstrik skol a skolskych zarizeni, stav 28. 11. 2026",
                "source_url": "https://isv.gov.cz/rssz/api/v1/sub/export/MISTA_VYUKY/CSV",
            },
        )
        if capacity is not None:
            place["capacity"] = max(place["capacity"] or 0, capacity)
    return list(places.values())


def feature_addresses(feature: dict[str, Any]) -> set[str]:
    tags = feature.get("tags") or {}
    city = ascii_fold(tags.get("addr:city") or tags.get("addr:place"))
    street = ascii_fold(tags.get("addr:street"))
    house = ascii_fold(tags.get("addr:housenumber"))
    address = " ".join(value for value in (city, street, house) if value)
    addresses = {address} if address else set()
    if tags.get("addr:postcode") and address:
        addresses.add(address + " " + ascii_fold(tags["addr:postcode"]))
    return addresses


def feature_ruian_codes(feature: dict[str, Any]) -> set[str]:
    tags = feature.get("tags") or {}
    codes = set()
    for key, value in tags.items():
        if "ruian" in key.lower() and isinstance(value, str):
            for code in re.findall(r"\d+", value):
                codes.add(code)
    return codes


def is_education_place(place: dict[str, Any]) -> bool:
    type_code = str(place.get("type_code") or "")
    return bool(type_code) and not type_code.startswith("L")


def enrich_report(report: dict[str, Any], places: list[dict[str, Any]]) -> dict[str, Any]:
    registered_capacity = 0
    matches = 0
    matched_place_ids: set[str] = set()

    for feature in report.get("features", []):
        tags = feature.get("tags") or {}
        if tags.get("amenity") not in {"kindergarten", "school"}:
            continue
        addresses = feature_addresses(feature)
        ruian_codes = feature_ruian_codes(feature)
        feature_matches = []
        for place in places:
            if not is_education_place(place):
                continue
            place_house = ascii_fold(place["house_number"])
            if place["orientation_number"]:
                place_house = " ".join(filter(None, (place_house, ascii_fold(place["orientation_number"]))))
            place_address = " ".join(
                value
                for value in (
                    ascii_fold(place["municipality"]),
                    ascii_fold(place["street"]),
                    ascii_fold(place_house),
                )
                if value
            )
            exact_ruian = bool(
                ruian_codes
                and (
                    place["ruian_code"] in ruian_codes
                    or place["school_ruian_code"] in ruian_codes
                )
            )
            exact_address = bool(addresses and place_address and place_address in addresses)
            if not exact_ruian and not exact_address:
                continue
            match = dict(place)
            match["match_method"] = "exact_ruian" if exact_ruian else "exact_address"
            match["capacity_status"] = "registered_capacity; occupancy_unknown"
            match["free_capacity"] = None
            feature_matches.append(match)
            matched_place_ids.add(place["place_id"])
            registered_capacity += place["capacity"] or 0
        if feature_matches:
            matches += 1
            feature["school_registry_matches"] = feature_matches

    report["school_registry_summary"] = {
        "status": "completed",
        "source": "Rejstrik skol a skolskych zarizeni",
        "source_url": "https://isv.gov.cz/rssz/prehled",
        "export_url": "https://isv.gov.cz/rssz/api/v1/sub/export/MISTA_VYUKY/CSV",
        "date": "2026-11-28",
        "matched_features": matches,
        "unique_places": len(matched_place_ids),
        "registered_capacity_sum": registered_capacity,
        "free_capacity": None,
        "reason": "Registered capacity is available, but occupancy and free capacity are not in this register.",
    }
    return report


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("report", nargs="?", type=Path, default=DEFAULT_REPORT)
    parser.add_argument("--isv", type=Path, default=DEFAULT_ISV)
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()

    report = json.loads(args.report.read_text(encoding="utf-8"))
    places = load_places(args.isv)
    enriched = enrich_report(report, places)
    output = args.out or args.report
    output.write_text(json.dumps(enriched, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(enriched["school_registry_summary"], ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
