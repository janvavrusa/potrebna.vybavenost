/* Kapacita lékařů podle Zprávy o síti VZP a ověření dojezdu k nejbližším zařízením.
 *
 * Data připravují oblastni-kapacity-prototype/build_doctor_network.py (doctor-network.js)
 * a oblastni-kapacity-prototype/build_access_data.py (access-data.js).
 */
(() => {
  "use strict";

  const AVERAGE_LEVELS = { cz: "Stát", region: "Kraj", local: "Okres" };
  /* Názvy odborností v aplikaci, které se liší od názvu tabulky VZP. */
  const TABLES = {
    "Praktický lékař pro dospělé": "1_01",
    "Praktický lékař pro děti a dorost": "1_02",
    "Zubní lékař": "1_04",
    "Radiologie a zobrazovací metody (ULZ a RTG)": "2_07",
    "Hematologie a transfuzní lékařství": "3_04",
    "Počítačová tomografie": "4_10",
    "Magnetická rezonance": "4_10"
  };
  /* Obor sdílí tabulku s jiným oborem a počítá se jen u něj. */
  const COUNTED_WITH = { "Magnetická rezonance": "Počítačová tomografie" };
  const REGION_NAMES = { cz: "Česká republika" };

  class DoctorNetwork {
    constructor(data) {
      this.data = data;
      this.byName = new Map(Object.entries(data.professions).map(([key, table]) => [table.name, key]));
    }

    table(profession) {
      return this.data.professions[TABLES[profession] || this.byName.get(profession)] || null;
    }

    /** Místní celek: obvod ORP u skupiny 1, okres u 2 a 3, kraj u 4 a 5. */
    scope(unitType, code) {
      const { people, unitsOf, regionName } = this.data;
      if (unitType === "cz" || code === null) {
        return { level: "cz", name: REGION_NAMES.cz, people: people.cz };
      }
      const [district, orp] = unitsOf[code] || ["Brno-město", "Brno"];
      if (unitType === "orp") return { level: "local", unit: orp, name: `správní obvod ${orp}`, people: people.orp[orp] };
      if (unitType === "district") {
        return { level: "local", unit: district, name: `okres ${district}`, people: people.district[district] };
      }
      return { level: "region", name: regionName, people: people.region };
    }

    /** Smluvní místa a úvazky odbornosti v celku. */
    capacity(table, scope) {
      const [places, fte] = scope.level === "local" ? table.local[scope.unit] || [0, 0] : table[scope.level];
      return { places, fte };
    }

    /**
     * Průměrný počet úvazků na obyvatele. Obor bez tabulky převezme aritmetický
     * průměr ostatních oborů své skupiny.
     */
    average(profession, group, level, code) {
      const table = this.table(profession);
      const tables = table ? [table] : Object.values(this.data.professions).filter((entry) =>
        String(entry.group) === String(group));
      if (!tables.length) return null;
      const unitType = level === "local" ? tables[0].unit : level;
      const scope = this.scope(unitType, code);
      const perPerson = tables.reduce((sum, entry) =>
        sum + this.capacity(entry, scope).fte / scope.people, 0) / tables.length;
      return { perPerson, perHundredThousand: perPerson * 100000, scope, borrowed: !table,
        url: table?.url || null, staff: table?.staff || "lékařů" };
    }

    /** Skutečná síť v celku, kterému odbornost patří ze zákona. */
    legalArea(profession, group, code) {
      const table = this.table(profession);
      const unitType = table?.unit || (Number(group) <= 1 ? "orp" : Number(group) <= 3 ? "district" : "region");
      const scope = this.scope(unitType, code);
      return { name: scope.name, people: scope.people,
        ...(table ? this.capacity(table, scope) : { places: null, fte: null }) };
    }

    /** Odhad úvazků v obci: počet ordinací krát průměrný úvazek na ordinaci v okrese. */
    townFte(profession, places, code) {
      const table = this.table(profession);
      if (!table || !places) return 0;
      const local = this.capacity(table, this.scope(table.unit, code));
      const [allPlaces, allFte] = local.places ? [local.places, local.fte] : table.region;
      return allPlaces ? places * allFte / allPlaces : 0;
    }
  }

  /**
   * Doplnit se má to menší: kolik chybí do průměru celého území i s novými lidmi,
   * nebo průměr na nové obyvatele. fte null = kapacitu území data neuvádějí.
   */
  function assessNeed({ perPerson, people, basePeople, fte }) {
    const need = perPerson * people;
    const spare = fte === null ? 0 : Math.max(0, fte - perPerson * basePeople);
    const applied = Math.min(spare, need);
    return { need, spare, applied, remaining: Math.max(0, need - applied) };
  }

  class AccessNetwork {
    constructor(data) {
      this.data = data;
      this.position = new Map(data.kinds.map((kind, index) => [kind, index]));
    }

    /** Nejbližší zařízení; u celého města platí nejhůř obsloužená městská část. */
    nearest(codes, kind) {
      const position = this.position.get(kind);
      if (position === undefined) return null;
      const routes = codes.map((code) => ({ code, route: this.data.units[code]?.[position] }))
        .filter(({ route }) => route);
      if (!routes.length) return null;
      const worst = routes.reduce((first, second) => second.route[1] > first.route[1] ? second : first);
      const rides = routes.map(({ route }) => route[3]);
      return { code: worst.code, name: this.data.names[worst.route[0]], car: worst.route[1],
        km: worst.route[2], ride: rides.some((ride) => ride === null) ? null : Math.max(...rides) };
    }

    /** Počet hasičských jednotek, které se do limitu dostanou i s časem na výjezd. */
    fireUnits(codes, minutes) {
      const counts = codes.filter((code) => this.data.fire[code])
        .map((code) => this.data.fire[code].filter((time) => time <= minutes).length);
      return counts.length ? Math.min(...counts) : null;
    }

    firstFireUnit(codes) {
      const times = codes.map((code) => this.data.fire[code]?.[0]).filter(Number.isFinite);
      return times.length ? Math.max(...times) : null;
    }

    /** Počet ordinací odbornosti v obci mimo Brno. */
    inTown(code, profession) {
      return this.data.present[code]?.[profession] || 0;
    }
  }

  window.AreaChecks = { AVERAGE_LEVELS, COUNTED_WITH, DoctorNetwork, AccessNetwork, assessNeed };
})();
