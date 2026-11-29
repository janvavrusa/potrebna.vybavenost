#!/usr/bin/env python3
"""Export the 64-item inventory with capacity and reserve status."""

from __future__ import annotations

import csv
import json
from pathlib import Path

from capacity_policy import reserve_conversion


ROOT = Path(__file__).resolve().parent
CATALOG = ROOT / "equipment_catalog.json"
REPORT = ROOT / "export-report-final.json"
OUTPUT = ROOT / "inventory-estimates.csv"


def main() -> int:
    catalog = json.loads(CATALOG.read_text(encoding="utf-8"))
    report = json.loads(REPORT.read_text(encoding="utf-8"))
    live_by_ref = {
        item["ref"]: item
        for item in report.get("equipment_summary", [])
    }
    features = report.get("features", [])

    with OUTPUT.open("w", encoding="utf-8-sig", newline="") as stream:
        writer = csv.writer(stream)
        writer.writerow([
            "ref",
            "category",
            "name",
            "osm_candidate_count",
            "estimated_capacity",
            "capacity_method",
            "free_reserve",
            "reserve_method",
            "source_status",
        ])
        for item in catalog["items"]:
            live = live_by_ref.get(item["ref"])
            candidates = live.get("osm_candidate_count") if live else None

            capacity = None
            method = "unknown"
            if item["category"] == "PARKOVÁNÍ":
                if item["ref"] == "VYB_15A_1":
                    capacity = (report.get("parking_summary") or {}).get(
                        "scenario_total_car_spaces"
                    )
                    method = "OSM parking capacity tag or 25 m2 polygon scenario"
            elif item["ref"] == "VYB_01":
                capacities = [
                    int(feature["tags"]["capacity"])
                    for feature in features
                    if (feature.get("tags") or {}).get("amenity") == "kindergarten"
                    and str((feature.get("tags") or {}).get("capacity", "")).isdigit()
                ]
                if capacities:
                    capacity = sum(capacities)
                    method = "sum of OSM capacity tags"
            else:
                direct = [
                    int(next(
                        str((feature.get("tags") or {}).get(key))
                        for key in ("capacity", "seats", "beds", "places", "rooms")
                        if str((feature.get("tags") or {}).get(key, "")).isdigit()
                    ))
                    for feature in features
                    if item["ref"] in (feature.get("matched_catalog_refs") or [])
                    and any(
                        str((feature.get("tags") or {}).get(key, "")).isdigit()
                        for key in ("capacity", "seats", "beds", "places", "rooms")
                    )
                ]
                if direct:
                    capacity = sum(direct)
                    method = "sum of exact OSM capacity tags"

            reserve_rate, reserve_method = reserve_conversion(item)
            if item["category"] == "PARKOVÁNÍ":
                reserve = (
                    round(capacity * 0.15)
                    if item["ref"] == "VYB_15A_1" and capacity
                    else None
                )
            else:
                reserve = (
                    candidates * reserve_rate
                    if candidates is not None and reserve_rate is not None
                    else None
                )

            source_status = (
                (report.get("catalog_registry_status") or {}).get(item["ref"], {}).get("status")
                or "source_not_calibrated"
            )
            writer.writerow([
                item["ref"],
                item["category"],
                item["name"],
                candidates if candidates is not None else "",
                capacity if capacity is not None else "",
                method,
                reserve if reserve is not None else "",
                reserve_method,
                source_status,
            ])
    print("Exported", len(catalog["items"]), "inventory rows to", OUTPUT.name)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
