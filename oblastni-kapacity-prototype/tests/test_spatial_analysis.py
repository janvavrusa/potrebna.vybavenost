import unittest

from spatial_analysis import (
    analyze_spatial_data,
    build_overpass_roads_query,
    merge_building_features,
    polygon_intersection_area,
    project_points,
    road_width,
    segment_length_inside_polygon,
)


class SpatialGeometryTests(unittest.TestCase):
    def test_polygon_intersection_returns_exact_overlap_area(self):
        first = [(0, 0), (10, 0), (10, 10), (0, 10), (0, 0)]
        second = [(5, 5), (15, 5), (15, 15), (5, 15), (5, 5)]

        self.assertAlmostEqual(polygon_intersection_area(first, second), 25)

    def test_polygon_intersection_handles_concave_boundary(self):
        boundary = [(0, 0), (10, 0), (10, 10), (5, 10), (5, 5), (0, 5), (0, 0)]
        feature = [(2, 2), (8, 2), (8, 8), (2, 8), (2, 2)]

        self.assertAlmostEqual(polygon_intersection_area(boundary, feature), 27)

    def test_segment_length_is_clipped_at_polygon_edges(self):
        boundary = [(0, 0), (10, 0), (10, 10), (0, 10), (0, 0)]

        self.assertAlmostEqual(
            segment_length_inside_polygon((-5, 5), (15, 5), boundary),
            10,
        )

    def test_width_uses_explicit_tag_before_assumption(self):
        explicit = road_width({"highway": "residential", "width": "8.5 m"})
        assumed = road_width({"highway": "residential"})

        self.assertEqual(explicit, (8.5, 8.5, 8.5, "osm_width_tag"))
        self.assertEqual(assumed[3], "highway_class_assumption")
        self.assertLess(assumed[1], assumed[2])

    def test_overpass_query_targets_vehicle_roads_and_returns_geometry(self):
        boundary = {
            "bbox": {
                "south": 49.0,
                "west": 16.0,
                "north": 49.01,
                "east": 16.01,
            }
        }

        query = build_overpass_roads_query(boundary, 250)

        self.assertIn('way["highway"', query)
        self.assertIn("residential", query)
        self.assertIn("out geom;", query)


class SpatialAnalysisTests(unittest.TestCase):
    def setUp(self):
        self.boundary = {
            "coordinates": [
                [49.0, 16.0],
                [49.0, 16.01],
                [49.01, 16.01],
                [49.01, 16.0],
                [49.0, 16.0],
            ],
            "bbox": {
                "south": 49.0,
                "west": 16.0,
                "north": 49.01,
                "east": 16.01,
            },
        }

    def test_building_height_and_floor_area_are_provenance_aware(self):
        buildings = [
            {
                "type": "Feature",
                "properties": {"FID": 1, "vyska_zmer": 9.6},
                "geometry": {
                    "type": "Polygon",
                    "coordinates": [
                        [
                            [16.003, 49.003],
                            [16.004, 49.003],
                            [16.004, 49.004],
                            [16.003, 49.004],
                            [16.003, 49.003],
                        ]
                    ],
                },
            }
        ]
        green = []
        roads = [
            {
                "id": 10,
                "type": "way",
                "tags": {"highway": "residential", "width": "8"},
                "geometry": [
                    {"lat": 49.002, "lon": 16.0},
                    {"lat": 49.002, "lon": 16.01},
                ],
            }
        ]

        result = analyze_spatial_data(
            self.boundary,
            buildings,
            green,
            roads,
            ["elektřina", "plyn"],
        )

        building = result["building_analysis"]["features"][0]
        self.assertEqual(building["height_method"], "measured")
        self.assertEqual(building["estimated_storeys"], 3)
        self.assertGreater(building["footprint_area_m2"], 0)
        self.assertGreater(building["estimated_floor_area_m2"], building["footprint_area_m2"])
        self.assertEqual(result["building_analysis"]["average_storeys"], 3)
        self.assertEqual(result["building_analysis"]["median_storeys"], 3)
        self.assertEqual(result["building_analysis"]["height_coverage_ratio"], 1)
        self.assertEqual(len(result["network_scenarios"]), 2)
        self.assertEqual(result["connection_analysis"]["connection_count"], 1)
        road_coordinates = result["road_analysis"]["features"][0]["geometry"]["coordinates"]
        self.assertTrue(all(15 <= longitude <= 17 and 48 <= latitude <= 50
                            for longitude, latitude in road_coordinates))
        building_point = result["connection_analysis"]["features"][0]["building_point"]
        self.assertTrue(48 <= building_point[0] <= 50)
        self.assertTrue(15 <= building_point[1] <= 17)
        self.assertAlmostEqual(
            result["connection_analysis"]["features"][0]["distance_m"],
            111,
            delta=10,
        )

    def test_current_footprints_keep_registered_use_and_join_floor_sources_by_ruian(self):
        footprints = [
            {
                "type": "Feature",
                "properties": {
                    "stavobj_kod": 123,
                    "typ_nazev": "budova",
                    "vyuz_nazev": "škola",
                    "datum_exportu": "2026-06-02",
                },
                "geometry": {"type": "Polygon", "coordinates": []},
            },
            {
                "type": "Feature",
                "properties": {"stavobj_kod": 456, "vyuz_nazev": "rodinný dům"},
                "geometry": {"type": "Polygon", "coordinates": []},
            },
        ]
        heights = [
            {
                "type": "Feature",
                "properties": {"kod_budovy": "123", "vyska_zmer": 12.8},
            }
        ]
        floors = [
            {"type": "Feature", "properties": {"kod_ruian": 123, "npodl": 4}},
            {"type": "Feature", "properties": {"kod_ruian": 123, "npodl": 4}},
            {"type": "Feature", "properties": {"kod_ruian": 123, "npodl": 5}},
        ]

        merged, join = merge_building_features(heights, floors, footprints)

        self.assertEqual(merged[0]["properties"]["kod_ruian"], 123)
        self.assertEqual(merged[0]["properties"]["npodl"], 4)
        self.assertEqual(merged[0]["properties"]["vyska_zmer"], 12.8)
        self.assertEqual(merged[0]["properties"]["vyuz_nazev"], "škola")
        self.assertEqual(merged[0]["properties"]["datum_exportu"], "2026-06-02")
        self.assertEqual(merged[1]["properties"]["vyuz_nazev"], "rodinný dům")
        self.assertEqual(join["footprint_feature_count"], 2)
        self.assertEqual(join["height_feature_count"], 1)
        self.assertEqual(join["surveyed_storey_building_count"], 1)

    def test_green_holes_are_subtracted_and_missing_height_is_not_zero(self):
        green = [
            {
                "type": "Feature",
                "properties": {"ObjectId": 5, "druh_bio_kod": "T"},
                "geometry": {
                    "type": "Polygon",
                    "coordinates": [
                        [
                            [16.002, 49.002],
                            [16.008, 49.002],
                            [16.008, 49.008],
                            [16.002, 49.008],
                            [16.002, 49.002],
                        ],
                        [
                            [16.004, 49.004],
                            [16.006, 49.004],
                            [16.006, 49.006],
                            [16.004, 49.006],
                            [16.004, 49.004],
                        ],
                    ],
                },
            }
        ]

        result = analyze_spatial_data(self.boundary, [], green, [])

        self.assertEqual(result["green_analysis"]["feature_count"], 1)
        self.assertGreater(result["green_analysis"]["area_m2"], 250_000)
        self.assertLess(result["green_analysis"]["area_m2"], 270_000)

    def test_implausible_measured_height_falls_back_to_combined_value(self):
        buildings = [
            {
                "type": "Feature",
                "properties": {
                    "FID": 1,
                    "vyska_zmer": 0.08,
                    "vyska_komp": 21.2774359,
                },
                "geometry": {
                    "type": "Polygon",
                    "coordinates": [
                        [
                            [16.003, 49.003],
                            [16.004, 49.003],
                            [16.004, 49.004],
                            [16.003, 49.004],
                            [16.003, 49.003],
                        ]
                    ],
                },
            }
        ]

        result = analyze_spatial_data(self.boundary, buildings, [], [])

        building = result["building_analysis"]["features"][0]
        self.assertEqual(building["height_field"], "vyska_komp")
        self.assertEqual(building["height_method"], "combined_source")
        self.assertEqual(building["estimated_storeys"], 7)

    def test_surveyed_floors_override_height_estimates_and_weight_by_footprint(self):
        buildings = [
            {
                "type": "Feature",
                "properties": {"FID": 1, "npodl": 5, "vyska_zmer": 9.6},
                "geometry": {
                    "type": "Polygon",
                    "coordinates": [[
                        [16.003, 49.003],
                        [16.005, 49.003],
                        [16.005, 49.005],
                        [16.003, 49.005],
                        [16.003, 49.003],
                    ]],
                },
            },
            {
                "type": "Feature",
                "properties": {"FID": 2, "npodl": 2, "vyska_zmer": 9.6},
                "geometry": {
                    "type": "Polygon",
                    "coordinates": [[
                        [16.006, 49.003],
                        [16.007, 49.003],
                        [16.007, 49.004],
                        [16.006, 49.004],
                        [16.006, 49.003],
                    ]],
                },
            },
        ]

        result = analyze_spatial_data(self.boundary, buildings, [], [])

        analysis = result["building_analysis"]
        self.assertEqual(analysis["features"][0]["estimated_storeys"], 5)
        self.assertEqual(
            analysis["features"][0]["storey_method"],
            "surveyed_above_ground_floors",
        )
        self.assertEqual(analysis["average_storeys"], 4.4)
        self.assertEqual(analysis["median_storeys"], 5)
        self.assertEqual(analysis["storey_coverage_ratio"], 1)

    def test_building_survey_joins_on_ruian_code_and_keeps_height_only_fallbacks(self):
        height_features = [
            {
                "type": "Feature",
                "properties": {"kod_budovy": 123, "vyska_zmer": 12.8},
                "geometry": {"type": "Polygon", "coordinates": []},
            },
            {
                "type": "Feature",
                "properties": {"kod_budovy": 456, "vyska_odha": 8.0},
                "geometry": {"type": "Polygon", "coordinates": []},
            },
        ]
        floor_features = [
            {
                "type": "Feature",
                "properties": {"kod_ruian": 123, "fid_bld_part": 7, "npodl": 4},
                "geometry": {"type": "Polygon", "coordinates": []},
            }
        ]

        merged, join_summary = merge_building_features(
            height_features,
            floor_features,
        )

        self.assertEqual(len(merged), 2)
        self.assertEqual(merged[0]["properties"]["npodl"], 4)
        self.assertEqual(merged[0]["properties"]["vyska_zmer"], 12.8)
        self.assertEqual(merged[1]["properties"]["kod_budovy"], 456)
        self.assertEqual(join_summary["matched_floor_feature_count"], 1)
        self.assertEqual(join_summary["height_only_feature_count"], 1)

    def test_building_parts_share_one_physical_connection(self):
        buildings = [
            {
                "type": "Feature",
                "properties": {
                    "fid_bld": 80,
                    "fid_bld_part": part_id,
                    "kod_ruian": 123,
                    "npodl": storeys,
                },
                "geometry": {
                    "type": "Polygon",
                    "coordinates": [[
                        [longitude, 49.003],
                        [longitude + .001, 49.003],
                        [longitude + .001, 49.004],
                        [longitude, 49.004],
                        [longitude, 49.003],
                    ]],
                },
            }
            for part_id, storeys, longitude in [(1, 2, 16.003), (2, 4, 16.005)]
        ]
        roads = [
            {
                "id": 10,
                "type": "way",
                "tags": {"highway": "residential"},
                "geometry": [
                    {"lat": 49.002, "lon": 16.0},
                    {"lat": 49.002, "lon": 16.01},
                ],
            }
        ]

        result = analyze_spatial_data(self.boundary, buildings, [], roads)

        self.assertEqual(result["building_analysis"]["feature_count"], 2)
        self.assertEqual(result["building_analysis"]["building_count"], 1)
        self.assertEqual(result["connection_analysis"]["connection_count"], 1)

    def test_projected_coordinates_are_metric(self):
        points = [(49.0, 16.0), (49.0, 16.01)]

        projected = project_points(points, (49.0, 16.0))

        self.assertGreater(projected[1][0], 700)
        self.assertLess(projected[1][0], 750)
        self.assertAlmostEqual(projected[1][1], 0, delta=0.01)


if __name__ == "__main__":
    unittest.main()
