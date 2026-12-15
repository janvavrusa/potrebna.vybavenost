import csv
import json
from pathlib import Path


ROOT = Path(__file__).resolve().parent
catalog = json.loads((ROOT / "equipment_catalog.json").read_text(encoding="utf-8"))
output = ROOT / "equipment_catalog.csv"

with output.open("w", encoding="utf-8-sig", newline="") as stream:
    writer = csv.DictWriter(
        stream,
        fieldnames=[
            "ref",
            "app_id",
            "category",
            "name",
            "osm_status",
            "osm_tags",
            "osm_match_rules",
            "capacity_method",
            "base_ref",
        ],
    )
    writer.writeheader()
    for item in catalog["items"]:
        writer.writerow(
            {
                **item,
                "osm_tags": "; ".join(item.get("osm_tags", [])),
                "osm_match_rules": "; ".join(item.get("osm_match_rules", [])),
                "base_ref": item.get("base_ref", ""),
            }
        )

print(f"Exported {len(catalog['items'])} equipment rows to equipment_catalog.csv")
