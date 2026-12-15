#!/usr/bin/env python3
"""Generate the local OSM-to-inventory vocabulary from the equipment catalog."""

from __future__ import annotations

import json
import sys
from collections import defaultdict
from pathlib import Path


ROOT = Path(__file__).resolve().parent
CATALOG = ROOT / "equipment_catalog.json"
OUTPUT = ROOT / "osm_inventory_reference_vocabulary.json"


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    catalog = json.loads(CATALOG.read_text(encoding="utf-8"))
    by_tag: dict[str, list[str]] = defaultdict(list)
    for item in catalog["items"]:
        for encoded_tag in item.get("osm_tags", []):
            by_tag[encoded_tag].append(item["ref"])
    vocabulary = {
        "source": "OpenStreetMap Map Features + local equipment_catalog.json",
        "source_url": "https://wiki.openstreetmap.org/wiki/Map_features",
        "tag_to_inventory_refs": {
            tag: sorted(set(refs))
            for tag, refs in sorted(by_tag.items())
        },
        "rules": {
            "age_grouped_playground": [
                "VYB_03A",
                "VYB_03B",
                "VYB_03C",
            ],
            "outdoor_sports_area": ["VYB_03C"],
            "indoor_sports_hall": ["VYB_05B"],
            "recycling_center": ["VYB_18D"],
        },
        "name_aliases": {
            "sberne stredisko": "VYB_18D",
            "sberny dvur": "VYB_18D",
            "recyklacni centrum": "VYB_18D",
            "kryta tenisova hala": "VYB_05B",
            "veterinarni ordinace": "USER_VETERINARY_CLINIC",
        },
    }
    OUTPUT.write_text(
        json.dumps(vocabulary, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    print(OUTPUT)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
