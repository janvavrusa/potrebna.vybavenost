#!/usr/bin/env python3
"""Conservative parking capacity enrichment for OSM-based reports."""

from __future__ import annotations

import argparse
import json
import re
from pathlib import Path
from typing import Any


ROOT = Path(__file__).resolve().parent
DEFAULT_REPORT = ROOT / "export-report-enriched.json"
SURFACE_M2_PER_CAR_SPACE = 25.0
MULTI_STOREY_M2_PER_CAR_SPACE = 35.0


def parse_capacity(value: Any) -> int | None:
    if not isinstance(value, str):
        return None
    match = re.fullmatch(r"\s*(\d+)\s*", value)
    if not match:
        return None
    capacity = int(match.group(1))
    return capacity if capacity >= 0 else None


def parking_record(feature: dict[str, Any]) -> dict[str, Any] | None:
    tags = feature.get("tags") or {}
    amenity = tags.get("amenity")
    if amenity not in {"parking", "bicycle_parking"}:
        return None

    capacity = parse_capacity(tags.get("capacity"))
    area = feature.get("geometry_area_m2")
    is_bicycle = amenity == "bicycle_parking"
    parking_type = (
        "bicycle"
        if is_bicycle
        else "park_and_ride"
        if tags.get("park_ride") == "yes"
        else "multi_storey"
        if tags.get("parking") in {"multi-storey", "underground"}
        else "street_side"
        if tags.get("parking") == "street_side"
        else "surface"
    )

    if is_bicycle:
        return {
            "parking_type": parking_type,
            "car_spaces": None,
            "bicycle_spaces": capacity,
            "method": (
                "osm_capacity_tag"
                if capacity is not None
                else "not_available"
            ),
            "confidence": "tagged" if capacity is not None else "unknown",
            "source": "OpenStreetMap capacity tag" if capacity is not None else "OpenStreetMap geometry/tag",
        }

    if capacity is not None:
        return {
            "parking_type": parking_type,
            "car_spaces": capacity,
            "bicycle_spaces": None,
            "method": "osm_capacity_tag",
            "confidence": "tagged",
            "source": "OpenStreetMap capacity tag",
        }

    if parking_type == "street_side":
        return {
            "parking_type": parking_type,
            "car_spaces": None,
            "bicycle_spaces": None,
            "method": "not_available",
            "confidence": "unknown",
            "source": "Street-side parking needs lane length or stall enumeration",
        }

    if isinstance(area, (int, float)) and area > 0:
        density = (
            MULTI_STOREY_M2_PER_CAR_SPACE
            if parking_type in {"multi_storey", "street_side"}
            else SURFACE_M2_PER_CAR_SPACE
        )
        estimated = max(1, round(area / density))
        return {
            "parking_type": parking_type,
            "car_spaces": estimated,
            "bicycle_spaces": None,
            "method": "geometry_scenario",
            "confidence": "scenario",
            "assumption_m2_per_space": density,
            "source": "OSM closed polygon geometry; not an official stall register",
        }

    return {
        "parking_type": parking_type,
        "car_spaces": None,
        "bicycle_spaces": None,
        "method": "not_available",
        "confidence": "unknown",
        "source": "OpenStreetMap feature without capacity or usable polygon",
    }


def enrich_report(report: dict[str, Any]) -> dict[str, Any]:
    records = []
    direct_car = 0
    scenario_car = 0
    direct_bicycle = 0
    unknown_features = 0
    park_and_ride_car = 0
    surface_car = 0
    street_side_car = 0
    covered_car = 0

    for feature in report.get("features", []):
        record = parking_record(feature)
        if record is None:
            continue
        feature["parking_enrichment"] = record
        records.append(record)
        if record["method"] == "osm_capacity_tag" and record["car_spaces"] is not None:
            direct_car += record["car_spaces"]
        if record["method"] == "geometry_scenario":
            scenario_car += record["car_spaces"] or 0
        if record["method"] == "osm_capacity_tag" and record["bicycle_spaces"] is not None:
            direct_bicycle += record["bicycle_spaces"]
        if record["method"] == "not_available":
            unknown_features += 1
        car_spaces = record["car_spaces"] or 0
        if record["parking_type"] == "park_and_ride":
            park_and_ride_car += car_spaces
        elif record["parking_type"] == "surface":
            surface_car += car_spaces
        elif record["parking_type"] == "street_side":
            street_side_car += car_spaces
        elif record["parking_type"] in {"multi_storey", "underground"}:
            covered_car += car_spaces

    report["parking_summary"] = {
        "status": "completed",
        "osm_feature_count": len(records),
        "direct_osm_car_spaces": direct_car,
        "geometry_scenario_car_spaces": scenario_car,
        "scenario_total_car_spaces": direct_car + scenario_car,
        "direct_osm_bicycle_spaces": direct_bicycle,
        "park_and_ride_car_spaces": park_and_ride_car,
        "surface_car_spaces": surface_car,
        "street_side_car_spaces": street_side_car,
        "covered_or_underground_car_spaces": covered_car,
        "unknown_features": unknown_features,
        "capacity_claim": "direct_tag_or_geometry_scenario_only",
        "reason": (
            "OSM capacity tags are not an official registry. Polygon estimates use "
            "25 m2 per surface stall and 35 m2 per covered/multi-storey stall "
            "and must not be treated as verified stall inventory."
        ),
    }
    return report


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("report", nargs="?", type=Path, default=DEFAULT_REPORT)
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()

    report = json.loads(args.report.read_text(encoding="utf-8"))
    enriched = enrich_report(report)
    output = args.out or args.report
    output.write_text(
        json.dumps(enriched, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(json.dumps(enriched["parking_summary"], ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
