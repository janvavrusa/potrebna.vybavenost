"""Přenos z mapy do aplikace: převod jednotek, párování položek a limity.

Testuje skutečný kód z app.js a šablony mapy; vyžaduje Node.js.
"""
import json
import re
import shutil
import subprocess
import unittest
from pathlib import Path

PROTOTYPE = Path(__file__).resolve().parents[1]
APP = (PROTOTYPE.parent / "app.js").read_text(encoding="utf-8")
TEMPLATE = (PROTOTYPE / "export-map-template.html").read_text(encoding="utf-8")

STUBS = """
const state = {capacityEdits:{}, inventoryImports:{}, itemEstimateValues:{},
  capacityLimits:{growth:{},analysis:{}}, items:[
  {id:"VYB_01",key:"VYB_01#1",category:"ŠKOLSTVÍ",unit:"děti"},
  {id:"VYB_04B",key:"VYB_04B#11",category:"ZELEŇ",unit:"park"},
  {id:"VYB_06B",key:"VYB_06B#14",category:"SOCIÁLNÍ SLUŽBY",unit:"bytů"},
  {id:"VYB_17",key:"VYB_17#20",category:"ZDRAVOTNICTVÍ",unit:"FTE"},
  {id:"VYB_19",key:"VYB_19#22",category:"ZDRAVOTNICTVÍ",unit:"FTE"},
  {id:"VYB_15A_1",key:"VYB_15A_1#36",category:"PARKOVÁNÍ",unit:"stání"},
  {id:"VYB_19",key:"VYB_19#47",category:"TECHNICKÁ INFRASTRUKTURA",unit:"areál"}]};
let bedsPerFlat = 1.5, limit = .5;
const numericOrNull = v => v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v);
const getSecondary = () => bedsPerFlat;
const formatNumber = v => String(v).replace(".", ",");
const czechCountUnit = (v, a, b, c) => v === 1 ? a : v >= 2 && v <= 4 ? b : c;
const getCapacityUnit = item => item.unit;
const getCapacityEdit = item => state.capacityEdits[item.key] || {quantity:"", source:"", note:"", date:""};
const getLocalIsoDate = () => "2026-12-13";
const getCapacityPoolKey = item => item.key;
const isHealthcareItem = item => item.category.includes("ZDRAVOTNICTVÍ");
const getReserveLimit = () => limit;
const getReachPlaceCount = () => 0;
const getFoundCapacity = item => numericOrNull(getCapacityEdit(item).quantity);
const item = key => state.items.find(i => i.key === key);
const row = (ref, foundCount, capacity, extra = {}) => ({ref, appId:ref, osmStatus:"candidate",
  category:"", foundCount, capacity, capacityAvailable:capacity !== null,
  capacitySource:"registr", capacityMethod:"registered", ...extra});
"""


def function_source(text: str, name: str) -> str:
    match = re.search(rf"^( *)function {name}\(.*?^\1}}", text, re.M | re.S)
    if not match:
        raise AssertionError(f"Funkce {name} nebyla nalezena.")
    return match.group(0)


@unittest.skipUnless(shutil.which("node"), "Node.js není nainstalovaný.")
class AppTransferTests(unittest.TestCase):
    def run_js(self, expression: str):
        start = APP.index("const AUTOMATED_CAPACITY_PREFIX")
        end = APP.index("// ---- Průvodce přenosem z mapy")
        script = "\n".join([
            STUBS, APP[start:end],
            function_source(APP, "getAllowedCapacityUse"),
            function_source(APP, "creditNearbyCapacity"),
            f"console.log(JSON.stringify((() => {{ {expression} }})()));",
        ])
        result = subprocess.run(["node", "-"], input=script, capture_output=True,
                                text=True, encoding="utf-8", check=False)
        self.assertEqual(result.returncode, 0, result.stderr)
        return json.loads(result.stdout)

    def test_beds_use_stated_room_size_and_default_otherwise(self):
        self.assertEqual(self.run_js("""
          const only = convertBedsToFlats({capacity:88}).flats;
          const mixed = convertBedsToFlats({bedGroups:[{beds:40,bedsPerFlat:2},{beds:30,bedsPerFlat:null}]}).flats;
          return [only, mixed];"""), [59, 40])

    def test_changed_room_size_recalculates_only_automatic_value(self):
        self.assertEqual(self.run_js("""
          applyInventoryCapacityImport({rows:[row("VYB_06B", 1, 88)]});
          bedsPerFlat = 2; recalculateImportedFlats();
          const automatic = state.capacityEdits["VYB_06B#14"].quantity;
          Object.assign(state.capacityEdits["VYB_06B#14"], {quantity:"70", source:"vlastní"});
          bedsPerFlat = 1; recalculateImportedFlats();
          return [automatic, state.capacityEdits["VYB_06B#14"].quantity];"""), ["44", "70"])

    def test_shared_id_matches_dentist_and_waste_yard_separately(self):
        self.assertEqual(self.run_js("""
          applyInventoryCapacityImport({rows:[
            row("VYB_19_healthcare", 3, 3, {appId:"VYB_19"}),
            row("VYB_19", 1, 1, {category:"TECHNICKÁ INFRASTRUKTURA"})]});
          return [getInventoryImport(item("VYB_19#22")).foundCount,
            getInventoryImport(item("VYB_19#47")).foundCount,
            state.capacityEdits["VYB_19#22"].quantity];"""), [3, 1, "3"])

    def test_parks_are_counted_and_unknown_capacity_is_not_invented(self):
        self.assertEqual(self.run_js("""
          const entries = applyInventoryCapacityImport({rows:[
            row("VYB_04B", 2, null), row("VYB_01", 4, null)]});
          return entries.map(e => [e.item.id, e.foundCount, e.quantity]);"""),
            [["VYB_04B", 2, 2], ["VYB_01", 4, None]])

    def test_limit_applies_to_found_capacity_and_never_exceeds_need(self):
        self.assertEqual(self.run_js("""
          state.capacityEdits["VYB_01#1"] = {quantity:"323"};
          const big = creditNearbyCapacity(item("VYB_01#1"), 78);
          limit = .1; const small = creditNearbyCapacity(item("VYB_01#1"), 78);
          limit = 0; const none = creditNearbyCapacity(item("VYB_01#1"), 78);
          return [big, small, none].map(b => [b.applied, b.remaining]);"""),
            [[78, 0], [32, 46], [0, 78]])

    def test_map_reads_room_size_from_description(self):
        script = "\n".join([
            "const normalizeInventoryText = v => String(v || '').normalize('NFD')"
            ".replace(/[\\u0300-\\u036f]/g, '').toLowerCase();",
            function_source(TEMPLATE, "socialBedsPerFlat"),
            "console.log(JSON.stringify(['jednolůžkové a dvoulůžkové pokoje',"
            "'převážně dvoulůžkové, výjimečně jednolůžkové', 'vícelůžkové pokoje', '']"
            ".map(socialBedsPerFlat)));",
        ])
        result = subprocess.run(["node", "-"], input=script, capture_output=True,
                                text=True, encoding="utf-8", check=False)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout), [1.5, 2, None, None])


@unittest.skipUnless(shutil.which("node"), "Node.js není nainstalovaný.")
class OverviewTests(unittest.TestCase):
    def run_js(self, script: str):
        result = subprocess.run(["node", "-"], input=script, capture_output=True,
                                text=True, encoding="utf-8", check=False)
        self.assertEqual(result.returncode, 0, result.stderr)
        return json.loads(result.stdout)

    def test_missing_housing_land_is_estimated_from_floor_area(self):
        self.assertEqual(self.run_js("\n".join([
            "let primary={PARKING_TOTAL_HPP:81685,S_uzemi:50};",
            "const numericOrNull=v=>v===null||v===undefined||v===''?null:Number(v);",
            "const getPrimary=c=>primary[c]??null;const getNewHouseholds=()=>1000;",
            "const getSecondary=n=>({'HPP na byt':80,'Průměrná podlažnost':5,'Koeficient zastavění':.3})[n];",
            function_source(APP, "estimateHousingLand"),
            "const full=estimateHousingLand();primary.S_uzemi=3;const small=estimateHousingLand();",
            "primary={};console.log(JSON.stringify([full,small,estimateHousingLand()]));",
        ])), [5.5, 3, 5.4])

    def test_higher_standard_takes_over_lower_one_and_never_lowers_it(self):
        result = self.run_js("\n".join([
            "const USER_SCENARIO_CATEGORY='U',SPECIAL_BUILDING_PARKING_REALIZATION_KEY='sp',PARKING_CATEGORY='P';",
            "const costs={legal:{a:10},recommended:{a:5,b:7,x:99},review:{c:3,u:4},reserve:{r:2},infrastructure:{i:1}};",
            "const state={items:[]},numericOrNull=v=>v;",
            "const getRequirementItems=(records,kind)=>Object.keys(costs[kind]||{})",
            "  .map(id=>({id,key:id,category:id==='u'?'U':'K'}));",
            "const getSpecialBuildingParkingEstimate=()=>null,getUurOverviewEntries=()=>[{key:'x',cost:8}];",
            "const isMmrRequirementInactive=item=>item.id==='x';",
            "const getOverviewEntry=(item,kind)=>({key:item.key,kind,name:item.id,cost:costs[kind][item.id]});",
            function_source(APP, "getOverviewTargets"),
            "console.log(JSON.stringify(Object.fromEntries(Object.entries(getOverviewTargets())",
            "  .map(([k,list])=>[k,list.reduce((sum,e)=>sum+e.cost,0)]))));",
        ]))
        self.assertEqual(result, {"legal": 10, "recommended": 17, "review": 20, "user": 26, "uur": 8})

    def test_row_shows_the_quantity_its_price_is_based_on(self):
        """Sociální služby oceňuje odhad podle obyvatel, ne počet z modelového sešitu."""
        self.assertEqual(self.run_js("\n".join([
            "const numericOrNull=v=>v===null||v===undefined?null:Number(v),formatNumber=String;",
            "const ESTIMATE_QUANTITY_IDS=new Set(['VYB_15B_1']);",
            "const czechCountUnit=(v,a,b,c)=>v===1?a:v>=2&&v<=4?b:c;",
            "const formatRequirementSummaryAmount=(item,q)=>`${q} ${item.unit}`;",
            function_source(APP, "isPricedByEstimate"), function_source(APP, "getEstimateQuantityText"),
            "const social={id:'S',socialDemographic:{unitForms:['místo','místa','míst']}};",
            "const parking={id:'VYB_15B_1',unit:'stání'},other={id:'VYB_19',unit:'areál'};",
            "const e={type:'item',quantity:137};",
            "console.log(JSON.stringify([getEstimateQuantityText(social,e),getEstimateQuantityText(parking,e),",
            "  [social,parking,other].map(i=>isPricedByEstimate(i,e))]));",
        ])), ["137 míst", "137 stání", [True, True, False]])

    def test_equipment_lists_start_collapsed(self):
        source = function_source(APP, "isRequirementListCollapsed")
        self.assertEqual(self.run_js(
            "const state={collapsedLists:{uur:false}};" + source
            + ";console.log(JSON.stringify([isRequirementListCollapsed('legal'),isRequirementListCollapsed('uur')]))"),
            [True, False])


if __name__ == "__main__":
    unittest.main()
