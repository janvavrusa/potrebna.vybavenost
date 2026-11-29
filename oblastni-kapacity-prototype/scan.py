#!/usr/bin/env python3
"""Local GPX-to-OpenStreetMap inventory prototype; capacity remains unestimated."""

from __future__ import annotations

import argparse
import json
import math
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from collections import defaultdict
from pathlib import Path
from typing import Any


ROOT = Path(__file__).resolve().parent
DEFAULT_CATALOG = ROOT / "equipment_catalog.json"
DEFAULT_ENDPOINT = "https://overpass-api.de/api/interpreter"
EARTH_RADIUS_M = 6_371_008.8
MAX_GPX_BYTES = 10 * 1024 * 1024
MAX_BOUNDARY_POINTS = 5_000
MAX_RESPONSE_BYTES = 50 * 1024 * 1024
QUERY_TIMEOUT_SECONDS = 120


class ScanError(Exception):
    """A user-actionable input, data, or service error."""


def _local_name(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def _parse_point(element: ET.Element) -> tuple[float, float]:
    try:
        latitude = float(element.attrib["lat"])
        longitude = float(element.attrib["lon"])
    except (KeyError, ValueError) as error:
        raise ScanError("GPX obsahuje bod bez platné zeměpisné šířky/délky.") from error
    if not math.isfinite(latitude) or not math.isfinite(longitude):
        raise ScanError("GPX obsahuje nečíselné souřadnice.")
    if not -90 <= latitude <= 90 or not -180 <= longitude <= 180:
        raise ScanError("GPX obsahuje souřadnice mimo platný rozsah.")
    return latitude, longitude


def _deduplicate_consecutive(points: list[tuple[float, float]]) -> list[tuple[float, float]]:
    result: list[tuple[float, float]] = []
    for point in points:
        if not result or point != result[-1]:
            result.append(point)
    if len(result) > 1 and _same_point(result[0], result[-1]):
        result[-1] = result[0]
    return result


def _same_point(left: tuple[float, float], right: tuple[float, float]) -> bool:
    return abs(left[0] - right[0]) < 1e-10 and abs(left[1] - right[1]) < 1e-10


def _project_local(
    points: list[tuple[float, float]],
    origin: tuple[float, float] | None = None,
) -> list[tuple[float, float]]:
    origin_lat, origin_lon = origin or (
        sum(point[0] for point in points[:-1]) / (len(points) - 1),
        sum(point[1] for point in points[:-1]) / (len(points) - 1),
    )
    cos_lat = math.cos(math.radians(origin_lat))
    return [
        (
            EARTH_RADIUS_M * math.radians(longitude - origin_lon) * cos_lat,
            EARTH_RADIUS_M * math.radians(latitude - origin_lat),
        )
        for latitude, longitude in points
    ]


def _orientation(
    a: tuple[float, float], b: tuple[float, float], c: tuple[float, float]
) -> float:
    return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])


def _on_segment(
    a: tuple[float, float], b: tuple[float, float], point: tuple[float, float]
) -> bool:
    epsilon = 1e-7
    return (
        min(a[0], b[0]) - epsilon <= point[0] <= max(a[0], b[0]) + epsilon
        and min(a[1], b[1]) - epsilon <= point[1] <= max(a[1], b[1]) + epsilon
    )


def _segments_intersect(
    a: tuple[float, float],
    b: tuple[float, float],
    c: tuple[float, float],
    d: tuple[float, float],
) -> bool:
    epsilon = 1e-7
    o1, o2 = _orientation(a, b, c), _orientation(a, b, d)
    o3, o4 = _orientation(c, d, a), _orientation(c, d, b)
    if ((o1 > epsilon and o2 < -epsilon) or (o1 < -epsilon and o2 > epsilon)) and (
        (o3 > epsilon and o4 < -epsilon) or (o3 < -epsilon and o4 > epsilon)
    ):
        return True
    return (
        abs(o1) <= epsilon and _on_segment(a, b, c)
        or abs(o2) <= epsilon and _on_segment(a, b, d)
        or abs(o3) <= epsilon and _on_segment(c, d, a)
        or abs(o4) <= epsilon and _on_segment(c, d, b)
    )


def _validate_simple_ring(points: list[tuple[float, float]]) -> float:
    projected = _project_local(points)
    segment_count = len(projected) - 1
    for first in range(segment_count):
        for second in range(first + 1, segment_count):
            if second == first + 1 or (first == 0 and second == segment_count - 1):
                continue
            if _segments_intersect(
                projected[first],
                projected[first + 1],
                projected[second],
                projected[second + 1],
            ):
                raise ScanError("Obrys GPX se kříží nebo sám dotýká; opravte jej před dotazem.")
    area = _ring_area(projected)
    if area < 0.01:
        raise ScanError("Obrys GPX má nulovou nebo zanedbatelnou plochu.")
    return area


def _ring_area(projected: list[tuple[float, float]]) -> float:
    segment_count = len(projected) - 1
    area = abs(
        sum(
            projected[index][0] * projected[index + 1][1]
            - projected[index + 1][0] * projected[index][1]
            for index in range(segment_count)
        )
        / 2
    )
    return area


def parse_gpx_boundary(path: Path) -> dict[str, Any]:
    try:
        if path.stat().st_size > MAX_GPX_BYTES:
            raise ScanError("GPX je větší než povolených 10 MiB.")
        root = ET.parse(path).getroot()
    except ET.ParseError as error:
        raise ScanError(f"Soubor není platné XML/GPX: {error}") from error
    except OSError as error:
        raise ScanError(f"GPX nelze přečíst: {error}") from error
    if _local_name(root.tag) != "gpx":
        raise ScanError("Soubor neobsahuje kořenový element GPX.")

    track_segments = [
        [child for child in segment if _local_name(child.tag) == "trkpt"]
        for segment in root.iter()
        if _local_name(segment.tag) == "trkseg"
    ]
    track_segments = [segment for segment in track_segments if len(segment) >= 3]
    routes = [
        [child for child in route if _local_name(child.tag) == "rtept"]
        for route in root.iter()
        if _local_name(route.tag) == "rte"
    ]
    routes = [route for route in routes if len(route) >= 3]
    waypoints = [element for element in root.iter() if _local_name(element.tag) == "wpt"]

    sequences = track_segments or routes or ([waypoints] if len(waypoints) >= 3 else [])
    source = "track_segment" if track_segments else "route" if routes else "waypoints"
    if not sequences:
        raise ScanError("GPX musí obsahovat alespoň 3 body v jedné trase, segmentu nebo seznamu waypointů.")
    if len(sequences) != 1:
        raise ScanError("GPX obsahuje více možných obrysů; ponechte jeden uzavřený obrys.")

    raw_points = [_parse_point(element) for element in sequences[0]]
    if len(raw_points) > MAX_BOUNDARY_POINTS:
        raise ScanError(f"Obrys má více než {MAX_BOUNDARY_POINTS} bodů; zjednodušte jej v GIS.")
    points = _deduplicate_consecutive(raw_points)
    unique_count = len({_rounded_point(point) for point in points[:-1]})
    if unique_count < 3:
        raise ScanError("Obrys GPX musí obsahovat alespoň 3 různé body.")
    if max(point[1] for point in points) - min(point[1] for point in points) > 180:
        raise ScanError("Obrys překračuje dateline; tento prototyp pracuje s lokálními hranicemi.")

    closed_by_tool = not _same_point(points[0], points[-1])
    if closed_by_tool:
        points.append(points[0])
    area_m2 = _validate_simple_ring(points)
    lats = [point[0] for point in points[:-1]]
    lons = [point[1] for point in points[:-1]]
    polygon = " ".join(f"{latitude:.7f} {longitude:.7f}" for latitude, longitude in points)
    return {
        "source_geometry": source,
        "point_count": len(points) - 1,
        "closed_by_tool": closed_by_tool,
        "area_m2_approx": round(area_m2, 1),
        "bbox": {
            "south": min(lats),
            "west": min(lons),
            "north": max(lats),
            "east": max(lons),
        },
        "coordinates": [[latitude, longitude] for latitude, longitude in points],
        "overpass_polygon": polygon,
    }


def _rounded_point(point: tuple[float, float]) -> tuple[float, float]:
    return round(point[0], 10), round(point[1], 10)


def load_catalog(path: Path = DEFAULT_CATALOG) -> list[dict[str, Any]]:
    try:
        catalog = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise ScanError(f"Katalog vybavenosti nelze načíst: {error}") from error
    if not isinstance(catalog, dict):
        raise ScanError("Katalog musí být JSON objekt.")
    items = catalog.get("items")
    if not isinstance(items, list) or not items:
        raise ScanError("Katalog nemá neprázdné pole items.")
    if any(not isinstance(item, dict) for item in items):
        raise ScanError("Každá položka katalogu musí být JSON objekt.")
    refs = [item.get("ref") for item in items]
    if any(not isinstance(ref, str) or not ref for ref in refs) or len(set(refs)) != len(refs):
        raise ScanError("Katalog obsahuje chybějící nebo duplicitní ref.")
    if catalog.get("item_count") != len(items):
        raise ScanError(
            f"Počet v katalogu nesouhlasí: metadata {catalog.get('item_count')}, položky {len(items)}."
        )
    return items


def _tag_rules(items: list[dict[str, Any]]) -> dict[str, set[str]]:
    rules: dict[str, set[str]] = defaultdict(set)
    for item in items:
        if item.get("osm_status") not in {"candidate", "broad_candidate"}:
            continue
        for encoded_tag in item.get("osm_tags", []):
            if not isinstance(encoded_tag, str) or "=" not in encoded_tag:
                raise ScanError(f"Neplatný OSM tag v katalogu {item['ref']}: {encoded_tag!r}.")
            key, value = encoded_tag.split("=", 1)
            if not re.fullmatch(r"[a-z0-9:_-]+", key) or not re.fullmatch(
                r"[a-z0-9:_-]+", value
            ):
                raise ScanError(f"Neplatný OSM tag v katalogu {item['ref']}: {encoded_tag!r}.")
            rules[key].add(value)
    return dict(rules)


def _expanded_bbox(
    boundary: dict[str, Any], search_buffer_m: float
) -> dict[str, float]:
    if not math.isfinite(search_buffer_m) or not 0 <= search_buffer_m <= 50_000:
        raise ScanError("Vyhledávací buffer musí být mezi 0 a 50 000 m.")
    bbox = boundary["bbox"]
    midpoint_lat = (bbox["south"] + bbox["north"]) / 2
    latitude_buffer = search_buffer_m / 111_320
    longitude_scale = max(0.01, math.cos(math.radians(midpoint_lat)))
    longitude_buffer = search_buffer_m / (111_320 * longitude_scale)
    return {
        "south": max(-90, bbox["south"] - latitude_buffer),
        "west": max(-180, bbox["west"] - longitude_buffer),
        "north": min(90, bbox["north"] + latitude_buffer),
        "east": min(180, bbox["east"] + longitude_buffer),
    }


def build_overpass_query(
    boundary: dict[str, Any],
    items: list[dict[str, Any]],
    search_buffer_m: float = 5_000,
) -> str:
    rules = _tag_rules(items)
    if not rules:
        raise ScanError("V katalogu nejsou žádné OSM kandidátní tagy.")
    bbox = _expanded_bbox(boundary, search_buffer_m)
    bbox_text = ",".join(f"{bbox[key]:.7f}" for key in ("south", "west", "north", "east"))
    selectors = []
    for key in sorted(rules):
        values = "|".join(re.escape(value) for value in sorted(rules[key]))
        selectors.append(f'  nwr["{key}"~"^({values})$"]({bbox_text});')
    return "\n".join(
        [
            "[out:json][timeout:90];",
            "(",
            *selectors,
            ");",
            "out geom;",
        ]
    )


def _area_from_geometry(geometry: Any) -> float | None:
    if not isinstance(geometry, list) or len(geometry) < 4:
        return None
    try:
        points = [(float(point["lat"]), float(point["lon"])) for point in geometry]
    except (KeyError, TypeError, ValueError):
        return None
    if not _same_point(points[0], points[-1]):
        return None
    return round(_ring_area(_project_local(points)), 1)


def _element_points(element: dict[str, Any]) -> list[tuple[float, float]]:
    if "lat" in element and "lon" in element:
        return [(float(element["lat"]), float(element["lon"]))]
    center = element.get("center")
    if isinstance(center, dict) and "lat" in center and "lon" in center:
        return [(float(center["lat"]), float(center["lon"]))]
    geometry = element.get("geometry", [])
    if not geometry:
        geometry = [
            point
            for member in element.get("members", [])
            for point in member.get("geometry", [])
        ]
    return [
        (float(point["lat"]), float(point["lon"]))
        for point in geometry
        if "lat" in point and "lon" in point
    ]


def _distance_to_boundary_m(
    element: dict[str, Any], boundary: dict[str, Any]
) -> float | None:
    feature_points = _element_points(element)
    if not feature_points:
        return None
    ring = [tuple(point) for point in boundary["coordinates"]]
    origin = (
        sum(point[0] for point in ring[:-1]) / (len(ring) - 1),
        sum(point[1] for point in ring[:-1]) / (len(ring) - 1),
    )
    projected_ring = _project_local(ring, origin)
    projected_features = _project_local(feature_points, origin)
    boundary_segments = list(zip(projected_ring, projected_ring[1:]))
    feature_segments = list(zip(projected_features, projected_features[1:]))
    if len(feature_points) > 2 and _same_point(feature_points[0], feature_points[-1]):
        feature_segments.append((projected_features[-1], projected_features[0]))

    def inside(
        point: tuple[float, float],
        polygon: list[tuple[float, float]],
    ) -> bool:
        x, y = point
        result = False
        for start, end in zip(polygon, polygon[1:]):
            if (start[1] > y) != (end[1] > y):
                crossing_x = (end[0] - start[0]) * (y - start[1]) / (
                    end[1] - start[1]
                ) + start[0]
                if x < crossing_x:
                    result = not result
        return result

    if any(inside(point, projected_ring) for point in projected_features):
        return 0.0
    feature_geometry = element.get("geometry", [])
    if (
        len(feature_geometry) > 3
        and "lat" in feature_geometry[0]
        and "lon" in feature_geometry[0]
        and _same_point(
            (float(feature_geometry[0]["lat"]), float(feature_geometry[0]["lon"])),
            (
                float(feature_geometry[-1]["lat"]),
                float(feature_geometry[-1]["lon"]),
            ),
        )
        and any(inside(point, projected_features) for point in projected_ring[:-1])
    ):
        return 0.0
    for feature_start, feature_end in feature_segments:
        for boundary_start, boundary_end in boundary_segments:
            if _segments_intersect(
                feature_start, feature_end, boundary_start, boundary_end
            ):
                return 0.0

    def point_segment_distance(
        point: tuple[float, float],
        start: tuple[float, float],
        end: tuple[float, float],
    ) -> float:
        dx, dy = end[0] - start[0], end[1] - start[1]
        length_squared = dx * dx + dy * dy
        if length_squared == 0:
            return math.hypot(point[0] - start[0], point[1] - start[1])
        fraction = max(
            0.0,
            min(1.0, ((point[0] - start[0]) * dx + (point[1] - start[1]) * dy) / length_squared),
        )
        nearest = (start[0] + fraction * dx, start[1] + fraction * dy)
        return math.hypot(point[0] - nearest[0], point[1] - nearest[1])

    distances = [
        point_segment_distance(point, start, end)
        for point in projected_features
        for start, end in boundary_segments
    ]
    distances.extend(
        point_segment_distance(point, start, end)
        for point in projected_ring
        for start, end in feature_segments
    )
    return min(distances) if distances else None


def _feature_matches(
    tags: dict[str, str], items: list[dict[str, Any]]
) -> list[str]:
    matches = []
    for item in items:
        if item.get("osm_status") != "candidate":
            continue
        if any(
            "=" in encoded_tag
            and tags.get(encoded_tag.split("=", 1)[0]) == encoded_tag.split("=", 1)[1]
            for encoded_tag in item.get("osm_tags", [])
        ):
            matches.append(item["ref"])
    return matches


def _feature_record(element: dict[str, Any], items: list[dict[str, Any]]) -> dict[str, Any]:
    tags = element.get("tags", {})
    matches = _feature_matches(tags, items)
    if "lat" in element and "lon" in element:
        location = {"lat": element["lat"], "lon": element["lon"]}
        location_method = "osm_node"
    else:
        center = element.get("center")
        if isinstance(center, dict) and "lat" in center and "lon" in center:
            location = {"lat": center["lat"], "lon": center["lon"]}
            location_method = "osm_center"
        else:
            points = _element_points(element)
            location = (
                {
                    "lat": sum(point[0] for point in points) / len(points),
                    "lon": sum(point[1] for point in points) / len(points),
                }
                if points
                else None
            )
            location_method = "mean_geometry" if points else "unavailable"
    return {
        "osm_type": element.get("type"),
        "osm_id": element.get("id"),
        "osm_url": f"https://www.openstreetmap.org/{element.get('type')}/{element.get('id')}",
        "name": tags.get("name"),
        "tags": tags,
        "location": location,
        "location_method": location_method,
        "geometry_area_m2": _area_from_geometry(element.get("geometry")),
        "matched_catalog_refs": matches,
        "classification_status": (
            "exact_tag_candidate; verify facility identity and duplicates"
            if matches
            else "unclassified_tag_candidate; do not assign to an equipment type yet"
        ),
    }


def fetch_overpass(query: str, endpoint: str = DEFAULT_ENDPOINT) -> list[dict[str, Any]]:
    request = urllib.request.Request(
        endpoint,
        data=urllib.parse.urlencode({"data": query}).encode("utf-8"),
        headers={
            "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
            "User-Agent": "local-equipment-capacity-prototype/0.1",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=QUERY_TIMEOUT_SECONDS) as response:
            response_body = response.read(MAX_RESPONSE_BYTES + 1)
            if len(response_body) > MAX_RESPONSE_BYTES:
                raise ScanError(
                    "Odpověď OSM přesáhla 50 MiB; zmenšete vyhledávací oblast nebo počet tagů."
                )
            payload = json.loads(response_body.decode("utf-8"))
    except urllib.error.HTTPError as error:
        raise ScanError(f"Overpass API vrátil HTTP {error.code}: {error.reason}.") from error
    except urllib.error.URLError as error:
        raise ScanError(f"Overpass API není dostupné: {error.reason}.") from error
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise ScanError(f"Overpass API nevrátila platný JSON: {error}.") from error

    if not isinstance(payload, dict):
        raise ScanError("Odpověď Overpass API není JSON objekt.")
    if payload.get("remark"):
        raise ScanError(f"Overpass API odmítla dotaz: {payload['remark']}")
    elements = payload.get("elements")
    if not isinstance(elements, list):
        raise ScanError("Odpověď Overpass API nemá pole elements.")
    return elements


def build_report(
    boundary: dict[str, Any],
    items: list[dict[str, Any]],
    query: str,
    elements: list[dict[str, Any]] | None = None,
    search_buffer_m: float = 5_000,
) -> dict[str, Any]:
    candidate_features = []
    for element in elements or []:
        distance = _distance_to_boundary_m(element, boundary)
        if distance is None or distance > search_buffer_m:
            continue
        feature = _feature_record(element, items)
        feature["distance_to_boundary_m"] = round(distance, 1)
        candidate_features.append(feature)
    features = candidate_features
    counts = (
        {
            item["ref"]: sum(
                item["ref"] in feature["matched_catalog_refs"] for feature in features
            )
            for item in items
        }
        if elements is not None
        else None
    )
    return {
        "schema_version": 1,
        "boundary": boundary,
        "search_window": {
            "buffer_m": search_buffer_m,
            "note": (
                "Buffer is only a broad discovery window. It is not a walking/driving "
                "catchment or proof of service availability."
            ),
        },
        "data": {
            "provider": "OpenStreetMap via Overpass API",
            "attribution": "© OpenStreetMap contributors",
            "license": "ODbL",
            "network_query_sent": elements is not None,
        },
        "capacity_policy": {
            "status": "not_calibrated",
            "capacity_estimates": None,
            "free_capacity_estimates": None,
            "reason": (
                "POI count and footprint geometry do not reveal registered capacity, "
                "current demand, occupancy, or remaining places."
            ),
        },
        "equipment_summary": [
            {
                "ref": item["ref"],
                "app_id": item["app_id"],
                "category": item["category"],
                "name": item["name"],
                "osm_status": item["osm_status"],
                "osm_candidate_count": (
                    counts[item["ref"]]
                    if counts is not None
                    and item["osm_status"] == "candidate"
                    else None
                ),
                "capacity_method": item["capacity_method"],
                "estimated_capacity": None,
                "estimated_free_capacity": None,
                "capacity_status": (
                    "not_queried"
                    if elements is None
                    else "not_calibrated"
                    if item["osm_status"] == "candidate"
                    else "needs_classification"
                    if item["osm_status"] == "broad_candidate"
                    else "not_searched_in_osm"
                ),
            }
            for item in items
        ],
        "unclassified_osm_candidate_count": (
            sum(not feature["matched_catalog_refs"] for feature in features)
            if elements is not None
            else None
        ),
        "overpass_query": query,
        "features": features,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Zkontroluje obrys GPX a připraví místní inventuru kandidátů z OSM."
    )
    parser.add_argument("gpx", type=Path, help="GPX obrys území (trkseg, route nebo waypointy)")
    parser.add_argument("--catalog", type=Path, default=DEFAULT_CATALOG, help="JSON katalogu")
    parser.add_argument("--out", type=Path, help="cílový JSON report; bez něj vypíše report na stdout")
    parser.add_argument(
        "--search-buffer-m",
        type=float,
        default=5_000,
        help="široký vyhledávací buffer kolem hranice v metrech (0 až 50 000)",
    )
    parser.add_argument(
        "--fetch",
        action="store_true",
        help="odešle souřadnice obrysu veřejné službě Overpass API",
    )
    parser.add_argument("--endpoint", default=DEFAULT_ENDPOINT, help="Overpass API endpoint")
    args = parser.parse_args(argv)

    try:
        items = load_catalog(args.catalog)
        boundary = parse_gpx_boundary(args.gpx)
        query = build_overpass_query(boundary, items, args.search_buffer_m)
        elements = fetch_overpass(query, args.endpoint) if args.fetch else None
        report = build_report(
            boundary, items, query, elements, args.search_buffer_m
        )
        rendered = json.dumps(report, ensure_ascii=False, indent=2) + "\n"
        if args.out:
            try:
                args.out.write_text(rendered, encoding="utf-8")
            except OSError as error:
                raise ScanError(f"Report nelze uložit: {error}") from error
            print(f"Report uložen: {args.out}")
        else:
            sys.stdout.write(rendered)
    except ScanError as error:
        print(f"Chyba: {error}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="backslashreplace")
    raise SystemExit(main())
