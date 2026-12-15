#!/usr/bin/env python3
"""Independent OSM/registry cross-reference audit for five Brno districts."""

from __future__ import annotations

import csv
import json
import re
import sys
import time
import unicodedata
from pathlib import Path
from urllib.parse import urlencode
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from render_map import load_healthcare_registry, load_school_capacity_catalog


ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT / "district_capacity_validation_report.json"
DISTRICTS = (
    "Brno-Žabovřesky",
    "Brno-Královo Pole",
    "Brno-Líšeň",
    "Brno-Komín",
    "Brno-Jundrov",
)
OVERPASS_ENDPOINTS = (
    "https://maps.vk.com/osm/tools/overpass/api/interpreter",
    "https://overpass.osm.ch/api/interpreter",
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
)


def normalize(value: object) -> str:
    text = unicodedata.normalize("NFKD", str(value or ""))
    normalized = re.sub(
        r"[^a-z0-9]+",
        " ",
        text.encode("ascii", "ignore").decode("ascii").lower(),
    )
    normalized = re.sub(r"\bzus\b", "zakladni umelecka skola", normalized)
    normalized = re.sub(r"\bms\b", "materska skola", normalized)
    normalized = re.sub(r"\bzs\b", "zakladni skola", normalized)
    normalized = re.sub(r"\bss\b", "stredni skola", normalized)
    return " ".join(normalized.split())


def fetch_json(url: str, *, data: bytes | None = None, timeout: int = 20):
    request = Request(
        url,
        data=data,
        headers={
            "Accept": "application/json",
            "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
            "User-Agent": "potrebna-vybavenost-student-project/1.0",
        },
    )
    try:
        with urlopen(request, timeout=timeout) as response:
            return json.load(response)
    except HTTPError as error:
        detail = error.read().decode("utf-8", "replace")[:2000]
        raise RuntimeError(f"HTTP {error.code}: {detail}") from error


def geocode(place: str) -> tuple[float, float, float, float]:
    query = urlencode({
        "format": "jsonv2",
        "limit": "1",
        "countrycodes": "cz",
        "q": place,
    })
    result = fetch_json("https://nominatim.openstreetmap.org/search?" + query)
    if not result:
        raise RuntimeError(f"Nominatim nenalezl {place}")
    south, north, west, east = map(float, result[0]["boundingbox"])
    return south, north, west, east


def overpass_features(bbox: tuple[float, float, float, float]) -> list[dict]:
    south, north, west, east = bbox
    queries = (
        f'[out:json][timeout:60];nwr["amenity"="school"]({south},{west},{north},{east});out center tags;',
        f'[out:json][timeout:60];nwr["amenity"="kindergarten"]({south},{west},{north},{east});out center tags;',
        f'[out:json][timeout:60];nwr["amenity"="music_school"]({south},{west},{north},{east});out center tags;',
        f'[out:json][timeout:60];nwr["amenity"="social_facility"]({south},{west},{north},{east});out center tags;',
        f'[out:json][timeout:60];nwr["healthcare"~"^(doctor|dentist|clinic|veterinary)$"]({south},{west},{north},{east});out center tags;',
        f'[out:json][timeout:60];nwr["amenity"~"^(doctors|dentist|veterinary)$"]({south},{west},{north},{east});out center tags;',
    )
    elements = []
    seen = set()
    for query in queries:
        last_error = None
        for endpoint in OVERPASS_ENDPOINTS:
            try:
                result = fetch_json(
                    endpoint,
                    data=urlencode({"data": query}).encode(),
                )
                found = result.get("elements") if isinstance(result, dict) else None
                if isinstance(found, list) and found:
                    for element in found:
                        key = (element.get("type"), element.get("id"))
                        if key not in seen:
                            seen.add(key)
                            elements.append(element)
                    break
            except Exception as error:
                last_error = error
            time.sleep(1)
        if not elements and last_error:
            continue
    if not elements:
        raise RuntimeError("Overpass nebyl dostupný.")
    return elements


def feature_location(feature: dict) -> tuple[float, float] | None:
    center = feature.get("center") or {}
    latitude = center.get("lat", feature.get("lat"))
    longitude = center.get("lon", feature.get("lon"))
    try:
        return float(latitude), float(longitude)
    except (TypeError, ValueError):
        return None


def name_similarity(first: str, second: str) -> float:
    left = normalize(first)
    right = normalize(second)
    if not left or not right:
        return 0
    if left == right:
        return 1
    generic = {
        "a", "brno", "materska", "organizace", "prispvekova", "skola",
        "skolka", "skolicka", "soukroma", "stredni", "umelecka", "vs",
        "zakladni", "zs", "zus",
    }
    left_words = set(left.split()) - generic
    right_words = set(right.split()) - generic
    if not left_words or not right_words:
        return 0
    if left in right or right in left:
        return 0.92
    if not left_words or not right_words:
        return 0
    overlap = len(left_words & right_words) / len(left_words | right_words)
    return overlap if overlap >= 0.5 else 0


def school_match(feature: dict, catalog: list[dict]) -> dict | None:
    tags = feature.get("tags") or {}
    names = [tags.get("name"), tags.get("official_name"), tags.get("alt_name")]
    address = " ".join(filter(None, (
        tags.get("addr:street"),
        tags.get("addr:housenumber"),
        tags.get("addr:city"),
    )))
    candidates = []
    for record in catalog:
        record_names = [
            record["school_name"],
            record["short_name"],
            *record.get("aliases", []),
        ]
        name_score = max(
            (name_similarity(name, candidate) for name in names for candidate in record_names),
            default=0,
        )
        record_address = " ".join(filter(None, (
            record["street"],
            record["house_number"],
            record["orientation_number"],
            record["municipality"],
        )))
        address_score = 1 if address and normalize(address) == normalize(record_address) else 0
        score = max(name_score, address_score)
        if score >= 0.82:
            candidates.append((score, record))
    if not candidates:
        return None
    return max(candidates, key=lambda item: item[0])[1]


def healthcare_match(feature: dict, registry: list[dict]) -> dict | None:
    tags = feature.get("tags") or {}
    names = [tags.get("name"), tags.get("official_name")]
    address = " ".join(filter(None, (
        tags.get("addr:street"),
        tags.get("addr:housenumber"),
        tags.get("addr:city"),
    )))
    candidates = []
    for record in registry:
        name_score = max(
            (name_similarity(name, record["name"]) for name in names),
            default=0,
        )
        record_address = " ".join(filter(None, (
            record["street"],
            record["house_number"],
            record["municipality"],
        )))
        address_score = 1 if address and normalize(address) == normalize(record_address) else 0
        score = max(name_score, address_score)
        if score >= 0.82:
            candidates.append((score, record))
    if not candidates:
        return None
    return max(candidates, key=lambda item: item[0])[1]


def social_match(feature: dict, catalog: list[dict]) -> dict | None:
    tags = feature.get("tags") or {}
    name = tags.get("name") or tags.get("official_name") or ""
    candidates = [
        (name_similarity(name, record["facility_name"]), record)
        for record in catalog
    ]
    candidates = [item for item in candidates if item[0] >= 0.82]
    if not candidates:
        return None
    return max(candidates, key=lambda item: item[0])[1]


def audit_district(
    place: str,
    school_catalog: list[dict],
    social_catalog: list[dict],
    healthcare_catalog: list[dict],
) -> dict:
    south, north, west, east = geocode(place)
    latitude_buffer = (north - south) * 0.1
    longitude_buffer = (east - west) * 0.1
    bbox = (
        south - latitude_buffer,
        north + latitude_buffer,
        west - longitude_buffer,
        east + longitude_buffer,
    )
    features = overpass_features(bbox)
    result = {
        "place": place,
        "bbox": bbox,
        "osm_feature_count": len(features),
        "schools": [],
        "social_services": [],
        "healthcare": [],
        "unmatched": [],
    }
    for feature in features:
        if feature_location(feature) is None:
            continue
        tags = feature.get("tags") or {}
        category = (
            "school" if tags.get("amenity") in {"school", "kindergarten", "music_school"}
            or tags.get("school") else
            "social" if tags.get("amenity") == "social_facility"
            or tags.get("social_facility") else
            "healthcare" if tags.get("amenity") in {"doctors", "dentist", "veterinary"}
            or tags.get("healthcare") in {"doctor", "dentist", "clinic", "veterinary"} else
            None
        )
        if category == "school":
            match = school_match(feature, school_catalog)
            result["schools"].append({
                "osm_name": tags.get("name") or "",
                "registry_name": match["school_name"] if match else None,
                "capacity": match["capacity"] if match else None,
                "capacity_status": match.get("capacity_status") if match else None,
                "matched": match is not None,
            })
        elif category == "social":
            match = social_match(feature, social_catalog)
            result["social_services"].append({
                "osm_name": tags.get("name") or "",
                "registry_name": match["facility_name"] if match else None,
                "capacity": match["map_capacity"] if match else None,
                "capacity_unit": match["map_capacity_unit"] if match else None,
                "matched": match is not None,
            })
        elif category == "healthcare":
            match = healthcare_match(feature, healthcare_catalog)
            result["healthcare"].append({
                "osm_name": tags.get("name") or "",
                "registry_name": match["name"] if match else None,
                "care_field": match["care_field"] if match else None,
                "matched": match is not None,
            })
        else:
            continue
        if not match:
            result["unmatched"].append({
                "category": category,
                "name": tags.get("name") or "",
                "tags": tags,
            })
    return result


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    school_catalog = load_school_capacity_catalog()
    with (ROOT / "registries" / "omi_osp_social_service_capacities.csv").open(
        encoding="utf-8-sig",
        newline="",
    ) as stream:
        social_catalog = list(csv.DictReader(stream, delimiter=";"))
    healthcare = load_healthcare_registry()["nrpzs"]
    report = {
        "source": "Independent OSM + local registries",
        "districts": [],
    }
    for place in DISTRICTS:
        report["districts"].append(audit_district(
            place,
            school_catalog,
            social_catalog,
            healthcare,
        ))
    OUTPUT.write_text(
        json.dumps(report, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    print(OUTPUT)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
