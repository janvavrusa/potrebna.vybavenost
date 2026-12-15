#!/usr/bin/env python3
"""Standard-library GIS analysis for building, green-space and road layers."""

from __future__ import annotations

import json
import math
import re
import statistics
import urllib.parse
import urllib.request
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterable


EARTH_RADIUS_M = 6_371_008.8
DEFAULT_BUILDINGS_URL = (
    "https://services6.arcgis.com/fUWVlHWZNxUvTUh8/arcgis/rest/services/"
    "stavebni_objekty_opendata/FeatureServer/0"
)
DEFAULT_BUILDING_HEIGHTS_URL = (
    "https://services6.arcgis.com/fUWVlHWZNxUvTUh8/arcgis/rest/services/"
    "V%C3%BD%C5%A1ka_budov/FeatureServer/0"
)
DEFAULT_BUILDING_FLOORS_URL = (
    "https://gis.brno.cz/ags1/rest/services/Hosted/"
    "KAM_pruzkum_budov_OD_WGS_Projekt/FeatureServer/0"
)
DEFAULT_GREEN_URL = (
    "https://services6.arcgis.com/fUWVlHWZNxUvTUh8/arcgis/rest/services/"
    "plochy_zelene/FeatureServer/0"
)
DEFAULT_OVERPASS_ENDPOINT = "https://overpass-api.de/api/interpreter"
DEFAULT_NETWORK_TYPES = (
    "elektřina",
    "plyn",
    "voda",
    "kanalizace splašková",
    "kanalizace dešťová",
    "internet",
)
ROAD_WIDTH_ASSUMPTIONS_M = {
    "motorway": (24.0, 36.0),
    "trunk": (20.0, 30.0),
    "primary": (12.0, 20.0),
    "secondary": (9.0, 15.0),
    "tertiary": (7.0, 12.0),
    "unclassified": (6.0, 10.0),
    "residential": (5.0, 9.0),
    "living_street": (4.0, 7.0),
    "service": (3.5, 6.0),
    "road": (6.0, 10.0),
    "busway": (7.0, 12.0),
    "track": (3.0, 6.0),
}
HEIGHT_FIELDS = (
    ("vyska_zmer", "measured"),
    ("vyska_komp", "combined_source"),
    ("vyska_odha", "estimated"),
    ("vyska_od_1", "estimated"),
)
MAX_HTTP_BYTES = 100 * 1024 * 1024
HTTP_TIMEOUT_SECONDS = 120


class SpatialAnalysisError(Exception):
    """A user-actionable spatial input, data, or service error."""


def _finite_float(value: Any) -> float | None:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


def _round(value: float, digits: int = 1) -> float:
    return round(value, digits)


def project_points(
    points: Iterable[tuple[float, float]],
    origin: tuple[float, float] | None = None,
) -> list[tuple[float, float]]:
    point_list = list(points)
    if not point_list:
        return []
    origin = origin or (
        sum(point[0] for point in point_list) / len(point_list),
        sum(point[1] for point in point_list) / len(point_list),
    )
    cos_lat = math.cos(math.radians(origin[0]))
    return [
        (
            EARTH_RADIUS_M * math.radians(longitude - origin[1]) * cos_lat,
            EARTH_RADIUS_M * math.radians(latitude - origin[0]),
        )
        for latitude, longitude in point_list
    ]


def unproject_point(
    point: tuple[float, float],
    origin: tuple[float, float],
) -> tuple[float, float]:
    latitude = origin[0] + point[1] / EARTH_RADIUS_M * 180 / math.pi
    longitude = origin[1] + point[0] / (
        EARTH_RADIUS_M * math.cos(math.radians(origin[0]))
    ) * 180 / math.pi
    return latitude, longitude


def polygon_area(points: list[tuple[float, float]]) -> float:
    if len(points) < 3:
        return 0.0
    return abs(
        sum(
            points[index][0] * points[index + 1][1]
            - points[index + 1][0] * points[index][1]
            for index in range(len(points) - 1)
        )
        / 2
    )


def _ring_coordinates(ring: list[list[float]]) -> list[tuple[float, float]]:
    if len(ring) < 3:
        return []
    result = [(float(point[1]), float(point[0])) for point in ring]
    if result[0] != result[-1]:
        result.append(result[0])
    return result


def _geometry_parts(geometry: dict[str, Any]) -> list[tuple[list[tuple[float, float]], list[list[tuple[float, float]]]]]:
    geometry_type = geometry.get("type")
    coordinates = geometry.get("coordinates")
    if geometry_type == "Polygon" and isinstance(coordinates, list):
        polygon_coordinates = [coordinates] if coordinates else []
    elif geometry_type == "MultiPolygon" and isinstance(coordinates, list):
        polygon_coordinates = coordinates
    else:
        return []

    parts = []
    for polygon in polygon_coordinates:
        if not isinstance(polygon, list) or not polygon:
            continue
        exterior = _ring_coordinates(polygon[0])
        if len(exterior) < 4:
            continue
        holes = [
            _ring_coordinates(ring)
            for ring in polygon[1:]
            if isinstance(ring, list) and len(ring) >= 3
        ]
        parts.append((exterior, holes))
    return parts


def _point_in_polygon(
    point: tuple[float, float],
    polygon: list[tuple[float, float]],
) -> bool:
    x, y = point
    inside = False
    for start, end in zip(polygon, polygon[1:]):
        if (start[1] > y) != (end[1] > y):
            crossing_x = (end[0] - start[0]) * (y - start[1]) / (
                end[1] - start[1]
            ) + start[0]
            if x < crossing_x:
                inside = not inside
    return inside


def _orientation(
    start: tuple[float, float],
    middle: tuple[float, float],
    end: tuple[float, float],
) -> float:
    return (
        (middle[0] - start[0]) * (end[1] - start[1])
        - (middle[1] - start[1]) * (end[0] - start[0])
    )


def _point_on_segment(
    point: tuple[float, float],
    start: tuple[float, float],
    end: tuple[float, float],
    epsilon: float = 1e-7,
) -> bool:
    return (
        abs(_orientation(start, end, point)) <= epsilon
        and min(start[0], end[0]) - epsilon <= point[0] <= max(start[0], end[0]) + epsilon
        and min(start[1], end[1]) - epsilon <= point[1] <= max(start[1], end[1]) + epsilon
    )


def _segments_intersect(
    first_start: tuple[float, float],
    first_end: tuple[float, float],
    second_start: tuple[float, float],
    second_end: tuple[float, float],
) -> bool:
    epsilon = 1e-7
    orientations = (
        _orientation(first_start, first_end, second_start),
        _orientation(first_start, first_end, second_end),
        _orientation(second_start, second_end, first_start),
        _orientation(second_start, second_end, first_end),
    )
    if (
        (orientations[0] > epsilon and orientations[1] < -epsilon)
        or (orientations[0] < -epsilon and orientations[1] > epsilon)
    ) and (
        (orientations[2] > epsilon and orientations[3] < -epsilon)
        or (orientations[2] < -epsilon and orientations[3] > epsilon)
    ):
        return True
    return any(
        (
            abs(orientations[0]) <= epsilon
            and _point_on_segment(second_start, first_start, first_end),
            abs(orientations[1]) <= epsilon
            and _point_on_segment(second_end, first_start, first_end),
            abs(orientations[2]) <= epsilon
            and _point_on_segment(first_start, second_start, second_end),
            abs(orientations[3]) <= epsilon
            and _point_on_segment(first_end, second_start, second_end),
        )
    )


def _triangulate_polygon(polygon: list[tuple[float, float]]) -> list[list[tuple[float, float]]]:
    vertices = list(polygon[:-1]) if polygon[-1] == polygon[0] else list(polygon)
    if len(vertices) < 3:
        return []
    signed_area = sum(
        vertices[index][0] * vertices[(index + 1) % len(vertices)][1]
        - vertices[(index + 1) % len(vertices)][0] * vertices[index][1]
        for index in range(len(vertices))
    )
    if signed_area < 0:
        vertices.reverse()

    triangles = []
    remaining = list(range(len(vertices)))
    while len(remaining) > 3:
        ear_found = False
        for position, current in enumerate(remaining):
            previous = remaining[(position - 1) % len(remaining)]
            following = remaining[(position + 1) % len(remaining)]
            triangle = (
                vertices[previous],
                vertices[current],
                vertices[following],
            )
            if _orientation(*triangle) <= 1e-8:
                continue
            if any(
                candidate not in (previous, current, following)
                and _point_in_triangle(vertices[candidate], triangle)
                for candidate in remaining
            ):
                continue
            diagonal = (vertices[previous], vertices[following])
            if any(
                _segments_intersect(
                    diagonal[0],
                    diagonal[1],
                    vertices[edge_start],
                    vertices[edge_end],
                )
                for edge_start, edge_end in zip(remaining, remaining[1:] + remaining[:1])
                if edge_start not in (previous, following)
                and edge_end not in (previous, following)
            ):
                continue
            triangles.append(list(triangle))
            del remaining[position]
            ear_found = True
            break
        if not ear_found:
            break
    if len(remaining) == 3:
        triangles.append([vertices[index] for index in remaining])
    return triangles


def _point_in_triangle(
    point: tuple[float, float],
    triangle: list[tuple[float, float]],
) -> bool:
    first, second, third = triangle
    epsilon = 1e-7
    cross_one = _orientation(first, second, point)
    cross_two = _orientation(second, third, point)
    cross_three = _orientation(third, first, point)
    return (
        cross_one >= -epsilon
        and cross_two >= -epsilon
        and cross_three >= -epsilon
    )


def _clip_convex_polygon(
    subject: list[tuple[float, float]],
    clip: list[tuple[float, float]],
) -> list[tuple[float, float]]:
    output = list(subject)
    clip_edges = list(clip)
    if clip_edges and clip_edges[0] != clip_edges[-1]:
        clip_edges.append(clip_edges[0])
    for clip_start, clip_end in zip(clip_edges, clip_edges[1:]):
        if not output:
            break
        input_points = output
        output = []
        previous = input_points[-1]
        previous_inside = _orientation(clip_start, clip_end, previous) >= -1e-7
        for current in input_points:
            current_inside = _orientation(clip_start, clip_end, current) >= -1e-7
            if current_inside != previous_inside:
                intersection = _line_intersection(
                    previous,
                    current,
                    clip_start,
                    clip_end,
                )
                if intersection is not None:
                    output.append(intersection)
            if current_inside:
                output.append(current)
            previous = current
            previous_inside = current_inside
    return output


def _line_intersection(
    first_start: tuple[float, float],
    first_end: tuple[float, float],
    second_start: tuple[float, float],
    second_end: tuple[float, float],
) -> tuple[float, float] | None:
    first_x = first_end[0] - first_start[0]
    first_y = first_end[1] - first_start[1]
    second_x = second_end[0] - second_start[0]
    second_y = second_end[1] - second_start[1]
    denominator = first_x * second_y - first_y * second_x
    if abs(denominator) <= 1e-12:
        return None
    offset_x = second_start[0] - first_start[0]
    offset_y = second_start[1] - first_start[1]
    fraction = (offset_x * second_y - offset_y * second_x) / denominator
    return (
        first_start[0] + fraction * first_x,
        first_start[1] + fraction * first_y,
    )


def polygon_intersection_area(
    first: list[tuple[float, float]],
    second: list[tuple[float, float]],
) -> float:
    first_triangles = _triangulate_polygon(first)
    second_triangles = _triangulate_polygon(second)
    area = 0.0
    for first_triangle in first_triangles:
        for second_triangle in second_triangles:
            intersection = _clip_convex_polygon(first_triangle, second_triangle)
            if len(intersection) >= 3:
                area += polygon_area(intersection + [intersection[0]])
    return area


def _projected_geometry_parts(
    geometry: dict[str, Any],
    origin: tuple[float, float],
) -> list[tuple[list[tuple[float, float]], list[list[tuple[float, float]]]]]:
    result = []
    for exterior, holes in _geometry_parts(geometry):
        projected_exterior = project_points(exterior, origin)
        projected_holes = [project_points(hole, origin) for hole in holes]
        result.append((projected_exterior, projected_holes))
    return result


def _intersection_with_parts(
    boundary: list[tuple[float, float]],
    parts: list[tuple[list[tuple[float, float]], list[list[tuple[float, float]]]]],
) -> float:
    area = 0.0
    for exterior, holes in parts:
        area += polygon_intersection_area(boundary, exterior)
        for hole in holes:
            area -= polygon_intersection_area(boundary, hole)
    return max(0.0, area)


def _point_segment_distance(
    point: tuple[float, float],
    start: tuple[float, float],
    end: tuple[float, float],
) -> tuple[float, tuple[float, float]]:
    dx = end[0] - start[0]
    dy = end[1] - start[1]
    length_squared = dx * dx + dy * dy
    if length_squared == 0:
        nearest = start
    else:
        fraction = max(
            0.0,
            min(1.0, ((point[0] - start[0]) * dx + (point[1] - start[1]) * dy) / length_squared),
        )
        nearest = (start[0] + fraction * dx, start[1] + fraction * dy)
    return math.hypot(point[0] - nearest[0], point[1] - nearest[1]), nearest


def _segment_segment_distance(
    first_start: tuple[float, float],
    first_end: tuple[float, float],
    second_start: tuple[float, float],
    second_end: tuple[float, float],
) -> tuple[float, tuple[float, float], tuple[float, float]]:
    if _segments_intersect(first_start, first_end, second_start, second_end):
        intersection = _line_intersection(first_start, first_end, second_start, second_end)
        if intersection is not None:
            return 0.0, intersection, intersection
    candidates = [
        _point_segment_distance(first_start, second_start, second_end),
        _point_segment_distance(first_end, second_start, second_end),
        _point_segment_distance(second_start, first_start, first_end),
        _point_segment_distance(second_end, first_start, first_end),
    ]
    best = min(candidates, key=lambda candidate: candidate[0])
    if best[1] == first_start or best[1] == first_end:
        building_point = best[1]
        road_distance, road_point = _point_segment_distance(building_point, second_start, second_end)
        return road_distance, building_point, road_point
    road_distance, road_point = best
    building_distance, building_point = _point_segment_distance(road_point, first_start, first_end)
    return building_distance, building_point, road_point


def _line_segment_intersection_parameters(
    start: tuple[float, float],
    end: tuple[float, float],
    edge_start: tuple[float, float],
    edge_end: tuple[float, float],
) -> list[float]:
    dx = end[0] - start[0]
    dy = end[1] - start[1]
    edge_dx = edge_end[0] - edge_start[0]
    edge_dy = edge_end[1] - edge_start[1]
    denominator = dx * edge_dy - dy * edge_dx
    if abs(denominator) <= 1e-12:
        return []
    offset_x = edge_start[0] - start[0]
    offset_y = edge_start[1] - start[1]
    line_fraction = (offset_x * edge_dy - offset_y * edge_dx) / denominator
    edge_fraction = (offset_x * dy - offset_y * dx) / denominator
    if 0 <= line_fraction <= 1 and 0 <= edge_fraction <= 1:
        return [line_fraction]
    return []


def segment_length_inside_polygon(
    start: tuple[float, float],
    end: tuple[float, float],
    polygon: list[tuple[float, float]],
) -> float:
    fractions = [0.0, 1.0]
    for edge_start, edge_end in zip(polygon, polygon[1:]):
        fractions.extend(
            _line_segment_intersection_parameters(start, end, edge_start, edge_end)
        )
    fractions = sorted(set(round(fraction, 12) for fraction in fractions))
    length = 0.0
    for first_fraction, second_fraction in zip(fractions, fractions[1:]):
        if second_fraction - first_fraction <= 1e-12:
            continue
        midpoint_fraction = (first_fraction + second_fraction) / 2
        midpoint = (
            start[0] + midpoint_fraction * (end[0] - start[0]),
            start[1] + midpoint_fraction * (end[1] - start[1]),
        )
        if _point_in_polygon(midpoint, polygon):
            length += math.hypot(
                (second_fraction - first_fraction) * (end[0] - start[0]),
                (second_fraction - first_fraction) * (end[1] - start[1]),
            )
    return length


def _road_geometry_points(feature: dict[str, Any]) -> list[tuple[float, float]]:
    geometry = feature.get("geometry")
    if isinstance(geometry, list):
        return [
            (float(point["lat"]), float(point["lon"]))
            for point in geometry
            if isinstance(point, dict) and "lat" in point and "lon" in point
        ]
    if not isinstance(geometry, dict) or geometry.get("type") != "LineString":
        return []
    coordinates = geometry.get("coordinates")
    if not isinstance(coordinates, list):
        return []
    return [
        (float(point[1]), float(point[0]))
        for point in coordinates
        if isinstance(point, list) and len(point) >= 2
    ]


def parse_width_tag(value: Any) -> float | None:
    if not isinstance(value, str):
        return None
    match = re.search(r"(?:^|[^\d.,])(\d+(?:[.,]\d+)?)\s*(?:m)?(?:\s|$)", value.lower())
    if not match:
        return None
    width = _finite_float(match.group(1).replace(",", "."))
    return width if width and width > 0 else None


def road_width(properties: dict[str, Any]) -> tuple[float, float, float, str]:
    width = parse_width_tag(properties.get("width"))
    if width is not None:
        return width, width, width, "osm_width_tag"
    highway = properties.get("highway")
    if highway in ROAD_WIDTH_ASSUMPTIONS_M:
        low, high = ROAD_WIDTH_ASSUMPTIONS_M[highway]
        return (low + high) / 2, low, high, "highway_class_assumption"
    return 7.0, 5.0, 10.0, "generic_road_assumption"


def _bbox(points: list[tuple[float, float]]) -> tuple[float, float, float, float]:
    return (
        min(point[0] for point in points),
        min(point[1] for point in points),
        max(point[0] for point in points),
        max(point[1] for point in points),
    )


def _build_segment_index(
    segments: list[tuple[tuple[float, float], tuple[float, float]]],
    cell_size: float = 250.0,
) -> tuple[dict[tuple[int, int], list[int]], float]:
    index: dict[tuple[int, int], list[int]] = defaultdict(list)
    for segment_index, (start, end) in enumerate(segments):
        min_x, min_y, max_x, max_y = (
            min(start[0], end[0]),
            min(start[1], end[1]),
            max(start[0], end[0]),
            max(start[1], end[1]),
        )
        for cell_x in range(math.floor(min_x / cell_size), math.floor(max_x / cell_size) + 1):
            for cell_y in range(math.floor(min_y / cell_size), math.floor(max_y / cell_size) + 1):
                index[(cell_x, cell_y)].append(segment_index)
    return dict(index), cell_size


def _segment_index_candidates(
    index: dict[tuple[int, int], list[int]],
    cell_size: float,
    bounds: tuple[float, float, float, float],
) -> set[int]:
    min_x, min_y, max_x, max_y = bounds
    candidates: set[int] = set()
    for cell_x in range(math.floor(min_x / cell_size), math.floor(max_x / cell_size) + 1):
        for cell_y in range(math.floor(min_y / cell_size), math.floor(max_y / cell_size) + 1):
            candidates.update(index.get((cell_x, cell_y), []))
    return candidates


def nearest_building_connection(
    building: list[tuple[float, float]],
    road_segments: list[tuple[tuple[float, float], tuple[float, float]]],
    segment_index: dict[tuple[int, int], list[int]],
    cell_size: float,
) -> tuple[float, tuple[float, float], tuple[float, float]] | None:
    if not road_segments:
        return None
    building_bounds = _bbox(building)
    radius = 250.0
    while radius <= 20_000:
        candidates = _segment_index_candidates(
            segment_index,
            cell_size,
            (
                building_bounds[0] - radius,
                building_bounds[1] - radius,
                building_bounds[2] + radius,
                building_bounds[3] + radius,
            ),
        )
        if candidates:
            best: tuple[float, tuple[float, float], tuple[float, float]] | None = None
            for segment_index_value in candidates:
                road_start, road_end = road_segments[segment_index_value]
                for building_start, building_end in zip(building, building[:-1]):
                    distance, building_point, road_point = _segment_segment_distance(
                        building_start,
                        building_end,
                        road_start,
                        road_end,
                    )
                    candidate = (distance, building_point, road_point)
                    if best is None or candidate[0] < best[0]:
                        best = candidate
            if best is not None:
                return best
        radius *= 2
    return None


def _http_json(url: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    data = None
    if payload is not None:
        data = urllib.parse.urlencode(payload).encode("utf-8")
    request = urllib.request.Request(
        url,
        data=data,
        headers={"User-Agent": "potrebna-vybavenost-spatial-prototype/1.0"},
    )
    try:
        with urllib.request.urlopen(request, timeout=HTTP_TIMEOUT_SECONDS) as response:
            if response.status != 200:
                raise SpatialAnalysisError(
                    f"Vzdálená služba odpověděla stavem HTTP {response.status}."
                )
            raw = response.read(MAX_HTTP_BYTES + 1)
    except (urllib.error.URLError, TimeoutError, OSError) as error:
        raise SpatialAnalysisError(f"Vzdálenou službu nelze načíst: {error}") from error
    if len(raw) > MAX_HTTP_BYTES:
        raise SpatialAnalysisError("Odpověď vzdálené služby překračuje 100 MiB.")
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError as error:
        raise SpatialAnalysisError(f"Vzdálená služba vrátila neplatný JSON: {error}") from error
    if not isinstance(parsed, dict):
        raise SpatialAnalysisError("Vzdálená služba vrátila neočekávaný JSON.")
    if parsed.get("error"):
        raise SpatialAnalysisError(
            f"Vzdálená služba odmítla dotaz: {parsed['error']}"
        )
    return parsed


def fetch_arcgis_features(
    layer_url: str,
    boundary: dict[str, Any],
    out_fields: str = "*",
    page_size: int = 2_000,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    metadata = _http_json(f"{layer_url.rstrip('/')}?f=pjson")
    ring = [
        [point[1], point[0]]
        for point in boundary["coordinates"]
    ]
    features: list[dict[str, Any]] = []
    offset = 0
    while True:
        payload = {
            "f": "geojson",
            "where": "1=1",
            "geometry": json.dumps({"rings": [ring]}, separators=(",", ":")),
            "geometryType": "esriGeometryPolygon",
            "inSR": "4326",
            "outSR": "4326",
            "spatialRel": "esriSpatialRelIntersects",
            "outFields": out_fields,
            "returnGeometry": "true",
            "resultOffset": str(offset),
            "resultRecordCount": str(page_size),
        }
        page = _http_json(f"{layer_url.rstrip('/')}/query", payload)
        page_features = page.get("features")
        if not isinstance(page_features, list):
            raise SpatialAnalysisError("ArcGIS vrstva nevrátila pole features.")
        features.extend(page_features)
        if len(page_features) < page_size:
            break
        offset += page_size
        if offset > 100_000:
            raise SpatialAnalysisError("ArcGIS vrstva překročila bezpečný limit 100 000 prvků.")
    return features, metadata


def merge_building_features(
    height_features: list[dict[str, Any]],
    floor_features: list[dict[str, Any]],
    footprint_features: list[dict[str, Any]] | None = None,
) -> tuple[list[dict[str, Any]], dict[str, int]]:
    height_by_code: dict[str, dict[str, Any]] = {}
    for feature in height_features:
        properties = feature.get("properties") or {}
        code = properties.get("kod_budovy")
        if code is not None:
            height_by_code[str(code)] = properties

    if footprint_features is not None:
        floors_by_code: dict[str, list[int]] = defaultdict(list)
        floor_feature_codes: set[str] = set()
        for feature in floor_features:
            properties = feature.get("properties") or {}
            code = properties.get("kod_ruian")
            storeys = _surveyed_storey_count(properties)
            if code is None:
                continue
            floor_feature_codes.add(str(code))
            if storeys is not None:
                floors_by_code[str(code)].append(storeys)

        merged_features = []
        matched_height_features = 0
        matched_floor_buildings = 0
        for feature in footprint_features:
            properties = dict(feature.get("properties") or {})
            code = properties.get("stavobj_kod") or properties.get("kod_ruian")
            if code is not None:
                properties.setdefault("kod_ruian", code)
                height_properties = height_by_code.get(str(code))
                if height_properties is not None:
                    for field, _ in HEIGHT_FIELDS:
                        if field in height_properties:
                            properties[field] = height_properties[field]
                    matched_height_features += 1
                storey_values = floors_by_code.get(str(code), [])
                if storey_values:
                    counts = Counter(storey_values)
                    properties["npodl"] = min(
                        counts,
                        key=lambda value: (-counts[value], value),
                    )
                    matched_floor_buildings += 1
            merged_features.append({**feature, "properties": properties})

        return merged_features, {
            "footprint_feature_count": len(footprint_features),
            "height_feature_count": matched_height_features,
            "surveyed_storey_building_count": matched_floor_buildings,
            "floor_feature_count": len(floor_features),
            "matched_floor_feature_count": len(floor_feature_codes),
        }

    floor_codes: set[str] = set()
    merged_features = []
    matched_floor_features = 0
    for feature in floor_features:
        properties = dict(feature.get("properties") or {})
        code = properties.get("kod_ruian")
        height_properties = height_by_code.get(str(code)) if code is not None else None
        if code is not None:
            floor_codes.add(str(code))
        if height_properties is not None:
            for field, _ in HEIGHT_FIELDS:
                if field in height_properties:
                    properties[field] = height_properties[field]
            matched_floor_features += 1
        merged_features.append({**feature, "properties": properties})

    unmatched_height_features = [
        feature
        for feature in height_features
        if (feature.get("properties") or {}).get("kod_budovy") is None
        or str((feature.get("properties") or {}).get("kod_budovy")) not in floor_codes
    ]
    merged_features.extend(unmatched_height_features)
    return merged_features, {
        "floor_feature_count": len(floor_features),
        "matched_floor_feature_count": matched_floor_features,
        "height_only_feature_count": len(unmatched_height_features),
    }


def _expanded_bbox(
    boundary: dict[str, Any],
    buffer_m: float,
) -> dict[str, float]:
    bbox = boundary["bbox"]
    latitude = (bbox["south"] + bbox["north"]) / 2
    longitude = (bbox["west"] + bbox["east"]) / 2
    lat_delta = buffer_m / 111_320
    lon_delta = buffer_m / max(1.0, 111_320 * math.cos(math.radians(latitude)))
    return {
        "south": bbox["south"] - lat_delta,
        "west": bbox["west"] - lon_delta,
        "north": bbox["north"] + lat_delta,
        "east": bbox["east"] + lon_delta,
    }


def build_overpass_roads_query(
    boundary: dict[str, Any],
    buffer_m: float = 250,
) -> str:
    bbox = _expanded_bbox(boundary, buffer_m)
    bbox_text = ",".join(
        f"{bbox[key]:.7f}" for key in ("south", "west", "north", "east")
    )
    highway_values = "|".join(
        re.escape(value)
        for value in (
            "motorway",
            "trunk",
            "primary",
            "secondary",
            "tertiary",
            "unclassified",
            "residential",
            "living_street",
            "service",
            "road",
            "busway",
            "track",
        )
    )
    return (
        "[out:json][timeout:120];\n"
        "(\n"
        f'  way["highway"~"^({highway_values})$"]({bbox_text});\n'
        ");\n"
        "out geom;"
    )


def fetch_overpass_roads(
    boundary: dict[str, Any],
    endpoint: str = DEFAULT_OVERPASS_ENDPOINT,
    buffer_m: float = 250,
) -> tuple[list[dict[str, Any]], str]:
    query = build_overpass_roads_query(boundary, buffer_m)
    response = _http_json(endpoint, {"data": query})
    elements = response.get("elements")
    if not isinstance(elements, list):
        raise SpatialAnalysisError("Overpass nevrátil pole elements.")
    return elements, query


def _iso_from_epoch_ms(value: Any) -> str | None:
    number = _finite_float(value)
    if number is None:
        return None
    return datetime.fromtimestamp(number / 1000, tz=timezone.utc).date().isoformat()


def _height_value(properties: dict[str, Any]) -> tuple[float | None, str | None, str]:
    for field, method in HEIGHT_FIELDS:
        value = _finite_float(properties.get(field))
        if value is not None and value >= 2.5:
            return value, field, method
    return None, None, "missing"


def _surveyed_storey_count(properties: dict[str, Any]) -> int | None:
    value = _finite_float(properties.get("npodl"))
    if value is None or value < 1 or not value.is_integer():
        return None
    return int(value)


def _weighted_median(values: list[tuple[int, float]]) -> int | None:
    if not values:
        return None
    ordered = sorted(values)
    half_weight = sum(weight for _, weight in ordered) / 2
    cumulative_weight = 0.0
    for value, weight in ordered:
        cumulative_weight += weight
        if cumulative_weight >= half_weight:
            return value
    return ordered[-1][0]


def _projected_roads(
    roads: list[dict[str, Any]],
    origin: tuple[float, float],
) -> list[dict[str, Any]]:
    result = []
    for road in roads:
        points = _road_geometry_points(road)
        if len(points) < 2:
            continue
        properties = road.get("properties") or road.get("tags") or {}
        if not isinstance(properties, dict):
            properties = {}
        result.append(
            {
                "osm_id": road.get("id"),
                "properties": properties,
                "points": project_points(points, origin),
            }
        )
    return result


def analyze_spatial_data(
    boundary: dict[str, Any],
    buildings: list[dict[str, Any]],
    green: list[dict[str, Any]],
    roads: list[dict[str, Any]],
    network_types: Iterable[str] = DEFAULT_NETWORK_TYPES,
) -> dict[str, Any]:
    boundary_coordinates = [
        (float(point[0]), float(point[1]))
        for point in boundary["coordinates"]
    ]
    origin = (
        sum(point[0] for point in boundary_coordinates[:-1])
        / (len(boundary_coordinates) - 1),
        sum(point[1] for point in boundary_coordinates[:-1])
        / (len(boundary_coordinates) - 1),
    )
    projected_boundary = project_points(boundary_coordinates, origin)

    building_rows = []
    building_projected = []
    building_area_m2 = 0.0
    floor_area_m2 = 0.0
    building_height_missing = 0
    storey_values: list[tuple[int, float]] = []
    storey_count_missing = 0
    surveyed_storey_count = 0
    for feature in buildings:
        geometry = feature.get("geometry")
        if not isinstance(geometry, dict):
            continue
        parts = _projected_geometry_parts(geometry, origin)
        footprint = _intersection_with_parts(projected_boundary, parts)
        if footprint <= 0:
            continue
        properties = feature.get("properties") or {}
        if not isinstance(properties, dict):
            properties = {}
        building_id = (
            properties.get("fid_bld")
            or properties.get("kod_ruian")
            or properties.get("stavobj_kod")
            or properties.get("kod_budovy")
            or properties.get("FID")
            or properties.get("OBJECTID")
            or properties.get("ObjectId")
        )
        if building_id is None:
            building_id = f"feature-{len(building_rows) + 1}"
        height, height_field, height_method = _height_value(properties)
        storeys = _surveyed_storey_count(properties)
        storey_method = "surveyed_above_ground_floors"
        if storeys is not None:
            surveyed_storey_count += 1
        else:
            storeys = max(1, round(height / 3.2)) if height is not None else None
            storey_method = "height_derived_estimate" if height is not None else "missing"
        if storeys is not None:
            storey_values.append((storeys, footprint))
        else:
            storey_count_missing += 1
        if height is None:
            building_height_missing += 1
        estimated_floor_area = (
            footprint * storeys if storeys is not None else None
        )
        building_area_m2 += footprint
        if estimated_floor_area is not None:
            floor_area_m2 += estimated_floor_area
        building_rows.append(
            {
                "source_id": (
                    properties.get("fid_bld_part")
                    or properties.get("FID")
                    or properties.get("OBJECTID")
                    or properties.get("ObjectId")
                    or properties.get("kod_ruian")
                    or properties.get("stavobj_kod")
                    or properties.get("kod_budovy")
                ),
                "building_id": building_id,
                "geometry": geometry,
                "building_type": properties.get("typ_nazev"),
                "building_use": properties.get("vyuz_nazev") or properties.get("zpusob_vyu"),
                "building_export_date": properties.get("datum_exportu"),
                "footprint_area_m2": _round(footprint),
                "height_m": _round(height, 2) if height is not None else None,
                "height_field": height_field,
                "height_method": height_method,
                "estimated_storeys": storeys,
                "storey_method": storey_method,
                "storey_source_field": (
                    "npodl" if storey_method == "surveyed_above_ground_floors" else height_field
                ),
                "estimated_floor_area_m2": (
                    _round(estimated_floor_area) if estimated_floor_area is not None else None
                ),
            }
        )
        projected_building = max(
            parts,
            key=lambda part: polygon_area(part[0]),
        )[0]
        building_projected.append((building_rows[-1], projected_building))

    green_rows = []
    green_area_m2 = 0.0
    for feature in green:
        geometry = feature.get("geometry")
        if not isinstance(geometry, dict):
            continue
        parts = _projected_geometry_parts(geometry, origin)
        area = _intersection_with_parts(projected_boundary, parts)
        if area <= 0:
            continue
        properties = feature.get("properties") or {}
        if not isinstance(properties, dict):
            properties = {}
        green_area_m2 += area
        green_rows.append(
            {
                "source_id": properties.get("ObjectId") or properties.get("OBJECTID"),
                "geometry": geometry,
                "area_m2": _round(area),
                "type_code": properties.get("druh_bio_kod"),
                "manager_id": properties.get("spravce_tid"),
                "last_date": properties.get("last_date"),
                "export_date": properties.get("datum_exportu"),
            }
        )

    projected_roads = _projected_roads(roads, origin)
    road_segments = []
    road_rows = []
    road_length_m = 0.0
    road_corridor_area_m2 = 0.0
    for road in projected_roads:
        points = road["points"]
        road_length_inside = 0.0
        for start, end in zip(points, points[1:]):
            segment_length = segment_length_inside_polygon(
                start,
                end,
                projected_boundary,
            )
            road_length_inside += segment_length
            if segment_length > 0:
                road_segments.append((start, end))
        if road_length_inside <= 0:
            continue
        width, low, high, width_method = road_width(road["properties"])
        corridor_area = road_length_inside * width
        road_length_m += road_length_inside
        road_corridor_area_m2 += corridor_area
        road_rows.append(
            {
                "osm_id": road["osm_id"],
                "geometry": {
                    "type": "LineString",
                    "coordinates": [
                        [
                            _round(unproject_point(point, origin)[1], 7),
                            _round(unproject_point(point, origin)[0], 7),
                        ]
                        for point in points
                    ],
                },
                "highway": road["properties"].get("highway"),
                "name": road["properties"].get("name"),
                "length_inside_m": _round(road_length_inside),
                "width_m": _round(width, 2),
                "width_range_m": [_round(low, 2), _round(high, 2)],
                "width_method": width_method,
                "corridor_area_m2": _round(corridor_area),
            }
        )

    segment_index, cell_size = _build_segment_index(road_segments)
    connections = []
    connection_length_m = 0.0
    missing_connections = 0
    building_parts_by_id: dict[str, list[tuple[dict[str, Any], list[tuple[float, float]]]]] = defaultdict(list)
    for building, projected_building in building_projected:
        building_parts_by_id[str(building.get("building_id") or building["source_id"])].append(
            (building, projected_building)
        )
    for building_parts in building_parts_by_id.values():
        nearest: tuple[
            float,
            tuple[float, float],
            tuple[float, float],
            dict[str, Any],
        ] | None = None
        for building, projected_building in building_parts:
            connection = nearest_building_connection(
                projected_building,
                road_segments,
                segment_index,
                cell_size,
            )
            if connection is not None and (nearest is None or connection[0] < nearest[0]):
                nearest = (*connection, building)
        if nearest is None:
            missing_connections += 1
            continue
        distance, building_point, road_point, building = nearest
        connection_length_m += distance
        building_lat_lon = unproject_point(building_point, origin)
        road_lat_lon = unproject_point(road_point, origin)
        connections.append(
            {
                "building_id": building.get("building_id"),
                "building_source_id": building["source_id"],
                "distance_m": _round(distance),
                "method": "nearest_perpendicular_segment_to_road_axis",
                "building_point": [
                    _round(building_lat_lon[0], 7),
                    _round(building_lat_lon[1], 7),
                ],
                "road_point": [
                    _round(road_lat_lon[0], 7),
                    _round(road_lat_lon[1], 7),
                ],
            }
        )

    network_types = [str(network_type).strip() for network_type in network_types if str(network_type).strip()]
    network_scenarios = [
        {
            "network_type": network_type,
            "main_route_length_m": _round(road_length_m),
            "main_route_method": "road_axis_inside_boundary",
            "corridor_area_m2": _round(road_corridor_area_m2),
            "corridor_method": "sum_of_length_times_assumed_or_tagged_width",
            "connection_total_m": _round(connection_length_m),
            "connection_count": len(connections),
            "status": "planning_scenario_not_network_registry",
        }
        for network_type in network_types
    ]

    return {
        "building_analysis": {
            "feature_count": len(building_rows),
            "building_count": len(building_parts_by_id),
            "footprint_area_m2": _round(building_area_m2),
            "estimated_floor_area_m2": _round(floor_area_m2),
            "average_storeys": (
                _round(
                    sum(value * weight for value, weight in storey_values)
                    / sum(weight for _, weight in storey_values),
                    2,
                )
                if storey_values
                else None
            ),
            "median_storeys": _weighted_median(storey_values),
            "storey_coverage_ratio": (
                _round(len(storey_values) / len(building_rows), 3)
                if building_rows
                else None
            ),
            "surveyed_storey_coverage_ratio": (
                _round(surveyed_storey_count / len(building_rows), 3)
                if building_rows
                else None
            ),
            "height_coverage_ratio": (
                _round(
                    sum(
                        1
                        for row in building_rows
                        if row["height_m"] is not None
                    )
                    / len(building_rows),
                    3,
                )
                if building_rows
                else None
            ),
            "missing_storey_count": storey_count_missing,
            "missing_height_count": building_height_missing,
            "method": (
                "boundary_intersection; surveyed_above_ground_floors_preferred; "
                "height_divided_by_3_2_m_fallback"
            ),
            "features": building_rows,
        },
        "green_analysis": {
            "feature_count": len(green_rows),
            "area_m2": _round(green_area_m2),
            "method": "intersection_of_source_polygons_with_boundary",
            "features": green_rows,
        },
        "road_analysis": {
            "feature_count": len(road_rows),
            "length_inside_m": _round(road_length_m),
            "corridor_area_m2": _round(road_corridor_area_m2),
            "method": "OSM road-axis length clipped to boundary; corridor width from tag or class assumption",
            "features": road_rows,
        },
        "connection_analysis": {
            "connection_count": len(connections),
            "missing_connection_count": missing_connections,
            "total_length_m": _round(connection_length_m),
            "method": "shortest segment-to-segment line to building boundary; nearest road segment defines perpendicular direction",
            "features": connections,
        },
        "network_scenarios": network_scenarios,
        "quality_flags": [
            "Nadzemní podlaží přednostně pocházejí z průzkumu budov Brna 2018–2020.",
            "U budov bez přímého údaje je počet podlaží odhadnut z výšky dělením 3,2 m.",
            "Šířka komunikace bez OSM tagu je plánovací předpoklad.",
            "Jedna osa komunikace se používá pro každý typ sítě; skutečné trasování sítí není ověřeno.",
            "Překryvy zelených a stavebních polygonů nejsou v tomto prototypu rozpuštěny.",
            "Vrstva silnic Data Brno se nepoužívá, protože má stav z roku 2015.",
        ],
    }


def build_spatial_report(
    boundary: dict[str, Any],
    buildings: list[dict[str, Any]],
    green: list[dict[str, Any]],
    roads: list[dict[str, Any]],
    building_metadata: dict[str, Any],
    green_metadata: dict[str, Any],
    road_query: str,
    network_types: Iterable[str] = DEFAULT_NETWORK_TYPES,
) -> dict[str, Any]:
    analysis = analyze_spatial_data(
        boundary,
        buildings,
        green,
        roads,
        network_types,
    )
    return {
        "schema_version": 1,
        "boundary": boundary,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "sources": {
            "buildings": {
                "provider": "Data Brno",
                "service": DEFAULT_BUILDINGS_URL,
                "service_item_id": building_metadata.get("serviceItemId"),
                "data_last_edit": _iso_from_epoch_ms(
                    (building_metadata.get("editingInfo") or {}).get("dataLastEditDate")
                ),
                "feature_count": len(buildings),
                "height_feature_count": building_metadata.get(
                    "heightFeatureCount", len(buildings)
                ),
                "data_fields": {
                    "building_type": "typ_nazev",
                    "registered_use": "vyuz_nazev",
                    "export_date": "datum_exportu",
                },
                "footprint_join": building_metadata.get("footprintJoin") or {},
                "height_source": {
                    "provider": "Data Brno",
                    "service": DEFAULT_BUILDING_HEIGHTS_URL,
                    "service_item_id": (
                        building_metadata.get("heightSource") or {}
                    ).get("serviceItemId"),
                    "data_last_edit": _iso_from_epoch_ms(
                        (
                            (building_metadata.get("heightSource") or {}).get("editingInfo")
                            or {}
                        ).get("dataLastEditDate")
                    ),
                },
                "license": "not_declared_in_service_metadata",
                "floor_survey": {
                    "provider": "Kancelář architekta města Brna / Data Brno",
                    "service": DEFAULT_BUILDING_FLOORS_URL,
                    "data_period": "2018–2020",
                    "service_item_id": (
                        building_metadata.get("floorSurvey") or {}
                    ).get("serviceItemId"),
                    "data_last_edit": _iso_from_epoch_ms(
                        (
                            (building_metadata.get("floorSurvey") or {}).get("editingInfo")
                            or {}
                        ).get("dataLastEditDate")
                    ),
                    **(building_metadata.get("footprintJoin") or {}),
                },
            },
            "green": {
                "provider": "Data Brno",
                "service": DEFAULT_GREEN_URL,
                "service_item_id": green_metadata.get("serviceItemId"),
                "data_last_edit": _iso_from_epoch_ms(
                    (green_metadata.get("editingInfo") or {}).get("dataLastEditDate")
                ),
                "feature_count": len(green),
                "license": "not_declared_in_service_metadata",
            },
            "roads": {
                "provider": "OpenStreetMap via Overpass",
                "attribution": "© OpenStreetMap contributors",
                "license": "ODbL",
                "feature_count": len(roads),
                "query": road_query,
            },
        },
        "analysis": analysis,
    }
