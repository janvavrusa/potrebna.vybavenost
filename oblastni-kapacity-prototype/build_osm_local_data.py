#!/usr/bin/env python3
"""Sestaví místní kopii dat OpenStreetMap pro okresy Brno-město a Brno-venkov.

Mapa díky ní nezávisí na veřejných serverech Overpass. Výstup je složka
``osm-data`` s dlaždicemi ``<druh>_<sloupec>_<řádek>.js`` a se soupisem
``manifest.json``, který ``render_map.py`` vkládá do mapy.

    python -m pip install osmium
    python build_osm_local_data.py            # stáhne výřez kraje (asi 110 MB) a sestaví data
    python build_osm_local_data.py --pbf jihomoravsky.osm.pbf
    python render_map.py                      # vloží nový soupis do mapy
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import math
import shutil
import tempfile
import urllib.request
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT / "osm-data"
PBF_URL = "https://download.openstreetmap.fr/extracts/europe/czech_republic/jihomoravsky-latest.osm.pbf"
DISTRICTS = {"CZ0642": "Brno-město", "CZ0643": "Brno-venkov"}
TILE_LAT = 0.04
TILE_LON = 0.06
SCALE = 1_000_000

# Klíče, podle kterých se objekt uloží jako možná vybavenost. Výběr je záměrně
# širší než katalog, aby nová položka katalogu nevyžadovala nové stahování.
POI_KEYS = (
    "amenity", "shop", "healthcare", "social_facility", "emergency", "office",
    "public_transport", "school", "sport", "club", "community_centre", "park_ride",
)
POI_VALUES = {
    "leisure": None,
    "place": {"square"},
    "highway": {"bus_stop"},
    "railway": {"tram_stop", "station", "halt", "platform"},
    "building": {"sports_hall", "hall", "school", "kindergarten", "hospital",
                 "civic", "public", "fire_station", "parking", "garages"},
    "landuse": {"landfill", "recreation_ground", "village_green"},
    "tourism": {"gallery", "museum", "hotel", "motel", "hostel", "guest_house", "apartment"},
    "craft": None,
}
SKIPPED_AMENITIES = {"bench", "waste_basket", "vending_machine", "hunting_stand",
                     "grit_bin", "clock", "drinking_water", "post_box"}
SKIPPED_LEISURE = {"garden", "picnic_table", "firepit", "swimming_pool"}
# Tlačítka, mapové tabule apod. nemají žádný vliv na kapacitu vybavenosti.
DROPPED_TAG_PREFIXES = ("source", "created_by", "fixme", "note", "check_date",
                        "survey", "wikidata", "wikipedia", "wikimedia", "image",
                        "mapillary", "name:", "old_name", "payment", "currency")
GREEN_LEISURE = {"park", "garden"}
GREEN_LANDUSE = {"forest", "grass", "meadow", "recreation_ground"}
BUILDING_TAGS = ("building", "ref:ruian", "ref:ruian:building", "building:levels",
                 "height", "building:use", "building:usage", "building:flats")
ROAD_TAGS = ("highway", "service", "name", "width")


def is_poi(tags: dict[str, str]) -> bool:
    if tags.get("amenity") in SKIPPED_AMENITIES:
        return False
    if any(key in tags for key in POI_KEYS if key not in ("amenity", "emergency")):
        return True
    if "amenity" in tags:
        return True
    if tags.get("emergency") in {"ambulance_station", "fire_station", "siren", "shelter"}:
        return True
    for key, values in POI_VALUES.items():
        value = tags.get(key)
        if value is None:
            continue
        if key == "leisure" and value in SKIPPED_LEISURE:
            continue
        if values is None or value in values:
            return True
    return False


def clean_tags(tags: dict[str, str]) -> dict[str, str]:
    return {key: value for key, value in tags.items()
            if not key.startswith(DROPPED_TAG_PREFIXES)}


def school_addresses() -> tuple[set[tuple[str, str]], set[str]]:
    """Adresy a kódy RÚIAN škol; mapa podle nich přiřazuje kapacitu budovám."""
    from render_map import load_school_capacity_catalog

    addresses, codes = set(), set()
    for record in load_school_capacity_catalog():
        codes.update(record.get("ruian_codes", []))
        for address in [record, *record.get("addresses", [])]:
            codes.add(str(address.get("ruian_code") or ""))
            street = str(address.get("street") or "").strip()
            numbers = [str(address.get(key) or "").strip()
                       for key in ("house_number", "orientation_number")]
            number = "/".join(value for value in numbers if value)
            if street and number:
                addresses.add((street, number))
    return addresses, codes - {""}


def ring_area(ring) -> int:
    """Plocha obrysu v m² v místní rovinné aproximaci."""
    scale = 111_320 * math.cos(math.radians(ring[0][0]))
    total = sum((b[1] - a[1]) * scale * (a[0] + b[0] - 2 * ring[0][0]) * 111_320
                for a, b in zip(ring, ring[1:]))
    return round(abs(total) / 2)


def bounds(points):
    lats = [point[0] for point in points]
    lons = [point[1] for point in points]
    return min(lats), min(lons), max(lats), max(lons)


def join_rings(lines):
    """Spojí části obrysu relace do uzavřených prstenců."""
    pending = [list(line) for line in lines if len(line) >= 2]
    rings = []
    while pending:
        ring = pending.pop()
        changed = True
        while ring[0] != ring[-1] and changed:
            changed = False
            for index, line in enumerate(pending):
                if line[0] == ring[-1]:
                    ring.extend(line[1:])
                elif line[-1] == ring[-1]:
                    ring.extend(reversed(line[:-1]))
                else:
                    continue
                pending.pop(index)
                changed = True
                break
        if ring[0] == ring[-1] and len(ring) >= 4:
            rings.append(ring)
    return rings


def point_in_ring(lat, lon, ring):
    inside = False
    previous = ring[-1]
    for current in ring:
        if (current[0] > lat) != (previous[0] > lat):
            crossing = ((previous[1] - current[1]) * (lat - current[0])
                        / (previous[0] - current[0]) + current[1])
            if lon < crossing:
                inside = not inside
        previous = current
    return inside


def district_tiles(districts):
    """Dlaždice, do kterých zasahuje některý z okresů."""
    core = set()
    for lines in districts:
        rings = join_rings(lines)
        if not rings:
            raise SystemExit("Hranici okresu se nepodařilo uzavřít.")
        for ring in rings:
            for start, end in zip(ring, ring[1:]):
                steps = max(1, math.ceil(max(abs(end[0] - start[0]) / TILE_LAT,
                                             abs(end[1] - start[1]) / TILE_LON) * 10))
                for step in range(steps + 1):
                    lat = start[0] + (end[0] - start[0]) * step / steps
                    lon = start[1] + (end[1] - start[1]) * step / steps
                    core.add((math.floor(lon / TILE_LON), math.floor(lat / TILE_LAT)))
            south, west, north, east = bounds(ring)
            for row in range(math.floor(south / TILE_LAT), math.floor(north / TILE_LAT) + 1):
                for column in range(math.floor(west / TILE_LON), math.floor(east / TILE_LON) + 1):
                    if point_in_ring((row + .5) * TILE_LAT, (column + .5) * TILE_LON, ring):
                        core.add((column, row))
    return core


def encode(points):
    """Souřadnice v miliontinách stupně, každá jako rozdíl proti předchozí."""
    output = []
    last_lat = last_lon = 0
    for lat, lon in points:
        lat_i, lon_i = round(lat * SCALE), round(lon * SCALE)
        output += [lat_i - last_lat, lon_i - last_lon]
        last_lat, last_lon = lat_i, lon_i
    return output


def read_relations(pbf: Path):
    import osmium

    districts, members = {}, {}
    wanted = set()
    for item in osmium.FileProcessor(str(pbf), osmium.osm.RELATION):
        tags = dict(item.tags)
        district = (tags.get("boundary") == "administrative"
                    and tags.get("ref") in DISTRICTS)
        useful = tags.get("type") != "boundary" and (
            is_poi(tags) or "building" in tags
            or tags.get("landuse") in GREEN_LANDUSE)
        if not district and not useful:
            continue
        ways = [(member.ref, member.role) for member in item.members if member.type == "w"]
        if district:
            districts[tags["ref"]] = [ref for ref, _ in ways]
        if useful:
            members[item.id] = (tags, ways)
        wanted.update(ref for ref, _ in ways)
    if len(districts) != 2:
        raise SystemExit(f"Ve výpisu chybí hranice okresů, nalezeno: {sorted(districts)}")
    return districts, members, wanted


def read_objects(pbf: Path, wanted: set[int], addresses):
    import osmium

    # Hranice okresů neznáme před přečtením cest; hrubý výřez omezí paměť.
    south, west, north, east = 48.80, 15.90, 49.60, 17.20
    way_points, nodes, ways, address_nodes = {}, [], [], []
    processor = (osmium.FileProcessor(str(pbf), osmium.osm.NODE | osmium.osm.WAY)
                 .with_locations()
                 .with_filter(osmium.filter.EntityFilter(osmium.osm.NODE | osmium.osm.WAY)))
    for item in processor:
        if item.is_node():
            if not len(item.tags) or not item.location.valid():
                continue
            lat, lon = item.location.lat, item.location.lon
            if not (south <= lat <= north and west <= lon <= east):
                continue
            tags = dict(item.tags)
            school = (tags.get("addr:street"), tags.get("addr:housenumber")) in addresses
            if school or is_poi(tags):
                nodes.append((item.id, lat, lon, tags))
            if tags.get("building") or tags.get("addr:housenumber"):
                address_nodes.append((item.id, lat, lon, tags))
            continue
        needed = item.id in wanted
        if not needed and not len(item.tags):
            continue
        points = [(node.lat, node.lon) for node in item.nodes if node.location.valid()]
        if len(points) < 2:
            continue
        if needed:
            way_points[item.id] = points
        lat, lon = points[0]
        if len(item.tags) and south <= lat <= north and west <= lon <= east:
            ways.append((item.id, dict(item.tags), points))
    return nodes, ways, address_nodes, way_points


def build(pbf: Path, output: Path) -> dict:
    import osmium

    header = osmium.io.Reader(str(pbf)).header()
    timestamp = header.get("osmosis_replication_timestamp") or dt.datetime.fromtimestamp(
        pbf.stat().st_mtime, dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    addresses, school_codes = school_addresses()
    districts, relations, wanted = read_relations(pbf)
    print(f"Relace přečteny ({len(relations)}), čtu body a cesty…", flush=True)
    nodes, ways, address_nodes, way_points = read_objects(pbf, wanted, addresses)
    print(f"Body {len(nodes)}, cesty {len(ways)}, adresy {len(address_nodes)}", flush=True)

    core = district_tiles(
        [way_points[ref] for ref in refs if ref in way_points]
        for refs in districts.values())
    # Sousední dlaždice pokryjí okolí, ze kterého mapa počítá odhady.
    kept = {(column + dx, row + dy) for column, row in core
            for dx in (-1, 0, 1) for dy in (-1, 0, 1)}
    column_min, column_max = min(c for c, _ in kept), max(c for c, _ in kept)
    row_min, row_max = min(r for _, r in kept), max(r for _, r in kept)

    tiles = {kind: defaultdict(list) for kind in ("poi", "roads", "buildings")}
    counts = defaultdict(int)

    def put(kind, box, record):
        stored = False
        for row in range(max(row_min, math.floor(box[0] / TILE_LAT)),
                         min(row_max, math.floor(box[2] / TILE_LAT)) + 1):
            for column in range(max(column_min, math.floor(box[1] / TILE_LON)),
                                min(column_max, math.floor(box[3] / TILE_LON)) + 1):
                if (column, row) in kept:
                    tiles[kind][(column, row)].append(record)
                    stored = True
        counts[kind] += stored

    def put_poi(kind, identity, box, tags, rings=()):
        lat, lon = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
        record = [kind, identity, round(lat, 6), round(lon, 6), clean_tags(tags)]
        area = sum(ring_area(ring) for ring in rings)
        put("poi", box, record + [area] if area else record)

    building_grid = defaultdict(list)
    cell = 0.002

    def put_building(identity, ring, tags, box):
        chosen = {key: tags[key] for key in BUILDING_TAGS if key in tags}
        put("buildings", box, [identity, chosen, encode(ring)])
        for row in range(int(box[0] / cell), int(box[2] / cell) + 1):
            for column in range(int(box[1] / cell), int(box[3] / cell) + 1):
                building_grid[(row, column)].append((box, ring))

    def put_green(identity, ring, tags, box):
        chosen = {key: tags[key] for key in ("leisure", "landuse") if key in tags}
        put("buildings", box, [identity, chosen, encode(ring)])

    def is_green(tags):
        return (tags.get("leisure") in GREEN_LEISURE
                or tags.get("landuse") in GREEN_LANDUSE)

    for identity, lat, lon, tags in nodes:
        put_poi("node", identity, (lat, lon, lat, lon), tags)
    for identity, tags, points in ways:
        box = bounds(points)
        school = (tags.get("addr:street"), tags.get("addr:housenumber")) in addresses
        if "highway" in tags:
            put("roads", box, [identity, {key: tags[key] for key in ROAD_TAGS if key in tags},
                               encode(points)])
        if school or is_poi(tags):
            closed = points[0] == points[-1] and len(points) >= 4
            put_poi("way", identity, box, tags, [points] if closed else ())
        if points[0] == points[-1] and len(points) >= 4:
            if "building" in tags:
                put_building(identity, points, tags, box)
            elif is_green(tags):
                put_green(identity, points, tags, box)
    for identity, (tags, members) in relations.items():
        lines = [way_points[ref] for ref, _ in members if ref in way_points]
        if not lines:
            continue
        box = bounds([point for line in lines for point in line])
        outer = join_rings([way_points[ref] for ref, role in members
                            if ref in way_points and role != "inner"])
        if is_poi(tags):
            put_poi("relation", identity, box, tags, outer)
        if "building" in tags or is_green(tags):
            for index, ring in enumerate(outer):
                store = put_building if "building" in tags else put_green
                # Záporné číslo odliší relaci od cesty se stejným číslem.
                store(-(identity * 100 + index), ring, tags, bounds(ring))

    # Adresní bod uvnitř obrysu budovy by stejný dům započítal podruhé.
    for identity, lat, lon, tags in address_nodes:
        if any(box[0] <= lat <= box[2] and box[1] <= lon <= box[3]
               and point_in_ring(lat, lon, ring)
               for box, ring in building_grid.get((int(lat / cell), int(lon / cell)), ())):
            continue
        chosen = {key: tags[key] for key in (*BUILDING_TAGS, "addr:housenumber") if key in tags}
        put("buildings", (lat, lon, lat, lon), [identity, chosen, encode([(lat, lon)])])

    with tempfile.TemporaryDirectory(dir=ROOT) as temporary:
        staging = Path(temporary) / "osm-data"
        staging.mkdir()
        listing = {}
        for kind, content in tiles.items():
            listing[kind] = sorted(f"{column}_{row}" for column, row in content)
            for (column, row), records in content.items():
                key = f"{kind}_{column}_{row}"
                text = json.dumps(records, ensure_ascii=False, separators=(",", ":"))
                text = text.replace(" ", " ").replace(" ", " ")
                (staging / f"{key}.js").write_text(
                    f'window.receiveOsmTile("{key}",{text});\n', encoding="utf-8")
        manifest = {
            "timestamp": timestamp,
            "source": "OpenStreetMap contributors (ODbL), výřez OpenStreetMap France",
            "tileLat": TILE_LAT, "tileLon": TILE_LON, "scale": SCALE,
            "columns": [column_min, column_max], "rows": [row_min, row_max],
            "coverage": sorted(f"{column}_{row}" for column, row in core),
            "counts": dict(counts), "tiles": listing,
        }
        school_points = {
            tags["ref:ruian:addr"]: [round(lat, 6), round(lon, 6)]
            for _, lat, lon, tags in address_nodes
            if tags.get("ref:ruian:addr") in school_codes
        }
        (staging / "school-points.json").write_text(
            json.dumps(school_points, separators=(",", ":")), encoding="utf-8")
        print(f"Polohy škol podle RÚIAN: {len(school_points)} z {len(school_codes)}")
        (staging / "manifest.json").write_text(
            json.dumps(manifest, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        # Stará data se nahradí až po úplném sestavení nových.
        if output.exists():
            shutil.rmtree(output)
        shutil.move(str(staging), str(output))
    return manifest


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--pbf", type=Path, help="již stažený výpis OSM; jinak se stáhne")
    parser.add_argument("--output", type=Path, default=OUTPUT)
    arguments = parser.parse_args()
    if arguments.pbf:
        manifest = build(arguments.pbf, arguments.output)
    else:
        with tempfile.TemporaryDirectory() as temporary:
            target = Path(temporary) / "jihomoravsky.osm.pbf"
            print("Stahuji výřez OpenStreetMap pro Jihomoravský kraj (asi 110 MB)…", flush=True)
            urllib.request.urlretrieve(PBF_URL, target)
            manifest = build(target, arguments.output)
    print(f"Hotovo: data k {manifest['timestamp']}, {manifest['counts']}")


if __name__ == "__main__":
    main()
