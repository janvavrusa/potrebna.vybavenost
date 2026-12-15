"""Databáze domů: odhad podlaží a garáží, spojení zdrojů po stavbách, stupně škol."""

import json
import re
import shutil
import subprocess
import unittest
from pathlib import Path

from build_building_database import (
    StoreyModel, encode_ring, surveyed_garage, surveyed_storeys)
from enrich_school_stages import stages_from_page

ROOT = Path(__file__).resolve().parents[1]
TEMPLATE = (ROOT / "export-map-template.html").read_text(encoding="utf-8")


def js_function(name: str) -> str:
    """Vyjme funkci ze šablony mapy i s odsazenou koncovou závorkou."""
    found = re.search(rf"^    function {name}\(.*?^    }}$", TEMPLATE, re.S | re.M)
    if not found:
        raise AssertionError(f"Funkce {name} v šabloně není.")
    return found.group(0)


def run_js(code: str):
    result = subprocess.run(["node", "-e", code], capture_output=True, text=True,
                            encoding="utf-8", check=False)
    if result.returncode:
        raise AssertionError(result.stderr)
    return json.loads(result.stdout)


class BuildingDatabaseTests(unittest.TestCase):
    def test_storey_model_never_lowers_storeys_with_height(self):
        samples = [("dům", (height, height, 50), storeys)
                   for height, storeys in ((3.0, 1), (6.0, 2), (7.0, 1), (9.0, 3))
                   for _ in range(40)]
        model = StoreyModel().fit(samples)
        guesses = [model.predict("dům", (height, 0, 50)) for height in (3, 6, 7, 9, 30)]
        self.assertEqual(guesses[:2], [1, 2])
        self.assertEqual(guesses, sorted(guesses))
        # Dvacetimetrová stavba nesmí vyjít jako jednopodlažní.
        self.assertGreaterEqual(model.predict("dům", (20, 20, 50)), 5)

    def test_survey_values(self):
        records = [{"npodl": 2, "np1_1f": "garáž", "np1_1f_rel": 40,
                    "np1_2f": "bydlení", "np1_2f_rel": 60}]
        self.assertEqual(surveyed_storeys(records), 2)
        self.assertAlmostEqual(surveyed_garage(records), .4)
        self.assertIsNone(surveyed_garage([{"npodl": 1}]))

    def test_ring_is_delta_encoded_without_closing_point(self):
        ring = [(16.5, 49.1), (16.500001, 49.1), (16.500001, 49.100002), (16.5, 49.1)]
        self.assertEqual(encode_ring(ring), [49100000, 16500000, 0, 1, 2, 0])

    def test_school_stages_are_read_from_open_classes(self):
        self.assertEqual(stages_from_page("<b>17,8</b> <i>průměr 1. stupně</i>"), "1")
        self.assertEqual(
            stages_from_page("27 průměr 1. stupně 26 průměr 2. stupně"), "12")
        self.assertEqual(stages_from_page("bez údaje"), "")

    def test_database_covers_both_districts(self):
        manifest = json.loads(
            (ROOT / "building-data" / "manifest.json").read_text(encoding="utf-8"))
        codes = {area[0] for area in manifest["areas"]}
        # Šlapanice a Popůvky u Brna, ne jejich jmenovci v jiných okresech.
        self.assertLessEqual({582786, 583952, 583669, 584029, 551431}, codes)
        self.assertNotIn(591408, codes)
        for lat, lon in ((49.1693, 16.5108), (49.1686, 16.7273), (49.3487, 16.4244)):
            key = f"{int(lon / manifest['tileLon'])}_{int(lat / manifest['tileLat'])}"
            self.assertIn(key, manifest["tiles"])
            self.assertIn(key, manifest["coverage"])
            self.assertTrue((ROOT / "building-data" / f"houses_{key}.js").is_file())

    def test_host_page_forwards_building_tiles(self):
        app = (ROOT.parent / "app.js").read_text(encoding="utf-8")
        self.assertIn('"building-data"', app)
        self.assertIn("poi|roads|buildings|houses", app)


@unittest.skipUnless(shutil.which("node"), "vyžaduje Node.js")
class SourceMergeTests(unittest.TestCase):
    HELPERS = "\n".join(map(js_function, (
        "pointInPopulationRing", "ringCenter", "outerRings", "createFootprintIndex",
        "houseFootprint", "mergeBuildingSources", "mergeGreenSources")))
    PRELUDE = """
        const houseUseLabels = {7:"rodinný dům"};
        const spatialGeometryPolygons = geometry => [geometry.coordinates];
        const square = (x, y, size = .0001) => ({type:"Polygon", coordinates:[[
          [x, y], [x + size, y], [x + size, y + size], [x, y + size], [x, y]]]});
    """

    def test_one_brno_building_does_not_hide_the_rest_of_the_village(self):
        result = run_js(self.PRELUDE + self.HELPERS + """
            const house = (code, x) => ({code, use:7, geometry:square(x, 49.1)});
            const merged = mergeBuildingSources({
              footprints:[{properties:{stavobj_kod:1}, geometry:square(16.5, 49.1)}],
              floors:[],
              houses:[house(1, 16.5), house(2, 16.51), house(null, 16.52), house(null, 16.51002)],
              osmFootprints:[
                {properties:{stavobj_kod:"osm1"}, geometry:square(16.52001, 49.1)},
                {properties:{stavobj_kod:"osm2"}, geometry:square(16.53, 49.1)},
              ],
            });
            console.log(JSON.stringify(merged.map(item => String(item.properties.stavobj_kod))));
        """)
        # Kód 1 je dvakrát, dům bez kódu leží na domě 2 a první stavba OSM na třetím domě.
        self.assertEqual(result, ["1", "2", "dum:2", "osm2"])

    def test_green_outside_brno_is_added_once(self):
        result = run_js(self.PRELUDE + self.HELPERS + """
            const brnoBoundary = [[49, 16], [49, 17], [50, 17], [50, 16]];
            const insideBrno = ([lat, lon]) => lat < 50 && lon < 17;
            const item = (name, x) => ({name, geometry:square(x, 49.1)});
            console.log(JSON.stringify([
              mergeGreenSources([item("data", 16.5)], [item("uvnitř", 16.6), item("venku", 17.2)]),
              mergeGreenSources([], [item("uvnitř", 16.6)]),
            ].map(list => list.map(entry => entry.name))));
        """)
        self.assertEqual(result, [["data", "venku"], ["uvnitř"]])

    def test_school_without_second_stage_has_no_second_stage_capacity(self):
        result = run_js("\n".join(map(js_function, (
            "registeredStageRefs", "schoolLacksStage", "schoolCapacityForInventoryRef"))) + """
            const primarySchoolRefsForFeature = () => new Set(["VYB_02A", "VYB_02B"]);
            const match = stages => ({type_code:"B00", capacity:90, stages});
            const read = stages => {
              const feature = {school_registry_matches:[match(stages)]};
              return ["VYB_02A", "VYB_02B"].map(ref => [schoolLacksStage(feature, ref),
                schoolCapacityForInventoryRef(feature, match(stages), ref)]);
            };
            console.log(JSON.stringify([read("1"), read("12"), read("")]));
        """)
        self.assertEqual(result, [
            [[False, 90], [True, None]],
            [[False, 50], [False, 40]],
            [[False, 50], [False, 40]],
        ])


@unittest.skipUnless(shutil.which("node"), "vyžaduje Node.js")
class ClassificationTests(unittest.TestCase):
    def test_only_self_government_is_municipal_office(self):
        controls = (ROOT / "inventory-map-controls.js").read_text(encoding="utf-8")
        source = re.search(r"^  function isMunicipalOffice\(.*?^  }$", controls, re.S | re.M).group(0)
        names = ["Magistrát města Brna", "Obecní úřad Troubsko", "Finanční úřad", "Česká školní inspekce"]
        result = run_js(
            "const foldSchoolText=t=>String(t).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();"
            + source + f"console.log(JSON.stringify({json.dumps(names)}.map(n=>"
            "isMunicipalOffice({office:'government'},n))))")
        self.assertEqual(result, [True, True, False, False])

    def test_school_record_without_location_stays_in_its_municipality(self):
        result = run_js("""
const schoolMunicipalityToleranceM=5000;
const normalizeInventoryText=t=>String(t||'').toLowerCase();
const places=new Map([['boskovice',[{location:1,km:35000}]],['brno',[{location:1,km:900}]]]);
const getSchoolCatalogIndex=()=>({placesByMunicipality:places});
const schoolPlaceDistance=(feature,item)=>item.km;
""" + js_function("isSchoolRecordInMunicipality") + """
const check=(tags,municipality)=>isSchoolRecordInMunicipality({tags},{municipality});
console.log(JSON.stringify([check({},'Boskovice'),check({},'Brno'),
  check({'addr:city':'Brno'},'Boskovice'),check({'addr:city':'Brno-střed'},'Brno')]));""")
        self.assertEqual(result, [False, True, False, True])

    def test_driveways_are_not_streets(self):
        rule = re.search(r"const streetTypes = .*?;.*?const isStreet = .*?;", TEMPLATE, re.S).group(0)
        rule = re.sub(r"const schoolTypesByRef = \{.*?\};", "", rule, flags=re.S)
        result = run_js(rule + "console.log(JSON.stringify([isStreet('residential'),"
                        "isStreet('service','driveway'),isStreet('footway'),isStreet('service')]))")
        self.assertEqual(result, [True, False, False, True])

    def test_registry_decides_healthcare_counts(self):
        self.assertIn("const liveCandidates = isCountedByRegistry ? []", TEMPLATE)


if __name__ == "__main__":
    unittest.main()
