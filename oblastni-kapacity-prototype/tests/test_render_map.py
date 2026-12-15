import csv
import json
import tempfile
import unittest
from pathlib import Path

from render_map import (
    LOADING_RIBBON_ANIMATION,
    _clean_capacity_payload,
    load_enriched_feature_report,
    load_healthcare_registry,
    load_inline_script,
    load_school_capacity_catalog,
    load_social_service_capacity_catalog,
    render_inventory_row,
    capacity_unit,
    school_refs_for_type,
)
from capacity_policy import reserve_conversion
from validate_district_capacity_propagation import normalize


ROOT = Path(__file__).resolve().parents[1]

class TemplateAssetTests(unittest.TestCase):
    def test_inventory_animation_is_limited_to_default_and_place_search(self):
        controls = (Path(__file__).resolve().parents[1] / "inventory-map-controls.js").read_text(
            encoding="utf-8"
        )
        self.assertIn("async function refreshInventory({showLoading = false} = {})", controls)
        self.assertIn("if (showLoading) startOsmLoadingAnimation();", controls)
        boundary_refresh = controls.split(
            "window.scheduleBoundaryInventoryRefresh = () => {", 1
        )[1].split("};", 1)[0]
        self.assertNotIn("startOsmLoadingAnimation", boundary_refresh)
        self.assertIn("refreshInventory({showLoading:true})", controls)

    def test_maximizing_nearby_analysis_opens_map_source_menu(self):
        host = (Path(__file__).resolve().parents[2] / "app.js").read_text(
            encoding="utf-8"
        )
        template = (Path(__file__).resolve().parents[1] / "export-map-template.html").read_text(
            encoding="utf-8"
        )
        self.assertIn('type: "open-source-menu"', host)
        self.assertIn('event.data.type === "open-source-menu"', template)
        self.assertIn('sourceMenuButton?.setAttribute("aria-expanded", "true")', template)

    def test_map_tiles_start_before_inventory_setup(self):
        template = (Path(__file__).resolve().parents[1] / "export-map-template.html").read_text(
            encoding="utf-8"
        )
        map_setup = template.split('const map = L.map("map"', 1)[1]
        self.assertLess(
            map_setup.index("map.fitBounds(payload.boundary"),
            map_setup.index("baseTiles.addTo(map)"),
        )
        self.assertLess(
            map_setup.index("baseTiles.addTo(map)"),
            map_setup.index("const inventoryAreas"),
        )

    def test_inline_scripts_cannot_close_their_html_script_element(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "asset.js"
            path.write_text('window.value="</script>";', encoding="utf-8")
            source = load_inline_script(path)

        self.assertEqual(source, 'window.value="<\\/script>";')

    def test_blurred_loading_animation_is_embeddable_in_standalone_map(self):
        source = load_inline_script(LOADING_RIBBON_ANIMATION)
        template = (Path(__file__).resolve().parents[1] / "export-map-template.html").read_text(
            encoding="utf-8"
        )

        self.assertIn("window.createLoadingRibbonAnimation", source)
        self.assertIn("__LOADING_RIBBON_ANIMATION__", template)
        self.assertNotIn("</script", source.lower())

    def test_loading_ribbons_render_in_worker_and_fade_with_opacity(self):
        source = load_inline_script(LOADING_RIBBON_ANIMATION)
        map_template = (Path(__file__).resolve().parents[1] / "export-map-template.html").read_text(
            encoding="utf-8"
        )
        app_styles = (Path(__file__).resolve().parents[2] / "styles.css").read_text(
            encoding="utf-8"
        )

        self.assertIn("transferControlToOffscreen", source)
        self.assertIn('type:"pause"', source)
        self.assertIn('type:"resume"', source)
        self.assertIn("workerRenderer.pause();", source)
        self.assertIn("workerRenderer.start();", source)
        self.assertIn("opacity .3s ease-out", map_template)
        self.assertIn("opacity .3s ease-out", app_styles)

    def test_all_osm_consumers_use_the_shared_local_first_source(self):
        template = (ROOT / "export-map-template.html").read_text(encoding="utf-8")
        controls = (ROOT / "inventory-map-controls.js").read_text(encoding="utf-8")
        source = (ROOT / "osm-data-source.js").read_text(encoding="utf-8")
        self.assertIn("window.loadOsmElements({", controls)
        self.assertIn("return window.loadOsmElements({", template)
        # Veřejné servery smí znát jediný soubor, jinak se opravy rozejdou.
        for text in (template, controls):
            self.assertNotIn("/api/interpreter", text)
        self.assertLess(source.index("if (coversAreas(areas))"),
                        source.index("await loadLive(queries"))
        self.assertIn("timestamp_osm_base", source)
        self.assertIn("7 * 24 * 60 * 60 * 1000", source)

    def test_host_page_can_supply_tiles_to_the_sandboxed_map(self):
        app = (ROOT.parent / "app.js").read_text(encoding="utf-8")
        source = (ROOT / "osm-data-source.js").read_text(encoding="utf-8")
        self.assertIn('type:"osm-tile-request"', source)
        self.assertIn('event.data.type === "osm-tile-request"', app)
        self.assertIn('type: "osm-tile"', app)

    def test_local_osm_data_cover_both_districts(self):
        manifest = json.loads((ROOT / "osm-data" / "manifest.json").read_text(encoding="utf-8"))
        for name, lat, lon in (
            ("Brno", 49.1951, 16.6068), ("Šlapanice", 49.1686, 16.7273),
            ("Tišnov", 49.3487, 16.4244), ("Ivančice", 49.1014, 16.3775),
            ("Židlochovice", 49.0395, 16.6188),
        ):
            key = f"{int(lon / manifest['tileLon'])}_{int(lat / manifest['tileLat'])}"
            with self.subTest(name=name):
                self.assertIn(key, manifest["coverage"])
                for kind in ("poi", "roads", "buildings"):
                    self.assertTrue((ROOT / "osm-data" / f"{kind}_{key}.js").is_file())

    def test_every_automatic_catalog_item_has_a_classification_rule(self):
        catalog = json.loads((ROOT / "equipment_catalog.json").read_text(encoding="utf-8"))
        controls = (ROOT / "inventory-map-controls.js").read_text(encoding="utf-8")
        covered = {"ZDRAVOTNICTVÍ A LÉKÁRENSKÁ PÉČE", "SOCIÁLNÍ SLUŽBY",
                   "SOCIÁLNÍ SLUŽBY A DOSTUPNÉ BYDLENÍ"}
        for item in catalog["items"]:
            if item["osm_status"] != "broad_candidate" or item["category"] in covered:
                continue
            with self.subTest(ref=item["ref"]):
                rules = item.get("osm_match_rules") or []
                self.assertTrue(rules or item["ref"].startswith(("VYB_02", "VYB_18")))
                for rule in rules:
                    self.assertIn(f'"{rule}"', controls)

    def test_cached_spatial_roads_are_clipped_to_current_selection(self):
        template = (Path(__file__).resolve().parents[1] / "export-map-template.html").read_text(
            encoding="utf-8"
        )
        cached_roads = template.split(
            "function getCachedSpatialRoads(includes, excludes) {", 1
        )[1].split("function mergeSpatialRoads", 1)[0]

        self.assertIn("clipSelectedLine(path, includes, excludes)", cached_roads)
        self.assertIn("if (!clippedPaths.length) return [];", cached_roads)


class SchoolCapacityCatalogTests(unittest.TestCase):
    def test_school_abbreviations_expand_to_registry_terms(self):
        self.assertEqual(
            normalize("MŠ Vackova"),
            "materska skola vackova",
        )
        self.assertEqual(
            normalize("ZŠ Palackého 68"),
            "zakladni skola palackeho 68",
        )
        self.assertEqual(
            normalize("ZUŠ Vítězslavy Kaprálové"),
            "zakladni umelecka skola vitezslavy kapralove",
        )

    def test_school_registry_location_types_map_to_inventory_refs(self):
        self.assertEqual(school_refs_for_type("A00"), ["VYB_01"])
        self.assertEqual(school_refs_for_type("B00"), ["VYB_02A", "VYB_02B"])
        self.assertEqual(school_refs_for_type("C00"), ["VYB_02C_1"])
        self.assertEqual(school_refs_for_type("F10"), ["VYB_02C_2"])

    def test_social_catalog_accepts_non_residential_service_types(self):
        template = (Path(__file__).resolve().parents[1] / "export-map-template.html").read_text(
            encoding="utf-8"
        )
        self.assertIn(
            '|| normalizeInventoryText(capacityRecord?.map_capacity_type || "")',
            template,
        )
        self.assertIn("splitDuplicateSocialCapacity(features)", template)
        self.assertIn('method:"distinctive_name"', template)

    def test_renderer_does_not_create_synthetic_school_locations(self):
        renderer = (Path(__file__).resolve().parents[1] / "render_map.py").read_text(
            encoding="utf-8"
        )
        self.assertNotIn("school_registry_geocoded", renderer)
        self.assertNotIn("SCHOOL_LOCATIONS_JSON", renderer)

    def test_address_only_osm_school_candidates_are_matched_without_synthetic_points(self):
        template = (Path(__file__).resolve().parents[1] / "export-map-template.html").read_text(
            encoding="utf-8"
        )
        controls = (Path(__file__).resolve().parents[1] / "inventory-map-controls.js").read_text(
            encoding="utf-8"
        )
        self.assertIn("const exactAddress = [...byAddress].filter", template)
        self.assertIn("if (!educationTypeCode(feature) && directMatches.length)", template)
        self.assertIn('nwr["addr:street"=', controls)

    def test_inventory_controls_use_embedded_catalog(self):
        controls = (Path(__file__).resolve().parents[1] / "inventory-map-controls.js").read_text(
            encoding="utf-8"
        )
        load_catalog = controls.split("function loadCatalog()", 1)[1].split(
            "function ensureCatalogRows", 1
        )[0]

        self.assertIn("payload?.equipment", load_catalog)
        self.assertIn("equipmentCatalogCount", load_catalog)
        self.assertNotIn("fetchJson", load_catalog)

    def test_map_payload_exposes_capacity_without_legacy_free_fields(self):
        payload = _clean_capacity_payload({
            "capacity": 100,
            "free_capacity": 90,
            "school_registry_matches": [{
                "capacity": 80,
                "free_capacity": 70,
                "capacity_status": "registered_capacity_used_as_model_free_capacity; occupancy_not_subtracted",
            }],
            "estimated_free_capacity": None,
        })

        self.assertEqual(payload["capacity"], 100)
        self.assertNotIn("free_capacity", payload)
        self.assertNotIn("estimated_free_capacity", payload)
        self.assertNotIn("free_capacity", payload["school_registry_matches"][0])
        self.assertEqual(
            payload["school_registry_matches"][0]["capacity_status"],
            "registered_capacity",
        )

    def test_loads_brno_school_capacities_but_excludes_support_facilities(self):
        headers = [
            "Území",
            "Druh/Typ",
            "Plný název",
            "Zkrácený název",
            "IZO",
            "Škola - Kód RÚIAN",
            "Kód RÚIAN",
            "Škola - Ulice",
            "Škola - Č. p.",
            "Škola - Č. or.",
            "Škola - Místo",
            "Kapacita",
        ]
        rows = [
            ["CZ0642", "A00", "Mateřská škola Javor", "MŠ Javor", "1001", "111", "112",
             "Javorová", "12", "3", "Brno", "80"],
            ["CZ0642", "B00", "Základní škola Lípa", "ZŠ Lípa", "2001", "211", "212",
             "Lipová", "4", "", "Brno", "450"],
            ["CZ0642", "C00", "Gymnázium Brno-Bystrc", "Gymnázium Brno-Bystrc",
             "3001", "19318901", "19318901", "Vejrostova", "1143", "2", "Brno", "832"],
            ["CZ0642", "F10", "ZUŠ Brno", "ZUŠ Brno", "4001", "19318902", "19318902",
             "Vejrostova", "1150", "1", "Brno", "240"],
            ["CZ0642", "D00", "Konzervatoř Brno", "Konzervatoř Brno", "6001",
             "19318903", "19318903", "Vejrostova", "1", "", "Brno", "300"],
            ["CZ0642", "E00", "Vyšší odborná škola Brno", "VOŠ Brno", "7001",
             "19318904", "19318904", "Vejrostova", "2", "", "Brno", "180"],
            ["CZ0642", "L11", "Školní jídelna", "Jídelna", "5001", "311", "312",
             "Květná", "1", "", "Brno", "1000"],
            ["CZ0642", "L00", "Školní jídelna", "Jídelna", "3001", "311", "312",
             "Květná", "1", "", "Brno", "100"],
            ["CZ0641", "A00", "Mateřská škola mimo Brno", "MŠ", "4001", "411", "412",
             "Krátká", "2", "", "Vyškov", "60"],
            ["CZ0642", "A00", "Mateřská škola bez kapacity", "MŠ", "5001", "", "",
             "Dlouhá", "5", "", "Brno", ""],
        ]

        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "Skoly.csv"
            sources_path = Path(directory) / "internet.json"
            with path.open("w", encoding="utf-8-sig", newline="") as school_file:
                writer = csv.writer(school_file, delimiter=";")
                writer.writerow(headers)
                writer.writerows(rows)
            sources_path.write_text('{"schools":[],"social":[]}', encoding="utf-8")

            catalog = load_school_capacity_catalog(path, internet_sources_path=sources_path)

        self.assertEqual(len(catalog), 6)
        kindergarten, primary, secondary, art_school, conservatory, higher_vocational = catalog
        self.assertEqual(kindergarten["type_code"], "A00")
        self.assertEqual(kindergarten["capacity"], 80)
        self.assertNotIn("free_capacity", kindergarten)
        self.assertEqual(kindergarten["ruian_codes"], ["111", "112"])
        self.assertEqual(kindergarten["school_name"], "Mateřská škola Javor")
        self.assertEqual(primary["type_code"], "B00")
        self.assertEqual(primary["capacity"], 450)
        self.assertEqual(primary["ruian_codes"], ["211", "212"])
        self.assertEqual(secondary["type_code"], "C00")
        self.assertEqual(secondary["capacity"], 832)
        self.assertEqual(secondary["school_name"], "Gymnázium Brno-Bystrc")
        self.assertEqual(art_school["type_code"], "F10")
        self.assertEqual(art_school["capacity"], 240)
        self.assertEqual(conservatory["type_code"], "D00")
        self.assertEqual(conservatory["capacity"], 300)
        self.assertEqual(higher_vocational["type_code"], "E00")
        self.assertEqual(higher_vocational["capacity"], 180)

    def test_school_alias_metadata_is_attached_to_capacity_catalog(self):
        headers = [
            "Území", "Druh/Typ", "Plný název", "Zkrácený název", "IZO",
            "Škola - Kód RÚIAN", "Kód RÚIAN", "Škola - Ulice", "Škola - Č. p.",
            "Škola - Č. or.", "Škola - Místo", "Kapacita",
        ]
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "Skoly.csv"
            with path.open("w", encoding="utf-8-sig", newline="") as stream:
                writer = csv.writer(stream, delimiter=";")
                writer.writerow(headers)
                writer.writerow([
                    "CZ0642", "A00", "Mateřská škola Žabka, Brno, příspěvková organizace",
                    "Mateřská škola Žabka", "107601168", "19086644", "19086644",
                    "Drdy", "547", "25", "Brno", "225",
                ])
            catalog = load_school_capacity_catalog(path)

        self.assertIn(
            "Školka Kamechy - Žebětín",
            catalog[0]["aliases"],
        )

    def test_loads_nearby_municipality_and_applies_internet_capacities_only_when_missing(self):
        main_headers = [
            "Území", "Druh/Typ", "Plný název", "Zkrácený název", "IZO",
            "Škola - Kód RÚIAN", "Kód RÚIAN", "Škola - Ulice", "Škola - Č. p.",
            "Škola - Č. or.", "Škola - Místo", "Kapacita",
        ]
        nearby_headers = [
            "Druh/Typ", "Plný název", "Zkrácený název", "IZO", "ID místa (p_izo)",
            "Místo - Obec", "Škola - Ulice", "Škola - Č. p.", "Škola - Č. or.", "Kapacita",
        ]
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            main_path = root / "Skoly.csv"
            nearby_path = root / "SkolyAMista.csv"
            sources_path = root / "internet.json"
            with main_path.open("w", encoding="utf-8-sig", newline="") as stream:
                csv.writer(stream, delimiter=";").writerow(main_headers)
            with nearby_path.open("w", encoding="utf-8-sig", newline="") as stream:
                writer = csv.writer(stream, delimiter=";")
                writer.writerow(nearby_headers)
                writer.writerow([
                    "B00", "ZŠ Troubsko", "ZŠ Troubsko", "102179620", "250019825",
                    "Troubsko", "Školní", "11", "", "",
                ])
                writer.writerow([
                    "B00", "ZŠ mimo sousední obce", "ZŠ", "999999999", "250019826",
                    "Vyškov", "Dlouhá", "1", "", "500",
                ])
                writer.writerow([
                    "F10", "ZUŠ Pozořice", "ZUŠ Pozořice", "102191671", "250019827",
                    "Mokrá-Horákov", "Pozořická", "1", "", "",
                ])
                writer.writerow([
                    "F10", "ZUŠ A. Muchy Ivančice", "ZUŠ Ivančice", "102191603", "250019828",
                    "Ivančice", "Palackého náměstí", "12", "27", "451",
                ])
                writer.writerow([
                    "F10", "ZUŠ A. Muchy Ivančice", "ZUŠ Ivančice", "102191603", "250019829",
                    "Ivančice", "U Sboru", "833", "6a", "",
                ])
            sources_path.write_text(json.dumps({
                "schools": [
                    {
                        "type_code": "B00",
                        "izo": "102179620",
                        "capacity": 150,
                        "source": "ověřený webový zdroj",
                        "source_url": "https://example.test/school",
                    },
                    {
                        "type_code": "F10",
                        "izo": "102191671",
                        "capacity": 340,
                        "source": "aktuální počet žáků použitý jako odhad",
                        "source_url": "https://example.test/zus",
                    },
                ],
                "social": [],
            }), encoding="utf-8")

            catalog = load_school_capacity_catalog(main_path, nearby_path, sources_path)

        self.assertEqual(len(catalog), 4)
        troubsko, art_school, ivancice_art_school, ivancice_branch = catalog
        self.assertEqual(troubsko["municipality"], "Troubsko")
        self.assertEqual(troubsko["capacity"], 150)
        self.assertEqual(troubsko["capacity_status"], "internet_research_capacity")
        self.assertEqual(troubsko["source_url"], "https://example.test/school")
        self.assertEqual(art_school["type_code"], "F10")
        self.assertEqual(art_school["capacity"], 340)
        self.assertEqual(art_school["capacity_status"], "internet_research_capacity")
        self.assertEqual(art_school["source_url"], "https://example.test/zus")
        self.assertEqual(ivancice_art_school["municipality"], "Ivančice")
        self.assertEqual(ivancice_art_school["capacity"], 225.5)
        self.assertEqual(ivancice_art_school["branch_count"], 2)
        self.assertEqual(ivancice_branch["capacity"], 225.5)
        self.assertEqual(ivancice_branch["branch_count"], 2)

    def test_branches_use_their_own_address_and_keep_the_seat_for_reference(self):
        catalog = load_school_capacity_catalog()
        kamechy = {record["street"]: record for record in catalog
                   if "KOLA KAMECHY" in record["school_name"].upper()
                   and record["type_code"] == "A00"}
        self.assertEqual(set(kamechy), {"Kavčí", "Říčanská"})
        self.assertEqual(sum(record["capacity"] for record in kamechy.values()), 224)
        self.assertEqual(kamechy["Říčanská"]["ruian_codes"], ["77617002"])
        self.assertIn("40742172", {
            address["ruian_code"] for address in kamechy["Říčanská"]["addresses"]
        })
        # Školy s více pobočkami z jiných krajů se dřív dostaly do mapy omylem.
        self.assertFalse({"Praha", "Ostrava"} & {record["municipality"] for record in catalog})

    def test_missing_school_capacity_file_is_reported(self):
        with tempfile.TemporaryDirectory() as directory:
            missing_path = Path(directory) / "missing.csv"
            with self.assertRaises(FileNotFoundError):
                load_school_capacity_catalog(missing_path)

    def test_jakouskolu_enrollment_does_not_replace_registered_maximum_capacity(self):
        headers = [
            "Území", "Druh/Typ", "Plný název", "Zkrácený název", "IZO",
            "Škola - Kód RÚIAN", "Kód RÚIAN", "Škola - Ulice", "Škola - Č. p.",
            "Škola - Č. or.", "Škola - Místo", "Kapacita",
        ]
        enrollment_headers = [
            "type_code", "izo", "school_name", "short_name", "street",
            "house_number", "orientation_number", "municipality", "district",
            "postcode", "current_students", "student_count_label", "school_year",
            "source", "source_url", "scraped_at",
        ]
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            register_path = root / "schools.csv"
            enrollment_path = root / "jakouskolu.csv"
            internet_path = root / "internet.json"
            with register_path.open("w", encoding="utf-8-sig", newline="") as stream:
                writer = csv.writer(stream, delimiter=";")
                writer.writerow(headers)
                writer.writerow([
                    "CZ0642", "A00", "Mateřská škola Javor", "MŠ Javor", "1001",
                    "111", "112", "Javorová", "12", "", "Brno", "80",
                ])
            with enrollment_path.open("w", encoding="utf-8-sig", newline="") as stream:
                writer = csv.DictWriter(stream, fieldnames=enrollment_headers, delimiter=";")
                writer.writeheader()
                writer.writerow({
                    "type_code": "A00",
                    "izo": "1001",
                    "school_name": "Mateřská škola Javor",
                    "current_students": "64",
                    "school_year": "2025/2026",
                    "source": "JakouŠkolu.cz",
                    "source_url": "https://jakouskolu.cz/school/1001/javor",
                })
                writer.writerow({
                    "type_code": "B00",
                    "izo": "2002",
                    "school_name": "Nová základní škola",
                    "current_students": "37",
                    "school_year": "2025/2026",
                    "source": "JakouŠkolu.cz",
                    "source_url": "https://jakouskolu.cz/school/2002/nova",
                })
            internet_path.write_text('{"schools":[],"social":[]}', encoding="utf-8")

            catalog = load_school_capacity_catalog(
                register_path,
                internet_sources_path=internet_path,
                school_enrollment_path=enrollment_path,
            )

        by_id = {record["place_id"]: record for record in catalog}
        self.assertEqual(by_id["1001"]["capacity"], 80)
        self.assertEqual(by_id["1001"]["current_students"], 64)
        self.assertEqual(by_id["1001"]["school_year"], "2025/2026")
        self.assertIsNone(by_id["2002"]["capacity"])
        self.assertEqual(by_id["2002"]["current_students"], 37)
        self.assertEqual(by_id["2002"]["capacity_status"], "capacity_missing")

    def test_loads_structured_social_service_capacity_rows(self):
        fields = [
            "omi_objectid", "map_capacity", "map_capacity_unit", "map_capacity_type",
            "map_capacity_ref", "map_capacity_source", "mpsv_capacity_details",
            "data_brno_beds", "web_capacity", "web_capacity_source", "web_capacity_url",
        ]
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "social.csv"
            with path.open("w", encoding="utf-8-sig", newline="") as stream:
                writer = csv.DictWriter(stream, fieldnames=fields, delimiter=";")
                writer.writeheader()
                writer.writerow({
                    "omi_objectid": "30",
                    "map_capacity": "17.5",
                    "map_capacity_unit": "lůžka",
                    "map_capacity_type": "azylový dům",
                    "map_capacity_ref": "SOCIAL_CRISIS_SERVICES",
                    "map_capacity_source": "RPSS MPSV",
                    "mpsv_capacity_details": '[{"type":"luzka","value":35}]',
                    "data_brno_beds": "[]",
                })

            records = load_social_service_capacity_catalog(path)

        self.assertEqual(len(records), 1)
        self.assertEqual(records[0]["map_capacity"], 17.5)
        self.assertEqual(records[0]["mpsv_capacity_details"], [{"type": "luzka", "value": 35}])


class HealthcareRegistryTests(unittest.TestCase):
    def test_enriched_report_keeps_only_map_merge_fields(self):
        source = {
            "features": [{
                "osm_type": "node",
                "osm_id": 42,
                "official_registry_matches": [{"name": "Ordinace"}],
                "description": "Lékař",
                "tags": {"healthcare": "doctor"},
                "unused_large_field": "discarded",
            }]
        }
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "report.json"
            path.write_text(json.dumps(source), encoding="utf-8")
            result = load_enriched_feature_report(path)

        self.assertEqual(result["features"], [{
            "osm_type": "node",
            "osm_id": 42,
            "official_registry_matches": [{"name": "Ordinace"}],
            "description": "Lékař",
            "tags": {"healthcare": "doctor"},
        }])

    def test_loads_brnocare_and_combines_nrpzs_care_fields_for_brno(self):
        headers = [
            "MistoPoskytovaniId",
            "GPS",
            "ZdravotnickeZarizeniId",
            "PCZ",
            "PCDP",
            "NazevCely",
            "PoskytovatelNazev",
            "DruhPoskytovatele",
            "Ico",
            "DruhZarizeni",
            "DruhZarizeniSekundarni",
            "Obec",
            "Okres",
            "Psc",
            "Ulice",
            "CisloDomovniOrientacni",
            "RUIANKod",
            "OborPece",
            "FormaPece",
            "DruhPece",
            "LastModified",
        ]
        base_row = {
            "MistoPoskytovaniId": "123",
            "GPS": "49.2 16.6",
            "ZdravotnickeZarizeniId": "456",
            "PCZ": "1",
            "PCDP": "1",
            "NazevCely": "Ordinace Brno",
            "PoskytovatelNazev": "Poskytovatel Brno",
            "DruhPoskytovatele": "fyzická osoba",
            "Ico": "12345678",
            "DruhZarizeni": "samostatná ordinace lékaře",
            "DruhZarizeniSekundarni": "",
            "Obec": "Brno",
            "Okres": "Brno-město",
            "Psc": "60200",
            "Ulice": "Lékařská",
            "CisloDomovniOrientacni": "1",
            "RUIANKod": "789",
            "FormaPece": "ambulantní",
            "DruhPece": "léčebná",
            "LastModified": "",
        }

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            brnocare_path = root / "brnocare.json"
            nrpzs_path = root / "nrpzs.csv"
            brnocare_path.write_text(
                '{"features":[{"facility_id":"1","name":"Ordinace Brno"}]}',
                encoding="utf-8",
            )
            with nrpzs_path.open("w", encoding="cp1250", newline="") as stream:
                writer = csv.DictWriter(stream, fieldnames=headers, delimiter=";")
                writer.writeheader()
                writer.writerow({**base_row, "OborPece": "praktické lékařství"})
                writer.writerow({**base_row, "OborPece": "stomatologie"})
                writer.writerow({**base_row, "MistoPoskytovaniId": "999", "Obec": "Praha",
                                 "Okres": "Hlavní město Praha"})
                writer.writerow({**base_row, "MistoPoskytovaniId": "124", "Obec": "Šlapanice",
                                 "Okres": "Brno-venkov"})

            registry = load_healthcare_registry(brnocare_path, nrpzs_path)

        self.assertEqual(len(registry["brnocare"]), 1)
        self.assertEqual([item["municipality"] for item in registry["nrpzs"]],
                         ["Brno", "Šlapanice"])
        self.assertEqual(
            set(registry["nrpzs"][0]["care_fields"]),
            {"praktické lékařství", "stomatologie"},
        )
        self.assertEqual(registry["nrpzs"][0]["location"], {"lat": 49.2, "lon": 16.6})

    def test_rainwater_tank_inventory_uses_cubic_metres(self):
        self.assertEqual(capacity_unit({"ref": "VYB_20A"}), "m³")

    def test_social_client_capacity_uses_client_units(self):
        for ref in (
            "VYB_06A",
            "SOCIAL_LOW_THRESHOLD_DAY_CENTER",
            "SOCIAL_AMBULATORY_SOCIAL_CARE",
        ):
            with self.subTest(ref=ref):
                self.assertEqual(capacity_unit({"ref": ref}), "klientů")

    def test_social_residential_capacity_has_no_unverified_per_facility_default(self):
        for ref in (
            "VYB_06B",
            "SOCIAL_NIGHT_SHELTER",
            "SOCIAL_CRISIS_SERVICES",
            "SOCIAL_HALFWAY_HOUSE",
            "SOCIAL_DISABILITY_SERVICES",
        ):
            with self.subTest(ref=ref):
                capacity, explanation = reserve_conversion({
                    "ref": ref,
                    "category": "SOCIÁLNÍ SLUŽBY",
                })
                self.assertIsNone(capacity)
                self.assertIn("nejvýše tří", explanation)


class InventoryRowRenderingTests(unittest.TestCase):
    def test_inventory_rows_show_counts_and_full_capacity_without_reserve_controls(self):
        technical_row = render_inventory_row({
            "ref": "TECH_01",
            "category": "TECHNICKÁ INFRASTRUKTURA A VODNÍ HOSPODÁŘSTVÍ",
            "name": "Technický objekt",
        }, 4)
        school_row = render_inventory_row({
            "ref": "VYB_01",
            "category": "ŠKOLSTVÍ A VÝCHOVA",
            "name": "Mateřská škola",
        }, 2)
        missing_count_row = render_inventory_row({
            "ref": "VYB_18B",
            "category": "OSTATNÍ / UŽIVATELSKÉ SCÉNÁŘE",
            "name": "Podzemní/polopodzemní kontejnerová hnízda",
        }, None)

        self.assertIn('data-count-is-capacity="true"', technical_row)
        self.assertIn(">4 ks</span>", technical_row)
        self.assertIn('data-count-is-capacity="false"', school_row)
        self.assertIn("Kapacita nezjištěna", school_row)
        self.assertIn(">- ks</span>", missing_count_row)
        self.assertNotIn("Kapacita nezjištěna", missing_count_row)
        for row in (technical_row, school_row):
            self.assertIn('class="metric-input capacity-input" type="number"', row)
            self.assertIn("readonly", row)
            self.assertNotIn("reserve-input", row)
            self.assertNotIn("Rezerva", row)
            self.assertNotIn("×", row)


if __name__ == "__main__":
    unittest.main()
