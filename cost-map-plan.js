/*
 * Cenová mapa: co se má na každém místě splnit a kolik to stojí.
 *
 * Položky, jejich standard, ceny i počet obyvatel přebírá z hlavní aplikace (app.js):
 * platí to, co je vybrané k realizaci. Když vybrané není nic, vezme se celý standard,
 * který má uživatel nastavený jako cíl. Samotnou dostupnost počítá cost-map-core.js.
 */
window.CostMapPlan = (() => {
  "use strict";
  if (!UUR_SETTLEMENTS || !DOCTOR_NETWORK) return null;

  const units = UUR_SETTLEMENTS.data.units.filter((unit) => unit.inside);
  const RURAL = 7000; // 30 minut hromadnou dopravou včetně docházky, odhad
  const NEAR = 5000; // 15 minut hromadnou dopravou včetně docházky, odhad
  const byType = (city, town, village) => (unit) => unit.isPart ? city : unit.people > 2000 ? town : village;
  const metres = (value) => (unit) => value;

  /* Zařízení, u kterých rozhoduje i volná kapacita. Vzdálenosti po cestách podle tabulky MMR;
     profession = lékaři, jejichž kapacitu udává VZP. */
  const NETWORK = {
    VYB_01: { group: "ms", kind: "ms", label: "Mateřské školy", reach: (unit) => unit.people > 1000 ? 600 : RURAL },
    VYB_02A: { group: "zs1", kind: "zs", label: "Základní školy, 1. stupeň",
      reach: (unit) => unit.people > 2000 ? unit.isPart ? 600 : 800 : RURAL },
    VYB_02B: { group: "zs2", kind: "zs", label: "Základní školy, 2. stupeň", reach: (unit) => unit.people > 5000 ? 800 : RURAL },
    VYB_17: { group: "gp", kind: "gp", label: "Praktičtí lékaři", profession: "Praktický lékař pro dospělé", reach: metres(600) },
    VYB_18: { group: "pediatrician", kind: "pediatrician", label: "Dětští lékaři",
      profession: "Praktický lékař pro děti a dorost", reach: metres(600) },
    VYB_19: { group: "dentist", kind: "dentist", label: "Zubaři", profession: "Zubní lékař", reach: metres(600) }
  };
  /* Zařízení, u kterých stačí, že je v dosahu. Dosah 0 = musí stát přímo v sídle.
     guess = metodika vzdálenost nestanoví, je to odhad. */
  const PLACES = {
    VYB_02C_1: { kinds: ["ss"], reach: metres(RURAL), guess: true },
    VYB_02C_2: { kinds: ["zus"], reach: metres(RURAL), guess: true },
    VYB_03A: { kinds: ["hriste"], reach: metres(200) },
    VYB_03B: { kinds: ["hriste"], reach: metres(500) },
    VYB_03C: { kinds: ["sportoviste"], reach: byType(500, 500, 1000) },
    VYB_04B: { kinds: ["park"], reach: byType(300, 300, 0) },
    VYB_05B: { kinds: ["sportovni_hala"], reach: metres(NEAR), guess: true },
    VYB_06A: { kinds: ["denni_sluzby", "stacionar"], reach: byType(600, 600, RURAL) },
    VYB_06B: { kinds: ["seniori", "pecovatelska"], reach: metres(RURAL), guess: true },
    VYB_10A: { kinds: ["klubovna", "kultura"], reach: byType(600, 800, 800) },
    VYB_10B_1: { kinds: ["kultura"], reach: byType(1500, 1500, NEAR), guess: true },
    VYB_10B_2: { kinds: ["knihovna"], reach: byType(1500, 1500, NEAR), guess: true },
    VYB_10B_3: { kinds: ["divadlo"], reach: metres(RURAL), guess: true },
    VYB_11: { kinds: ["urad"], reach: byType(1500, 1500, NEAR), guess: true },
    VYB_12: { kinds: ["posta"], reach: byType(1500, 1500, NEAR), guess: true },
    VYB_13A: { kinds: ["potraviny"], reach: byType(600, 1000, NEAR), guess: true },
    VYB_13B: { kinds: ["supermarket"], reach: byType(1500, 1500, RURAL), guess: true },
    VYB_14: { kinds: ["zastavka"], reach: byType(500, 700, 700) },
    VYB_16: { kinds: ["lekarna"], reach: byType(600, 600, RURAL) },
    VYB_16A: { kinds: ["zbrojnice"], reach: metres(NEAR), guess: true },
    VYB_17A: { kinds: ["policie"], reach: metres(NEAR), guess: true },
    VYB_18C: { kinds: ["trideny_odpad"], reach: byType(150, 150, 0) },
    VYB_20: { kinds: ["poliklinika"], reach: metres(NEAR), guess: true },
    SOCIAL_DISABILITY_SERVICES: { kinds: ["stacionar"], reach: metres(RURAL), guess: true },
    SOCIAL_AMBULATORY_SOCIAL_CARE: { kinds: ["pecovatelska"], reach: metres(NEAR), guess: true },
    USER_VETERINARY_CLINIC: { kinds: ["veterina"], reach: metres(NEAR), guess: true }
  };
  const YARD = { kinds: ["sberny_dvur"], reach: byType(1500, 1500, NEAR), guess: true };
  const KIND_LABELS = { legal: "zákon", recommended: "MMR", review: "nadstandard", reserve: "rezerva",
    infrastructure: "infrastruktura", uur: "ÚÚR" };
  const KINDS = ["legal", "recommended", "review", "reserve", "infrastructure"];

  /** Výpočet bez vlivu otevřeného projektu: jiný počet lidí, žádné okolí, nová výstavba. */
  function neutral(count, compute) {
    const category = state.secondaryValues[UUR_CATEGORY_CODE];
    const { demandMode } = state;
    delete state.secondaryValues[UUR_CATEGORY_CODE];
    state.demandMode = "growth";
    try {
      return withPopulation(count, () => withoutNearbyCapacity(compute));
    } finally {
      state.demandMode = demandMode;
      if (category !== undefined) state.secondaryValues[UUR_CATEGORY_CODE] = category;
    }
  }

  // ---- Převzetí výběru z aplikace ----

  /** Počet obyvatel projektu; bez něj 1 000, aby mapa měla co ukázat. */
  function getPeople() {
    // Analýza současného území nic nového nestaví, nových obyvatel je proto 0.
    if (isAnalysisMode()) return { people: 0, isFromProject: false, isAnalysis: true };
    const own = numericOrNull(getPrimary("O_celk"));
    return { people: own >= 50 && own <= 20000 ? Math.round(own) : 1000, isFromProject: own >= 50 && own <= 20000 };
  }

  /**
   * Co má mapa počítat. Vrací řádky { item, kind } z hlavní aplikace a věty,
   * které uživateli řeknou, odkud se vzaly.
   */
  function read() {
    const chosen = [];
    for (const item of state.items) {
      if (isHiddenDuplicate(item)) continue;
      const options = KINDS.filter((name) => isRequirementRealizationSelected(item, name)
        && getRequirementItems([item], name).length > 0).map((kind) => ({ item, kind }));
      if (options.length) chosen.push({ ...options.at(-1), options });
    }
    const entries = Object.keys(state.realizationSelections)
      .filter((key) => key.startsWith(UUR_COMMERCIAL_PREFIX) && Number(state.realizationSelections[key]) === 1)
      .map((key) => key.slice(UUR_COMMERCIAL_PREFIX.length));
    const standard = OVERVIEW_STANDARDS.find(({ key }) => key === state.overviewStandard) || OVERVIEW_STANDARDS[1];
    if (chosen.length || entries.length) {
      // Celá povinnost, když je vybraná právě ona a nic jiného.
      const [first] = chosen;
      const whole = first && !entries.length && chosen.every(({ kind, options }) => options.length === 1 && kind === first.kind)
        && getRequirementItems(state.items, first.kind).filter((item) => !isHiddenDuplicate(item))
          .every((item) => chosen.some((row) => row.item === item));
      return { source: "selection", rows: chosen, entries, standard,
        label: whole ? { legal: "Povinné ze zákona", recommended: "Doporučené podle MMR", review: "Nadstandard" }[first.kind]
          || "Vybrané položky" : "Vybrané položky" };
    }
    const rows = [];
    if (standard.key !== "uur") {
      const steps = { legal: 1, recommended: 2, review: 3, user: 4 }[standard.key] || 2;
      const seen = new Map();
      ["legal", "recommended", "review"].slice(0, Math.min(3, steps)).forEach((kind) => {
        for (const item of getRequirementItems(state.items, kind)) {
          if (isHiddenDuplicate(item) || kind === "recommended" && isMmrRequirementInactive(item)
            || kind === "review" && item.category === USER_SCENARIO_CATEGORY && steps < 4) continue;
          // Stejná potřeba ve dvou standardech se počítá jednou; která platí, rozhodne cena, stejně jako v Přehledu projektu.
          const key = getOverviewKey(item);
          const lower = seen.get(key)?.options || [];
          seen.set(key, { item, kind, options: [...lower, { item, kind }] });
        }
      });
      rows.push(...seen.values());
    }
    return { source: "standard", rows, entries: [], standard, label: `Standard ${standard.label}` };
  }

  /** Otisk zadání: když se změní, mapa v aplikaci už neplatí a počítá se znovu. */
  function getSignature(plan, settings) {
    const rows = plan.rows.map(({ item, options }) => `${item.key}:${options.map(({ kind }) => kind).join("+")}`).sort();
    return JSON.stringify([plan.source === "standard" ? plan.standard.key : "", rows, [...plan.entries].sort(), settings.people,
      settings.step, settings.method, isUurByCapacity(), getDoctorAverageLevel()]);
  }

  // ---- Potřeby a ceny ----

  const createRow = (about) => ({ ...about, need: new Uint8Array(units.length + 1), full: new Float32Array(units.length + 1),
    lack: new Float32Array(units.length + 1).fill(1), today: new Float32Array(units.length + 1).fill(NaN) });

  /** Pravidlo, podle kterého okolí položku splní. */
  function getRule(item) {
    if (NETWORK[item.id] && (item.id !== "VYB_19" || isHealthcareItem(item))) return { type: "network", ...NETWORK[item.id] };
    if (item.id === "VYB_19" || item.id === "VYB_18D") return { type: "place", ...YARD };
    if (PLACES[item.id]) return { type: "place", ...PLACES[item.id] };
    if (HEALTH_SPECIALTIES[item.id]) return { type: "specialist" };
    return { type: "always" };
  }

  function describeRule(rule) {
    if (rule.type === "always") return "Staví se vždy s projektem, okolí to nenahradí.";
    if (rule.type === "specialist") return "Volná kapacita lékařů v okrese podle dat VZP.";
    if (rule.type === "unit") return "Podle vybavení celého sídla a metodiky ÚÚR.";
    const text = (value) => value >= 1000 ? `${formatNumber(value / 1000, 1)} km` : `${value} m`;
    const distances = [...new Set(units.map(rule.reach))].sort((first, second) => first - second).filter(Boolean);
    const range = distances.length > 1 ? `${text(distances[0])} až ${text(distances.at(-1))}` : text(distances[0]);
    return `${rule.type === "network" ? "Volná kapacita" : "Zařízení"} do ${range} po cestách`
      + `${units.some((unit) => !rule.reach(unit)) ? ", ve vesnicích kdekoli v sídle" : ""}${rule.guess ? " (vzdálenost je odhad)" : ""}.`;
  }

  /** Lékaři posuzovaní za celý okres: podíl potřeby, na který zbývá kapacita, a jak jsou na tom dnešní obyvatelé. */
  function getDoctorCoverage(item, unit, count) {
    const level = getDoctorAverageLevel();
    const adjusted = getDemographicAdjustedPopulation(count, getItemDemographicAgeBand(item));
    let need = 0;
    let applied = 0;
    let today = 0;
    let places = 0;
    for (const { profession, group } of HEALTH_SPECIALTIES[item.id] || []) {
      const average = DOCTOR_NETWORK.average(profession, group, level, unit.code);
      if (!average || window.AreaChecks.COUNTED_WITH[profession]) continue;
      const area = DOCTOR_NETWORK.legalArea(profession, group, unit.code);
      const row = window.AreaChecks.assessNeed({ perPerson: average.perPerson, people: adjusted,
        basePeople: area.people, fte: area.fte });
      need += row.need;
      applied += row.applied;
      today += Math.min(1, area.fte / Math.max(1e-9, average.perPerson * area.people));
      places += 1;
    }
    return { share: need > 0 ? applied / need : 1, today: places ? today / places : 1 };
  }

  /** Položky vybrané v aplikaci: všude stejný požadavek, liší se jen to, co nabídne okolí. */
  function collectSelected(plan, settings, data) {
    const items = [];
    const unpriced = [];
    const unneeded = [];
    const inside = (kinds) => {
      const found = new Uint8Array(units.length + 1);
      for (const kind of kinds) for (const [cell] of data.facilities[kind] || []) found[findUnitIndex(cell, data)] = 1;
      return found;
    };
    for (const planned of plan.rows) {
      let best = null;
      for (const option of planned.options) {
        const entry = neutral(settings.people, () => getOverviewEntry(option.item, option.kind));
        if (entry && (!best || (entry.cost ?? 0) >= (best.entry.cost ?? 0))) best = { ...option, entry };
      }
      if (!best) {
        unneeded.push(displayItemName(planned.item));
        continue;
      }
      const { item, kind, entry } = best;
      if (entry.cost === null) unpriced.push(displayItemName(item));
      const rule = getRule(item);
      const row = createRow({ key: item.key, itemKey: item.key, itemId: item.id, name: displayItemName(item), category: item.category,
        kind, quantity: entry.quantity || "", rule: rule.type, note: describeRule(rule) });
      const found = rule.type === "place" && units.some((unit) => !rule.reach(unit)) ? inside(rule.kinds) : null;
      units.forEach((unit, index) => {
        const own = index + 1;
        row.need[own] = 1;
        row.full[own] = entry.cost || 0;
        if (rule.type === "network") row.lack[own] = NaN;
        else if (rule.type === "specialist") {
          const { share, today } = getDoctorCoverage(item, unit, settings.people);
          row.lack[own] = 1 - share;
          row.today[own] = today;
        } else if (rule.type === "place") {
          row.lack[own] = rule.reach(unit) ? NaN : 1 - found[own];
          if (!rule.reach(unit)) row.today[own] = found[own];
        }
      });
      items.push(row);
    }
    return { items, unpriced, unneeded };
  }

  // ---- Metodika ÚÚR: požadavky se liší podle velikosti sídla ----

  /** Kdo všechno zařízení používá, když v sídle přibude count lidí. */
  const getServed = (unit, count, hasCatchment) => unit.people + count
    + (hasCatchment ? UUR_SETTLEMENTS.catchment(unit, unit.category).people : 0);

  function measure(check, unit, count) {
    const { NEEDS, measureNeed } = window.UurSettlement;
    const rule = NEEDS[check.entry.key];
    if (!rule) return null;
    const isAverage = rule.basis === "average";
    const measured = measureNeed(check.entry, { project: count, count: check.count || 0,
      served: getServed(unit, count, check.entry.tier > 1 && !isAverage),
      average: isAverage ? UUR_SETTLEMENTS.average(check.entry) : null });
    return measured && { ...measured, rate: rule.rts ? getUurRate(rule) : 0 };
  }

  /** Část potřeby projektu, na kterou zbývá kapacita v sídle; stejný postup jako karty ÚÚR. */
  function getUnitCoverage(check, unit, item, base, count, cache) {
    if (check.status !== "present") return 0;
    if (!isUurByCapacity()) return 1;
    if (window.UurSettlement.NEEDS[check.entry.key]) {
      const measured = measure(check, unit, count);
      return measured?.projectNeed > 0 ? measured.applied / measured.projectNeed : 1;
    }
    if (!check.capacity) return 1;
    const needOf = (amount) => {
      const key = `${item.key}:${Math.round(amount)}`;
      if (!cache.has(key)) cache.set(key, neutral(amount, () => getRequirementBalance(item, base.kind)?.need) ?? 0);
      return cache.get(key);
    };
    const own = needOf(count);
    if (!(own > 0)) return 1;
    const all = needOf(getServed(unit, count, check.entry.tier > 1 || check.entry.servesCatchment));
    const capacity = item.id === "VYB_06B" ? Math.round(check.capacity / getBedsPerFlat()) : check.capacity;
    return Math.max(0, Math.min(1, (capacity - Math.max(0, all - own)) / own));
  }

  function getTier(unit, count) {
    const { TIERS, categoryByPopulation } = window.UurSettlement;
    return Math.max(1, TIERS[unit.category?.[0]] || 0, TIERS[categoryByPopulation(count)] || 0);
  }

  /** Položky ÚÚR; only = vybrané řádky komerčního vybavení, jinak celá metodika. */
  function collectUur(settings, only = null) {
    const { people: count } = settings;
    const items = new Map();
    const bases = new Map();
    const needs = new Map();
    const unpriced = new Set();
    const getBase = (item) => {
      if (!bases.has(item.key)) bases.set(item.key, neutral(count, () => getUurBaseEntry(item)));
      return bases.get(item.key);
    };
    const put = (key, about, own, full, lack, today) => {
      if (!items.has(key)) items.set(key, createRow({ key, ...about }));
      const row = items.get(key);
      // Položka může být v metodice víckrát, platí horší výsledek.
      if (row.need[own] && (Number.isNaN(row.lack[own]) || full * lack <= row.full[own] * row.lack[own])) return;
      row.need[own] = 1;
      row.full[own] = full;
      row.lack[own] = lack;
      row.today[own] = today;
    };
    units.forEach((unit, index) => {
      const own = index + 1;
      const tier = only ? 4 : getTier(unit, count);
      const checks = UUR_SETTLEMENTS.checkUnit(unit, 0, tier).map((check) => [check, unit]);
      // Vyšší vybavenost celého Brna nese každá městská část podílem, stejně jako v aplikaci.
      if (unit.isPart) {
        checks.push(...UUR_SETTLEMENTS.checkUnit(UUR_SETTLEMENTS.brno, tier, 4)
          .map((check) => [check, UUR_SETTLEMENTS.brno]));
      }
      for (const [check, place] of checks) {
        const { entry } = check;
        if (only && !only.includes(entry.key)) continue;
        const today = check.status === "present" ? 1 : 0;
        const matching = !only && entry.items ? getUurEntryItems(entry) : [null];
        for (const item of matching) {
          if (!item) {
            const measured = measure(check, place, count);
            if (!measured && today === 0) unpriced.add(entry.name);
            const full = measured ? getUurAreaCost(measured, measured.projectNeed) : 0;
            const lack = !measured || !isUurByCapacity() ? 1 - today
              : measured.projectNeed > 0 ? measured.remaining / measured.projectNeed : 0;
            put(entry.key, { name: entry.name, category: getUurEntryCategory(entry), kind: "uur", rule: "unit", quantity: "",
              note: describeRule({ type: "unit" }) }, own, full, lack, today);
            continue;
          }
          const base = getBase(item);
          if (!base) continue;
          if (base.cost === null) unpriced.add(displayItemName(item));
          // Halu, knihovnu nebo divadlo staví celé sídlo, projekt nese jen díl podle normy ÚÚR.
          const rule = window.UurSettlement.NEEDS[entry.key];
          const part = rule?.size ? Math.min(1, measure(check, place, count).projectNeed / rule.size) : 1;
          const own_ = getRule(item);
          const isLocal = own_.type === "network" && (!own_.profession || unit.people > 2000) || item.id === "VYB_03C";
          const doctor = own_.type === "specialist" && !isLocal ? getDoctorCoverage(item, unit, count) : null;
          const lack = item.id === "VYB_04A" ? 1 : isLocal ? NaN : doctor ? 1 - doctor.share
            : 1 - getUnitCoverage(check, place, item, base, count, needs);
          put(item.key, { itemKey: item.key, itemId: item.id, name: displayItemName(item), category: item.category, kind: "uur",
            quantity: base.quantity || "", rule: isLocal || doctor ? own_.type : item.id === "VYB_04A" ? "always" : "unit",
            balanceKind: base.kind, note: describeRule(isLocal || doctor ? own_ : { type: item.id === "VYB_04A" ? "always" : "unit" }) },
          own, (base.cost || 0) * part, lack, doctor ? doctor.today : today);
        }
      }
    });
    return { items: [...items.values()], unpriced: [...unpriced], unneeded: [] };
  }

  function collect(plan, settings, data) {
    const result = plan.source === "standard" && plan.standard.key === "uur" ? collectUur(settings)
      : collectSelected(plan, settings, data);
    if (plan.entries.length) {
      const extra = collectUur(settings, plan.entries);
      result.items.push(...extra.items);
      result.unpriced.push(...extra.unpriced);
    }
    return result;
  }

  // ---- Zadání pro výpočet na pozadí ----

  /** Skupiny pro vlákna: zařízení s kapacitou, dosahy a potřeba nové výstavby. */
  function createGroups(items, settings, data) {
    const perUnit = (getReach) => [0, ...units.map(getReach)];
    const findItem = ({ itemKey }) => state.items.find(({ key }) => key === itemKey);
    const needOf = (item, kind, count) => neutral(count, () => getRequirementBalance(item, kind)?.need) || 0;
    const shareOf = (row) => needOf(findItem(row), row.balanceKind || row.kind, 10000) / 10000;
    const stage = (id) => items.find(({ itemId }) => itemId === id);
    return items.filter(({ lack, need }) => lack.some((value, own) => need[own] && Number.isNaN(value))).map((row) => {
      const item = findItem(row);
      const rule = getRule(item);
      const base = { label: rule.label || row.name, reach: perUnit(rule.reach) };
      if (rule.type === "place") {
        return { ...base, key: row.key, perPerson: 0, items: [{ key: row.key, need: 1 }],
          places: rule.kinds.flatMap((kind) => data.facilities[kind] || []).map(([cell]) => [cell, 1]) };
      }
      let places = (data.facilities[rule.kind] || []).map(([cell, capacity]) => [cell, capacity]);
      let share;
      let need;
      if (rule.profession) {
        const level = getDoctorAverageLevel();
        const average = DOCTOR_NETWORK.average(rule.profession, "1", level === "local" ? "region" : level, units[0].code);
        share = average.perPerson * getDemographicAdjustedPopulation(1000, getItemDemographicAgeBand(item)) / 1000;
        need = share * settings.people;
        const table = DOCTOR_NETWORK.table(rule.profession);
        places = places.map(([cell]) => {
          const code = units[findUnitIndex(cell, data) - 1]?.code ?? null;
          const network = DOCTOR_NETWORK.capacity(table, DOCTOR_NETWORK.scope(table.unit, code));
          return [cell, network.places ? network.fte / network.places : 1];
        });
      } else {
        share = shareOf(row);
        need = needOf(item, row.balanceKind || row.kind, settings.people) || share * settings.people;
        if (rule.kind === "zs") {
          // Rejstřík uvádí kapacitu celé školy. První stupeň má pět ročníků z devíti.
          const [first, second] = [stage("VYB_02A"), stage("VYB_02B")];
          const own = first && second ? share / (shareOf(first) + shareOf(second)) : row.itemId === "VYB_02A" ? 5 / 9 : 4 / 9;
          places = places.map(([cell, capacity]) => [cell, capacity * own]);
        }
      }
      return { ...base, key: rule.group, perPerson: share, places, items: [{ key: row.key, need }] };
    });
  }

  /** Čísla po sedmi bitech z podkladu, pro každé zavolá callback. */
  function readNumbers(text, callback) {
    const bytes = atob(text);
    for (let position = 0, value = 0, scale = 1; position < bytes.length; position++) {
      const byte = bytes.charCodeAt(position);
      value += (byte & 127) * scale;
      scale *= 128;
      if (byte > 127) continue;
      callback(value);
      value = 0;
      scale = 1;
    }
  }

  /** Rastr 25 m z dvojic hodnota, počet polí. */
  function readField(text, size) {
    const field = new Uint8Array(size);
    let own = null;
    let index = 0;
    readNumbers(text, (value) => {
      if (own === null) {
        own = value;
        return;
      }
      if (own) field.fill(own, index, index + value);
      index += value;
      own = null;
    });
    return field;
  }

  let unitField = null;
  function findUnitIndex(cell, data) {
    unitField ||= readField(data.units, data.columns * data.rows);
    return unitField[cell];
  }

  return { units, read, getPeople, getSignature, collect, createGroups, readNumbers, readField, KIND_LABELS,
    getUnitField: (data) => (findUnitIndex(0, data), unitField) };
})();
