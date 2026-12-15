#!/usr/bin/env python3
"""Fetch and analyze Brno building, green-space and road data for a GPX boundary."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from scan import ScanError, parse_gpx_boundary
from spatial_analysis import (
    DEFAULT_BUILDINGS_URL,
    DEFAULT_BUILDING_HEIGHTS_URL,
    DEFAULT_BUILDING_FLOORS_URL,
    DEFAULT_GREEN_URL,
    DEFAULT_NETWORK_TYPES,
    DEFAULT_OVERPASS_ENDPOINT,
    SpatialAnalysisError,
    build_spatial_report,
    fetch_arcgis_features,
    fetch_overpass_roads,
    merge_building_features,
)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Analyzuje budovy, zeleně a komunikace uvnitř obrysu GPX."
    )
    parser.add_argument("gpx", type=Path, help="GPX obrys území")
    parser.add_argument("--out", type=Path, help="cílový JSON report")
    parser.add_argument(
        "--network-types",
        default=",".join(DEFAULT_NETWORK_TYPES),
        help="typy sítí oddělené čárkou",
    )
    parser.add_argument(
        "--road-buffer-m",
        type=float,
        default=250,
        help="buffer pro načtení okolních OSM komunikací",
    )
    parser.add_argument("--buildings-url", default=DEFAULT_BUILDINGS_URL)
    parser.add_argument("--green-url", default=DEFAULT_GREEN_URL)
    parser.add_argument("--overpass-endpoint", default=DEFAULT_OVERPASS_ENDPOINT)
    args = parser.parse_args(argv)

    try:
        boundary = parse_gpx_boundary(args.gpx)
        footprint_features, building_metadata = fetch_arcgis_features(
            args.buildings_url,
            boundary,
        )
        height_features, height_metadata = fetch_arcgis_features(
            DEFAULT_BUILDING_HEIGHTS_URL,
            boundary,
        )
        floor_features, floor_metadata = fetch_arcgis_features(
            DEFAULT_BUILDING_FLOORS_URL,
            boundary,
            "kod_ruian,fid_bld,fid_bld_part,npodl",
        )
        buildings, floor_join = merge_building_features(
            height_features,
            floor_features,
            footprint_features,
        )
        building_metadata = {
            **building_metadata,
            "heightFeatureCount": len(height_features),
            "heightSource": height_metadata,
            "floorSurvey": floor_metadata,
            "footprintJoin": floor_join,
        }
        green, green_metadata = fetch_arcgis_features(
            args.green_url,
            boundary,
        )
        roads, road_query = fetch_overpass_roads(
            boundary,
            args.overpass_endpoint,
            args.road_buffer_m,
        )
        network_types = [
            value.strip()
            for value in args.network_types.split(",")
            if value.strip()
        ]
        report = build_spatial_report(
            boundary,
            buildings,
            green,
            roads,
            building_metadata,
            green_metadata,
            road_query,
            network_types,
        )
        rendered = json.dumps(report, ensure_ascii=False, indent=2) + "\n"
        if args.out:
            args.out.write_text(rendered, encoding="utf-8")
            print(f"Spatial report uložen: {args.out}")
        else:
            sys.stdout.write(rendered)
    except (ScanError, SpatialAnalysisError, OSError) as error:
        print(f"Chyba: {error}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="backslashreplace")
    raise SystemExit(main())
