"""Metodika ÚÚR: zařazení sídel, spádové okolí, vyšší centrum a komerční vybavení.

Testuje skutečný kód uur-settlement.js, settlement-data.js a commercial-points.js; vyžaduje Node.js.
"""
import json
import shutil
import subprocess
import unittest
from pathlib import Path

PROTOTYPE = Path(__file__).resolve().parents[1]
ROOT = PROTOTYPE.parent
METHOD = (ROOT / "uur-settlement.js").read_text(encoding="utf-8")
DATA = (PROTOTYPE / "settlement-data.js").read_text(encoding="utf-8")
COMMERCIAL = (PROTOTYPE / "commercial-points.js").read_text(encoding="utf-8")

# Malá smyšlená síť: Velké (C) a Malé (G) centrum, dvě vsi a jedna vzdálená obec.
SAMPLE = """
const one = (...kinds) => Object.fromEntries(kinds.map((kind) => [kind, [1, []]]));
const VILLAGE = one("ms", "zs", "lekar", "stravovani", "knihovna", "obchod");
const TOWN = one("ss", "specialista", "seniori", "kultura", "remesla", "banky", "policie");
window.SETTLEMENT_DATA = {
  centers: [{code: 1, name: "Krajské", category: "A2", people: 400000}],
  brno: {code: 1, name: "Krajské", people: 400000},
  units: [
    {code: 10, name: "Velké", people: 25000, inside: true, departures: 100, found: {ms: [2, ["MŠ Jih"], 180], ...TOWN}},
    {code: 11, name: "Malé", people: 2500, inside: true, departures: 10, found: VILLAGE},
    {code: 12, name: "Ves", people: 300, inside: true, departures: 2, found: {}},
    {code: 13, name: "Dálka", people: 900, inside: true, departures: 2, found: {}}],
  reach: [[2, 0, 10, 8, 25], [2, 1, 5, 4, 12], [3, 0, 14, 12, null], [3, 1, 30, 25, null], [1, 0, 9, 8, 20]],
  centerReach: {0: [[0, 12, 10, 28]], 1: [[0, 25, 20, 45]], 2: [[0, 20, 18, 30]]}
};
const s = new window.UurSettlement.Settlements(window.SETTLEMENT_DATA);
"""


@unittest.skipUnless(shutil.which("node"), "Node.js není nainstalovaný.")
class UurSettlementTests(unittest.TestCase):
    def run_js(self, data: str, expression: str):
        script = "\n".join(["const window = {};", METHOD, data,
                            f"console.log(JSON.stringify({expression}));"])
        result = subprocess.run(["node", "-"], input=script, capture_output=True,
                                text=True, encoding="utf-8", check=False)
        self.assertEqual(result.returncode, 0, result.stderr)
        return json.loads(result.stdout)

    def real(self, expression: str):
        return self.run_js(DATA + "\nconst s = new window.UurSettlement.Settlements(window.SETTLEMENT_DATA);",
                           expression)

    def test_thresholds_follow_the_methodology(self):
        self.assertEqual(self.run_js("", "[1999,2000,5000,10000,15000,20000,50000,100000]"
                                         ".map(window.UurSettlement.categoryByPopulation)"),
                         [None, "G", "F", "E", "D", "C", "B", "A"])

    def test_town_outside_ministry_list_is_at_most_e(self):
        self.assertEqual(self.run_js(SAMPLE, "s.find('Velké').category"), "E")

    def test_category_needs_people_and_at_least_half_of_the_equipment(self):
        self.assertEqual(self.run_js(SAMPLE, """[
          {name:'a', people:2500, departures:0, found:VILLAGE},
          {name:'b', people:2500, departures:0, found:one('ms')},
          {name:'c', people:1900, departures:0, found:VILLAGE},
          {name:'d', people:1900, departures:0, found:{...VILLAGE, ...one('denni_sluzby','pecovatelska','posta')}},
          {name:'e', people:1700, departures:0, found:{...VILLAGE, ...one('denni_sluzby','pecovatelska','posta')}}]
          .map(unit => s.assess(unit).category)"""), ["G", None, None, "G", None])

    def test_registered_capacity_is_reported_only_where_registries_have_it(self):
        data = SAMPLE.replace("...TOWN}", "...TOWN, ss: [2, ['Gymnázium'], 640]}")
        result = dict(self.run_js(data, "s.checkUnit(s.find('Velké'),0,2).map(c=>[c.entry.key,c.capacity])"))
        self.assertEqual((result["secondary"], result["seniors"], result["post"]), (640, None, None))

    def test_settlement_belongs_to_the_nearest_center(self):
        self.assertEqual(self.run_js(SAMPLE, "[s.catchment(s.find('Malé')), s.catchment(s.find('Velké'))]"
                                             ".map(c=>c.units.map(u=>[u.unit.name,u.minutes]))"),
                         [[["Ves", 12]], [["Malé", 20], ["Ves", 25], ["Dálka", 28]]])

    def test_missing_connection_counts_as_double_car_time(self):
        self.assertEqual(self.run_js(SAMPLE, "[{ride:17,car:5},{ride:null,car:14},{ride:null,car:null}]"
                                             ".map(r=>window.UurSettlement.Settlements.minutes(r)).map(String)"),
                         ["17", "28", "Infinity"])

    def test_higher_center_reports_reach_limit(self):
        self.assertEqual(self.run_js(SAMPLE, "s.higherCenters(s.find('Malé'))"
                                             ".map(c=>[c.name,c.minutes,c.withinLimit])"),
                         [["Velké", 20, True], ["Krajské", 45, False]])

    def test_every_requirement_is_looked_up_and_names_its_database(self):
        result = self.run_js(SAMPLE, "Object.fromEntries(s.checkUnit(s.find('Velké'), 0, 4)"
                                     ".map(({entry, status, sources}) => [entry.key, [status, sources.length > 0]]))")
        self.assertEqual((result["kindergarten"], result["post"]), (["present", True], ["missing", True]))
        self.assertTrue(all(status != "unknown" and sourced for status, sourced in result.values()))

    def test_city_survey_is_named_only_where_it_was_made(self):
        sources = self.real("['Brno-Bystrc', 'Tišnov'].map((name) => "
                            "s.checkUnit(s.find(name), 2, 3).find(({entry}) => entry.key === 'retailZone').sources)")
        self.assertEqual([["KAM" in source for source in row] for row in sources], [[True], [False]])

    def test_real_settlements_are_classified_and_reach_brno(self):
        result = self.real("['Brno-Bystrc','Bystrc','Šlapanice','Kuřim','Brno'].map(n=>s.find(n))"
                           ".map(u=>[u.name,u.category,s.catchment(u).people>0])")
        self.assertEqual(result, [["Brno-Bystrc", "C", True], ["Brno-Bystrc", "C", True],
                                  ["Šlapanice", "F", True], ["Kuřim", "E", True], ["Brno", "A2", True]])
        self.assertIsNone(self.real("s.find('Neexistující obec')"))

    def test_commercial_kinds_ignore_public_equipment_and_vacant_shops(self):
        stub = ("const L={layerGroup:()=>({}),circleMarker:()=>({}),canvas:()=>({})};"
                "const document={addEventListener(){},querySelector:()=>null};")
        script = "\n".join(["const window = {};", stub, COMMERCIAL,
                            "console.log(JSON.stringify([{amenity:'restaurant'},{shop:'supermarket'},{shop:'clothes'},"
                            "{shop:'hairdresser'},{tourism:'hotel'},{amenity:'bank'},{shop:'vacant'},{amenity:'school'}]"
                            ".map(window.commercialKind)));"])
        result = subprocess.run(["node", "-"], input=script, capture_output=True,
                                text=True, encoding="utf-8", check=False)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout),
                         ["food", "grocery", "shop", "services", "lodging", "finance", None, None])


if __name__ == "__main__":
    unittest.main()
