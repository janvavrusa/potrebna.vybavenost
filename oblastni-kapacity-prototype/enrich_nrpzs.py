#!/usr/bin/env python3
"""Enrich OSM feature reports with the official Czech NRPZS place register."""

from __future__ import annotations

import argparse
import csv
import json
import math
from pathlib import Path
from typing import Any


EARTH_RADIUS_M = 6_371_008.8
DEFAULT_REPORT = Path(__file__).resolve().parent / "export-report-live.json"
DEFAULT_NRPZS = (
    Path(__file__).resolve().parent
    / "registries"
    / "nrpzs"
    / "mista-2026-11.csv"
)


def haversine_m(a: tuple[float, float], b: tuple[float, float]) -> float:
    lat1, lon1 = map(math.radians, a)
    lat2, lon2 = map(math.radians, b)
    dlat = lat2 - lat1
    dlon = lon2 - lon1
    value = (
        math.sin(dlat / 2) ** 2
        + math.cos(lat1) * math.cos(lat2) * math.sin(dlon / 2) ** 2
    )
    return 2 * EARTH_RADIUS_M * math.asin(min(1.0, math.sqrt(value)))


def parse_gps(value: str) -> tuple[float, float] | None:
    parts = (value or "").strip().split()
    if len(parts) != 2:
        return None
    try:
        lat, lon = float(parts[0]), float(parts[1])
    except ValueError:
        return None
    if not (-90 <= lat <= 90 and -180 <= lon <= 180):
        return None
    return lat, lon


def load_nrpzs(path: Path) -> list[dict[str, Any]]:
    places: dict[str, dict[str, Any]] = {}
    with path.open("r", encoding="cp1250", newline="") as stream:
        reader = csv.DictReader(stream, delimiter=";")
        for row in reader:
            gps = parse_gps(row.get("GPS", ""))
            if gps is None:
                continue
            place_id = row.get("MistoPoskytovaniId", "").strip()
            if not place_id:
                continue
            place = places.setdefault(
                place_id,
                {
                    "place_id": place_id,
                    "provider_id": row.get("ZdravotnickeZarizeniId", "").strip(),
                    "pcz": row.get("PCZ", "").strip(),
                    "pcdp": row.get("PCDP", "").strip(),
                    "name": row.get("NazevCely", "").strip(),
                    "provider_name": row.get("PoskytovatelNazev", "").strip(),
                    "organization_type": row.get("DruhPoskytovatele", "").strip(),
                    "ico": row.get("Ico", "").strip(),
                    "facility_type": row.get("DruhZarizeni", "").strip(),
                    "facility_type_secondary": row.get("DruhZarizeniSekundarni", "").strip(),
                    "municipality": row.get("Obec", "").strip(),
                    "district": row.get("Okres", "").strip(),
                    "postal_code": row.get("Psc", "").strip(),
                    "street": row.get("Ulice", "").strip(),
                    "house_number": row.get("CisloDomovniOrientacni", "").strip(),
                    "ruian_code": row.get("RUIANKod", "").strip(),
                    "care_fields": [],
                    "care_form": row.get("FormaPece", "").strip(),
                    "care_type": row.get("DruhPece", "").strip(),
                    "gps": gps,
                    "last_modified": row.get("LastModified", "").strip(),
                    "source": "NRPZS, Mista poskytovani, 1. 11. 2026",
                    "source_url": "https://nrpzs.uzis.cz/res/file/export/export-2026-11.csv",
                },
            )
            care_field = row.get("OborPece", "").strip()
            if care_field and care_field not in place["care_fields"]:
                place["care_fields"].append(care_field)
            place["care_field"] = "; ".join(place["care_fields"])
    return list(places.values())


def enrich_report(
    report: dict[str, Any],
    places: list[dict[str, Any]],
    match_radius_m: float = 150.0,
) -> dict[str, Any]:
    for feature in report.get("features", []):
        location = feature.get("location")
        if not location:
            feature["official_registry_matches"] = []
            continue
        point = (float(location["lat"]), float(location["lon"]))
        matches = []
        for place in places:
            distance = haversine_m(point, place["gps"])
            if distance <= match_radius_m:
                match = dict(place)
                match["location"] = {
                    "lat": place["gps"][0],
                    "lon": place["gps"][1],
                }
                match["distance_to_osm_feature_m"] = round(distance, 1)
                match["capacity"] = None
                match["capacity_status"] = "existence_and_profile_confirmed; capacity_not_in_register"
                match.pop("gps")
                matches.append(match)
        matches.sort(key=lambda match: match["distance_to_osm_feature_m"])
        feature["official_registry_matches"] = matches[:10]

    matched_features = sum(
        bool(feature.get("official_registry_matches"))
        for feature in report.get("features", [])
    )
    matched_places = {
        match["place_id"]
        for feature in report.get("features", [])
        for match in feature.get("official_registry_matches", [])
    }
    report.setdefault("registry_enrichment", {})
    report["registry_enrichment"] = {
        "status": "completed",
        "source": "NRPZS - data ke dni 1. 11. 2026",
        "source_url": "https://nrpzs.uzis.cz/index.php?pg=home--download",
        "match_radius_m": match_radius_m,
        "features_with_registry_match": matched_features,
        "unique_places_matched": len(matched_places),
        "capacity_claim": "none",
        "reason": "NRPZS confirms provider/place/profile data, not current free capacity.",
    }
    return report


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Propoji live OSM report s oficiálním exportem NRPZS."
    )
    parser.add_argument("--report", type=Path, default=DEFAULT_REPORT)
    parser.add_argument("--nrpzs", type=Path, default=DEFAULT_NRPZS)
    parser.add_argument("--out", type=Path)
    parser.add_argument("--radius-m", type=float, default=150.0)
    args = parser.parse_args()

    report = json.loads(args.report.read_text(encoding="utf-8"))
    places = load_nrpzs(args.nrpzs)
    enriched = enrich_report(report, places, args.radius_m)
    output = args.out or args.report
    output.write_text(
        json.dumps(enriched, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(
        json.dumps(
            enriched["registry_enrichment"],
            ensure_ascii=False,
            indent=2,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
