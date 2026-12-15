import json
import tempfile
import unittest
from pathlib import Path

from scan import (
    ScanError,
    build_overpass_query,
    build_report,
    _feature_matches,
    load_catalog,
    parse_gpx_boundary,
)
from enrich_nrpzs import enrich_report, haversine_m
from enrich_parking import parking_record, enrich_report as enrich_parking_report
from enrich_schools import enrich_report as enrich_school_report, is_education_place
from capacity_policy import reserve_conversion


class GpxScanTests(unittest.TestCase):
    def write_gpx(self, body: str) -> Path:
        temporary = tempfile.NamedTemporaryFile(
            mode="w", encoding="utf-8", suffix=".gpx", delete=False
        )
        self.addCleanup(Path(temporary.name).unlink, missing_ok=True)
        with temporary:
            temporary.write(
                '<gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1">'
                f"{body}</gpx>"
            )
        return Path(temporary.name)

    def test_reads_track_and_closes_open_ring(self):
        path = self.write_gpx(
            "<trk><trkseg>"
            '<trkpt lat="49.0" lon="16.0"/>'
            '<trkpt lat="49.0" lon="16.01"/>'
            '<trkpt lat="49.01" lon="16.01"/>'
            '<trkpt lat="49.01" lon="16.0"/>'
            "</trkseg></trk>"
        )

        boundary = parse_gpx_boundary(path)

        self.assertEqual(boundary["source_geometry"], "track_segment")
        self.assertTrue(boundary["closed_by_tool"])
        self.assertEqual(boundary["point_count"], 4)
        self.assertGreater(boundary["area_m2_approx"], 700_000)
        self.assertLess(boundary["area_m2_approx"], 900_000)
        self.assertEqual(len(boundary["overpass_polygon"].split()), 10)

    def test_rejects_self_intersecting_boundary(self):
        path = self.write_gpx(
            "<rte>"
            '<rtept lat="49.0" lon="16.0"/>'
            '<rtept lat="49.01" lon="16.01"/>'
            '<rtept lat="49.0" lon="16.01"/>'
            '<rtept lat="49.01" lon="16.0"/>'
            "</rte>"
        )

        with self.assertRaisesRegex(ScanError, "kříží"):
            parse_gpx_boundary(path)

    def test_rejects_ambiguous_multiple_rings(self):
        path = self.write_gpx(
            "<trk>"
            "<trkseg>"
            '<trkpt lat="49.0" lon="16.0"/><trkpt lat="49.0" lon="16.01"/>'
            '<trkpt lat="49.01" lon="16.01"/>'
            "</trkseg>"
            "<trkseg>"
            '<trkpt lat="49.1" lon="16.1"/><trkpt lat="49.1" lon="16.11"/>'
            '<trkpt lat="49.11" lon="16.11"/>'
            "</trkseg>"
            "</trk>"
        )

        with self.assertRaisesRegex(ScanError, "více možných obrysů"):
            parse_gpx_boundary(path)


class CatalogAndReportTests(unittest.TestCase):
    def test_capacity_conversion_restores_statistics_and_corrects_kindergarten_rate(self):
        pharmacy, pharmacy_reason = reserve_conversion({"ref": "VYB_16"})
        kindergarten, kindergarten_reason = reserve_conversion({
            "ref": "VYB_01",
            "category": "ŠKOLSTVÍ A VÝCHOVA",
            "capacity_method": "school_register",
        })
        school, school_reason = reserve_conversion({
            "ref": "VYB_02A",
            "category": "ŠKOLSTVÍ A VÝCHOVA",
        })
        sport, sport_reason = reserve_conversion({
            "ref": "VYB_03A",
            "category": "VEŘEJNÁ PROSTRANSTVÍ, ZELEŇ A SPORT",
        })
        healthcare, healthcare_reason = reserve_conversion({
            "ref": "VYB_17",
            "category": "ZDRAVOTNICTVÍ A LÉKÁRENSKÁ PÉČE",
        })
        parking, parking_reason = reserve_conversion({
            "ref": "VYB_15A_1",
            "category": "PARKOVÁNÍ",
        })

        self.assertEqual(pharmacy, 1)
        self.assertIn("1 ks", pharmacy_reason)
        self.assertEqual(kindergarten, 10)
        self.assertIn("10 míst", kindergarten_reason)
        self.assertEqual(school, 25)
        self.assertIn("ISV/ČSÚ", school_reason)
        self.assertEqual(sport, 100)
        self.assertIn("ČSÚ/MMR", sport_reason)
        self.assertEqual(healthcare, 50)
        self.assertIn("ÚZIS/NRPZS", healthcare_reason)
        self.assertIsNone(parking)
        self.assertIn("15 %", parking_reason)

    def test_day_and_ambulatory_social_services_are_counted_as_objects(self):
        for ref in (
            "VYB_06A",
            "SOCIAL_LOW_THRESHOLD_DAY_CENTER",
            "SOCIAL_AMBULATORY_SOCIAL_CARE",
        ):
            with self.subTest(ref=ref):
                capacity, explanation = reserve_conversion({
                    "ref": ref,
                    "category": "SOCIÁLNÍ SLUŽBY",
                })
                self.assertEqual(capacity, 1)
                self.assertIn("objekt (ks)", explanation)

    def test_school_registry_excludes_canteens_from_capacity(self):
        self.assertTrue(is_education_place({"type_code": "A00"}))
        self.assertTrue(is_education_place({"type_code": "B00"}))
        self.assertFalse(is_education_place({"type_code": "L11"}))
        self.assertFalse(is_education_place({"type_code": "L13"}))

    def test_school_registry_enrichment_includes_art_schools(self):
        report = {"features": [{
            "tags": {
                "amenity": "music_school",
                "addr:city": "Brno",
                "addr:street": "Hudební",
                "addr:housenumber": "1",
            }
        }]}
        places = [{
            "place_id": "art-school-1",
            "school_name": "Základní umělecká škola",
            "facility_name": "Základní umělecká škola",
            "type_code": "F10",
            "capacity": 120,
            "municipality": "Brno",
            "street": "Hudební",
            "house_number": "1",
            "orientation_number": "",
            "ruian_code": "",
            "school_ruian_code": "",
        }]

        enriched = enrich_school_report(report, places)

        self.assertEqual(
            enriched["features"][0]["school_registry_matches"][0]["type_code"],
            "F10",
        )

    def test_school_candidates_are_classified_without_guessing_ambiguous_secondary_tags(self):
        items = load_catalog()
        self.assertIn("VYB_02A", _feature_matches(
            {"amenity": "school", "school": "primary"}, items
        ))
        self.assertIn("VYB_02B", _feature_matches(
            {"amenity": "school", "school": "secondary", "name": "Základní škola"}, items
        ))
        self.assertIn("VYB_02C_1", _feature_matches(
            {"amenity": "school", "school": "secondary", "name": "Gymnázium"}, items
        ))
        self.assertIn("VYB_02C_2", _feature_matches(
            {"amenity": "music_school"}, items
        ))
        self.assertIn("VYB_02C_2", _feature_matches(
            {"amenity": "school", "school": "art", "name": "ZUŠ"}, items
        ))
        combined = _feature_matches(
            {"amenity": "school", "school": "secondary", "name": "ZŠ a MŠ"}, items
        )
        self.assertIn("VYB_01", combined)
        self.assertIn("VYB_02B", combined)
        ambiguous = _feature_matches({"amenity": "school", "school": "secondary"}, items)
        self.assertNotIn("VYB_02B", ambiguous)
        self.assertNotIn("VYB_02C_1", ambiguous)

    def test_playgrounds_and_outdoor_sports_map_to_single_catalog_rows(self):
        items = load_catalog()
        cases = [
            ({"leisure": "playground", "max_age": "6"}, "", "VYB_03A"),
            ({"leisure": "playground", "max_age": "12"}, "", "VYB_03B"),
            ({"leisure": "playground", "min_age": "13"}, "", "VYB_03C"),
            ({"leisure": "playground"}, "Předškolní hřiště", "VYB_03A"),
            ({"leisure": "playground"}, "", "VYB_03C"),
            ({"leisure": "pitch"}, "", "VYB_03C"),
            ({"leisure": "tennis_court", "sport": "tennis"}, "", "VYB_03C"),
            ({"leisure": "sports_centre", "sport": "tennis"}, "", "VYB_03C"),
            ({"shop": "supermarket"}, "", "VYB_13B"),
        ]
        for tags, name, expected_ref in cases:
            with self.subTest(tags=tags, name=name):
                self.assertEqual(_feature_matches(tags, items, name), [expected_ref])

        query = build_overpass_query({
            "bbox": {"south": 49, "west": 16, "north": 49.1, "east": 16.1},
        }, items, search_buffer_m=0)
        self.assertIn("tennis_court", query)
        self.assertIn('nwr["sport"', query)

    def test_veterinary_candidate_uses_the_main_application_item_id(self):
        items = load_catalog()
        matches = _feature_matches({"amenity": "veterinary"}, items)
        self.assertIn("USER_VETERINARY_CLINIC", matches)

    def test_broad_healthcare_candidates_match_exact_osm_tags(self):
        items = load_catalog()

        matches = _feature_matches({"healthcare": "doctor"}, items)

        self.assertIn("VYB_17", matches)
        self.assertIn("VYB_18", matches)

    def test_named_waste_center_and_indoor_tennis_hall_map_to_catalog_rows(self):
        items = load_catalog()

        waste = _feature_matches(
            {"amenity": "recycling", "name": "Sběrné středisko Šlapanice"},
            items,
            "Sběrné středisko Šlapanice",
        )
        hall = _feature_matches(
            {
                "leisure": "sports_centre",
                "sport": "tennis",
                "indoor": "yes",
                "name": "Krytá tenisová hala",
            },
            items,
            "Krytá tenisová hala",
        )
        osm_hall = _feature_matches(
            {
                "building": "civic",
                "sport": "tennis",
                "name": "Tenisová hala",
            },
            items,
            "Tenisová hala",
        )
        recycling_center = _feature_matches(
            {
                "amenity": "recycling",
                "recycling_type": "centre",
                "name": "SSO Pod Kopcem",
            },
            items,
            "SSO Pod Kopcem",
        )

        self.assertIn("VYB_18D", waste)
        self.assertIn("VYB_05B", hall)
        self.assertIn("VYB_05B", osm_hall)
        self.assertIn("VYB_18D", recycling_center)

    def test_waste_broad_candidates_are_split_by_location(self):
        items = load_catalog()

        disposal = _feature_matches({"amenity": "waste_disposal"}, items)
        recycling = _feature_matches({"amenity": "recycling"}, items)
        underground = _feature_matches(
            {"amenity": "recycling", "location": "underground"},
            items,
        )

        self.assertIn("VYB_18A", disposal)
        self.assertIn("VYB_18C", recycling)
        self.assertNotIn("VYB_18B", recycling)
        self.assertIn("VYB_18B", underground)
        self.assertNotIn("VYB_18C", underground)

    def test_social_facility_broad_candidates_are_counted(self):
        items = load_catalog()

        matches = _feature_matches(
            {"amenity": "social_facility", "social_facility": "day_care"},
            items,
        )

        self.assertIn("VYB_06A", matches)
        self.assertNotIn("SOCIAL_LOW_THRESHOLD_DAY_CENTER", matches)
        self.assertNotIn("SOCIAL_NIGHT_SHELTER", matches)

    def test_parking_capacity_is_tagged_or_explicitly_scenario(self):
        direct = parking_record({
            "tags": {"amenity": "parking", "parking": "surface", "capacity": "42"},
        })
        scenario = parking_record({
            "tags": {"amenity": "parking", "parking": "surface"},
            "geometry_area_m2": 500.0,
        })
        street = parking_record({
            "tags": {"amenity": "parking", "parking": "street_side"},
            "geometry_area_m2": 150.0,
        })

        self.assertEqual(direct["car_spaces"], 42)
        self.assertEqual(direct["method"], "osm_capacity_tag")
        self.assertEqual(scenario["car_spaces"], 20)
        self.assertEqual(scenario["method"], "geometry_scenario")
        self.assertEqual(scenario["assumption_m2_per_space"], 25.0)
        self.assertIsNone(street["car_spaces"])
        self.assertEqual(street["method"], "not_available")

    def test_nrpzs_enrichment_never_invents_capacity(self):
        report = {
            "features": [
                {
                    "location": {"lat": 49.2170, "lon": 16.5880},
                    "matched_catalog_refs": ["VYB_19_healthcare"],
                }
            ]
        }
        places = [
            {
                "place_id": "263492",
                "provider_id": "1",
                "name": "Testove ordinacni zarizeni",
                "care_field": "zubni lekarstvi",
                "gps": (49.216527448188, 16.588166959964),
                "source": "NRPZS",
                "source_url": "https://nrpzs.uzis.cz/",
            }
        ]

        enriched = enrich_report(report, places, 150)
        match = enriched["features"][0]["official_registry_matches"][0]

        self.assertLess(haversine_m((49.2170, 16.5880), places[0]["gps"]), 150)
        self.assertEqual(match["place_id"], "263492")
        self.assertEqual(
            match["location"],
            {"lat": places[0]["gps"][0], "lon": places[0]["gps"][1]},
        )
        self.assertNotIn("gps", match)
        self.assertIsNone(match["capacity"])
        self.assertNotIn("free_capacity", match)
        self.assertEqual(enriched["registry_enrichment"]["capacity_claim"], "none")

    def test_catalog_is_complete_and_has_unique_refs(self):
        items = load_catalog()

        self.assertEqual(len(items), 65)
        self.assertEqual(len({item["ref"] for item in items}), 65)
        self.assertTrue(any(
            item["name"] == "Recyklační centrum, sběrný dvůr"
            for item in items
        ))
        self.assertTrue(any(
            item["name"] == "Podzemní/polopodzemní kontejnerová hnízda"
            and item["category"] == "OSTATNÍ / UŽIVATELSKÉ SCÉNÁŘE"
            for item in items
        ))

    def test_query_and_report_never_invent_capacity(self):
        items = load_catalog()
        boundary = {
            "coordinates": [
                [49.0, 16.0],
                [49.0, 16.01],
                [49.01, 16.01],
                [49.01, 16.0],
                [49.0, 16.0],
            ],
            "bbox": {"south": 49.0, "west": 16.0, "north": 49.01, "east": 16.01},
            "overpass_polygon": "49.0000000 16.0000000 49.0000000 16.0100000 "
            "49.0100000 16.0100000 49.0100000 16.0000000 49.0000000 16.0000000"
        }

        query = build_overpass_query(boundary, items, 1_000)
        report = build_report(
            boundary,
            items,
            query,
            [
                {"type": "node", "id": 1, "lat": 49.005, "lon": 16.02, "tags": {"amenity": "kindergarten"}},
                {"type": "node", "id": 2, "lat": 49.005, "lon": 16.2, "tags": {"amenity": "kindergarten"}},
                {"type": "node", "id": 3, "lat": 49.005, "lon": 16.005, "tags": {"healthcare": "doctor"}},
            ],
            1_000,
        )
        encoded = json.dumps(report, ensure_ascii=False)

        self.assertIn('nwr["amenity"~', query)
        self.assertIn("veterinary", query)
        self.assertIn("school", query)
        self.assertIn("art", query)
        self.assertIn("out geom;", query)
        self.assertTrue(report["data"]["network_query_sent"])
        self.assertEqual(len(report["features"]), 2)
        self.assertEqual(report["features"][0]["matched_catalog_refs"], ["VYB_01"])
        self.assertAlmostEqual(
            report["features"][0]["distance_to_boundary_m"], 729, delta=10
        )
        self.assertEqual(report["equipment_summary"][0]["osm_candidate_count"], 1)
        self.assertEqual(report["unclassified_osm_candidate_count"], 0)
        gp_status = next(
            item for item in report["equipment_summary"] if item["ref"] == "VYB_17"
        )
        self.assertIsNone(gp_status["osm_candidate_count"])
        self.assertEqual(gp_status["capacity_status"], "needs_classification")
        self.assertIsNone(report["capacity_policy"]["capacity_estimates"])
        self.assertIsNone(report["equipment_summary"][0]["estimated_capacity"])
        self.assertNotIn("estimated_free_capacity", report["equipment_summary"][0])
        self.assertIn("registered capacity", encoded)
        preview = build_report(boundary, items, query)
        self.assertIsNone(preview["equipment_summary"][0]["osm_candidate_count"])
        self.assertEqual(preview["equipment_summary"][0]["capacity_status"], "not_queried")

    def test_feature_polygon_containing_boundary_is_not_dropped(self):
        items = load_catalog()
        boundary = {
            "coordinates": [
                [49.0, 16.0],
                [49.0, 16.01],
                [49.01, 16.01],
                [49.01, 16.0],
                [49.0, 16.0],
            ],
            "bbox": {"south": 49.0, "west": 16.0, "north": 49.01, "east": 16.01},
        }
        query = build_overpass_query(boundary, items, 100)
        report = build_report(
            boundary,
            items,
            query,
            [
                {
                    "type": "way",
                    "id": 8,
                    "tags": {"leisure": "park"},
                    "geometry": [
                        {"lat": 48.99, "lon": 15.99},
                        {"lat": 48.99, "lon": 16.02},
                        {"lat": 49.02, "lon": 16.02},
                        {"lat": 49.02, "lon": 15.99},
                        {"lat": 48.99, "lon": 15.99},
                    ],
                }
            ],
            100,
        )

        self.assertEqual(len(report["features"]), 1)
        self.assertEqual(report["features"][0]["distance_to_boundary_m"], 0)
        self.assertIn("VYB_04B", report["features"][0]["matched_catalog_refs"])


if __name__ == "__main__":
    unittest.main()
