#!/usr/bin/env python3
"""Refresh school enrollment and social-service capacity snapshots from public sources."""

from __future__ import annotations

import argparse
import csv
import html
from html.parser import HTMLParser
import json
import re
import time
import unicodedata
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date, datetime, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from threading import Lock
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen


ROOT = Path(__file__).resolve().parent
REGISTRY_DIR = ROOT / "registries"
SCHOOL_OUTPUT = REGISTRY_DIR / "jakouskolu_jihomoravsky.csv"
SCHOOL_CACHE = REGISTRY_DIR / ".jakouskolu_jihomoravsky.cache.jsonl"
SOCIAL_OUTPUT = REGISTRY_DIR / "omi_osp_social_service_capacities.csv"
INTERNET_SOURCES = ROOT / "capacity_internet_sources.json"
SCHOOL_BASE_URL = "https://jakouskolu.cz"
SCHOOL_REGION_URL = SCHOOL_BASE_URL + "/schools/jihomoravsky-kraj"
MPSV_URL = "https://data.mpsv.cz/od/soubory/rpss/rpss.json"
OMI_LAYER_URL = (
    "https://gis.brno.cz/ags1/rest/services/OMI/"
    "OMI_OSP_socialni_sluzby_b/FeatureServer/0"
)
OMI_DATASET_URL = "https://data.brno.cz/datasets/59fd0ba6656043ae9f8fd581e691599e/explore"
SCHOOL_TYPES = {"A00", "B00", "C00", "D00", "E00", "F10"}
DISTRICTS = (
    "blansko",
    "brno-mesto",
    "brno-venkov",
    "breclav",
    "hodonin",
    "vyskov",
    "znojmo",
)
SCHOOL_REQUEST_GAP_SECONDS = 1.0
_school_request_lock = Lock()
_last_school_request_at = 0.0
USER_SOCIAL_OVERRIDES = {
    "22": {
        "capacity": 12,
        "capacity_type": "krizová pomoc",
        "ref": "SOCIAL_CRISIS_SERVICES",
        "source": "Oficiální web Krizového centra pro děti a dospívající",
        "source_url": "https://www.krizovecentrum.cz",
        "note": "Šest dvoulůžkových pokojů, celkem 12 lůžek.",
    },
    "12": {
        "capacity": 50,
        "capacity_type": "noclehárna",
        "ref": "SOCIAL_NIGHT_SHELTER",
        "source": "Centrum sociálních služeb Brno; uživatelem potvrzeno 50 lůžek",
        "source_url": (
            "https://css.brno.cz/sluzby-pro-osoby-v-krizi/"
            "kde-sluzby-poskytujeme/dsp-podnasepni/nocleharna"
        ),
        "note": "Uživatel potvrdil 50 lůžek; MPSV kapacitu uvádí jako klienty.",
    },
    "30": {
        "capacity": 17.5,
        "capacity_type": "azylový dům",
        "ref": "SOCIAL_CRISIS_SERVICES",
        "source": "RPSS MPSV; společná kapacita 35 lůžek rozdělena rovnoměrně",
        "source_url": MPSV_URL,
        "note": "Půlka společných 35 lůžek pro Azylový dům pro mladistvé.",
    },
    "31": {
        "capacity": 17.5,
        "capacity_type": "azylový dům",
        "ref": "SOCIAL_CRISIS_SERVICES",
        "source": "RPSS MPSV; společná kapacita 35 lůžek rozdělena rovnoměrně",
        "source_url": MPSV_URL,
        "note": "Půlka společných 35 lůžek pro Azylový dům pro mladé dospělé.",
    },
    "49": {
        "capacity": 50,
        "capacity_type": "noclehárna",
        "ref": "SOCIAL_NIGHT_SHELTER",
        "source": "Městské středisko krizové sociální pomoci; uživatelem potvrzeno 50 lůžek",
        "source_url": MPSV_URL,
        "note": "Uživatel potvrdil 50 lůžek; MPSV kapacitu uvádí jako klienty.",
    },
    "141": {
        "capacity": 15,
        "capacity_type": "chráněné bydlení",
        "ref": "SOCIAL_DISABILITY_SERVICES",
        "source": "RPSS MPSV; kapacita 15 lůžek potvrzena uživatelem",
        "source_url": MPSV_URL,
        "note": "Přiřazeno ke konkrétní lokalitě OMI OSP Liga vozíčkářů.",
    },
    "224": {
        "capacity": 60,
        "capacity_type": "týdenní stacionář",
        "ref": "SOCIAL_AMBULATORY_SOCIAL_CARE",
        "source": "RPSS MPSV",
        "source_url": MPSV_URL,
        "note": "Kapacita týdenního stacionáře; v mapě vedena v ambulantní skupině.",
    },
    "237": {
        "capacity": 18,
        "capacity_type": "chráněné bydlení",
        "ref": "SOCIAL_DISABILITY_SERVICES",
        "source": "RPSS MPSV; lokalita přiřazena podle OMI OSP / Data.Brno",
        "source_url": MPSV_URL,
        "note": "Kapacita služby Domov pro mne přiřazena k adrese uvedené v OMI OSP.",
    },
}
SUPPLEMENTAL_SOCIAL_FACILITIES = (
    {
        "omi_objectid": "external:chovanek",
        "address_code": "",
        "facility_name": "Chovánek – dětské centrum rodinného typu",
        "service_name": "dětské centrum rodinného typu",
        "service_category": "ambulantní sociální služby",
        "data_brno_service_id": "",
        "mpsv_service_id": "",
        "mpsv_provider": "Chovánek – dětské centrum rodinného typu, příspěvková organizace",
        "mpsv_facility": "Chovánek – dětské centrum rodinného typu",
        "mpsv_active": "true",
        "mpsv_address_codes": "40790410",
        "mpsv_service_location_count": "1",
        "mpsv_capacity_scope": "single_service_location",
        "mpsv_capacity_beds": "",
        "mpsv_capacity_clients": "",
        "mpsv_capacity_contacts": "",
        "mpsv_capacity_interventions": "",
        "mpsv_capacity_details": "[]",
        "data_brno_beds": "[]",
        "data_brno_description": "",
        "web_capacity": "",
        "web_capacity_source": "",
        "web_capacity_url": "",
        "map_capacity": "20",
        "map_capacity_unit": "dětí",
        "map_capacity_type": "dětské centrum rodinného typu",
        "map_capacity_ref": "SOCIAL_AMBULATORY_SOCIAL_CARE",
        "map_capacity_source": "Oficiální web Chovánek",
        "map_capacity_url": "https://www.chovanek.cz",
        "capacity_allocation_note": "Přechodný domov pro 20 dětí; údaj z oficiálního webu.",
        "latitude": "49.2207343",
        "longitude": "16.5071160",
    },
    {
        "omi_objectid": "external:klokanek-brno",
        "address_code": "",
        "facility_name": "Klokánek Brno",
        "service_name": "zařízení pro děti vyžadující okamžitou pomoc",
        "service_category": "specifická krizová pomoc",
        "data_brno_service_id": "",
        "mpsv_service_id": "",
        "mpsv_provider": "Fond ohrožených dětí",
        "mpsv_facility": "Klokánek Brno",
        "mpsv_active": "true",
        "mpsv_address_codes": "",
        "mpsv_service_location_count": "1",
        "mpsv_capacity_scope": "single_service_location",
        "mpsv_capacity_beds": "",
        "mpsv_capacity_clients": "",
        "mpsv_capacity_contacts": "",
        "mpsv_capacity_interventions": "",
        "mpsv_capacity_details": "[]",
        "data_brno_beds": "[]",
        "data_brno_description": "",
        "web_capacity": "",
        "web_capacity_source": "",
        "web_capacity_url": "",
        "map_capacity": "16",
        "map_capacity_unit": "dětí",
        "map_capacity_type": "zařízení pro děti vyžadující okamžitou pomoc",
        "map_capacity_ref": "SOCIAL_CRISIS_SERVICES",
        "map_capacity_source": "Oficiální web Klokánek Brno",
        "map_capacity_url": "https://fod.cz/klokanky/brno/",
        "capacity_allocation_note": "Doplněno z oficiálního webu; zařízení není v OMI OSP.",
        "latitude": "49.2074987",
        "longitude": "16.6825407",
    },
)
SOCIAL_FIELDS = (
    "omi_objectid",
    "address_code",
    "facility_name",
    "service_name",
    "service_category",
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
    "mpsv_capacity_details",
    "data_brno_beds",
    "data_brno_description",
    "web_capacity",
    "web_capacity_source",
    "web_capacity_url",
    "map_capacity",
    "map_capacity_unit",
    "map_capacity_type",
    "map_capacity_ref",
    "map_capacity_source",
    "map_capacity_url",
    "capacity_allocation_note",
    "latitude",
    "longitude",
)
SCHOOL_FIELDS = (
    "type_code",
    "izo",
    "school_name",
    "short_name",
    "street",
    "house_number",
    "orientation_number",
    "municipality",
    "district",
    "postcode",
    "current_students",
    "student_count_label",
    "school_year",
    "source",
    "source_url",
    "scraped_at",
)


class PageTextParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self.links: list[str] = []
        self.heading_depth = 0
        self.heading_text: list[str] = []
        self.headings: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag in {"p", "div", "br", "li", "tr", "h1", "h2", "h3", "h4", "section"}:
            self.parts.append("\n")
        if tag == "h1":
            self.heading_depth += 1
        if tag == "a":
            href = dict(attrs).get("href")
            if href and re.match(r"^/school/\d+/", href):
                self.links.append(href.split("?", 1)[0].split("#", 1)[0].rstrip("/"))

    def handle_endtag(self, tag: str) -> None:
        if tag in {"p", "div", "br", "li", "tr", "h1", "h2", "h3", "h4", "section"}:
            self.parts.append("\n")
        if tag == "h1" and self.heading_depth:
            self.heading_depth -= 1
            heading = " ".join("".join(self.heading_text).split())
            if heading:
                self.headings.append(heading)
            self.heading_text.clear()

    def handle_data(self, data: str) -> None:
        self.parts.append(data)
        if self.heading_depth:
            self.heading_text.append(data)


def fetch_bytes(url: str, timeout: int = 45) -> bytes:
    global _last_school_request_at
    request = Request(
        url,
        headers={
            "User-Agent": "Mozilla/5.0 (compatible; BrnoCapacityResearch/1.0)",
            "Accept": "text/html,application/json,*/*",
        },
    )
    last_error: Exception | None = None
    for attempt in range(5):
        if "jakouskolu.cz" in url:
            with _school_request_lock:
                wait = SCHOOL_REQUEST_GAP_SECONDS - (
                    time.monotonic() - _last_school_request_at
                )
                if wait > 0:
                    time.sleep(wait)
                _last_school_request_at = time.monotonic()
        try:
            with urlopen(request, timeout=timeout) as response:
                if response.status < 200 or response.status >= 300:
                    raise RuntimeError(f"HTTP {response.status} for {url}")
                return response.read()
        except HTTPError as error:
            last_error = error
            retry_after = error.headers.get("Retry-After")
            should_retry = error.code in {429, 500, 502, 503, 504} and attempt < 4
            error.close()
            if not should_retry:
                break
            delay = min(60.0, 2.0 ** (attempt + 1))
            if retry_after:
                try:
                    delay = max(delay, float(retry_after))
                except ValueError:
                    try:
                        retry_at = parsedate_to_datetime(retry_after)
                        delay = max(
                            delay,
                            (retry_at - datetime.now(retry_at.tzinfo)).total_seconds(),
                        )
                    except (TypeError, ValueError, OverflowError):
                        pass
            time.sleep(max(0.0, delay))
        except (URLError, TimeoutError, OSError, RuntimeError) as error:
            last_error = error
            if attempt < 4:
                time.sleep(min(30.0, 2.0 ** (attempt + 1)))
    raise RuntimeError(f"Unable to fetch {url}: {last_error}") from last_error


def fetch_text(url: str) -> str:
    return fetch_bytes(url).decode("utf-8", errors="replace")


def parse_page(url: str) -> tuple[str, list[str], list[str]]:
    source = fetch_text(url)
    source = re.sub(r"<(script|style)\b[^>]*>.*?</\1>", " ", source, flags=re.I | re.S)
    parser = PageTextParser()
    parser.feed(source)
    text = html.unescape("".join(parser.parts))
    lines = [re.sub(r"\s+", " ", line).strip() for line in text.splitlines()]
    return "\n".join(line for line in lines if line), parser.links, parser.headings


def normalize_text(value: object) -> str:
    normalized = unicodedata.normalize("NFKD", str(value or ""))
    return "".join(character for character in normalized if not unicodedata.combining(character)).casefold()


def route_izo(path: str) -> str:
    match = re.match(r"^/school/(\d+)/", path)
    return match.group(1) if match else ""


def parse_school_page(path: str, scraped_at: str) -> tuple[dict[str, str], list[str]]:
    url = SCHOOL_BASE_URL + path
    text, links, headings = parse_page(url)
    flattened = re.sub(r"\s+", " ", text)

    def labeled_value(pattern: str) -> str:
        match = re.search(pattern, flattened, re.I)
        return match.group(1).strip() if match else ""

    type_code = labeled_value(r"Kód typu\s+([A-Z]\d\d)\b")
    izo = labeled_value(r"\bIZO\s+(\d{6,})\b") or route_izo(path)
    student_match = re.search(
        r"\bPočet\s+(dětí|žáků|studentů)\s+([\d\s\u00a0]+)",
        flattened,
        re.I,
    )
    students = ""
    student_label = ""
    if student_match:
        student_label = "Počet " + student_match.group(1).lower()
        digits = re.sub(r"\D", "", student_match.group(2))
        students = digits if digits else ""

    school_year_match = re.search(r"školní rok\s+(\d{4}/\d{4})", flattened, re.I)
    school_year = school_year_match.group(1) if school_year_match else ""

    address_lines = text.splitlines()
    street_line = postcode_line = district_line = ""
    for index, line in enumerate(address_lines):
        if line.casefold() != "adresa":
            continue
        for candidate in address_lines[index + 1:index + 5]:
            if re.match(r"^\d{3}\s?\d{2}\s+", candidate):
                postcode_line = candidate
                break
        if postcode_line:
            position = address_lines.index(postcode_line, index + 1)
            street_line = address_lines[position - 1] if position > index + 1 else ""
            district_line = address_lines[position + 1] if position + 1 < len(address_lines) else ""
            if "jihomoravský kraj" in district_line.casefold():
                break
            postcode_line = ""
    street = street_line
    house_number = ""
    orientation_number = ""
    address_match = re.match(r"^(.*?)[,\s]+(\d+[A-Za-z]?)(?:/(\d+[A-Za-z]?))?$", street_line)
    if address_match:
        street = address_match.group(1).strip()
        house_number = address_match.group(2)
        orientation_number = address_match.group(3) or ""
    postcode_match = re.match(r"^(\d{3}\s?\d{2})\s+(.+)$", postcode_line)
    postcode = postcode_match.group(1).replace(" ", "") if postcode_match else ""
    municipality = postcode_match.group(2).strip() if postcode_match else ""
    district = district_line.split(",", 1)[0].strip() if "jihomoravský kraj" in district_line.casefold() else ""
    school_name = headings[0] if headings else ""

    if not type_code or not izo:
        raise ValueError(f"School identity missing on {url}: IZO={izo!r}, type={type_code!r}")

    record = {
        "type_code": type_code,
        "izo": izo,
        "school_name": school_name,
        "short_name": school_name,
        "street": street,
        "house_number": house_number,
        "orientation_number": orientation_number,
        "municipality": municipality,
        "district": district,
        "postcode": postcode,
        "current_students": students,
        "student_count_label": student_label,
        "school_year": school_year,
        "source": "JakouŠkolu.cz · aktuální počet dětí/žáků podle statistik MŠMT",
        "source_url": url,
        "scraped_at": scraped_at,
    }
    return record, links


def fetch_school_snapshot() -> list[dict[str, str]]:
    district_paths: set[str] = set()
    for district in DISTRICTS:
        page = f"{SCHOOL_REGION_URL}/{district}"
        source = fetch_text(page)
        district_paths.update(
            match.group(1).rstrip("/")
            for match in re.finditer(r'href=["\'](/school/\d+/[^"\'?#]+)', source)
        )
    if not district_paths:
        raise RuntimeError("The JakouŠkolu district pages contained no school links.")

    scraped_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
    records: dict[tuple[str, str], dict[str, str]] = {}
    related_paths: set[str] = set()
    failures: list[str] = []
    cached_pages: dict[str, tuple[dict[str, str], list[str]]] = {}
    if SCHOOL_CACHE.is_file():
        with SCHOOL_CACHE.open(encoding="utf-8") as cache_file:
            for line_number, line in enumerate(cache_file, start=1):
                cached = json.loads(line)
                path = cached.get("path")
                record = cached.get("record")
                links = cached.get("links")
                if not isinstance(path, str) or not isinstance(record, dict) \
                        or not isinstance(links, list):
                    raise ValueError(f"Invalid JakouŠkolu cache entry on line {line_number}.")
                cached_pages[path] = (record, links)

    def store_page(path: str, record: dict[str, str], links: list[str]) -> None:
        record = dict(record)
        record["scraped_at"] = scraped_at
        if record["type_code"] in SCHOOL_TYPES:
            key = (record["type_code"], record["izo"])
            current = records.get(key)
            if current is None or (
                not current["current_students"] and record["current_students"]
            ):
                records[key] = record
        related_paths.update(
            link for link in links
            if link != path and link.rsplit("/", 1)[-1] == path.rsplit("/", 1)[-1]
        )

    def fetch_batch(paths: list[str]) -> None:
        remaining_paths = []
        for path in paths:
            cached = cached_pages.get(path)
            if cached:
                store_page(path, *cached)
            else:
                remaining_paths.append(path)
        if not remaining_paths:
            return
        with ThreadPoolExecutor(max_workers=2) as executor:
            futures = {
                executor.submit(parse_school_page, path, scraped_at): path
                for path in remaining_paths
            }
            completed = 0
            for future in as_completed(futures):
                path = futures[future]
                try:
                    record, links = future.result()
                except Exception as error:
                    failures.append(f"{path}: {error}")
                    continue
                cached_pages[path] = (record, links)
                with SCHOOL_CACHE.open("a", encoding="utf-8") as cache_file:
                    cache_file.write(json.dumps(
                        {"path": path, "record": record, "links": links},
                        ensure_ascii=False,
                        separators=(",", ":"),
                    ) + "\n")
                store_page(path, record, links)
                completed += 1
                if completed % 100 == 0:
                    print(
                        "JakouŠkolu detail pages processed: "
                        f"{completed}/{len(remaining_paths)}",
                        flush=True,
                    )

    initial_paths = sorted(district_paths)
    fetch_batch(initial_paths)
    missing_related = sorted(related_paths - district_paths)
    if missing_related:
        fetch_batch(missing_related)
    if failures:
        raise RuntimeError(
            f"JakouŠkolu fetch failed for {len(failures)} school pages; "
            f"first errors: {' | '.join(failures[:5])}"
        )
    rows = sorted(records.values(), key=lambda row: (row["district"], row["type_code"], row["school_name"]))
    if len(rows) < 1000:
        raise RuntimeError(f"JakouŠkolu snapshot unexpectedly small: {len(rows)} schools.")
    SCHOOL_CACHE.unlink(missing_ok=True)
    return rows


def parse_number(value: object) -> int | float | None:
    text = str(value or "").replace("\u00a0", "").replace(" ", "").replace(",", ".")
    if not text:
        return None
    match = re.search(r"-?\d+(?:\.\d+)?", text)
    if not match:
        return None
    value_number = float(match.group())
    return int(value_number) if value_number.is_integer() else value_number


def arcgis_social_features() -> list[dict]:
    fields = (
        "objectid_1,adresa_kod,id_sluzby,nazev_zarizeni,"
        "sluzba,sluzby_kategorie,popis"
    )
    query = urlencode({
        "where": "1=1",
        "outFields": fields,
        "returnGeometry": "false",
        "resultRecordCount": "1000",
        "f": "json",
    })
    payload = json.loads(fetch_bytes(OMI_LAYER_URL + "/query?" + query))
    if payload.get("error"):
        raise RuntimeError(f"OMI OSP query failed: {payload['error']}")
    features = payload.get("features")
    if not isinstance(features, list) or payload.get("exceededTransferLimit"):
        raise RuntimeError("OMI OSP query did not return a complete feature list.")
    return [feature.get("attributes") or {} for feature in features]


def mpsv_records() -> dict[str, dict]:
    payload = json.loads(fetch_bytes(MPSV_URL))
    rows = payload.get("polozky")
    if not isinstance(rows, list):
        raise RuntimeError("MPSV RPSS response has no 'polozky' list.")
    return {
        str(row.get("identifikator") or "").strip(): row
        for row in rows
        if str(row.get("identifikator") or "").strip()
    }


def base_service_id(value: object) -> str:
    return re.sub(r"_\d+$", "", str(value or "").strip())


def extract_mpsv_capacity(record: dict | None) -> tuple[dict[str, int | float], list[dict]]:
    totals: dict[str, int | float] = {}
    details: list[dict] = []
    if not record:
        return totals, details
    for form in record.get("formy") or []:
        form_name = (
            form.get("formaPoskytovani", {}).get("nazev")
            if isinstance(form.get("formaPoskytovani"), dict)
            else form.get("nazev", "")
        )
        for capacity in form.get("kapacity") or []:
            capacity_type = str(
                (capacity.get("typ") or {}).get("id") or ""
            ).rsplit("/", 1)[-1].casefold()
            number = parse_number(capacity.get("pocet"))
            if not capacity_type or number is None:
                continue
            details.append({
                "type": capacity_type,
                "value": number,
                "form": str(form_name or ""),
            })
            totals[capacity_type] = max(totals.get(capacity_type, number), number)
    return totals, details


def mpsv_addresses(record: dict | None) -> list[str]:
    if not record:
        return []
    return sorted({
        str((item.get("adresa") or {}).get("kodAdresnihoMista") or "").strip()
        for item in record.get("kontaktniAdresy") or []
        if str((item.get("adresa") or {}).get("kodAdresnihoMista") or "").strip()
    })


def mpsv_name(value: object) -> str:
    if isinstance(value, dict):
        return str(value.get("nazev") or value.get("name") or "")
    if isinstance(value, list):
        return "; ".join(mpsv_name(item) for item in value)
    return str(value or "")


def data_brno_bed_details(description: object) -> list[dict]:
    clean = html.unescape(re.sub(r"<[^>]*>", " ", str(description or "")))
    folded = normalize_text(clean)
    details = []
    for match in re.finditer(
        r"pocet\s+luzek\s*([^:;,.]{0,100})\s*:\s*([\d\s\u00a0]+)",
        folded,
    ):
        number = parse_number(match.group(2))
        if number is not None:
            details.append({"type": match.group(1).strip(), "value": number})
    return details


def social_capacity_type(service_name: object, category: object, facility_name: object) -> str:
    service = normalize_text(service_name)
    if "domov se zvlastnim rezimem" in service:
        return "domov se zvláštním režimem"
    if "domov pro seniory" in service:
        return "domov pro seniory"
    text = normalize_text(" ".join(map(str, (service_name, category, facility_name))))
    if "domov pro seniory" in text or "domov se zvlastnim rezimem" in text:
        return "domov pro seniory" if "domov pro seniory" in text else "domov se zvláštním režimem"
    if "domov pro osoby se zdravotnim postizenim" in text:
        return "domov pro osoby se zdravotním postižením"
    if "chranene bydleni" in text:
        return "chráněné bydlení"
    if "nocleharna" in text:
        return "noclehárna"
    if "azylovy dum" in text:
        return "azylový dům"
    if "dum na pul cesty" in text:
        return "dům na půl cesty"
    if "tydenni stacionar" in text:
        return "týdenní stacionář"
    if "nizkoprah" in text:
        return "nízkoprahové zařízení pro děti a mládež"
    if "centrum dennich sluzeb" in text:
        return "centrum denních služeb"
    if "denni stacionar" in text:
        return "denní stacionář"
    if "zarizeni pro deti vyzadujici okamzitou pomoc" in text:
        return "zařízení pro děti vyžadující okamžitou pomoc"
    service = str(service_name or "").strip()
    if service:
        return service
    category = str(category or "").strip()
    return category


def is_ambulatory_capacity_placeholder(
    capacity: float | int | None,
    ref: str,
    service_text: str,
    has_bed_description: bool,
) -> bool:
    normalized = normalize_text(service_text)
    return (
        capacity == 1
        and not has_bed_description
        and ref == "SOCIAL_AMBULATORY_SOCIAL_CARE"
        and (
            "odborne socialni poradenstvi" in normalized
            or "poradenstvi" in normalized
        )
    )


def social_capacity_ref(
    capacity_type: str,
    service_name: object = "",
    category: object = "",
    facility_name: object = "",
) -> str:
    text = normalize_text(" ".join(map(str, (capacity_type, service_name, category, facility_name))))
    if "domov pro seniory" in text or "domov se zvlastnim rezimem" in text:
        return "VYB_06B"
    if "domov pro osoby se zdravotnim postizenim" in text or "chranene bydleni" in text:
        return "SOCIAL_DISABILITY_SERVICES"
    if "nocleharna" in text:
        return "SOCIAL_NIGHT_SHELTER"
    if (
        "azylovy dum" in text
        or "krizova pomoc" in text
        or "zarizeni pro deti vyzadujici okamzitou pomoc" in text
        or "intervencni centrum" in text
    ):
        return "SOCIAL_CRISIS_SERVICES"
    if "dum na pul cesty" in text:
        return "SOCIAL_HALFWAY_HOUSE"
    if "nizkoprah" in text:
        return "SOCIAL_LOW_THRESHOLD_DAY_CENTER"
    if "centrum dennich sluzeb" in text or "denni stacionar" in text:
        return "VYB_06A"
    if (
        "odlehcovaci sluzba" in text
        or "tydenni stacionar" in text
        or "pecovatelska sluzba" in text
        or "terenni program" in text
        or "odborne socialni poradenstvi" in text
        or "sluzba nasledne pece" in text
        or "stredisko osobni hygieny" in text
        or "zdravotni osetrovatelska pece" in text
        or "socialne terapeuticka dilna" in text
        or "detske centrum rodinneho typu" in text
        or "chovanek" in text
        or "jidlo" in text
        or "satnik" in text
        or "senior bus" in text
        or "system tisnoveho volani" in text
        or "socialni rehabilitace" in text
        or "podpora samostatneho bydleni" in text
        or "ambulantni socialni sluzby" in text
        or "terenni socialni sluzby" in text
        or "podpora sobestacnosti" in text
        or "sluzby pro deti a rodiny" in text
        or "poradenstvi" in text
        or "zavislosti" in text
        or "oblast nasili" in text
        or "specificke sluzby pro lidi bez pristresi" in text
    ):
        return "SOCIAL_AMBULATORY_SOCIAL_CARE"
    return ""


def social_web_sources() -> list[dict]:
    if not INTERNET_SOURCES.is_file():
        return []
    payload = json.loads(INTERNET_SOURCES.read_text(encoding="utf-8"))
    return payload.get("social") or []


def social_snapshot() -> list[dict[str, str]]:
    omi_rows = arcgis_social_features()
    mpsv_by_id = mpsv_records()
    service_rows: dict[str, list[dict]] = {}
    for row in omi_rows:
        base_id = base_service_id(row.get("id_sluzby"))
        if base_id:
            service_rows.setdefault(base_id, []).append(row)
    scraped_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
    results: list[dict[str, str]] = []
    web_sources = social_web_sources()
    for row in omi_rows:
        object_id = str(row.get("objectid_1") or "").strip()
        address_code = str(row.get("adresa_kod") or "").strip()
        service_id = str(row.get("id_sluzby") or "").strip()
        base_id = base_service_id(service_id)
        mpsv = mpsv_by_id.get(base_id)
        capacities, details = extract_mpsv_capacity(mpsv)
        addresses = mpsv_addresses(mpsv)
        service_locations = service_rows.get(base_id, [])
        distinct_addresses = {
            str(item.get("adresa_kod") or "").strip()
            for item in service_locations
            if str(item.get("adresa_kod") or "").strip()
        }
        location_count = max(1, len(service_locations))
        data_beds = data_brno_bed_details(row.get("popis"))
        service_type = social_capacity_type(
            row.get("sluzba"), row.get("sluzby_kategorie"), row.get("nazev_zarizeni")
        )
        ref = social_capacity_ref(
            service_type,
            row.get("sluzba"),
            row.get("sluzby_kategorie"),
            row.get("nazev_zarizeni"),
        )
        capacity = None
        capacity_unit = ""
        capacity_source = ""
        capacity_url = ""
        note = ""
        allocation = "service_total"
        if data_beds and ref:
            capacity = sum(item["value"] for item in data_beds)
            capacity_unit = "lůžka"
            capacity_source = "OMI OSP / Data.Brno – kapacita uvedená v popisu"
            capacity_url = OMI_DATASET_URL
            allocation = "facility_description"
        elif ref:
            for unit, capacity_key in (
                ("lůžka", "luzka"),
                ("klientů", "klient"),
                ("kontaktů", "kontakt"),
                ("intervencí", "interv"),
            ):
                if capacities.get(capacity_key) is not None:
                    capacity = capacities[capacity_key]
                    capacity_unit = unit
                    break
        # Some MPSV records for counseling and object-only services contain
        # an incidental "1" in the client/contact field. It is a location or
        # record count, not a verified client capacity.
        service_text = normalize_text(
            " ".join((
                str(row.get("sluzba") or ""),
                str(row.get("sluzby_kategorie") or ""),
                str(row.get("nazev_zarizeni") or ""),
            ))
        )
        if is_ambulatory_capacity_placeholder(
            capacity,
            ref,
            service_text,
            bool(data_beds),
        ):
            capacity = None
            capacity_unit = ""
            capacity_source = ""
            capacity_url = ""
        if capacity is not None and ref:
            if location_count > 1:
                capacity = capacity / location_count
                allocation = "equal_split_across_omi_locations"
                note = f"MPSV service total divided across {location_count} OMI locations."
            else:
                allocation = "single_omi_location"
            capacity_source = "Registr poskytovatelů sociálních služeb MPSV"
            capacity_url = MPSV_URL

        override = USER_SOCIAL_OVERRIDES.get(object_id)
        if override:
            capacity = override["capacity"]
            capacity_unit = override.get("unit", "lůžka")
            service_type = override["capacity_type"]
            ref = override["ref"]
            capacity_source = override["source"]
            capacity_url = override["source_url"]
            note = override["note"]
            allocation = "user_confirmed_correction"

        web_capacity = ""
        web_capacity_source = ""
        web_capacity_url = ""
        name = str(row.get("nazev_zarizeni") or "")
        normalized_name = normalize_text(name)
        web_matches = [
            source for source in web_sources
            if normalize_text(source.get("facility_contains"))
            and normalize_text(source.get("facility_contains")) in normalized_name
        ]
        if len(web_matches) == 1:
            web_capacity = str(web_matches[0].get("capacity") or "")
            web_capacity_source = str(web_matches[0].get("source") or "")
            web_capacity_url = str(web_matches[0].get("source_url") or "")
            if capacity is None and ref:
                capacity = parse_number(web_capacity)
                capacity_unit = "lůžka"
                capacity_source = web_capacity_source
                capacity_url = web_capacity_url
                allocation = "internet_research_capacity"
                note = "Doplněno z ověřeného internetového zdroje."

        active_until = str((mpsv or {}).get("datumPoskytovaniDo") or "")
        is_active = not active_until or active_until >= date.today().isoformat()
        capacities_text = json.dumps(details, ensure_ascii=False, separators=(",", ":"))
        result = {
            "omi_objectid": object_id,
            "address_code": address_code,
            "facility_name": name,
            "service_name": str(row.get("sluzba") or ""),
            "service_category": str(row.get("sluzby_kategorie") or ""),
            "data_brno_service_id": service_id,
            "mpsv_service_id": str((mpsv or {}).get("identifikator") or ""),
            "mpsv_provider": mpsv_name((mpsv or {}).get("poskytovatel")),
            "mpsv_facility": mpsv_name((mpsv or {}).get("zarizeni")),
            "mpsv_active": str(bool(mpsv) and is_active).lower(),
            "mpsv_address_codes": ",".join(addresses),
            "mpsv_service_location_count": str(location_count),
            "mpsv_capacity_scope": (
                "shared_service_total" if location_count > 1 else "single_service_location"
            ),
            "mpsv_capacity_beds": str(capacities.get("luzka", "")),
            "mpsv_capacity_clients": str(capacities.get("klient", "")),
            "mpsv_capacity_contacts": str(capacities.get("kontakt", "")),
            "mpsv_capacity_interventions": str(capacities.get("interv", "")),
            "mpsv_capacity_details": capacities_text,
            "data_brno_beds": json.dumps(data_beds, ensure_ascii=False, separators=(",", ":")),
            "data_brno_description": str(row.get("popis") or ""),
            "web_capacity": web_capacity,
            "web_capacity_source": web_capacity_source,
            "web_capacity_url": web_capacity_url,
            "map_capacity": "" if capacity is None else str(capacity),
            "map_capacity_unit": capacity_unit,
            "map_capacity_type": service_type,
            "map_capacity_ref": ref if capacity is not None else "",
            "map_capacity_source": capacity_source,
            "map_capacity_url": capacity_url,
            "capacity_allocation_note": note or allocation,
            "latitude": "",
            "longitude": "",
        }
        results.append(result)
    results.extend(SUPPLEMENTAL_SOCIAL_FACILITIES)
    return results


def write_csv(path: Path, fields: tuple[str, ...], rows: list[dict[str, str]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary_path = path.with_suffix(path.suffix + ".tmp")
    with temporary_path.open("w", encoding="utf-8-sig", newline="") as output:
        writer = csv.DictWriter(output, fieldnames=fields, delimiter=";", extrasaction="ignore")
        writer.writeheader()
        writer.writerows(rows)
    temporary_path.replace(path)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--schools-only", action="store_true")
    group.add_argument("--social-only", action="store_true")
    args = parser.parse_args()
    summary: dict[str, object] = {}
    if not args.social_only:
        schools = fetch_school_snapshot()
        write_csv(SCHOOL_OUTPUT, SCHOOL_FIELDS, schools)
        summary["schools"] = {
            "records": len(schools),
            "with_current_students": sum(bool(row["current_students"]) for row in schools),
            "students_total": sum(int(row["current_students"] or 0) for row in schools),
            "by_type": {
                code: sum(row["type_code"] == code for row in schools)
                for code in sorted({row["type_code"] for row in schools})
            },
            "output": str(SCHOOL_OUTPUT),
        }
    if not args.schools_only:
        social = social_snapshot()
        write_csv(SOCIAL_OUTPUT, SOCIAL_FIELDS, social)
        summary["social"] = {
            "omi_records": len(social),
            "with_mpsv_service": sum(bool(row["mpsv_service_id"]) for row in social),
            "with_mpsv_capacity": sum(bool(row["mpsv_capacity_details"] != "[]") for row in social),
            "with_map_capacity": sum(bool(row["map_capacity"]) for row in social),
            "output": str(SOCIAL_OUTPUT),
        }
    print(json.dumps(summary, ensure_ascii=True, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
