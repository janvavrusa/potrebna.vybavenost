import json
import tempfile
import unittest
from pathlib import Path

from scan import (
    ScanError,
    build_overpass_query,
    build_report,
    load_catalog,
    parse_gpx_boundary,
)
from enrich_nrpzs import enrich_report, haversine_m
from enrich_parking import parking_record, enrich_report as enrich_parking_report
from enrich_schools import is_education_place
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
        self.assertIn("ekvivalent", pharmacy_reason)
        self.assertEqual(kindergarten, 10)
        self.assertIn("10 volných míst", kindergarten_reason)
        self.assertEqual(school, 25)
        self.assertIn("ISV/ČSÚ", school_reason)
        self.assertEqual(sport, 100)
        self.assertIn("ČSÚ/MMR", sport_reason)
        self.assertEqual(healthcare, 50)
        self.assertIn("ÚZIS/NRPZS", healthcare_reason)
        self.assertIsNone(parking)
        self.assertIn("15 %", parking_reason)

    def test_school_registry_excludes_canteens_from_capacity(self):
        self.assertTrue(is_education_place({"type_code": "A00"}))
        self.assertTrue(is_education_place({"type_code": "B00"}))
        self.assertFalse(is_education_place({"type_code": "L11"}))
        self.assertFalse(is_education_place({"type_code": "L13"}))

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
        self.assertIsNone(match["free_capacity"])
        self.assertEqual(enriched["registry_enrichment"]["capacity_claim"], "none")

    def test_catalog_is_complete_and_has_unique_refs(self):
        items = load_catalog()

        self.assertEqual(len(items), 64)
        self.assertEqual(len({item["ref"] for item in items}), 64)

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
        self.assertIn("out geom;", query)
        self.assertTrue(report["data"]["network_query_sent"])
        self.assertEqual(len(report["features"]), 2)
        self.assertEqual(report["features"][0]["matched_catalog_refs"], ["VYB_01"])
        self.assertAlmostEqual(
            report["features"][0]["distance_to_boundary_m"], 729, delta=10
        )
        self.assertEqual(report["equipment_summary"][0]["osm_candidate_count"], 1)
        self.assertEqual(report["unclassified_osm_candidate_count"], 1)
        gp_status = next(
            item for item in report["equipment_summary"] if item["ref"] == "VYB_17"
        )
        self.assertIsNone(gp_status["osm_candidate_count"])
        self.assertEqual(gp_status["capacity_status"], "needs_classification")
        self.assertIsNone(report["capacity_policy"]["capacity_estimates"])
        self.assertIsNone(report["equipment_summary"][0]["estimated_capacity"])
        self.assertIsNone(report["equipment_summary"][0]["estimated_free_capacity"])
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
