"""Dosah od obytných domů, síť lékařů, dojezdy, stanoviště odpadu a brněnské obchody.

Testuje skutečný kód app.js a area-checks.js i vygenerovaná data; vyžaduje Node.js.
"""
import json
import re
import shutil
import subprocess
import sys
import unittest
from pathlib import Path

PROTOTYPE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PROTOTYPE))
import survey_places  # noqa: E402

ROOT = PROTOTYPE.parent
APP = (ROOT / "app.js").read_text(encoding="utf-8")


def read(*path: str) -> str:
    return ROOT.joinpath(*path).read_text(encoding="utf-8")


def function_source(name: str) -> str:
    match = re.search(rf"^function {name}\(.*?^}}", APP, re.M | re.S)
    if not match:
        raise AssertionError(f"Funkce {name} nebyla nalezena.")
    return match.group(0)


# Rovná ulice: 41 polí po 10 m, dům v každém poli.
STREET = """
const street = (homes, columns = 41) => ({cell:10, columns, rows:1, homes,
  walkable:new Uint8Array(columns).fill(1), coverage:new Map(),
  residents:Float64Array.from({length:columns}, (_, i) => homes.includes(i) ? 3 : 0)});
const all = [...Array(41).keys()];
"""


@unittest.skipUnless(shutil.which("node"), "Node.js není nainstalovaný.")
class AreaCheckTests(unittest.TestCase):
    def run_js(self, *parts: str):
        result = subprocess.run(["node", "-"], input="\n".join(["const window = {};", *parts]),
                                capture_output=True, text=True, encoding="utf-8", check=False)
        self.assertEqual(result.returncode, 0, result.stderr)
        return json.loads(result.stdout)

    def coverage(self, expression: str):
        names = ("getReachableHomes", "snapToWalkable", "solveCoverage", "getPlannedHomesNear", "getPlannedLattice")
        return self.run_js(STREET, *map(function_source, names),
                           f"console.log(JSON.stringify({expression}));")

    def test_smallest_number_of_places_reaches_every_home(self):
        """Jedno místo s dosahem 50 m obslouží 11 domů, na 41 domů stačí čtyři."""
        self.assertEqual(self.coverage("solveCoverage(street(all), 50).missing"), 4)
        self.assertEqual(self.coverage("solveCoverage(street(all), 400).missing"), 1)

    def test_existing_place_lowers_only_the_homes_it_reaches(self):
        result = self.coverage("(({missing, served, openResidents}) => [missing, served, openResidents])"
                               "(solveCoverage(street(all), 50, [5]))")
        self.assertEqual(result, [3, 11, 90])

    def test_unconnected_homes_need_their_own_place(self):
        self.assertEqual(self.coverage("(() => { const m = street([0, 4]); m.walkable[2] = 0;"
                                       "return solveCoverage(m, 400).missing; })()"), 2)

    def checks(self, expression: str):
        return self.run_js(read("area-checks.js"), read("oblastni-kapacity-prototype", "doctor-network.js"),
                           read("oblastni-kapacity-prototype", "access-data.js"),
                           "const A = window.AreaChecks, D = new A.DoctorNetwork(window.DOCTOR_NETWORK);",
                           f"console.log(JSON.stringify({expression}));")

    def test_doctor_need_is_the_smaller_of_growth_and_missing_average(self):
        """Průměr 1 úvazek na 1 000 lidí, 10 000 stávajících a 2 000 nových."""
        result = self.checks("[14, 11, 5, null].map(fte => "
                             "A.assessNeed({perPerson:.001, people:2000, basePeople:10000, fte}).remaining)")
        self.assertEqual([round(value, 6) for value in result], [0, 1, 2, 2])

    def test_every_average_level_is_available(self):
        result = self.checks("Object.keys(A.AVERAGE_LEVELS).map(level =>"
                             " D.average('Praktický lékař pro dospělé', 1, level, null).perHundredThousand)")
        self.assertEqual(len(result), 3)
        self.assertTrue(all(30 < value < 90 for value in result), result)

    def test_profession_without_table_uses_its_group_average(self):
        self.assertEqual(self.checks("(({borrowed, perPerson}) => [borrowed, perPerson > 0])"
                                     "(D.average('Neznámý obor', 3, 'region', null))"), [True, True])

    def test_whole_city_is_judged_by_its_worst_served_part(self):
        self.assertEqual(self.run_js(read("area-checks.js"), """
          const n = new window.AreaChecks.AccessNetwork({kinds:["zzs"], names:["Jih","Sever"],
            units:{1:[[0,4,2,9]], 2:[[1,11,7,null]]}, fire:{1:[5,9,14], 2:[8,16]}, present:{}});
          console.log(JSON.stringify([n.nearest([1,2],"zzs"), n.fireUnits([1,2],10), n.nearest([1],"jiné")]));"""),
            [{"code": 2, "name": "Sever", "car": 11, "km": 7, "ride": None}, 1, None])

    def test_waste_stand_grows_with_people_it_serves(self):
        constants = re.search(r"const WASTE_STAND_IDS.*?WASTE_STAND_MINIMUM_M2 = \d+;", APP, re.S).group(0)
        self.assertEqual(self.run_js(constants, """
          let residents = 0;
          const numericOrNull = Number, derivedValues = () => ({O_celk:0});
          const getItemEstimateValue = (item, code) => code === "WASTE_LITERS_PER_PERSON_DAY" ? 5 : 1;
          const calculateSpatialEstimate = () => ({missing:2, planned:null, today:{openResidents:residents}});""",
            function_source("getWasteStandSize"), """
          console.log(JSON.stringify([100, 400].map(value => { residents = value;
            const size = getWasteStandSize({id:"VYB_18A"}); return [size.bins, size.area]; })));"""),
            [[4, 12], [7, 21]])

    def test_item_is_satisfied_only_when_all_its_variants_are(self):
        self.assertEqual(self.run_js("""
          const getCapacityEdit = () => ({});
          const card = (kind, ...classes) => ({dataset:{itemKey:"a", kind}, classList:{contains:c => classes.includes(c)}});
          const cards = [card("legal", "is-capacity-satisfied"), card("recommended")];
          const document = {querySelectorAll:() => cards};""", function_source("isItemCapacitySatisfied"), """
          const a = {key:"a"};
          console.log(JSON.stringify([isItemCapacitySatisfied(a), isItemCapacitySatisfied(a, "legal"),
            isItemCapacitySatisfied(a, "recommended"), isItemCapacitySatisfied({key:"b"})]));"""),
            [False, True, False, False])

    def commercial(self, counts: str, tier: int = 1, level: str = "{key:'project'}", count: int = 5):
        return self.run_js(
            f"const state = {{commercial:{counts}}}; const check = {{count:{count},"
            f" entry:{{commercial:'food', tier:{tier}, minimum:3}}}};",
            "const getUurMeasure = () => null;", function_source("getUurMeasuredShare"),
            function_source("evaluateUurCommercial"),
            "const {status, isWaiting, isInArea} = evaluateUurCommercial(check, " + level + ");"
            "console.log(JSON.stringify([status, isWaiting, isInArea]));")

    def test_commercial_equipment_waits_for_the_area_analysis(self):
        """Bez přenesené analýzy není komerční vybavení splněné, ani když v sídle je."""
        self.assertEqual(self.commercial("null"), ["open", True, False])
        self.assertEqual(self.commercial("{counts:{food:3}}"), ["done", False, True])
        self.assertEqual(self.commercial("{counts:{food:2}}"), ["open", False, True])

    def test_higher_commercial_equipment_is_judged_in_the_whole_settlement(self):
        self.assertEqual(self.commercial("{counts:{food:0}}", tier=3), ["done", False, False])
        self.assertEqual(self.commercial("{counts:{food:0}}", level="{key:'unit'}"), ["done", False, False])
        self.assertEqual(self.commercial("{counts:{food:9}}", level="{key:'unit'}", count=1), ["open", False, False])

    def measure(self, by_capacity: bool, count: int, project: int = 1000, informative: bool = False):
        """Díl projektu na bazénu ve městě, kde spolu s projektem žije 60 000 lidí."""
        return self.run_js(read("uur-settlement.js"), f"""
          const getPrimary = () => {project}, numericOrNull = Number;
          const isUurByCapacity = () => {str(by_capacity).lower()}, getUurRate = () => 10000;
          const getUurServedPeople = () => ({{catchment:0, added:{project}, people:60000}});
          const UUR_SETTLEMENTS = {{average: () => 1}};""", function_source("getUurAreaCost"), function_source("getUurMeasure"), f"""
          const entry = window.UurSettlement.CATALOG.find(({{key}}) => key === "pool");
          const area = getUurMeasure({{entry, count:{count}}}, {{isInformative:{str(informative).lower()}}});
          console.log(JSON.stringify(area && [area.need, area.capacity, Math.round(area.remaining), area.cost > 0]));""")

    def test_capacity_rigor_prices_only_the_share_of_the_project(self):
        self.assertEqual(self.measure(True, 0), [660, 0, 11, True])
        self.assertEqual(self.measure(True, 3), [660, 936, 0, False])

    def test_list_rigor_and_information_for_other_towns_are_not_measured(self):
        self.assertIsNone(self.measure(False, 0))
        self.assertIsNone(self.measure(True, 0, informative=True))

    def senior_homes(self, beds: int):
        return self.run_js(f"""
          const getBedsPerFlat = () => 1.5, withPopulation = (people) => ({{people}}).people / 1000;
          const getRequirementBalance = () => ({{need:10, unit:"bytů"}});
          const getUurServedPeople = () => ({{catchment:0, added:0, people:40000}});""",
            function_source("getUurAreaCapacity"), f"""
          const area = getUurAreaCapacity({{id:"VYB_06B"}}, "recommended", {{capacity:{beds}}}, {{}});
          console.log(JSON.stringify([area.capacity, area.beds, area.need, area.applied]));""")

    def test_registered_beds_are_converted_to_flats(self):
        self.assertEqual(self.senior_homes(44), [29, 44, 40, 0])
        self.assertEqual(self.senior_homes(60), [40, 60, 40, 10])


class SurveyTests(unittest.TestCase):
    """Odhad zón obchodu a hlavních poboček z polohy provozoven."""

    @staticmethod
    def row_of_units(count: int, step: float, goods: int = 99):
        return [{"point": (49.2, 16.6 + index * step), "goods": index < goods, "site": ""} for index in range(count)]

    def test_zone_needs_neighbouring_units_and_enough_shops(self):
        near, far = .0004, .002  # asi 29 a 146 metrů
        self.assertEqual([len(zone["members"]) for zone in survey_places.retail_zones(self.row_of_units(12, near), [])], [12])
        self.assertEqual(survey_places.retail_zones(self.row_of_units(12, far), []), [])
        self.assertEqual(survey_places.retail_zones(self.row_of_units(9, near), []), [])
        self.assertEqual(survey_places.retail_zones(self.row_of_units(12, near, goods=3), []), [])

    def test_main_branch_is_the_most_central_one_of_a_larger_network(self):
        row = lambda name, lat: {"group": "PPP - banka", "name": name, "point": (lat, 16.608)}
        rows = [row("Velká banka", lat) for lat in (49.25, 49.196, 49.15)] + [row("Malá banka", 49.195)] * 2
        self.assertEqual(survey_places.main_branches(rows), [(49.196, 16.608, "Velká banka")])

    def test_only_halls_for_ball_games_count_as_sports_halls(self):
        yes = ["Sportovní hala Líšeň", "Hala Vodova", "Městská hala míčových sportů"]
        no = ["Zimní hala Rondo hokej", "Squash hala", "Laser Arena", "Tenisová hala", "Fitness hala", "Tržnice hala"]
        self.assertEqual([name for name in yes + no if survey_places.is_sports_hall(name)], yes)

    def test_map_tags_decide_about_a_hall_without_a_telling_name(self):
        hall = survey_places.osm_sports_hall
        self.assertTrue(hall({"name": "Sportovní hala", "building": "sports_hall", "sport": "handball;futsal"}))
        self.assertFalse(hall({"name": "Sportovní hala", "building": "sports_hall", "sport": "climbing"}))
        self.assertFalse(hall({"name": "Sokolovna", "building": "sports_hall"}))


@unittest.skipUnless(shutil.which("node"), "Node.js není nainstalovaný.")
class CapacityAverageTests(unittest.TestCase):
    def run_js(self, *parts: str):
        result = subprocess.run(["node", "-"], input="\n".join(["const window = {};", read("capacity-averages.js"), *parts]),
                                capture_output=True, text=True, encoding="utf-8", check=False)
        self.assertEqual(result.returncode, 0, result.stderr)
        return json.loads(result.stdout)

    def test_every_average_is_a_share_with_a_source(self):
        items = self.run_js("const {AREAS, find} = window.CapacityAverages;"
                            "console.log(JSON.stringify(Object.entries(AREAS).flatMap(([area, {items}]) =>"
                            "Object.keys(items).map(id => ({area, id, ...find(area, id)})))));")
        self.assertGreater(len(items), 15)
        for item in items:
            with self.subTest(area=item["area"], id=item["id"]):
                self.assertTrue(0 < item["occupancy"] < 1)
                self.assertAlmostEqual(item["free"], 1 - item["occupancy"], delta=.005)
                self.assertTrue(item["url"].startswith("https://") and item["name"] and item["note"])

    def test_missing_brno_value_is_marked_as_the_czech_one(self):
        self.assertEqual(self.run_js("const {find} = window.CapacityAverages; console.log(JSON.stringify("
                                     "[find('brno', 'VYB_02C_2').place, find('brno', 'VYB_06B').place,"
                                     " find('brno', 'VYB_02A').place, find('cz', 'VYB_15B_1'), find('brno', 'VYB_16')]));"),
                         ["ČR", "Jihomoravský kraj", "Brno", None, None])

    def limits(self, setup: str):
        names = ("normalizeCapacityProfile", "getCapacityProfile", "getCapacityAverage", "getOwnReserveLimit",
                 "getReserveLimit", "adoptCapacityProfile", "setOwnReserveLimit")
        return self.run_js("const CAPACITY_AVERAGES = window.CapacityAverages;"
                           "const school = {id:'VYB_02A', key:'s'}, park = {id:'VYB_04B', key:'p'};"
                           "const state = {mode:'growth', capacityProfile:'own', capacityLimits:{growth:{s:.4}, analysis:{}}};"
                           "const getDemandMode = () => state.mode, getCommonReserveLimit = (mode = state.mode) => mode === 'growth' ? .5 : 1;"
                           "const numericOrNull = value => value ?? null, getCapacityPoolKey = item => item.key;"
                           "const getCapacityLimitItems = () => [{item:school}, {item:park}];",
                           *map(function_source, names), setup,
                           "console.log(JSON.stringify([getReserveLimit(school), getReserveLimit(park), state.capacityProfile]));")

    def test_profile_replaces_own_limits_only_for_new_development(self):
        self.assertEqual(self.limits(""), [.4, .5, "own"])
        self.assertEqual(self.limits("state.capacityProfile = 'brno';"), [.16, .5, "brno"])
        self.assertEqual(self.limits("state.capacityProfile = 'brno'; state.mode = 'analysis';"), [1, 1, "brno"])

    def test_editing_an_average_turns_the_numbers_into_own_ones(self):
        self.assertEqual(self.limits("state.capacityProfile = 'cz'; setOwnReserveLimit(park, .7);"), [.26, .7, "own"])

    def test_each_part_edits_only_its_own_shares(self):
        setup = ("state.mode = 'analysis'; state.capacityProfile = 'brno'; setOwnReserveLimit(park, .7, 'growth');"
                 "setOwnReserveLimit(school, .9, 'analysis');")
        self.assertEqual(self.limits(setup), [.9, 1, "own"])
        self.assertEqual(self.limits(setup + "state.mode = 'growth';"), [.16, .7, "own"])

    def test_unknown_profile_from_a_file_is_ignored(self):
        self.assertEqual(self.limits("state.capacityProfile = normalizeCapacityProfile('praha');")[2], "own")


def run_node(*parts: str):
    result = subprocess.run(["node", "-"], input="\n".join(parts), capture_output=True, text=True,
                            encoding="utf-8", check=False)
    if result.returncode:
        raise AssertionError(result.stderr)
    return json.loads(result.stdout)


class TerritoryTypeTests(unittest.TestCase):
    def test_mmr_type_follows_the_size_of_the_municipality(self):
        types = run_node("const UUR_SETTLEMENTS = {brno: {people: 400000}}, formatNumber = String;",
                         function_source("getMmrTerritoryType"),
                         "const unit = (people, isPart = false) => getMmrTerritoryType({name: 'X', people, isPart}).type;"
                         "console.log(JSON.stringify([unit(10000), unit(9999), unit(2000), unit(1999), unit(23000, true),"
                         " unit(800, true), getMmrTerritoryType(null)]));")
        self.assertEqual(types, ["A", "C", "C", "D", "A", "D", None])


class UserModeTests(unittest.TestCase):
    def test_modes_hide_only_known_parts_and_have_a_guide(self):
        modes, topics = run_node("const window = {}, localStorage = {getItem: () => null, setItem() {}};",
                                 read("user-modes.js"),
                                 "console.log(JSON.stringify([window.UserModes.MODES, window.UserModes.TOPICS]));")
        self.assertEqual(modes["basic"]["hide"], [])
        self.assertGreaterEqual(len(modes), 6)
        for key, mode in modes.items():
            with self.subTest(mode=key):
                self.assertLessEqual(set(mode["hide"]), set(topics))
                self.assertTrue(mode["label"] and mode["text"])
                self.assertTrue(mode["icon"] and mode["audience"])
                if key == "basic":
                    continue
                self.assertGreaterEqual(len(mode["guide"]), 5)
                self.assertTrue(mode["summary"] and mode["shows"])
        self.assertIn("costs", modes["planner"]["hide"])
        self.assertFalse({"recommended", "uur"} & set(modes["authority"]["hide"]))


class ParkingTests(unittest.TestCase):
    def test_table_of_decree_146_2024(self):
        source = read("app.js")
        start = source.index("const PARKING_PURPOSES = {")
        table, items = run_node(source[start:source.index("\n};", source.index("const PARKING_PURPOSE_BY_ITEM")) + 3],
                                "console.log(JSON.stringify([PARKING_PURPOSES, PARKING_PURPOSE_BY_ITEM]));")
        per_stall = {code: [part["perStall"] for part in purpose["parts"]] for code, purpose in table.items()}
        self.assertEqual(per_stall["6a"], [20])
        self.assertEqual(per_stall["6b"], [30])
        self.assertEqual(per_stall["8b"], [0.5, 3])
        self.assertLessEqual(set(items.values()), set(table))

    def test_waste_yard_is_not_a_doctor_office(self):
        result = run_node("const PARKING_PURPOSE_BY_ITEM = {VYB_19: '8b'};",
                          "const isHealthcareItem = (item) => item.healthcare; const isMmrWasteYard = (item) => !item.healthcare;",
                          function_source("getParkingPurposeCode"),
                          "console.log(JSON.stringify([getParkingPurposeCode({id: 'VYB_19', healthcare: true}),"
                          " getParkingPurposeCode({id: 'VYB_19', healthcare: false})]));")
        self.assertEqual(result, ["8b", None])

    def test_default_area_never_replaces_own_place(self):
        result = run_node("let state; const check = (value) => { state = {inventoryImports: {}, primaryValues: {},"
                          " defaults: {primary: {OBEC: 'Brno'}}, ...value}; return needsDefaultArea('Brno-Bystrc'); };",
                          function_source("needsDefaultArea"),
                          "console.log(JSON.stringify([check({}), check({primaryValues: {OBEC: 'Brno'}}),"
                          " check({primaryValues: {OBEC: 'Troubsko'}}), check({inventoryImports: {a: 1}}),"
                          " check({isBlankProject: true, inputsChanged: true})]));")
        self.assertEqual(result, [True, True, False, False, False])


class FollowedGroupTests(unittest.TestCase):
    def test_broken_saved_groups_are_dropped(self):
        self.assertEqual(run_node(function_source("normalizeRealizationFollows"),
                                  "console.log(JSON.stringify([normalizeRealizationFollows({legal: {known: ['a'], selected: ['a']},"
                                  " uur: {known: 'a'}, x: null}), normalizeRealizationFollows(undefined)]));"),
                         [{"legal": {"known": ["a"], "selected": ["a"]}}, {}])


class GeneratedDataTests(unittest.TestCase):
    def test_default_area_is_kamechy(self):
        text = read("oblastni-kapacity-prototype/default-area.js")
        self.assertIn('"name":"Kamechy"', text)
        self.assertIn("Brno-Bystrc", text)

    def test_brno_retail_comes_from_the_city_survey(self):
        text = (PROTOTYPE / "brno-retail.js").read_text(encoding="utf-8")
        self.assertIn("window.", text[:400])
        self.assertGreater(len(text), 100_000)


if __name__ == "__main__":
    unittest.main()
