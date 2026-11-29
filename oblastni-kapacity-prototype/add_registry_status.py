#!/usr/bin/env python3
"""Add explicit source and capacity status to every catalog item in a report."""

from __future__ import annotations

import json
from pathlib import Path


ROOT = Path(__file__).resolve()
CATALOG = ROOT.parent / "equipment_catalog.json"
REPORT = ROOT.parent / "export-report-final.json"


def status_for(item: dict) -> dict:
    method = item.get("capacity_method") or ""
    ref = item.get("ref") or ""
    name = item.get("name") or ""

    if "school_register" in method:
        return {
            "status": "registry_available",
            "source": "Rejstrik skol a skolskych zarizeni",
            "capacity": "export_contains_capacity_field",
            "free_capacity": "unknown_until_occupancy",
        }
    if "healthcare_register" in method:
        return {
            "status": "registry_available",
            "source": "NRPZS",
            "capacity": "profile_and_place_available_not_free_capacity",
            "free_capacity": "unknown",
        }
    if "parking_geometry" in method:
        return {
            "status": "osm_partially_available",
            "source": "OpenStreetMap",
            "capacity": "direct_capacity_tags_or_geometry_scenario",
            "free_capacity": "unknown",
        }
    if "official_dataset_required" in item.get("osm_status", "") or "official_dataset_required" in method:
        return {
            "status": "official_dataset_required",
            "source": "official_register_required",
            "capacity": "unknown",
            "free_capacity": "unknown",
        }
    if "scenario_variant" in method:
        return {
            "status": "scenario_only",
            "source": "derived_from_base_item",
            "capacity": "not_additional_physical_facility",
            "free_capacity": "not_applicable",
        }
    if "technical_network" in method or "hydraulic" in method or "water_utility" in method or "sewer" in method or "grid_operator" in method:
        return {
            "status": "official_network_data_required",
            "source": "operator_or_design_data_required",
            "capacity": "unknown",
            "free_capacity": "unknown",
        }
    return {
        "status": "source_not_calibrated",
        "source": "OSM_candidate_or_operator_statistics_required",
        "capacity": "unknown",
        "free_capacity": "unknown",
    }


def main() -> int:
    catalog = json.loads(CATALOG.read_text(encoding="utf-8"))
    report = json.loads(REPORT.read_text(encoding="utf-8"))
    statuses = {item["ref"]: status_for(item) for item in catalog["items"]}
    report["catalog_registry_status"] = {
        item["ref"]: statuses[item["ref"]]
        for item in catalog["items"]
    }
    REPORT.write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(json.dumps({
        "items": len(statuses),
        "registry_available": sum(s["status"] == "registry_available" for s in statuses.values()),
        "osm_partially_available": sum(s["status"] == "osm_partially_available" for s in statuses.values()),
        "official_dataset_required": sum(s["status"] == "official_dataset_required" for s in statuses.values()),
    }, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
