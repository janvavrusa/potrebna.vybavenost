#!/usr/bin/env python3
"""Render the live GPX/OSM report as a standalone Leaflet map."""

from __future__ import annotations

import json
import argparse
import csv
import html
import unicodedata
from pathlib import Path

from enrich_nrpzs import DEFAULT_NRPZS, load_nrpzs


ROOT = Path(__file__).resolve().parent
REPORT = ROOT / "export-report-live.json"
ENRICHED_REPORT = ROOT / "export-report-final.json"
SPATIAL_REPORT = ROOT / "spatial-report.json"
OUTPUT = ROOT / "export-map.html"
TEMPLATE = ROOT / "export-map-template.html"
XLSX_LIBRARY = ROOT.parent / "xlsx.full.min.js"
OSM_DATA_SOURCE = ROOT / "osm-data-source.js"
COMMERCIAL_POINTS = ROOT / "commercial-points.js"
BRNO_RETAIL = ROOT / "brno-retail.js"
OSM_LOCAL_MANIFEST = ROOT / "osm-data" / "manifest.json"
BUILDING_MANIFEST = ROOT / "building-data" / "manifest.json"
INVENTORY_MAP_CONTROLS = ROOT / "inventory-map-controls.js"
MAP_PRINT = ROOT / "map-print.js"
MAP_UI_CSS = ROOT / "map-ui.css"
LOADING_RIBBON_ANIMATION = ROOT.parent / "loading-ribbon-animation.js"
SCHOOL_CAPACITY_CSV = ROOT.parent / "Skoly.csv"
SCHOOL_ALL_LOCATIONS_CSV = ROOT / "SkolyAMista.csv"
JAKOUSKOLU_SCHOOL_CSV = ROOT / "registries" / "jakouskolu_jihomoravsky.csv"
SCHOOL_STAGES_CSV = ROOT / "registries" / "school_stages.csv"
SOCIAL_SERVICE_CAPACITY_CSV = ROOT / "registries" / "omi_osp_social_service_capacities.csv"
CAPACITY_INTERNET_SOURCES = ROOT / "capacity_internet_sources.json"
SCHOOL_ALIASES_JSON = ROOT / "school_aliases.json"
BRNOCARE_REGISTRY = ROOT / "registries" / "brnocare" / "facilities.json"
SCHOOL_POINTS_JSON = ROOT / "osm-data" / "school-points.json"
HEALTHCARE_DISTRICTS = {"Brno-město", "Brno-venkov"}
SCHOOL_DISTRICTS = {"CZ0642", "CZ0643"}
SCHOOL_NEIGHBOR_MUNICIPALITIES = {
    "Bílovice nad Svitavou",
    "Česká",
    "Jinačovice",
    "Kanice",
    "Kobylnice",
    "Lelekovice",
    "Modřice",
    "Mokrá-Horákov",
    "Moravany",
    "Nebovidy",
    "Omice",
    "Ostopovice",
    "Ivančice",
    "Lomnice",
    "Oslavany",
    "Pohořelice",
    "Dolní Kounice",
    "Neslovice",
    "Podolí",
    "Popůvky",
    "Rajhradice",
    "Rebešovice",
    "Sokolnice",
    "Střelice",
    "Šlapanice",
    "Telnice",
    "Tišnov",
    "Troubsko",
    "Velatice",
    "Veverské Knínice",
    "Vranov",
    "Želešice",
}
LEGACY_CAPACITY_FIELDS = {
    "free_capacity",
    "free_capacity_by_ref",
    "free_capacity_by_type",
    "free_capacity_estimates",
    "estimated_free_capacity",
    "freeCapacity",
    "freeCapacityByRef",
    "freeCapacityInterpretation",
    "free_reserve",
}


def _clean_capacity_payload(value):
    if isinstance(value, dict):
        cleaned = {}
        for key, item in value.items():
            if key in LEGACY_CAPACITY_FIELDS:
                continue
            if key in {"capacity_status", "capacityStatus", "capacityInterpretation"} \
                    and isinstance(item, str) and "free_capacity" in item:
                item = "estimated_capacity" if "nearest" in item else "registered_capacity"
            cleaned[key] = _clean_capacity_payload(item)
        return cleaned
    if isinstance(value, list):
        return [_clean_capacity_payload(item) for item in value]
    return value


def load_capacity_internet_sources(path: Path = CAPACITY_INTERNET_SOURCES) -> dict:
    if not path.is_file():
        raise FileNotFoundError(f"Seznam internetových kapacit nebyl nalezen: {path}")
    sources = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(sources, dict):
        raise ValueError(f"Seznam internetových kapacit nemá očekávaný formát: {path}")
    return sources


def load_enriched_feature_report(path: Path = ENRICHED_REPORT) -> dict:
    if not path.is_file():
        raise FileNotFoundError(f"Doplňující registr zdravotnických míst nebyl nalezen: {path}")
    report = json.loads(path.read_text(encoding="utf-8"))
    features = report.get("features") if isinstance(report, dict) else None
    if not isinstance(features, list):
        raise ValueError(f"Doplňující registr zdravotnických míst nemá seznam prvků: {path}")
    return {
        "features": [
            {
                "osm_type": feature.get("osm_type") or "",
                "osm_id": feature.get("osm_id"),
                "official_registry_matches": feature.get("official_registry_matches") or [],
                "description": feature.get("description") or "",
                "tags": feature.get("tags") if isinstance(feature.get("tags"), dict) else {},
            }
            for feature in features
            if isinstance(feature, dict) and feature.get("osm_id") is not None
        ]
    }


def load_inline_script(path: Path) -> str:
    if not path.is_file():
        raise FileNotFoundError(f"JavaScriptový soubor mapy nebyl nalezen: {path}")
    return path.read_text(encoding="utf-8").replace("</script", "<\\/script")


def school_refs_for_type(type_code: str) -> list[str]:
    if type_code == "A00":
        return ["VYB_01"]
    if type_code == "B00":
        return ["VYB_02A", "VYB_02B"]
    if type_code in {"C00", "D00", "E00"}:
        return ["VYB_02C_1"]
    if type_code == "F10":
        return ["VYB_02C_2"]
    return []


def school_row_addresses(row: dict) -> list[dict]:
    """Všechny adresy z řádku rejstříku: sídlo organizace, škola a místo výuky."""
    addresses = []
    for kind, prefix, municipality_field in (
        ("sídlo", "", "Místo"),
        ("škola", "Škola - ", "Škola - Místo"),
        ("místo výuky", "Místo - ", "Místo - Obec"),
    ):
        address = {
            "kind": kind,
            "street": (row.get(f"{prefix}Ulice") or "").strip(),
            "house_number": (row.get(f"{prefix}Č. p.") or "").strip(),
            "orientation_number": (row.get(f"{prefix}Č. or.") or "").strip(),
            "district": (row.get(f"{prefix}Část obce") or "").strip(),
            "municipality": (row.get(municipality_field) or "").strip(),
            "ruian_code": (row.get(f"{prefix}Kód RÚIAN") or "").strip(),
        }
        if address["house_number"] or address["ruian_code"]:
            addresses.append(address)
    return addresses


def branch_capacity_shares(rows: list[dict]) -> dict[tuple[str, str], float]:
    """Rozdělí kapacitu školy mezi pobočky podle kapacity jejich výdejen.

    Rejstřík uvádí jen součet za všechna místa výuky. Výdejna s vlastní
    kapacitou na jediné adrese ukazuje, kolik dětí se na pobočku vejde. Kde
    toto vodítko chybí, dělí se zbytek rovným dílem.
    """
    canteen_places: dict[str, set[str]] = {}
    canteens: dict[tuple[str, str], int] = {}
    for row in rows:
        if (row.get("Druh/Typ") or "").strip() != "L13":
            continue
        izo = (row.get("IZO") or "").strip()
        ruian = (row.get("Místo - Kód RÚIAN") or "").strip()
        canteen_places.setdefault(izo, set()).add(ruian)
        raw = (row.get("Kapacita") or "").strip()
        if ruian and raw.isdigit():
            canteens[(izo, ruian)] = int(raw)
    hints = {
        ((row.get("RED_IZO") or "").strip(), ruian): capacity
        for row in rows
        for (izo, ruian), capacity in canteens.items()
        if (row.get("IZO") or "").strip() == izo and len(canteen_places[izo]) == 1
    }

    schools: dict[str, list[dict]] = {}
    for row in rows:
        if (row.get("Druh/Typ") or "").strip() == "A00":
            schools.setdefault((row.get("IZO") or "").strip(), []).append(row)
    shares = {}
    for izo, places in schools.items():
        total = max((int(row["Kapacita"]) for row in places
                     if (row.get("Kapacita") or "").strip().isdigit()), default=0)
        codes = [(row.get("Místo - Kód RÚIAN") or "").strip() for row in places]
        if len(places) < 2 or not total or len(set(codes)) != len(places):
            continue
        known = {
            code: hints[((row.get("RED_IZO") or "").strip(), code)]
            for row, code in zip(places, codes)
            if ((row.get("RED_IZO") or "").strip(), code) in hints
        }
        unknown_count = len(places) - len(known)
        if not known or not unknown_count or sum(known.values()) >= total:
            continue
        rest = (total - sum(known.values())) / unknown_count
        for row, code in zip(places, codes):
            place_id = (row.get("ID místa (p_izo)") or "").strip() or izo
            shares[(izo, place_id)] = known.get(code, rest)
    return shares


def load_school_capacity_catalog(
    path: Path = SCHOOL_CAPACITY_CSV,
    nearby_path: Path | None = None,
    internet_sources_path: Path = CAPACITY_INTERNET_SOURCES,
    school_enrollment_path: Path | None = None,
) -> list[dict]:
    if not path.is_file():
        raise FileNotFoundError(f"Soubor se školskými kapacitami nebyl nalezen: {path}")

    capacities: dict[tuple[str, str], dict] = {}
    supported_types = {"A00", "B00", "C00", "D00", "E00", "F10"}
    aliases_by_school: dict[str, list[str]] = {}
    if SCHOOL_ALIASES_JSON.is_file():
        alias_payload = json.loads(SCHOOL_ALIASES_JSON.read_text(encoding="utf-8"))
        for alias_record in alias_payload.get("aliases", []):
            school_name = normalize_school_alias(alias_record.get("school_name"))
            if school_name:
                aliases_by_school[school_name] = [
                    str(alias) for alias in alias_record.get("aliases", [])
                ]

    def add_rows(rows, *, nearby: bool) -> None:
        rows = list(rows)
        branch_place_ids_by_izo: dict[str, set[str]] = {}
        capacity_by_izo: dict[str, int] = {}
        district_municipalities = set(SCHOOL_NEIGHBOR_MUNICIPALITIES)
        branch_shares: dict[tuple[str, str], float] = {}
        if nearby:
            district_municipalities.update(
                (row.get("Místo - Obec") or "").strip() for row in rows
                if (row.get("Území") or "").strip() in SCHOOL_DISTRICTS
            )
            branch_shares = branch_capacity_shares([
                row for row in rows
                if (row.get("Území") or "").strip() in SCHOOL_DISTRICTS
            ])
            for row in rows:
                izo = (row.get("IZO") or "").strip()
                place_id = (row.get("ID místa (p_izo)") or "").strip() or izo
                if izo:
                    branch_place_ids_by_izo.setdefault(izo, set()).add(place_id)
                raw_capacity = (row.get("Kapacita") or "").strip().replace(" ", "")
                try:
                    parsed_capacity = int(float(raw_capacity.replace(",", ".")))
                except (ValueError, OverflowError):
                    parsed_capacity = None
                if parsed_capacity is not None and parsed_capacity >= 0:
                    capacity_by_izo[izo] = max(
                        capacity_by_izo.get(izo, parsed_capacity),
                        parsed_capacity,
                    )
        for row in rows:
            type_code = (row.get("Druh/Typ") or "").strip()
            if type_code not in supported_types:
                continue
            if nearby:
                municipality = (row.get("Místo - Obec") or "").strip()
                territory = (row.get("Území") or "").strip()
                izo = (row.get("IZO") or "").strip()
                # Stejné názvy obcí jsou i v jiných krajích, proto rozhoduje okres.
                if territory not in SCHOOL_DISTRICTS and (
                    municipality not in district_municipalities
                    or (territory and not territory.startswith("CZ064"))
                ):
                    continue
            else:
                if (row.get("Území") or "").strip() != "CZ0642":
                    continue
                municipality = (row.get("Škola - Místo") or row.get("Místo") or "").strip()

            izo = (row.get("IZO") or "").strip()
            raw_capacity = (row.get("Kapacita") or "").strip().replace(" ", "")
            try:
                capacity = int(float(raw_capacity.replace(",", ".")))
            except (ValueError, OverflowError):
                capacity = capacity_by_izo.get(izo) if nearby else None
            branch_count = len(branch_place_ids_by_izo.get(izo, set()))
            share = branch_shares.get((izo, (row.get("ID místa (p_izo)") or "").strip() or izo))
            if nearby and capacity is not None and branch_count > 1:
                capacity = share if share is not None else capacity / branch_count
            if capacity is not None and capacity < 0:
                capacity = None
            if capacity is None and not nearby:
                continue

            school_name = (row.get("Plný název") or "").strip()
            short_name = (row.get("Zkrácený název") or "").strip()
            location_ruian = (row.get("Škola - Kód RÚIAN") or "").strip()
            organization_ruian = (row.get("Kód RÚIAN") or "").strip()
            place_ruian = (row.get("Škola - Kód RÚIAN") or "").strip()
            place_id = (
                (row.get("ID místa (p_izo)") or "").strip()
                if nearby
                else izo
            ) or "|".join((type_code, school_name, place_ruian))
            addresses = school_row_addresses(row)
            # Počítá se skutečné místo výuky; sídlo zůstává jen pro ověření.
            place = next((item for item in reversed(addresses)
                          if item["street"] or item["house_number"]), {})
            street = place.get("street", "")
            house_number = place.get("house_number", "")
            orientation_number = place.get("orientation_number", "")
            teaching_ruian = (row.get("Místo - Kód RÚIAN") or "").strip()
            ruian_codes = [teaching_ruian] if teaching_ruian else [
                code for code in (location_ruian, organization_ruian) if code
            ]
            record = {
                "place_id": place_id,
                "izo": izo,
                "type_code": type_code,
                "school_name": school_name,
                "short_name": short_name,
                "capacity": capacity,
                "ruian_codes": list(dict.fromkeys(ruian_codes)),
                "addresses": addresses,
                "street": street,
                "house_number": house_number,
                "orientation_number": orientation_number,
                "municipality": municipality,
                "aliases": aliases_by_school.get(normalize_school_alias(school_name), []),
                "branch_count": branch_count if nearby and branch_count > 1 else None,
                "capacity_allocation_note": (
                    f"Kapacita školy {capacity_by_izo.get(izo)} "
                    + (f"rozdělena mezi {branch_count} pobočky podle kapacity výdejen."
                       if share is not None
                       else f"rozdělena rovnoměrně mezi {branch_count} poboček.")
                    if nearby and branch_count > 1
                    else ""
                ),
                "source": (
                    "SkolyAMista.csv · kapacita školy" if nearby
                    else "Skoly.csv · kapacita školy"
                ),
            }
            key = (type_code, place_id)
            existing = capacities.get(key)
            if existing is None:
                capacities[key] = record
            else:
                if not (nearby and teaching_ruian):
                    existing["ruian_codes"] = list(dict.fromkeys(
                        [*existing["ruian_codes"], *record["ruian_codes"]]
                    ))
                    record["ruian_codes"] = existing["ruian_codes"]
                if nearby:
                    existing.update(record)
                elif capacity is not None and (
                    existing["capacity"] is None or capacity > existing["capacity"]
                ):
                    record["ruian_codes"] = existing["ruian_codes"]
                    existing.update(record)

    with path.open(encoding="utf-8-sig", newline="") as school_file:
        add_rows(csv.DictReader(school_file, delimiter=";"), nearby=False)

    if nearby_path is None and path == SCHOOL_CAPACITY_CSV:
        nearby_path = SCHOOL_ALL_LOCATIONS_CSV
    if nearby_path is not None and nearby_path.is_file():
        with nearby_path.open(encoding="utf-8-sig", newline="") as school_file:
            add_rows(csv.DictReader(school_file, delimiter=";"), nearby=True)

    if school_enrollment_path is None and path == SCHOOL_CAPACITY_CSV:
        school_enrollment_path = JAKOUSKOLU_SCHOOL_CSV
    if school_enrollment_path is not None and school_enrollment_path.is_file():
        with school_enrollment_path.open(encoding="utf-8-sig", newline="") as school_file:
            for row in csv.DictReader(school_file, delimiter=";"):
                type_code = (row.get("type_code") or "").strip()
                izo = (row.get("izo") or "").strip()
                if type_code not in supported_types or not izo:
                    continue
                raw_students = (row.get("current_students") or "").strip()
                try:
                    current_students = int(float(raw_students.replace(",", ".")))
                except (ValueError, OverflowError):
                    current_students = None
                if current_students is not None and current_students < 0:
                    current_students = None

                key = (type_code, izo)
                record = capacities.get(key)
                if record is None:
                    record = {
                        "place_id": izo,
                        "type_code": type_code,
                        "school_name": (row.get("school_name") or "").strip(),
                        "short_name": (row.get("short_name") or "").strip(),
                        "capacity": None,
                        "ruian_codes": [],
                        "street": (row.get("street") or "").strip(),
                        "house_number": (row.get("house_number") or "").strip(),
                        "orientation_number": (row.get("orientation_number") or "").strip(),
                        "municipality": (row.get("municipality") or "").strip(),
                        "source": (
                            "JakouŠkolu.cz · aktuální počet zapsaných dětí/žáků"
                        ),
                        "capacity_status": "capacity_missing",
                    }
                    capacities[key] = record
                else:
                    for field in (
                        "school_name",
                        "short_name",
                        "street",
                        "house_number",
                        "orientation_number",
                        "municipality",
                    ):
                        if not record.get(field) and row.get(field):
                            record[field] = row[field].strip()
                if current_students is not None:
                    record["current_students"] = current_students
                record["school_year"] = (row.get("school_year") or "").strip()
                record["enrollment_source"] = (
                    row.get("source") or "JakouŠkolu.cz · aktuální počet dětí/žáků"
                ).strip()
                record["enrollment_source_url"] = (row.get("source_url") or "").strip()

    if path == SCHOOL_CAPACITY_CSV and SCHOOL_STAGES_CSV.is_file():
        with SCHOOL_STAGES_CSV.open(encoding="utf-8-sig", newline="") as stage_file:
            stages = {row["izo"]: row["stages"]
                      for row in csv.DictReader(stage_file, delimiter=";") if row["stages"]}
        for (type_code, place_id), record in capacities.items():
            known = stages.get(str(record.get("izo") or place_id))
            if type_code == "B00" and known:
                record["stages"] = known

    for source in load_capacity_internet_sources(internet_sources_path).get("schools", []):
        type_code = str(source.get("type_code") or "").strip()
        place_id = str(source.get("izo") or "").strip()
        capacity = source.get("capacity")
        if type_code not in supported_types or not place_id or not isinstance(capacity, int):
            continue
        record = capacities.get((type_code, place_id))
        if record is None:
            matching_branch_records = [
                item for item in capacities.values()
                if item.get("type_code") == type_code and item.get("izo") == place_id
            ]
            if matching_branch_records:
                branch_count = len(matching_branch_records)
                for branch_record in matching_branch_records:
                    if branch_record.get("capacity") is not None:
                        continue
                    branch_record.update({
                        "capacity": capacity / branch_count,
                        "capacity_status": "internet_research_capacity",
                        "source": source.get("source") or "Ověřený údaj z internetu",
                        "source_url": source.get("source_url"),
                    })
                continue
            record = {
                "place_id": place_id,
                "izo": place_id,
                "type_code": type_code,
                "school_name": str(source.get("school_name") or "").strip(),
                "short_name": str(source.get("short_name") or "").strip(),
                "capacity": None,
                "ruian_codes": [],
                "street": str(source.get("street") or "").strip(),
                "house_number": str(source.get("house_number") or "").strip(),
                "orientation_number": "",
                "municipality": str(source.get("municipality") or "").strip(),
                "source": "",
            }
            capacities[(type_code, place_id)] = record
        if record["capacity"] is not None:
            continue
        record.update({
            "capacity": capacity,
            "capacity_status": "internet_research_capacity",
            "source": source.get("source") or "Ověřený údaj z internetu",
            "source_url": source.get("source_url"),
        })
    return list(capacities.values())


def attach_school_locations(catalog: list[dict], path: Path = SCHOOL_POINTS_JSON) -> None:
    """Doplní polohu místa výuky podle kódu RÚIAN, aby šla vybrat správná pobočka."""
    points = json.loads(path.read_text(encoding="utf-8")) if path.is_file() else {}
    for record in catalog:
        point = next((points[code] for code in record.get("ruian_codes", [])
                      if code in points), None)
        if point:
            record["location"] = {"lat": point[0], "lon": point[1]}


def load_social_service_capacity_catalog(
    path: Path = SOCIAL_SERVICE_CAPACITY_CSV,
) -> list[dict]:
    if not path.is_file():
        raise FileNotFoundError(f"Soubor kapacit sociálních služeb nebyl nalezen: {path}")
    records = []
    with path.open(encoding="utf-8-sig", newline="") as source_file:
        for row in csv.DictReader(source_file, delimiter=";"):
            record = dict(row)
            for field in (
                "omi_objectid",
                "address_code",
                "data_brno_service_id",
                "mpsv_service_id",
                "mpsv_provider",
                "mpsv_facility",
                "mpsv_active",
                "mpsv_address_codes",
                "mpsv_service_location_count",
                "mpsv_capacity_scope",
                "mpsv_capacity_beds",
                "mpsv_capacity_clients",
                "mpsv_capacity_contacts",
                "mpsv_capacity_interventions",
                "data_brno_description",
                "web_capacity_source",
                "web_capacity_url",
                "map_capacity_unit",
                "map_capacity_type",
                "map_capacity_ref",
                "map_capacity_source",
                "map_capacity_url",
                "capacity_allocation_note",
                "latitude",
                "longitude",
            ):
                record[field] = str(record.get(field) or "").strip()
            for field in ("mpsv_capacity_details", "data_brno_beds"):
                try:
                    record[field] = json.loads(record.get(field) or "[]")
                except json.JSONDecodeError as error:
                    raise ValueError(
                        f"Neplatná strukturovaná kapacita v {path}: "
                        f"řádek {len(records) + 2}, pole {field}"
                    ) from error
            for field in ("map_capacity", "web_capacity"):
                value = (record.get(field) or "").strip()
                try:
                    record[field] = float(value) if value else None
                except ValueError as error:
                    raise ValueError(
                        f"Neplatná číselná kapacita v {path}: "
                        f"řádek {len(records) + 2}, pole {field}"
                    ) from error
            records.append(record)
    if not records:
        raise ValueError(f"Soubor kapacit sociálních služeb neobsahuje záznamy: {path}")
    return records


def add_road_service(roads: list[dict]) -> list[dict]:
    """Doplní uloženým cestám druh obslužné cesty (vjezd, ulička parkoviště).

    Bez něj by se vjezdy na pozemky počítaly jako ulice.
    """
    wanted = {road.get("osm_id") for road in roads if road.get("highway") == "service"}
    services: dict[int, str] = {}
    for path in OSM_LOCAL_MANIFEST.parent.glob("roads_*.js") if wanted else ():
        text = path.read_text(encoding="utf-8")
        for osm_id, tags, _ in json.loads(text[text.index(",") + 1:text.rindex(")")]):
            if osm_id in wanted and tags.get("service"):
                services[osm_id] = tags["service"]
    return [{**road, "service": services[road["osm_id"]]}
            if road.get("osm_id") in services else road for road in roads]


def load_healthcare_registry(
    brnocare_path: Path = BRNOCARE_REGISTRY,
    nrpzs_path: Path = DEFAULT_NRPZS,
) -> dict[str, list[dict]]:
    brnocare_data = json.loads(brnocare_path.read_text(encoding="utf-8"))
    brnocare_features = brnocare_data.get("features")
    if not isinstance(brnocare_features, list):
        raise ValueError(f"Registr BrnoCare nemá seznam prvků: {brnocare_path}")

    nrpzs_features = []
    for place in load_nrpzs(nrpzs_path):
        # Jen Brno nestačí: v okolních obcích by pak lékaři úplně chyběli.
        if place.pop("district", "") not in HEALTHCARE_DISTRICTS:
            continue
        gps = place.pop("gps")
        nrpzs_features.append({
            **place,
            "location": {"lat": gps[0], "lon": gps[1]},
            "source": "NRPZS – Národní registr poskytovatelů zdravotních služeb",
        })

    return {
        "brnocare": brnocare_features,
        "nrpzs": nrpzs_features,
    }


def normalize_school_alias(value: object) -> str:
    normalized = unicodedata.normalize("NFKD", str(value or ""))
    return "".join(
        character for character in normalized
        if not unicodedata.combining(character)
    ).casefold().strip()


def capacity_unit(item: dict) -> str:
    ref = item.get("ref")
    category = item.get("category")
    if ref == "VYB_01":
        return "děti"
    if ref == "VYB_02A":
        return "žáci 1. stupně"
    if ref == "VYB_02B":
        return "žáci 2. stupně"
    if ref in {"VYB_02C_1", "VYB_02C_2"}:
        return "žáci"
    if ref == "VYB_16":
        return "ks"
    if ref == "VYB_20A":
        return "m³"
    if ref in {"VYB_06B", "SOCIAL_NIGHT_SHELTER", "SOCIAL_CRISIS_SERVICES", "SOCIAL_HALFWAY_HOUSE", "SOCIAL_DISABILITY_SERVICES"}:
        return "lůžka"
    if ref in {"VYB_06A", "SOCIAL_LOW_THRESHOLD_DAY_CENTER", "SOCIAL_AMBULATORY_SOCIAL_CARE"}:
        return "klientů"
    if ref in {"VYB_04", "VYB_04A", "VYB_04B"}:
        return "m²"
    if ref in {
        "VYB_03A", "VYB_03B", "VYB_03C", "VYB_05B", "VYB_10A",
        "VYB_10B_2", "VYB_10B_3", "VYB_11", "VYB_12",
        "VYB_13A", "VYB_13B",
    }:
        return "ks"
    if ref == "VYB_10B_1":
        return "sedadla"
    if ref == "VYB_10B_2":
        return "místa"
    if category == "PARKOVÁNÍ":
        return "ks"
    if category in {
        "ŠKOLSTVÍ A VÝCHOVA",
        "VEŘEJNÁ PROSTRANSTVÍ, ZELEŇ A SPORT",
        "SOCIÁLNÍ SLUŽBY",
        "ZDRAVOTNICTVÍ A LÉKÁRENSKÁ PÉČE",
        "KULTURA, SPRÁVA A MALOOBCHOD",
        "DOPRAVA, PARKOVÁNÍ A BEZPEČNOST",
        "TECHNICKÁ INFRASTRUKTURA A VODNÍ HOSPODÁŘSTVÍ",
    }:
        return "ks"
    return "ks"


def render_inventory_row(item: dict, found_count: int | None) -> str:
    unit = capacity_unit(item)
    count_is_capacity = unit == "ks"
    count_text = "-" if found_count is None else str(found_count)
    initial_capacity = (
        f"{found_count} {unit}"
        if count_is_capacity and found_count is not None
        else f"{count_text} {unit}"
        if count_is_capacity
        else "Kapacita nezjištěna"
    )
    capacity_value = "" if found_count is None else str(found_count)
    return (
        '<div class="inventory-row" data-category="' + html.escape(item["category"], quote=True) +
        '" data-name="' + html.escape(item["name"].lower(), quote=True) +
        '" data-ref="' + html.escape(item["ref"], quote=True) +
        '" data-capacity-unit="' + html.escape(unit, quote=True) +
        '" data-count-is-capacity="' + str(count_is_capacity).lower() + '">' +
        '<div><strong>' + html.escape(item["name"]) + '</strong><small>nalezeno ' +
        count_text + " ks</small></div>" +
        '<div class="calculation-formula">' +
        '<input class="metric-input capacity-input" type="number" value="' + capacity_value +
        '" readonly aria-label="Nalezeno ' + html.escape(item["name"], quote=True) + '">' +
        '<span class="metric-total" data-unit="' + html.escape(unit, quote=True) + '">' +
        html.escape(initial_capacity) + '</span></div></div>'
    )


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("report", nargs="?", type=Path, default=REPORT)
    parser.add_argument("--spatial-report", type=Path, default=SPATIAL_REPORT)
    parser.add_argument("--out", type=Path, default=OUTPUT)
    args = parser.parse_args()

    report = json.loads(args.report.read_text(encoding="utf-8"))
    spatial_report = (
        json.loads(args.spatial_report.read_text(encoding="utf-8"))
        if args.spatial_report.exists()
        else None
    )
    catalog = json.loads((ROOT / "equipment_catalog.json").read_text(encoding="utf-8"))
    features = report["features"]
    boundary = report["boundary"]["coordinates"]
    live_by_ref = {
        item["ref"]: item
        for item in report.get("equipment_summary", [])
    }
    inventory_rows = []
    technical_rows = []
    categories = [
        "ŠKOLSTVÍ A VÝCHOVA",
        "VEŘEJNÁ PROSTRANSTVÍ, ZELEŇ A SPORT",
        "SOCIÁLNÍ SLUŽBY",
        "ZDRAVOTNICTVÍ A LÉKÁRENSKÁ PÉČE",
        "KULTURA, SPRÁVA A MALOOBCHOD",
        "DOPRAVA, PARKOVÁNÍ A BEZPEČNOST",
        "PARKOVÁNÍ",
        "TECHNICKÁ INFRASTRUKTURA A VODNÍ HOSPODÁŘSTVÍ",
        "OSTATNÍ / UŽIVATELSKÉ SCÉNÁŘE",
    ]
    technical_category = "TECHNICKÁ INFRASTRUKTURA A VODNÍ HOSPODÁŘSTVÍ"
    technical_item_refs = set()
    hidden_technical_refs = {
        "VYB_19_technical_duplicate",
        "VYB_20A_RESERVE",
        "VYB_20B_1",
        "VYB_20B_1_RESERVE",
        "VYB_20B_2",
        "VYB_20B_2_RESERVE",
        "VYB_20B_3",
        "VYB_20B_3_RESERVE",
        "VYB_15A_1_RESERVE",
        "VYB_20B_4",
        "USER_TRAM_TUNNEL",
    }
    inventory_rows.append(
        '<div class="inventory-section-header technical-data-header">'
        '<strong>Technická data</strong>'
        '<button type="button" class="inventory-collapse technical-data-collapse" '
        'aria-expanded="false" aria-label="Rozbalit technická data"></button></div>'
    )
    if spatial_report:
        building = spatial_report["analysis"]["building_analysis"]
        green = spatial_report["analysis"]["green_analysis"]
        roads = spatial_report["analysis"]["road_analysis"]
        connections = spatial_report["analysis"]["connection_analysis"]
        technical_metrics = [
            ("footprint", "Zastavěná plocha", building["footprint_area_m2"], "m²"),
            ("floor_area", "Odhad podlahové plochy", building["estimated_floor_area_m2"], "m²"),
            ("living_area", "Plocha určená k bydlení", None, "m²"),
            ("occupied_residential_area", "Plocha obývaná", None, "m²"),
            ("building_count", "Počet stavebních objektů", building.get("building_count"), "ks"),
            ("average_storeys", "Průměrný počet nadzemních podlaží", building.get("average_storeys"), "patra"),
            ("median_storeys", "Medián nadzemních podlaží", building.get("median_storeys"), "patra"),
            ("garage_residential_stalls", "Rezidentské parkování z garáží (odhad)", None, "stání"),
            ("garage_public_stalls", "Veřejné garáže a parkovací domy (odhad)", None, "stání"),
            ("park_ride_stalls", "Záchytné parkování P+R (odhad)", None, "stání"),
            (
                "storey_coverage",
                "Podíl částí budov s evidovaným počtem podlaží",
                building.get(
                    "surveyed_storey_coverage_ratio",
                    building.get("storey_coverage_ratio", building.get("height_coverage_ratio")),
                ),
                "%",
            ),
            ("green_area", "Evidovaná zeleň", green["area_m2"], "m²"),
            ("road_length", "Délka komunikací", roads["length_inside_m"], "m"),
            ("road_area", "Plocha komunikací", roads["corridor_area_m2"], "m²"),
            ("connection_length", "Délka přípojek", connections["total_length_m"], "m"),
        ]
        network_scenarios = spatial_report["analysis"].get("network_scenarios", [])
        if network_scenarios:
            technical_metrics.append(
                (
                    "main_route_length",
                    "Hlavní trasa infrastruktury",
                    network_scenarios[0]["main_route_length_m"],
                    "m",
                )
            )
        for key, label, value, unit in technical_metrics:
            if unit == "%" and value is not None:
                value = round(value * 100, 1)
            formatted = "Načítám…" if key.startswith("rainwater_tank_") else (
                "-" if value is None else f"{value:,.1f}".replace(",", " ")
            )
            inventory_rows.append(
                '<div class="technical-metric"><span>' + html.escape(label) +
                '</span><strong data-spatial-metric="' + html.escape(key, quote=True) +
                '">' + formatted + (' ' + html.escape(unit) if value is not None else '') +
                '</strong></div>'
            )
        inventory_rows.append(
            '<div id="spatial-coverage-note" class="demographic-note">'
            'Prostorová data se při změně hranic automaticky znovu načítají.</div>'
        )
    inventory_rows.extend(technical_rows)
    inventory_rows.append(
        '<div class="inventory-section-header demographic-data-header">'
        '<strong>Demografická data</strong>'
        '<button type="button" class="inventory-collapse demographic-data-collapse '
        'is-collapsed" aria-expanded="false" aria-label="Rozbalit demografická data"></button></div>'
    )
    inventory_rows.append(
        '<div class="demographic-content" style="display:none">'
        '<div class="technical-metric demographic-metric"><span>Obyvatelé ve vybraném území</span>'
        '<strong id="population-resident-total">—</strong></div>'
        '<div class="technical-metric demographic-metric"><span>Hustota (obyv./km²)</span>'
        '<strong id="population-density-total">—</strong></div>'
        '<div class="technical-metric demographic-metric"><span>Pokryté území (km²)</span>'
        '<strong id="population-covered-area">—</strong></div>'
        '<div class="technical-metric demographic-metric"><span>Nejvyšší odhad obyvatel podle typu zástavby</span>'
        '<strong id="population-settlement-type">—</strong></div>'
        '<div class="technical-metric demographic-metric"><span>Předpokládaný typ zástavby A/B/C/D</span>'
        '<strong id="population-predicted-type" title="Orientační převod dominantní polygonové typologie Data.Brno na kategorii A–D; nemění vstup hlavní aplikace.">—</strong></div>'
        '</div>'
    )
    inventory_rows.append(
        '<div class="inventory-filter-row">'
        '<div class="autocomplete-input-wrap">'
        '<input id="inventory-search" type="search" placeholder="Hledej položku" '
        'aria-label="Hledej položku nebo tematickou skupinu" role="combobox" '
        'aria-autocomplete="list" aria-controls="inventory-suggestions" '
        'aria-expanded="false" autocomplete="off">'
        '<div id="inventory-suggestions" class="inventory-suggestions" role="listbox"></div>'
        '</div>'
        '<button id="inventory-search-submit" class="search-icon-button" type="button" '
        'aria-label="Hledat položku" title="Hledat položku">'
        '<svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="10.8" cy="10.8" r="6.8"/>'
        '<path d="m16 16 5 5"/></svg></button></div>'
    )
    inventory_rows.append(
        '<div class="inventory-section-header found-inventory-header">'
        '<strong>Nalezená vybavenost</strong>'
        '<span class="found-inventory-count" aria-label="0 nalezených položek">0</span>'
        '<button type="button" class="inventory-collapse found-inventory-collapse" '
        'aria-expanded="false" aria-label="Rozbalit nalezenou vybavenost"></button></div>'
    )

    for category_index, category in enumerate(categories):
        inventory_rows.append(
            '<div class="inventory-group-header' +
            (' technical-group' if category == technical_category else '') +
            '" data-category="' +
            html.escape(category, quote=True) + '">' +
            '<span class="category-header-shape shape-' +
            ["circle", "square", "triangle", "diamond", "hexagon", "pentagon", "parking", "technical", "square"][category_index] +
            '" style="background:' +
            ["#608b52", "#5685a0", "#ba873d", "#aa6770", "#8068a3", "#408b83", "#4a79b8", "#608b52", "#608b52"][category_index] +
            '"></span><strong>' + html.escape(category[0] + category[1:].lower()) +
            '</strong><span class="inventory-group-count" aria-label="0 nalezených položek">0</span>' +
            '<button type="button" class="inventory-collapse" aria-expanded="false" aria-label="Rozbalit ' +
            html.escape(category[0] + category[1:].lower(), quote=True) + '"></button></div>'
        )
        for item in [
            candidate
            for candidate in catalog["items"]
            if candidate["category"] == category
            and candidate["ref"] not in technical_item_refs
            and candidate["ref"] not in hidden_technical_refs
        ]:
            live = live_by_ref.get(item["ref"])
            candidate = live.get("osm_candidate_count") if live else None
            if item["ref"] == "VYB_18B":
                candidate = sum(
                    1
                    for feature in features
                    if (feature.get("tags") or {}).get("location") == "underground"
                    or (feature.get("tags") or {}).get("underground") == "yes"
                )
            found_count = candidate if candidate is not None and candidate > 0 else None
            inventory_rows.append(render_inventory_row(item, found_count))
    school_capacity_catalog = load_school_capacity_catalog()
    attach_school_locations(school_capacity_catalog)
    enrolled_school_records = [
        item for item in school_capacity_catalog
        if isinstance(item.get("current_students"), int)
    ]
    school_enrollment_summary = {
        "source": "JakouŠkolu.cz · aktuální počty dětí a žáků",
        "sourceUrl": "https://jakouskolu.cz/schools/jihomoravsky-kraj",
        "recordCount": len(enrolled_school_records),
        "studentCount": sum(item["current_students"] for item in enrolled_school_records),
        "schoolYears": sorted({
            item["school_year"] for item in enrolled_school_records
            if item.get("school_year")
        }),
    }
    social_capacity_catalog = load_social_service_capacity_catalog()
    payload = json.dumps(
        _clean_capacity_payload({
            "boundary": boundary,
            "features": features,
            "categories": categories,
            "equipment": catalog["items"],
            "equipmentCatalogCount": catalog["item_count"],
            "equipmentSummary": report.get("equipment_summary", []),
            "parkingSummary": report.get("parking_summary"),
            "schoolRegistrySummary": report.get("school_registry_summary"),
            "schoolCapacityCatalog": school_capacity_catalog,
            "schoolEnrollmentSummary": school_enrollment_summary,
            "socialServiceCapacityCatalog": social_capacity_catalog,
            "capacityInternetSources": load_capacity_internet_sources(),
            "healthcareRegistry": load_healthcare_registry(),
            "spatialSummary": spatial_report.get("analysis") if spatial_report else None,
            "spatialLayers": {
                "buildings": spatial_report["analysis"]["building_analysis"]["features"] if spatial_report else [],
                "green": spatial_report["analysis"]["green_analysis"]["features"] if spatial_report else [],
                "roads": add_road_service(
                    spatial_report["analysis"]["road_analysis"]["features"]) if spatial_report else [],
                "connections": spatial_report["analysis"]["connection_analysis"]["features"] if spatial_report else [],
            },
        }),
        ensure_ascii=False,
        separators=(",", ":"),
    ).replace("<", "\\u003c").replace(">", "\\u003e").replace("&", "\\u0026")
    enriched_report = json.dumps(
        _clean_capacity_payload(load_enriched_feature_report()),
        ensure_ascii=False,
        separators=(",", ":"),
    ).replace("<", "\\u003c").replace(">", "\\u003e").replace("&", "\\u0026")
    xlsx_library = load_inline_script(XLSX_LIBRARY)
    map_controls = load_inline_script(INVENTORY_MAP_CONTROLS)
    map_print = load_inline_script(MAP_PRINT)
    loading_ribbon_animation = load_inline_script(LOADING_RIBBON_ANIMATION)
    osm_data_source = load_inline_script(OSM_DATA_SOURCE)
    commercial_points = load_inline_script(COMMERCIAL_POINTS)
    if BRNO_RETAIL.is_file():
        commercial_points = load_inline_script(BRNO_RETAIL) + commercial_points
    # Bez místní kopie mapa funguje dál, jen se ptá veřejných serverů.
    osm_manifest = (
        OSM_LOCAL_MANIFEST.read_text(encoding="utf-8").replace("<", "\\u003c")
        if OSM_LOCAL_MANIFEST.is_file() else "null"
    )
    building_manifest = (
        BUILDING_MANIFEST.read_text(encoding="utf-8").replace("<", "\\u003c")
        if BUILDING_MANIFEST.is_file() else "null"
    )

    page = TEMPLATE.read_text(encoding="utf-8")
    page = (
        page.replace("__FEATURE_COUNT__", str(len(features)))
        .replace("__MAP_UI_CSS__", MAP_UI_CSS.read_text(encoding="utf-8"))
        .replace(
            "__PLACE_SEARCH_ROW__",
            '<div class="place-search-row"><div class="autocomplete-input-wrap">'
            '<input id="place-search" type="search" placeholder="Hledej lokalitu" '
            'aria-label="Hledej lokalitu" role="combobox" aria-autocomplete="list" '
            'aria-controls="place-suggestions" aria-expanded="false" autocomplete="off">'
            '<div id="place-suggestions" class="inventory-suggestions" role="listbox"></div>'
            '</div><button id="place-search-submit" class="search-icon-button" type="button" '
            'aria-label="Hledat lokalitu" title="Hledat lokalitu">'
            '<svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="10.8" cy="10.8" r="6.8"/>'
            '<path d="m16 16 5 5"/></svg></button></div>'
        )
        .replace("__INVENTORY_ROWS__", "".join(inventory_rows))
        .replace("__REGISTERED_COUNT__", str(sum(bool(f.get("official_registry_matches")) for f in features)))
        .replace("__SCHOOL_COUNT__", str(sum(bool(f.get("school_registry_matches")) for f in features)))
        .replace("__PARKING_COUNT__", str(sum(bool(f.get("parking_enrichment")) for f in features)))
        .replace("__CLASSIFIED_COUNT__", str(sum(bool(f["matched_catalog_refs"]) for f in features)))
        .replace("__UNCLASSIFIED_COUNT__", str(sum(not f["matched_catalog_refs"] for f in features)))
        .replace("__OSM_LOCAL_MANIFEST__", osm_manifest)
        .replace("__BUILDING_MANIFEST__", building_manifest)
        .replace("__OSM_DATA_SOURCE__", osm_data_source)
        .replace("__COMMERCIAL_POINTS__", commercial_points)
        .replace("__PAYLOAD__", payload)
        .replace("__ENRICHED_REPORT__", enriched_report)
        .replace("__LOADING_RIBBON_ANIMATION__", loading_ribbon_animation)
        .replace("__XLSX_LIBRARY__", xlsx_library)
        .replace("__INVENTORY_MAP_CONTROLS__", map_controls)
        .replace("__MAP_PRINT__", map_print)
    )
    args.out.write_text(page, encoding="utf-8")
    print("Mapa ulozena.")


if __name__ == "__main__":
    main()
