#!/usr/bin/env python3
"""Conservative OSM classification for social-service candidates."""

import argparse
import json
from pathlib import Path


ROOT = Path(__file__).resolve().parent
DEFAULT_REPORT = ROOT / "export-report-live.json"
DEFAULT_CATALOG = ROOT / "equipment_catalog.json"


def _fold(value) -> str:
    import unicodedata
    normalized = unicodedata.normalize("NFKD", str(value or ""))
    return "".join(ch for ch in normalized if not unicodedata.combining(ch)).lower()


def classify_social(tags: dict) -> set[str]:
    text = _fold(" ".join([
        str(tags.get("name") or ""),
        str(tags.get("official_name") or ""),
        str(tags.get("social_facility") or ""),
        str(tags.get("description") or ""),
    ]))
    social_type = _fold(tags.get("social_facility"))
    if "crisis" in text or "kriz" in text or "azyl" in text:
        return {"SOCIAL_CRISIS_SERVICES"}
    if "nursing_home" in social_type or "domov pro seniory" in text or "pecovatelskou" in text:
        return {"VYB_06B"}
    if "nizkoprah" in text or "low_threshold" in social_type:
        return {"SOCIAL_LOW_THRESHOLD_DAY_CENTER"}
    if "ambulant" in text or "ambulatory" in social_type or "outreach" in social_type:
        return {"SOCIAL_AMBULATORY_SOCIAL_CARE"}
    if "noclehar" in text or ("shelter" in social_type and "azyl" not in text):
        return {"SOCIAL_NIGHT_SHELTER"}
    if "pul cesty" in text or "halfway" in text:
        return {"SOCIAL_HALFWAY_HOUSE"}
    if "zdravotnim postizen" in text or "chranen" in text or "disability" in text or "group_home" in social_type:
        return {"SOCIAL_DISABILITY_SERVICES"}
    if "denni stacion" in text or "centrum dennich sluzeb" in text or "day_care" in social_type:
        return {"VYB_06A"}
    return set()


def enrich_report(report: dict, catalog: dict) -> dict:
    items = catalog.get("items") or []
    social_refs = {
        item["ref"]
        for item in items
        if item.get("capacity_method") == "social_service_register"
    }
    feature_count = 0
    for feature in report.get("features", []):
        tags = feature.get("tags") or {}
        refs = set(feature.get("matched_catalog_refs") or [])
        refs.difference_update(social_refs)
        classified = classify_social(tags)
        if classified:
            refs.update(classified)
            feature["matched_catalog_refs"] = sorted(refs)
            feature_count += 1
        else:
            feature["matched_catalog_refs"] = sorted(refs)

    counts = {
        ref: sum(
            ref in (feature.get("matched_catalog_refs") or [])
            for feature in report.get("features", [])
        )
        for ref in social_refs
    }
    for summary in report.get("equipment_summary", []):
        if summary.get("ref") in social_refs:
            summary["osm_candidate_count"] = counts[summary["ref"]]
            summary["capacity_status"] = "not_calibrated"

    report["social_service_enrichment"] = {
        "status": "completed",
        "source": "OSM amenity/social_facility classification",
        "feature_count": feature_count,
        "capacity_claim": "existence_candidates_only",
        "reason": "OSM confirms possible social facilities; registered capacity and occupancy remain unknown.",
    }
    return report


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("report", nargs="?", type=Path, default=DEFAULT_REPORT)
    parser.add_argument("--catalog", type=Path, default=DEFAULT_CATALOG)
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()

    report = json.loads(args.report.read_text(encoding="utf-8"))
    catalog = json.loads(args.catalog.read_text(encoding="utf-8"))
    report = enrich_report(report, catalog)
    output = args.out or args.report
    output.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report["social_service_enrichment"], ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
