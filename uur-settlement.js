/* Metodika „Centra osídlení České republiky“ (MMR a ÚÚR, 2. vydání 2024).
 *
 * Katalog z kapitoly 5, zařazení sídel, spádové území a hledání vyššího centra.
 * Data o sídlech připravuje oblastni-kapacity-prototype/build_settlement_data.py.
 */
(() => {
  "use strict";

  const LEVELS = ["G", "F", "E", "D", "C", "B", "A"];
  const THRESHOLDS = { A: 100000, B: 50000, C: 20000, D: 15000, E: 10000, F: 5000, G: 2000 };
  /* Časová dostupnost hromadnou dopravou, kapitola 4; pro A–D platí 30 minut. */
  const TIME_LIMITS = { A: 30, B: 30, C: 30, D: 30, E: 30, F: 20, G: 15 };
  /* Kapitola 5 má čtyři stupně; E s F, C s D a A s B sdílejí stejný výčet. */
  const TIERS = { G: 1, F: 2, E: 2, D: 3, C: 3, B: 4, A: 4 };
  /* Odjezdů mezi 6. a 9. hodinou, od kterých se místo bere jako uzel: jeden za tři minuty. */
  const BUSY_STOP = 60;
  const TIER_LABELS = { 1: "malé centrum (G)", 2: "nižší centrum (E, F)", 3: "střední centrum (C, D)", 4: "vyšší centrum (A, B)" };

  /* found = doklady v datech sídla, items = položky aplikace, commercial = komerční vybavení.
     Bez found se přítomnost z otevřených dat nepozná.
     local = posuzuje se v docházce nebo dojezdu od projektu, ostatní na celém území sídla.
     servesCatchment = slouží i spádu, i když patří k základní úrovni.
     hasCapacity = registry škol a sociálních služeb uvádějí i kapacitu.
     like = položka aplikace ze stejné skupiny u zařízení, která vlastní položku nemají.
     method = jak se počet odhaduje, když ho žádný registr neuvádí. */
  const SCHOOLS = "rejstřík škol MŠMT";
  const HEALTH = "registr poskytovatelů zdravotních služeb (NRPZS)";
  const SOCIAL = "registr poskytovatelů sociálních služeb";
  const RETAIL = "průzkum Maloobchod a služby 2025 (KAM Brno)";
  const MAP = "OpenStreetMap";
  /* Kde se zařízení hledalo. Co tu není, je jen z OpenStreetMap.
     Průzkum KAM platí pro Brno a Modřice, jinde obchody popisuje mapa. */
  const SOURCES = {
    ms: [SCHOOLS], zs: [SCHOOLS], ss: [SCHOOLS], zus: [SCHOOLS], vos: [SCHOOLS], konzervator: [SCHOOLS],
    maturita: [SCHOOLS], nastavba: [SCHOOLS], akademie: [SCHOOLS],
    lekar: [HEALTH], specialista: [HEALTH], rehabilitace: [HEALTH], nemocnice: [HEALTH],
    denni_sluzby: [SOCIAL], pecovatelska: [SOCIAL], seniori: [SOCIAL], stacionar: [SOCIAL],
    odborna_knihovna: ["evidence knihoven Ministerstva kultury"],
    hala_tribuna: [MAP, "Wikidata"], stadion_velky: ["Wikidata"],
    stravovani: [RETAIL, MAP], obchod: [RETAIL, MAP], obchod_sirsi: [RETAIL, MAP], remesla: [RETAIL, MAP],
    banky: [RETAIL, MAP], zona: [RETAIL, MAP], hlavni_pobocka: [RETAIL, "ARES"]
  };
  const CATALOG = [
    { key: "kindergarten", local: true, tier: 1, name: "Mateřská škola", found: ["ms"], items: ["VYB_01"] },
    { key: "primary", local: true, tier: 1, name: "Základní škola úplná", found: ["zs"], items: ["VYB_02A", "VYB_02B"] },
    { key: "doctor", local: true, tier: 1, name: "Lékař", found: ["lekar"], items: ["VYB_17", "VYB_18", "VYB_19"] },
    { key: "dayCare", hasCapacity: true, servesCatchment: true, tier: 1, name: "Centrum denních služeb a denní stacionář", found: ["denni_sluzby"], items: ["VYB_06A"] },
    { key: "homeCare", tier: 1, name: "Ambulantní zařízení pečovatelské služby", found: ["pecovatelska"], items: ["SOCIAL_AMBULATORY_SOCIAL_CARE"] },
    { key: "post", tier: 1, name: "Pošta", found: ["posta"], items: ["VYB_12"] },
    { key: "food", tier: 1, name: "Zařízení veřejného stravování", found: ["stravovani"], commercial: "food" },
    { key: "sportGround", local: true, tier: 1, name: "Sportoviště", found: ["sportoviste"], items: ["VYB_03C"] },
    { key: "library", tier: 1, name: "Veřejná knihovna", found: ["knihovna"], items: ["VYB_10B_2"] },
    { key: "fire", local: true, tier: 1, name: "Hasičská zbrojnice", found: ["zbrojnice"], items: ["VYB_16A"] },
    { key: "basicShop", tier: 1, name: "Maloobchod základní potřeby", found: ["obchod"], commercial: "grocery" },

    { key: "secondary", hasCapacity: true, tier: 2, name: "Střední škola", found: ["ss"], items: ["VYB_02C_1"] },
    { key: "specialist", local: true, tier: 2, name: "Odborní lékaři", found: ["specialista"],
      items: ["VYB_09A_4", "VYB_09B_1", "VYB_09B_2", "VYB_09B_4", "VYB_09B_5"] },
    { key: "seniors", hasCapacity: true, tier: 2, name: "Zařízení pro seniory", found: ["seniori"], items: ["VYB_06B"] },
    { key: "guesthouse", tier: 2, name: "Penziony", found: ["penzion", "hotel"], commercial: "lodging" },
    { key: "moreFood", tier: 2, name: "Více restauračních provozů", found: ["stravovani"], minimum: 3, commercial: "food" },
    { key: "culture", tier: 2, name: "Zařízení pro společenské a kulturní akce, klubovny", found: ["kultura"], items: ["VYB_10A", "VYB_10B_1"] },
    { key: "sportsHall", tier: 2, name: "Sportovní hala a hřiště", found: ["sportovni_hala"], items: ["VYB_05B"] },
    { key: "widerShop", tier: 2, name: "Obchodní zařízení s širší nabídkou", found: ["obchod_sirsi"], commercial: "shop" },
    { key: "crafts", tier: 2, name: "Řemeslné služby", found: ["remesla"], commercial: "services" },
    { key: "exhibition", tier: 2, name: "Výstavní prostory", found: ["vystavni"], like: "VYB_10B_2" },
    { key: "banks", tier: 2, name: "Pobočky bank a pojišťoven", found: ["banky"], commercial: "finance" },
    { key: "police", tier: 2, name: "Městská policie nebo služebna Policie ČR", found: ["policie"], items: ["VYB_17A"] },
    { key: "square", local: true, tier: 2, name: "Upravené veřejné prostranství s parkováním a terminálem hromadné dopravy", found: ["terminal"], items: ["VYB_04A"] },

    { key: "graduation", hasCapacity: true, tier: 3, name: "Střední školy s maturitou", found: ["maturita"], items: ["VYB_02C_1"] },
    { key: "followUp", tier: 3, name: "Nástavbová vzdělávací zařízení", found: ["nastavba"], like: "VYB_02C_1" },
    { key: "talent", hasCapacity: true, tier: 3, name: "Zařízení pro podporu talentu (hudební, výtvarné)", found: ["zus"], items: ["VYB_02C_2"] },
    { key: "rehabilitation", tier: 3, name: "Rehabilitační zařízení", found: ["rehabilitace"], like: "VYB_09B_1" },
    { key: "disabled", hasCapacity: true, tier: 3, name: "Stacionární péče pro zdravotně postižené", found: ["stacionar"], items: ["SOCIAL_DISABILITY_SERVICES"] },
    { key: "hospital", tier: 3, name: "Základní nemocnice", found: ["nemocnice"], like: "VYB_09B_1" },
    { key: "pool", tier: 3, name: "Krytý plavecký bazén", found: ["bazen"], like: "VYB_05B" },
    { key: "arena", tier: 3, name: "Sportovní hala s tribunami pro diváky", found: ["hala_tribuna"], like: "VYB_05B" },
    { key: "athletics", tier: 3, name: "Stadion pro lehkou atletiku", found: ["atletika"], like: "VYB_05B" },
    { key: "stage", tier: 3, name: "Prostory pro divadelní představení", found: ["divadlo", "kultura"], items: ["VYB_10B_3"] },
    { key: "museum", tier: 3, name: "Muzeum", found: ["muzeum"], like: "VYB_10B_2" },
    { key: "specialLibrary", tier: 3, name: "Knihovna s odbornými publikacemi", found: ["odborna_knihovna"], like: "VYB_10B_2" },
    { key: "department", tier: 3, name: "Obchodní domy, odborné prodejny, prodejní galerie", found: ["obchodni_dum"], commercial: "shop" },
    { key: "hotel", tier: 3, name: "Hotely a jiná ubytovací zařízení", found: ["hotel"], commercial: "lodging" },
    { key: "office", tier: 3, name: "Úřady a soudy nižšího stupně, policie", found: ["urad", "urad_vyssi"], items: ["VYB_11"] },
    { key: "retailZone", tier: 3, name: "Zóny obchodu a služeb", found: ["zona"], commercial: "shop",
      method: "Zóna je odhad: nejméně 10 provozoven do 50 metrů od sebe nebo v jednom objektu, z toho aspoň 4 obchody." },

    { key: "university", tier: 4, name: "Univerzity a odborné vysoké školy", found: ["univerzita"], like: "VYB_02C_1" },
    { key: "research", tier: 4, name: "Výzkumné ústavy", found: ["vyzkum"], like: "VYB_02C_1" },
    { key: "conservatory", tier: 4, name: "Speciální školy nadregionálního významu (konzervatoř)", found: ["konzervator"], like: "VYB_02C_1" },
    { key: "higherSchool", tier: 4, name: "Odborné školy", found: ["vos"], like: "VYB_02C_1" },
    { key: "academy", tier: 4, name: "Odborné akademie", found: ["akademie"], like: "VYB_02C_1" },
    { key: "teachingHospital", tier: 4, name: "Nemocnice pro profesní vzdělávání", found: ["nemocnice_vyuka"], like: "VYB_09B_1" },
    { key: "theatre", tier: 4, name: "Divadlo, koncertní síně", found: ["divadlo"], items: ["VYB_10B_3"] },
    { key: "congress", tier: 4, name: "Kongresová zařízení", found: ["kongres"], like: "VYB_10B_2" },
    { key: "museums", tier: 4, name: "Muzea a galerie", found: ["vystavni"], minimum: 2, like: "VYB_10B_2" },
    { key: "scientificLibrary", tier: 4, name: "Vědecká knihovna", found: ["vedecka_knihovna"], like: "VYB_10B_2" },
    { key: "stadium", tier: 4, name: "Sportovní stadiony s více než 15 tisíci míst", found: ["stadion_velky"], like: "VYB_05B" },
    { key: "upscaleHotel", tier: 4, name: "Hotely vyšší kategorie", found: ["hotel_vyssi"], commercial: "lodging" },
    { key: "higherOffice", tier: 4, name: "Úřady a soudy vyššího stupně", found: ["urad_vyssi"], items: ["VYB_11"] },
    { key: "headBanks", tier: 4, name: "Hlavní pobočky bank, pojišťoven a jiných organizací", found: ["hlavni_pobocka"], commercial: "finance",
      method: "Hlavní pobočka je odhad: u značky s nejméně třemi pobočkami ta nejblíž centru města, k tomu organizace se sídlem zapsaným v ARES." }
  ];

  /* Posouzení podle kapacit. Metodika Centra osídlení počet míst neuvádí, proto se bere:
     norm    = ukazatel na 1 000 obyvatel z příručky Principy a pravidla územního plánování, kapitola C.4,
     average = průměr provozoven na 1 000 obyvatel v okresech Brno-město a Brno-venkov (stejná data),
     one     = jedno zařízení pro celé sídlo, projekt nese díl podle svých obyvatel.
     size je velikost jednoho zařízení, floor podlahová plocha v m² na jednotku, factor m³ na m² plochy
     a rts skupina cenových ukazatelů RTS 2026. Velikosti zařízení jsou typické hodnoty, odhad aplikace. */
  const NORM_SOURCE = "Principy a pravidla územního plánování, kapitola C.4 (ÚÚR)";
  const ONE = ["zařízení", "zařízení", "zařízení"];
  const SHOPS = ["provozovna", "provozovny", "provozoven"];
  const BEDS = ["lůžko", "lůžka", "lůžek"];
  const SEATS = ["místo", "místa", "míst"];
  const NEEDS = {
    sportsHall: { basis: "norm", per1000: 30, unit: "m² hrací plochy", size: 1800 },
    stage: { basis: "norm", per1000: 1.7, unit: SEATS, size: 300 },
    theatre: { basis: "norm", per1000: 1.7, unit: SEATS, size: 300 },
    library: { basis: "norm", per1000: 60, unit: "m² knihovny", size: 500 },
    exhibition: { basis: "norm", per1000: 1.5, unit: "m² výstavní plochy", size: 150, floor: 2.5, factor: 3.6, rts: "801.4" },
    hospital: { basis: "norm", per1000: 2.5, unit: BEDS, size: 300, floor: 65, factor: 3.6, rts: "801.1" },
    pool: { basis: "norm", per1000: 11, unit: "m² vodní plochy", size: 312, floor: 3, factor: 6, rts: "801.5" },
    athletics: { basis: "norm", per1000: 200, unit: "m² hrací plochy", size: 16000, ground: 2500 },
    museum: { basis: "norm", per1000: 16, unit: "m² výstavní plochy", size: 800, floor: 4.8, factor: 3.6, rts: "801.4" },
    museums: { basis: "norm", per1000: 1.5, unit: "m² výstavní plochy", size: 150, floor: 2.5, factor: 3.6, rts: "801.4" },
    scientificLibrary: { basis: "norm", per1000: 3, unit: "m² knihovny", size: 3000, floor: 1.15, factor: 3.6, rts: "801.4" },

    specialLibrary: { basis: "one", unit: ONE, floor: 300, factor: 3.6, rts: "801.4" },
    arena: { basis: "one", unit: ONE, floor: 3500, factor: 5, rts: "801.5" },
    stadium: { basis: "one", unit: ONE, floor: 15000, factor: 4.2, rts: "801.5", ground: 2500, groundArea: 12000 },
    rehabilitation: { basis: "one", unit: ONE, floor: 300, factor: 3, rts: "801.1" },
    followUp: { basis: "one", unit: ONE, floor: 800, factor: 3.6, rts: "801.3" },
    university: { basis: "one", unit: ONE, floor: 8000, factor: 3.6, rts: "801.3" },
    research: { basis: "one", unit: ONE, floor: 3000, factor: 3.6, rts: "801.4" },
    conservatory: { basis: "one", unit: ONE, floor: 4000, factor: 3.6, rts: "801.3" },
    higherSchool: { basis: "one", unit: ONE, floor: 2000, factor: 3.6, rts: "801.3" },
    academy: { basis: "one", unit: ONE, floor: 2000, factor: 3.6, rts: "801.3" },
    teachingHospital: { basis: "one", unit: ONE, floor: 60000, factor: 3.6, rts: "801.1" },
    congress: { basis: "one", unit: ONE, floor: 4000, factor: 4.2, rts: "801.4" },

    food: { basis: "average", unit: SHOPS, floor: 150, factor: 3.6, rts: "801.8" },
    // Stejné provozovny už počítá předchozí stupeň, tady jde jen o nejmenší počet.
    moreFood: { basis: "one", unit: SHOPS, floor: 150, factor: 3.6, rts: "801.8" },
    basicShop: { basis: "average", unit: SHOPS, floor: 250, factor: 3.6, rts: "801.8" },
    widerShop: { basis: "average", unit: SHOPS, floor: 120, factor: 3.6, rts: "801.8" },
    crafts: { basis: "average", unit: SHOPS, floor: 60, factor: 3, rts: "801.8" },
    banks: { basis: "average", unit: SHOPS, floor: 150, factor: 3.3, rts: "801.6" },
    guesthouse: { basis: "average", unit: SHOPS, floor: 800, factor: 3.2, rts: "801.7" },
    hotel: { basis: "one", unit: ONE, floor: 3000, factor: 3.2, rts: "801.7" },
    department: { basis: "one", unit: ONE, floor: 10000, factor: 4.5, rts: "801.8" },
    retailZone: { basis: "one", unit: ONE, floor: 1500, factor: 3.6, rts: "801.8" },
    upscaleHotel: { basis: "one", unit: ONE, floor: 6000, factor: 3.4, rts: "801.7" },
    headBanks: { basis: "one", unit: ONE, floor: 600, factor: 3.3, rts: "801.6" }
  };

  /**
   * Potřeba sídla proti tomu, co v něm je. Projekt nese díl podle svých obyvatel
   * a doplňuje jen to, co nepokryje volná kapacita.
   */
  function measureNeed(entry, { served, project, count, average }) {
    const rule = NEEDS[entry.key];
    if (!rule || !(served > 0)) return null;
    const minimum = entry.minimum || 1;
    const need = rule.basis === "norm" ? rule.per1000 * served / 1000
      : rule.basis === "average" ? Math.max(minimum, average * served / 1000) : minimum;
    const capacity = count * (rule.basis === "norm" ? rule.size : 1);
    const projectNeed = need * Math.min(1, project / served);
    const applied = Math.max(0, Math.min(projectNeed, capacity - (need - projectNeed)));
    const remaining = projectNeed - applied;
    return { rule, need, capacity, projectNeed, applied, remaining, isShort: capacity < need,
      people: served, unit: rule.unit, floor: remaining * (rule.floor || 0),
      ground: rule.ground ? remaining * (rule.groundArea || 1) : 0 };
  }

  const normalize = (value) => String(value || "").normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[\s–-]+/g, " ").trim().toLowerCase();
  const rank = (category) => LEVELS.indexOf(String(category || "")[0]);

  /** Kategorie podle počtu obyvatel, tabulka 1 a 2. Pod 2 000 obyvatel sídlo centrem není. */
  function categoryByPopulation(people) {
    return [...LEVELS].reverse().find((level) => people >= THRESHOLDS[level]) || null;
  }

  class Settlements {
    constructor(data) {
      this.data = data;
      this.centers = new Map(data.centers.map((center) => [center.code, center]));
      this.byName = new Map();
      data.units.forEach((unit, index) => {
        unit.index = index;
        unit.isPart = unit.inside === true && unit.name.startsWith("Brno-");
        unit.category = this.categoryOf(unit);
        const key = normalize(unit.name);
        if (!this.byName.has(key) || unit.inside) this.byName.set(key, unit);
      });
      this.reachTo = new Map();
      for (const [origin, target, car, km, ride] of data.reach) {
        if (!this.reachTo.has(target)) this.reachTo.set(target, []);
        this.reachTo.get(target).push({ origin, target, car, km, ride });
      }
      this.brno = this.joinBrno();
    }

    /** A–D určuje seznam MMR, jinak rozhodují obyvatelé a vybavení sídla. */
    categoryOf(unit) {
      return this.centers.get(unit.code)?.category || this.assess(unit).category;
    }

    /**
     * Zařazení podle tabulky 2 a katalogu z kapitoly 5. Sídlo musí mít dost obyvatel
     * a aspoň polovinu zařízení své úrovně. Pokles o 10 % pod hranici nevadí, jen když
     * má zařízení aspoň tři čtvrtiny. Zbylé zařízení je pak úkol k doplnění.
     */
    assess(unit) {
      const steps = [];
      for (const level of [...LEVELS].reverse()) {
        const threshold = THRESHOLDS[level];
        if (!unit.isPart && rank(level) > rank("E") || unit.people < threshold * .9) continue;
        const equipment = unit.found ? this.countEquipment(unit, TIERS[level]) : null;
        const needed = unit.people >= threshold ? .5 : .75;
        const fits = equipment ? equipment.present >= equipment.total * needed
          : unit.people >= threshold;
        steps.push({ level, threshold, equipment, needed, fits });
        if (fits) return { category: level, steps };
      }
      return { category: null, steps };
    }

    /** Kolik ověřitelných požadavků daného stupně katalogu sídlo má. */
    countEquipment(unit, tier) {
      const checks = this.checkUnit(unit, tier - 1, tier).filter(({ status }) => status !== "unknown");
      return { total: checks.length, present: checks.filter(({ status }) => status === "present").length };
    }

    /** Průměr počtu zařízení na 1 000 obyvatel ve všech sídlech obou okresů. */
    average(entry) {
      this.averages ||= new Map();
      if (!this.averages.has(entry.key)) {
        const units = this.data.units.filter((unit) => unit.found);
        const count = units.reduce((sum, unit) =>
          sum + entry.found.reduce((own, kind) => own + (unit.found[kind]?.[0] || 0), 0), 0);
        this.averages.set(entry.key, count / units.reduce((sum, unit) => sum + unit.people, 0) * 1000);
      }
      return this.averages.get(entry.key);
    }

    joinBrno() {
      const found = {};
      const parts = this.data.units.filter((unit) => unit.isPart);
      for (const part of parts) {
        for (const [kind, [count, names, capacity = 0]] of Object.entries(part.found)) {
          found[kind] ||= [0, [], 0];
          found[kind][0] += count;
          found[kind][2] += capacity;
          if (found[kind][1].length < 3) found[kind][1].push(...names.slice(0, 3 - found[kind][1].length));
        }
      }
      return { ...this.data.brno, name: "Brno", category: "A2", inside: true, found,
        departures: parts.reduce((sum, part) => sum + part.departures, 0) };
    }

    /** Sídlo podle názvu z vyhledávání; „Brno“ je celé město bez městské části. */
    find(name) {
      const key = normalize(String(name || "").split(",")[0]);
      if (!key) return null;
      if (key === "brno") return this.brno;
      return this.byName.get(key) || this.byName.get(`brno ${key}`) || null;
    }

    /** Minuty hromadnou dopravou; bez spojení v jízdním řádu dvojnásobek jízdy autem. */
    static minutes(route) {
      return route.ride ?? (route.car === null ? Infinity : Math.round(route.car * 2));
    }

    /**
     * Spádové území: sídla nižší kategorie v dojezdové době, pro která je centrum
     * nejbližší ze všech center stejné nebo vyšší kategorie.
     */
    catchment(unit, category = unit?.category) {
      if (unit === this.brno) return this.brnoCatchment ||= this.findCenterCatchment(unit);
      if (!category || unit.index === undefined) return { people: 0, units: [] };
      this.catchments ||= new Map();
      const key = unit.index + category;
      if (!this.catchments.has(key)) this.catchments.set(key, this.findCatchment(unit, category));
      return this.catchments.get(key);
    }

    /** Okolí celého Brna: obce, které mají Brno jako nejbližší krajské nebo vyšší město. */
    findCenterCatchment(unit) {
      const position = this.data.centers.findIndex((center) => center.code === unit.code);
      const limit = TIME_LIMITS[unit.category[0]];
      const units = this.data.units.flatMap((origin, index) => {
        if (origin.isPart) return [];
        const routes = (this.data.centerReach[index] || []).map(([target, car, km, ride]) =>
          ({ target, car, minutes: Settlements.minutes({ car, ride }) }))
          .filter(({ target }) => rank(this.data.centers[target].category) >= rank(unit.category));
        const own = routes.find(({ target }) => target === position);
        return own && own.minutes <= limit
          && routes.every((other) => other.target === position || other.minutes >= own.minutes)
          ? [{ unit: origin, minutes: own.minutes }] : [];
      }).sort((first, second) => first.minutes - second.minutes);
      return { people: units.reduce((sum, entry) => sum + entry.unit.people, 0), units, limit };
    }

    findCatchment(unit, category) {
      const limit = TIME_LIMITS[category[0]];
      const units = (this.reachTo.get(unit.index) || []).filter((route) => {
        const origin = this.data.units[route.origin];
        return rank(origin.category) < rank(category)
          && Settlements.minutes(route) <= limit && this.isNearest(route, category);
      }).map((route) => ({ unit: this.data.units[route.origin], minutes: Settlements.minutes(route) }))
        .sort((first, second) => first.minutes - second.minutes);
      return { people: units.reduce((sum, entry) => sum + entry.unit.people, 0), units, limit };
    }

    isNearest(route, category) {
      this.reachFrom ||= this.data.reach.reduce((map, [origin, target, car, km, ride]) => {
        if (!map.has(origin)) map.set(origin, []);
        map.get(origin).push({ target, car, km, ride });
        return map;
      }, new Map());
      const own = [Settlements.minutes(route), route.car];
      return !this.reachFrom.get(route.origin).some((other) => {
        if (other.target === route.target
          || rank(this.data.units[other.target].category) < rank(category)) return false;
        const minutes = Settlements.minutes(other);
        return minutes < own[0] || minutes === own[0] && other.car < own[1];
      });
    }

    /** Dojezd do Brna jako vyššího centra; u městských částí a Brna samotného null. */
    cityAccess(unit) {
      if (unit === this.brno || unit.isPart || unit.index === undefined) return null;
      const position = this.data.centers.findIndex((center) => center.code === this.brno.code);
      const route = (this.data.centerReach[unit.index] || []).find(([target]) => target === position);
      if (!route) return null;
      const [, car, km, ride] = route;
      const minutes = Settlements.minutes({ car, ride });
      return { car, km, ride, minutes, limit: TIME_LIMITS.A, withinLimit: minutes <= TIME_LIMITS.A };
    }

    /** Nejbližší centrum každé vyšší kategorie s ověřením dojezdu. */
    higherCenters(unit, category = unit?.category) {
      if (unit?.index === undefined) return [];
      const options = [];
      for (const [target, routes] of this.reachTo) {
        const route = routes.find((entry) => entry.origin === unit.index);
        const center = this.data.units[target];
        // Část Brna není samostatné centrum pro jiné obce, tím je celé město.
        if (route && !center.isPart) options.push({ name: center.name, category: center.category, point: center.point, route });
      }
      for (const [position, car, km, ride] of this.data.centerReach[unit.index] || []) {
        const center = this.data.centers[position];
        options.push({ name: center.name, category: center.category, point: center.point, route: { car, km, ride } });
      }
      const result = [];
      let reached = rank(category);
      while (reached < LEVELS.length - 1) {
        const best = options.filter((option) => rank(option.category) > reached)
          .sort((first, second) => first.route.car - second.route.car
            || rank(second.category) - rank(first.category))[0];
        if (!best) break;
        const minutes = Settlements.minutes(best.route);
        const limit = TIME_LIMITS[best.category[0]];
        result.push({ name: best.name, category: best.category, point: best.point, car: best.route.car, km: best.route.km,
          ride: best.route.ride, minutes, limit, withinLimit: minutes <= limit });
        reached = rank(best.category);
      }
      return result;
    }

    /** Specifická (doplňková) kritéria z kapitoly 4, pokud je umí doložit otevřená data. */
    specificCriteria(unit) {
      const count = (...kinds) => kinds.reduce((sum, kind) => sum + (unit.found[kind]?.[0] || 0), 0);
      const names = (...kinds) => kinds.flatMap((kind) => unit.found[kind]?.[1] || []).slice(0, 3);
      const list = (total, examples) => examples.length
        ? `${total}× — například ${examples.join(", ")}` : `${total}×`;
      const tertiary = count("univerzita", "vyzkum", "nemocnice", "lecebna", "vos", "konzervator");
      const visitors = count("hotel", "penzion", "kongres", "obchodni_dum", "bazen");
      const units = this.data.units.filter((other) => other.inside && other.index !== undefined);
      const busier = units.filter((other) => other.departures > unit.departures).length;
      const inTopTenth = busier < units.length / 10;
      const area = unit.index === undefined ? null : this.catchment(unit, unit.category || "G");
      return [
        { name: "Pracovištní význam", met: null,
          text: "Počet obsazených pracovních míst v otevřených datech aplikace není. Porovnejte ho s počtem obyvatel ve Sčítání 2021." },
        { name: "Významné pracoviště terciárního sektoru", met: tertiary > 0,
          text: tertiary ? list(tertiary, names("univerzita", "nemocnice", "lecebna", "vyzkum", "vos", "konzervator"))
            : "Žádná nemocnice, léčebna, vysoká ani vyšší odborná škola nebo výzkumný ústav." },
        { name: "Nadmístní funkce (obchod, cestovní ruch, rekreace)", met: visitors >= 5,
          text: visitors ? `Hotely, penziony, obchodní domy, bazény a kongresová zařízení: ${list(visitors, names("hotel", "obchodni_dum", "bazen", "penzion"))}. Za splněné se bere nejméně pět.`
            : "V datech není hotel, penzion, obchodní dům, bazén ani kongresové zařízení. Význam průmyslu data neukazují." },
        { name: "Uzel hromadné dopravy", met: inTopTenth || count("terminal") > 0 && unit.departures >= BUSY_STOP,
          text: `${unit.departures} odjezdů mezi 6. a 9. hodinou ve všední den${count("terminal") ? `, nádraží nebo terminál: ${names("terminal").join(", ") || "ano"}` : ", bez nádraží"}.` },
        { name: "Centrální umístění v území", met: area ? area.units.length >= 3 : true,
          text: area ? `Nejbližší centrum pro ${area.units.length} okolních sídel s ${area.people.toLocaleString("cs-CZ")} obyvateli. Za splněné se berou nejméně tři.`
            : "Město je centrem celého kraje." },
        { name: "Urbanistické kvality", met: null,
          text: "Historické jádro a uspořádání zástavby posuďte na místě, z dat se spolehlivě určit nedají." }
      ];
    }

    /** Databáze, ve kterých se zařízení v tomto sídle hledalo. */
    sourcesFor(unit, kinds) {
      const isSurveyed = unit === this.brno || unit.isPart || unit.name === "Modřice";
      return [...new Set(kinds.flatMap((kind) => SOURCES[kind] || [MAP]))]
        .filter((source) => isSurveyed ? source !== MAP || !kinds.every((kind) => SOURCES[kind]?.includes(RETAIL))
          : source !== RETAIL);
    }

    /** Požadavky vyššího stupně proti tomu, co v sídle skutečně je. */
    checkUnit(unit, fromTier, toTier) {
      return CATALOG.filter((entry) => entry.tier > fromTier && entry.tier <= toTier).map((entry) => {
        if (!entry.found) return { entry, status: "unknown", count: null, capacity: null, names: [] };
        const records = entry.found.map((kind) => unit.found[kind]).filter(Boolean);
        // Terminálem může být i hustě obsluhovaná zastávka, nemusí to být nádraží.
        if (entry.key === "square" && !records.length && unit.departures >= BUSY_STOP) {
          records.push([1, [`zastávky se ${unit.departures} ranními odjezdy`]]);
        }
        const count = records.reduce((sum, record) => sum + record[0], 0);
        const capacity = entry.hasCapacity
          ? records.reduce((sum, record) => sum + (record[2] || 0), 0) || null : null;
        return { entry, count, capacity, names: records.flatMap((record) => record[1]).slice(0, 3),
          sources: this.sourcesFor(unit, entry.found),
          note: entry.found.map((kind) => unit.notes?.[kind]).filter(Boolean).join(" "),
          status: count >= (entry.minimum || 1) ? "present" : "missing" };
      });
    }
  }

  window.UurSettlement = { LEVELS, THRESHOLDS, TIME_LIMITS, TIERS, TIER_LABELS, CATALOG, NEEDS, NORM_SOURCE,
    Settlements, measureNeed, categoryByPopulation, normalize };
})();
