/**
 * Export excel v části Metoda plnění: položkový rozpočet s výměrami.
 * Čísla se berou z aplikace. Vzorec se do buňky zapíše, jen když dá stejný výsledek.
 */
(() => {
  "use strict";

  const SIZES = "Výměry";
  const BUDGET = "Rozpočet";
  const METHODS = {
    legal: "Povinné ze zákona", recommended: "Doporučené podle MMR", uur: "Metodika ÚÚR",
    review: "Nadstandard a vlastní", reserve: "Rezervy", infrastructure: "Infrastruktura", brno: "Brněnské předpisy"
  };
  const SOURCES = { RTS: "RTS, ceny podle JKSO", "user-estimate": "vlastní vstup nebo odhad",
    "scenario-estimate": "odhad aplikace", missing: "cena chybí" };
  const SURCHARGE = "Vedlejší náklady (VRN) a rezerva";
  const num = (value) => typeof value === "number" && Number.isFinite(value) ? value : null;
  const near = (a, b) => num(a) !== null && num(b) !== null && Math.abs(a - b) <= Math.max(1e-6, Math.abs(b) * 1e-9);
  const show = (value) => formatNumber(value);
  /** Na hraně poloviny zaokrouhlí Excel jinak než prohlížeč, tam vzorec nebude. */
  const isRoundSafe = (value) => Math.round(value - 1e-6) === Math.round(value + 1e-6);
  const rounded = (value) => isRoundSafe(value) ? Math.round(value) : NaN;

  // ---- Rozklad ceny na řádky ----

  /** Dům a venkovní stání zvlášť, jinak by výměra neměla jednu jednotku. */
  function parkingLines(p) {
    const underground = p.underground || 0;
    return [
      { name: "Parkovací dům", unit: "m³", quantity: p.stalls * p.share * p.volume, rate: p.buildingRate * (1 + underground),
        how: `${show(p.stalls * p.share)} stání × ${show(p.volume)} m³ na stání${underground ? `, příplatek ${show(underground * 100)} % za podzemní část` : ""}` },
      { name: "Venkovní stání, zpevněná plocha", unit: "m²", quantity: p.stalls * (1 - p.share) * p.area, rate: p.surfaceRate,
        how: `${show(p.stalls * (1 - p.share))} stání × ${show(p.area)} m² na stání` }
    ];
  }

  function itemParkingParts(item, kind, stalls) {
    const value = (code) => numericOrNull(getParkingEstimateValue(item, kind, code)) ?? 0;
    return {
      lines: parkingLines({ stalls, share: Math.min(1, Math.max(0, value("PARKING_BUILDING_SHARE"))),
        volume: value("PARKING_VOLUME_PER_STALL_M3"), buildingRate: value("PARKING_BUILDING_RATE_M3"),
        underground: value("PARKING_UNDERGROUND_SHARE"), area: value("PARKING_SURFACE_AREA_PER_STALL_M2"),
        surfaceRate: value("PARKING_SURFACE_RATE_M3") }),
      surcharge: numericOrNull(getParkingEstimateValue(item, kind, "ITEM_COST_SURCHARGE")) ?? 0.08,
      source: SOURCES["scenario-estimate"]
    };
  }

  function sourceOf(item, plan) {
    if (plan?.rateSource) return SOURCES[plan.rateSource] || plan.rateSource;
    return item && getRtsBuildingGroup(item) ? SOURCES.RTS : SOURCES["scenario-estimate"];
  }

  function buildingLines(plan) {
    const byVolume = plan.rateBasis !== "unit" && plan.costRateBasis !== "unit";
    const rate = num(plan.rate ?? plan.costRate);
    if (rate === null) return [];
    const quantity = byVolume ? plan.volume : plan.quantity;
    const height = plan.volumePerFloorArea ?? plan.volumePerArea ?? plan.volumeFactor;
    const lines = [{ name: byVolume ? "Stavební objekt" : "Dodávka a montáž", unit: byVolume ? "m³" : "ks", quantity, rate,
      link: byVolume ? "volume" : "quantity",
      how: byVolume ? `${show(plan.totalFloorArea)} m² podlahové plochy × ${show(height)} m³/m²` : `${show(quantity)} × cena za kus` }];
    if (plan.fixedCost) {
      lines.push({ name: "Vybavení a další pevné náklady", unit: "soubor", quantity: 1, rate: plan.fixedCost,
        isFixed: true, how: "částka na celou položku" });
    }
    return lines;
  }

  function infrastructureLines(plan) {
    if (plan.isHeatingBoiler) {
      return [{ name: plan.pointLabel, unit: "ks", quantity: plan.pointCount, rate: plan.pointRate,
        how: `${show(plan.designCapacity)} kW ÷ ${show(plan.unitCapacity)} kW na modul, zaokrouhleno nahoru` }];
    }
    const lines = [plan.lineSizingExponent
      ? { name: "Vedení v trase", unit: "m", quantity: plan.networkLength,
        rate: plan.lineRate * plan.lineSizingRatio ** plan.lineSizingExponent,
        how: near(plan.lineSizingRatio, 1) ? "délka trasy"
          : `délka trasy, sazba upravená podle potřebné kapacity (${show(plan.lineSizingRatio)} × základ)` }
      : { name: "Nádrž včetně stavebních prací", unit: "m³", quantity: plan.quantity, rate: plan.lineRate,
        how: `${show(plan.effectiveRunoffArea)} m² odtokové plochy × ${show(plan.rainfallDepth)} mm deště` }];
    if (plan.pointCount) {
      lines.push({ name: plan.pointLabel, unit: "ks", quantity: plan.pointCount, rate: plan.pointRate,
        how: "počet podle délky trasy a kapacity" });
    }
    return lines;
  }

  function brnoParts(row) {
    const requirement = BRNO_REQUIREMENTS.find(({ key }) => key === row.key);
    const cost = getBrnoRequirementEstimate(requirement)?.cost;
    if (!cost) return null;
    if (requirement.type === "bikes") {
      return { surcharge: 0, lines: [{ name: "Stojany a místa pro kola", unit: "ks", quantity: cost.quantity,
        rate: cost.ratePerSpace, how: "počet míst podle nařízení města" }] };
    }
    if (requirement.type === "trees") {
      return { surcharge: cost.surcharge, lines: [{ name: "Výsadba včetně úpravy plochy", unit: "m²", quantity: cost.pavedArea,
        rate: cost.ratePerArea, how: `${show(cost.quantity)} stromů × ${show(cost.areaPerUnit)} m²` }] };
    }
    return { surcharge: cost.surcharge, lines: [
      { name: "Parkovací dům", unit: "m³", quantity: cost.volume, rate: cost.buildingRate, how: `${show(cost.buildingQuantity)} stání v domě` },
      { name: "Venkovní stání, zpevněná plocha", unit: "m²", quantity: cost.pavedArea, rate: cost.surfaceRate, how: `${show(cost.surfaceQuantity)} stání venku` }
    ].filter(({ rate }) => num(rate) !== null) };
  }

  function uurParts({ area }) {
    if (!area) return null;
    const { rule } = area;
    const lines = [];
    if (area.floor && rule.factor) {
      lines.push({ name: "Stavební objekt", unit: "m³", quantity: area.floor * rule.factor, rate: area.rate,
        how: `${show(area.remaining)} × ${show(rule.floor)} m² × ${show(rule.factor)} m³/m²` });
    }
    if (area.ground) {
      lines.push({ name: "Hřiště a venkovní plochy", unit: "m²", quantity: area.ground, rate: rule.ground, how: "plocha, která ještě chybí" });
    }
    return { lines, surcharge: 0.08, source: rule.rts ? SOURCES.RTS : SOURCES["scenario-estimate"] };
  }

  function describeParts(row) {
    const { item, kind } = row;
    if (row.key === SPECIAL_BUILDING_PARKING_REALIZATION_KEY) {
      const p = getSpecialBuildingParkingEstimate();
      return { surcharge: p.surcharge, lines: parkingLines({ stalls: p.stalls, share: p.buildingShare, volume: p.volumePerStall,
        buildingRate: p.buildingRate, underground: p.undergroundShare, area: p.surfaceAreaPerStall, surfaceRate: p.surfaceRate }) };
    }
    if (kind === "brno") return brnoParts(row);
    if (kind === "uur") return uurParts(row);
    const estimate = getProjectPlanningEstimate(item, kind);
    const plan = estimate?.facilityPlan || estimate;
    const housing = getHousingContributionEstimate(item);
    const estimated = SOURCES["scenario-estimate"];
    if (housing) {
      return { plan, surcharge: 0, source: estimated, lines: [{ name: "Ušlá marže z bytů prodaných městu", unit: "Kč",
        quantity: housing.municipalValue, rate: housing.lostMarginShare,
        how: `${show(housing.municipalApartments)} bytů, ${show(housing.municipalVolume)} m³ × ${show(housing.valuePerCubicMeter)} Kč/m³` }] };
    }
    if (isResidentParkingItem(item) || plan?.type === "parking") {
      return { plan, ...itemParkingParts(item, kind, row.quantityValue || 0) };
    }
    if (!plan) return null;
    const surcharge = plan.surcharge ?? plan.costSurcharge ?? 0;
    switch (estimate.type) {
      case "custom":
        return { plan, surcharge: 0, source: SOURCES["user-estimate"], lines: [{ name: "Vlastní položka", unit: item.unit,
          quantity: plan.quantity, rate: plan.unitPrice, how: "množství a cena zadané v aplikaci" }] };
      case "infrastructure":
        return { plan, surcharge, source: estimated, lines: infrastructureLines(plan) };
      case "infrastructure-reserve":
        return { plan, surcharge: 0, source: estimated, lines: [{ name: `Rezerva: ${plan.sourceName}`, unit: "Kč",
          quantity: plan.sourceCost, rate: plan.percent, how: `${show(plan.percent * 100)} % z ceny včetně VRN a rezervy` }] };
      case "polyclinic":
        return { plan, surcharge: 0, source: SOURCES.RTS, lines: [
          ...plan.clinicEstimates.filter(({ estimate: part }) => part.cost > 0).map(({ item: clinic, estimate: part }) => ({
            name: displayItemName(clinic), unit: "m³", quantity: part.volume, rate: part.cost / part.volume,
            how: `${show(part.usableArea)} m² užitné plochy, sazba už včetně VRN a rezervy` })),
          { name: "Úspora společných prostor", unit: "Kč", quantity: plan.grossCost, rate: plan.discountCoefficient - 1,
            how: `společné vstupy, čekárny a zázemí, koeficient ${show(plan.discountCoefficient)}` }] };
      case "public-space":
        return { plan, surcharge, source: estimated, lines: [{ name: plan.isPark ? "Založení parku" : "Zpevněná plocha", unit: "m²",
          quantity: plan.isPark ? plan.minimumArea : plan.pavedArea, rate: plan.pavingRate,
          how: plan.isPark ? `${show(plan.parkCount)} × ${show(plan.areaPerParkHa)} ha`
            : `${show(plan.qualifyingAreaHa)} ha zastavitelné plochy × 500 m² na hektar` }] };
      default:
        return { plan, surcharge, lines: buildingLines(plan) };
    }
  }

  function getParts(row) {
    const { kind, cost } = row;
    const parts = describeParts(row) || { lines: [], surcharge: 0 };
    parts.source ||= sourceOf(row.item, parts.plan);
    parts.lines = !cost ? [] : parts.lines.filter(({ quantity }) => num(quantity) !== null && quantity !== 0);
    for (const line of parts.lines) line.cost = Math.round(line.quantity * line.rate);
    parts.base = parts.lines.reduce((total, line) => total + line.cost, 0);
    parts.extra = Math.round(parts.base * parts.surcharge);
    const difference = cost ? cost - parts.base - parts.extra : 0;
    if (Math.abs(difference) > 0.5) {
      // Cena z aplikace má přednost, rozdíl je vidět jako samostatný řádek.
      parts.adjustment = { cost: difference, name: !parts.lines.length ? "Cena podle modelu aplikace"
        : Math.abs(difference) <= 5 ? "Zaokrouhlení"
          : kind === "recommended" ? "Úprava na zvolený standard" : "Úprava na cenu v aplikaci" };
    }
    return parts;
  }

  // ---- Řádky ----
  const themeOf = (row) => row.item?.category || (row.kind === "uur" ? "METODIKA ÚÚR" : PARKING_CATEGORY);
  const rowId = (row) => `${row.item?.key || row.key}::${row.kind}`;

  function getInfrastructureRow(item) {
    const estimate = getProjectPlanningEstimate(item, "infrastructure");
    const quantity = num(estimate?.quantity);
    return { key: item.key, item, kind: "infrastructure", label: displayCatalogItemName(item), quantityValue: quantity,
      quantityText: quantity === null ? "" : formatValue(quantity, estimate.unit || item.unit), cost: num(estimate?.cost) };
  }

  /** Všechno, co je vybrané, s cenami stejnými jako v přehledu plnění. */
  function getSelectedRows() {
    const areas = new Map(getUurPlainCards().map((card) => [card.key, card.area]));
    const rows = getRealizationExportRows().map((row) => row.kind === "uur" ? { ...row, area: areas.get(row.key) } : row);
    for (const item of getRequirementItems(state.items, "infrastructure")) {
      if (isRequirementRealizationSelected(item, "infrastructure")
        && !rows.some((row) => row.item?.key === item.key)) rows.push(getInfrastructureRow(item));
    }
    return rows;
  }

  /** Jen vybrané položky, které patří do plánu zvoleného v přehledu („Cíl podle standardu“).
   *  Vybrané položky jiného standardu se vynechají; položky mimo standardy (infrastruktura,
   *  brněnská vyhláška) zůstávají, protože jsou součástí ceny projektu. */
  function getPlanRows(selected) {
    const targets = getOverviewTargets();
    const chosen = new Set((targets[state.overviewStandard] || targets.recommended).map((entry) => entry.key));
    const anyStandard = new Set(Object.values(targets).flat().map((entry) => entry.key));
    const keyOf = (row) => row.item ? getOverviewKey(row.item) : row.key;
    return selected.filter((row) => row.kind === "infrastructure" || chosen.has(keyOf(row)) || !anyStandard.has(keyOf(row)))
      .map((row) => ({ ...row, isSelected: true }));
  }

  const planLabel = () => OVERVIEW_STANDARDS.find(({ key }) => key === state.overviewStandard)?.label || "MMR";

  // ---- Sešit ----
  const EMPTY_MARK = 0x2A;
  const letter = (index) => XLSX.utils.encode_col(index);

  class Sheet {
    constructor(name, widths) {
      Object.assign(this, { name, widths, rows: [], styles: new Map(), freeze: 0, merges: [] });
    }

    get next() { return this.rows.length + 1; }

    /** Buňka je hodnota, nebo {v, f, z}. Vrací číslo řádku v Excelu. */
    add(cells = [], style = "") {
      this.rows.push(cells);
      if (style) this.styles.set(this.rows.length, style);
      return this.rows.length;
    }

    toSheet() {
      const sheet = {};
      this.rows.forEach((cells, r) => cells.forEach((cell, c) => {
        const data = cell !== null && typeof cell === "object" ? cell : { v: cell };
        const isNumber = num(data.v) !== null;
        // Prázdný text by ve vzorcích dělal chybu. Zapíše se značka, kterou styleSheet změní na prázdnou buňku.
        if (!isNumber && !(typeof data.v === "string" && data.v)) {
          sheet[XLSX.utils.encode_cell({ r, c })] = { t: "e", v: EMPTY_MARK };
          return;
        }
        sheet[XLSX.utils.encode_cell({ r, c })] = isNumber
          ? { t: "n", v: data.v, z: data.z || "#,##0.00", ...(data.f ? { f: data.f } : {}) }
          : { t: "s", v: data.v };
      }));
      sheet["!ref"] = XLSX.utils.encode_range({ r: 0, c: 0 }, { r: this.rows.length - 1, c: this.widths.length - 1 });
      sheet["!cols"] = this.widths.map((wch) => ({ wch }));
      sheet["!margins"] = { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 };
      if (this.merges.length) sheet["!merges"] = this.merges;
      if (this.filter) sheet["!autofilter"] = { ref: this.filter };
      return sheet;
    }
  }

  const money = (v, f) => ({ v, f, z: "#,##0" });
  const size = (v, f) => ({ v, f, z: "#,##0.00" });
  /** Vybere vzorec, který vyjde stejně jako číslo v aplikaci; jinak zůstane číslo. */
  const linked = (value, ...candidates) => size(num(value), candidates.find(([, result]) => near(result, value))?.[0]);

  const SIZE_COLUMNS = [["Metoda", 22], ["Tematická skupina", 24], ["Kód", 12], ["Položka", 46], ["Množství", 18], ["Potřeba", 11],
    ["Kryje okolí", 11], ["K zajištění", 12], ["Jednotka", 17], ["m² na jednotku", 10], ["Užitná plocha m²", 12],
    ["Koeficient podlahové plochy", 11], ["Podlahová plocha m²", 12], ["Podlaží", 9], ["Zastavěná plocha m²", 12], ["m³ na m²", 9],
    ["Obestavěný prostor m³", 13], ["Pozemek m²", 12], ["Zpevněná plocha m²", 12], ["Nezpevněný zbytek m²", 12]];
  const COST_COLUMNS = [["Sazba platí na", 13], ["Sazba Kč", 11], ["Pevné náklady Kč", 13], ["Základní náklady Kč", 15],
    ["VRN a rezerva", 9], ["Cena Kč", 16], ["Zdroj ceny", 24]];

  function getDimensions({ item, kind, area, parts, quantityValue }) {
    const { plan } = parts;
    const isTargeted = item && getProjectPlanningEstimate(item, kind)?.type === "targeted";
    const balance = item ? getRequirementBalance(item, kind) : area ? { need: area.projectNeed, applied: area.applied } : null;
    const need = num(balance?.need);
    const quantity = num(isTargeted ? plan?.capacity : plan?.targetCapacity ?? quantityValue);
    const unit = area ? area.unit : item ? balance?.unit || plan?.unit || getRequirementUnit(item)
      : kind === "brno" ? "ks" : kind === "uur" ? "zařízení" : "stání";
    const usable = num(plan?.usableArea);
    const floor = num(plan?.totalFloorArea) ?? (area?.floor || null);
    // Když není co zajistit, modelová plocha jednoho zařízení by jen mátla.
    if (quantity === 0) return { need, applied: need === null ? null : num(balance.applied) ?? 0, quantity, unit: Array.isArray(unit) ? unit[unit.length - 1] : unit || "" };
    return {
      need, applied: need === null ? null : num(balance.applied) ?? 0, quantity,
      unit: Array.isArray(unit) ? unit[unit.length - 1] : unit || "",
      perUnit: quantity > 0 && usable !== null ? usable / quantity : null, usable,
      factor: usable > 0 && floor !== null ? floor / usable : null, floor,
      floors: num(plan?.buildingFloorCount), footprint: num(plan?.footprintArea),
      height: num(plan?.volumePerArea) ?? num(plan?.volumePerFloorArea) ?? num(plan?.volumeFactor) ?? (area?.floor ? area.rule.factor : null),
      volume: num(plan?.volume) ?? num(plan?.buildingVolume) ?? (area?.floor ? area.floor * area.rule.factor : null),
      site: num(plan?.siteArea) ?? num(plan?.minimumArea) ?? (area?.ground || null),
      paved: num(plan?.pavedArea), green: num(plan?.greenArea)
    };
  }

  function buildSizes(rows, hasCosts) {
    const columns = hasCosts ? [...SIZE_COLUMNS, ...COST_COLUMNS] : SIZE_COLUMNS;
    const sheet = new Sheet(SIZES, columns.map(([, width]) => width));
    sheet.add(["Výměry vybraných položek"], "title");
    sheet.add([`Položky vybrané k realizaci v plánu ${planLabel()}${hasCosts ? "; z nich je list Rozpočet" : ""}.`], "note");
    sheet.add(columns.map(([title]) => title), "head");
    const places = new Map();
    for (const row of rows) {
      const r = sheet.next;
      const { item, kind, parts } = row;
      const d = getDimensions(row);
      const code = item && !item.custom && /^VYB_/.test(item.id) ? item.id : "";
      const cells = [METHODS[kind] || kind, themeOf(row), code, row.label, row.quantityText || "",
        size(d.need), size(d.applied), linked(d.quantity, ...d.need === null ? [] : [[`MAX(0,F${r}-G${r})`, Math.max(0, d.need - d.applied)]]),
        d.unit, size(d.perUnit), linked(d.usable, [`H${r}*J${r}`, d.quantity * d.perUnit]), size(d.factor),
        linked(d.floor, [`K${r}*L${r}`, d.usable * d.factor]), { v: d.floors, z: "0" },
        linked(d.footprint, [`M${r}/N${r}`, d.floor / d.floors], [`ROUND(M${r}/N${r},0)`, rounded(d.floor / d.floors)]), size(d.height),
        linked(d.volume, [`M${r}*P${r}`, d.floor * d.height], [`ROUND(M${r}*P${r},0)`, rounded(d.floor * d.height)]),
        size(d.site), size(d.paved),
        linked(d.green, d.footprint === null ? [`R${r}-S${r}`, d.site - d.paved] : [`R${r}-O${r}-S${r}`, d.site - d.footprint - d.paved])];
      if (hasCosts) {
        const main = parts.lines.find((line) => line.link);
        const column = main?.link === "volume" ? "Q" : "H";
        const fixed = parts.lines.find((line) => line.isFixed)?.rate ?? 0;
        const isLinked = Boolean(main) && near(main.quantity, column === "Q" ? d.volume : d.quantity)
          && isRoundSafe(main.quantity * main.rate);
        const hasLines = parts.lines.length > 0;
        cells.push(main ? column === "Q" ? "m³" : "jednotku" : hasLines ? "viz Rozpočet" : "",
          money(main ? main.rate : null), money(main ? fixed : null),
          money(hasLines ? parts.base : null, isLinked ? `ROUND(${column}${r}*V${r}+W${r},0)` : undefined),
          { v: hasLines ? parts.surcharge : null, z: "0.0%" },
          money(row.cost, hasLines && !parts.adjustment && isRoundSafe(parts.base * parts.surcharge) ? `X${r}+ROUND(X${r}*Y${r},0)` : undefined),
          row.cost === null ? "bez ceny" : hasLines ? parts.source : "");
        if (isLinked && row.isSelected) places.set(row, { row: r, quantity: `'${SIZES}'!${column}${r}` });
      }
      sheet.add(cells, "text");
    }
    sheet.freeze = 3;
    sheet.freezeColumns = 4;
    sheet.filter = `A3:${letter(columns.length - 1)}${sheet.rows.length}`;
    return { sheet, places };
  }

  function groupByTheme(rows) {
    const groups = new Map();
    for (const row of rows) groups.set(themeOf(row), [...groups.get(themeOf(row)) || [], row]);
    return groups;
  }

  function buildBudget(groups, places) {
    const sheet = new Sheet(BUDGET, [24, 8, 54, 9, 14, 62, 15, 18, 26]);
    sheet.add(["Položkový rozpočet"], "title");
    sheet.add(["Jen položky vybrané k realizaci. Ceny jsou odhad pro plánování a neobsahují pozemky."], "note");
    sheet.add(["Tematická skupina", "Č.", "Popis", "MJ", "Výměra", "Výkaz výměr", "Cena za MJ Kč", "Cena Kč", "Zdroj ceny"], "head");
    let number = 0;
    for (const [theme, members] of groups) {
      sheet.add(["", "", theme, "", "", "", "", "", ""], "group");
      for (const row of members) {
        number += 1;
        const { parts } = row;
        const start = sheet.next;
        const place = places.get(row);
        const from = (column) => place ? `'${SIZES}'!${column}${place.row}` : undefined;
        const details = parts.lines.map((line, index) => {
          const r = start + 1 + index;
          return ["", `${number}.${index + 1}`, line.name, line.unit, size(line.quantity, line.link ? place?.quantity : undefined), line.how,
            { v: line.rate, f: line.link ? from("V") : line.isFixed ? from("W") : undefined, z: line.unit === "Kč" ? "0.00%" : "#,##0.00" },
            money(line.cost, isRoundSafe(line.quantity * line.rate) ? `ROUND(E${r}*G${r},0)` : undefined), parts.source];
        });
        if (details.length && parts.surcharge) {
          const last = start + details.length;
          const r = last + 1;
          details.push(["", `${number}.${details.length + 1}`, SURCHARGE, "Kč", size(parts.base, `SUM(H${start + 1}:H${last})`),
            "procento ze součtu řádků výše", { v: parts.surcharge, f: from("Y"), z: "0.00%" }, money(parts.extra, isRoundSafe(parts.base * parts.surcharge) ? `ROUND(E${r}*G${r},0)` : undefined), ""]);
        }
        if (parts.adjustment) {
          details.push(["", `${number}.${details.length + 1}`, parts.adjustment.name, "Kč", "", "", "", money(parts.adjustment.cost), ""]);
        }
        const isUnpriced = row.cost === null;
        sheet.add([theme, { v: number, z: "0" }, row.label, "", "", `${METHODS[row.kind] || row.kind}: ${row.quantityText || show(row.quantityValue)}`, "",
          money(row.cost, details.length ? `SUM(H${start + 1}:H${start + details.length})` : undefined),
          isUnpriced ? "bez ceny" : row.cost === 0 ? "nic se nestaví" : ""], "item");
        details.forEach((cells) => sheet.add(cells, "text"));
      }
    }
    sheet.freeze = 3;
    return sheet;
  }

  function buildSummary(rows, groups, hasCosts) {
    const sheet = new Sheet("Rekapitulace", [52, 24, 20, 14]);
    const total = rows.reduce((sum, row) => sum + (row.cost || 0), 0);
    const residents = numericOrNull(getPrimary("O_celk"));
    const settlement = getProjectSettlement();
    sheet.add([hasCosts ? "Vybavenost území: rozpočet a výměry" : "Vybavenost území: výměry"], "title");
    sheet.add([`Vytvořeno v aplikaci Potřebná vybavenost ${new Date().toLocaleString("cs-CZ", { dateStyle: "long", timeStyle: "short" })}.`], "note");
    sheet.add();
    if (settlement?.name) sheet.add(["Obec nebo městská část", settlement.name], "text");
    sheet.add(["Plán plnění", planLabel()], "text");
    sheet.add(["Počítá se pro", isAnalysisMode() ? "současné obyvatele" : "nový development"], "text");
    const people = sheet.add([isAnalysisMode() ? "Současní obyvatelé" : "Noví obyvatelé", { v: residents, z: "#,##0" }], "text");
    sheet.add();
    sheet.add(["Tematická skupina", "Vybrané položky", ...hasCosts ? ["Cena Kč", "Podíl"] : []], "head");
    const first = sheet.next;
    const last = first + groups.size - 1;
    for (const [theme, members] of groups) {
      const r = sheet.next;
      const cost = members.reduce((sum, row) => sum + (row.cost || 0), 0);
      sheet.add([theme, { v: members.length, z: "0" }, ...hasCosts ? [money(cost, `SUMIF('${BUDGET}'!A:A,A${r},'${BUDGET}'!H:H)`),
        { v: total ? cost / total : 0, f: `IF(C$${last + 1}=0,0,C${r}/C$${last + 1})`, z: "0.0%" }] : []], "text");
    }
    if (groups.size) {
      const r = sheet.add(["Celkem", { v: rows.length, f: `SUM(B${first}:B${last})`, z: "0" },
        ...hasCosts ? [money(total, `SUM(C${first}:C${last})`), ""] : []], "total");
      if (hasCosts && residents > 0) sheet.add(["Cena na jednoho obyvatele", "", money(total / residents, `C${r}/B${people}`)], "text");
    } else {
      sheet.add([`V plánu ${planLabel()} zatím není nic vybrané k realizaci.`], "text");
    }
    sheet.add();
    sheet.add(["Jak sešit číst", "", "", ""], "group");
    const unpriced = rows.filter((row) => row.cost === null).length;
    const notes = [
      ...hasCosts ? ["Rozpočet: každá vybraná položka rozepsaná na výměru, cenu za jednotku a přirážku. Součet je cena vybraných položek zvoleného plánu."] : [],
      "Výměry: potřeba, kolik kryje okolí, co zbývá zajistit a z toho plochy a objem vybraných položek.",
      "Nedostatky vybrané: největší nedostatky plánu, které už jsou vybrané k realizaci.",
      "Nedostatky zbývá vybrat: největší nedostatky plánu, které ještě vybrané nejsou.",
      "Vstupy: čísla, ze kterých se počítalo.",
      `Buňky se vzorci se při změně potřeby, výměry${hasCosts ? " nebo sazby" : ""} přepočítají. Kde vzorec není, spočítala číslo aplikace.`,
      ...hasCosts ? ["Ceny RTS jsou průměry podle druhu stavby a konstrukce. Ostatní sazby jsou odhady aplikace nebo vaše vstupy."] : [],
      ...hasCosts && unpriced ? [`Položek bez ceny: ${unpriced}. V součtu nejsou.`] : []
    ];
    for (const note of notes) {
      const r = sheet.add([note, "", "", ""], "wide");
      sheet.merges.push({ s: { r: r - 1, c: 0 }, e: { r: r - 1, c: 3 } });
    }
    return sheet;
  }

  /** Největší nedostatky ze zvoleného plánu: vybrané (picked), nebo ty, které zbývá vybrat. */
  function buildGaps(entries, picked, hasCosts) {
    const name = picked ? "Nedostatky vybrané" : "Nedostatky zbývá vybrat";
    const percent = (v) => ({ v, z: "0%" });
    const rows = picked
      ? getOverviewGaps(entries, true).filter((entry) => entry.ratio > 0.001)
      : getOverviewGaps(entries, false);
    const columns = [["Tematická skupina", 26], ["Položka", 50], ["Standard", 22], ["Množství", 20], ["Okolí kryje", 11],
      [picked ? "Výběr splní z potřeby" : "Splněno", 12], ...hasCosts ? [[picked ? "Cena položky Kč" : "Chybí Kč", 16]] : [["Chybí z potřeby", 12]]];
    const sheet = new Sheet(name, columns.map(([, width]) => width));
    sheet.add([picked ? "Největší nedostatky, které už jsou vybrané" : "Největší nedostatky, které zbývá vybrat"], "title");
    sheet.add([picked
      ? `Všechny položky ze seznamu Největší nedostatky (Všechny) v plánu ${planLabel()}, které jsou vybrané k realizaci.`
      : `Všechny položky ze seznamu Největší nedostatky (Zbývá vybrat) v plánu ${planLabel()}, seřazené od největšího.`], "note");
    sheet.add(columns.map(([title]) => title), "head");
    const first = sheet.next;
    for (const entry of rows) {
      sheet.add([formatCategoryLabel(entry.category), entry.name, METHODS[entry.kind] || entry.kind, entry.quantity || "",
        percent(entry.nearby), percent(picked ? entry.ratio : entry.nearby + entry.planned),
        hasCosts ? money(picked ? entry.cost : entry.missing) : percent(entry.missing)], "text");
    }
    if (!rows.length) {
      sheet.add([picked ? "Z největších nedostatků zatím není nic vybrané." : "Všechny nedostatky tohoto plánu jsou zajištěné nebo vybrané."], "text");
    } else if (hasCosts) {
      const last = sheet.next - 1;
      sheet.add(["Celkem", { v: rows.length, z: "0" }, "", "", "", "",
        money(rows.reduce((sum, entry) => sum + ((picked ? entry.cost : entry.missing) || 0), 0), `SUM(G${first}:G${last})`)], "total");
    }
    sheet.freeze = 3;
    sheet.filter = `A3:${letter(columns.length - 1)}${Math.max(3, first + rows.length - 1)}`;
    return sheet;
  }

  function buildInputs(hasCosts) {
    const sheet = new Sheet("Vstupy", [52, 24, 18, 80]);
    const fields = [...PRIMARY_INPUTS, ...SECONDARY_INPUTS, ...DERIVED_INPUTS];
    const derived = derivedValues();
    sheet.add(["Vstupy výpočtu"], "title");
    for (const section of PROJECT_INPUT_SECTIONS) {
      sheet.add();
      sheet.add([section.label, "Hodnota", "Jednotka", "Vysvětlení"], "head");
      for (const code of [...Object.values(section.groups).flat(), ...section.derived]) {
        if (code === "m_marze_soc" && !hasCosts) continue;
        const field = fields.find((input) => input.code === code);
        const raw = state.primaryValues[code] ?? state.secondaryValues[code] ?? derived[code];
        if (raw === null || raw === undefined || raw === "" || typeof raw === "object") continue;
        const option = field?.options?.findIndex((entry) => String(entry) === String(raw)) ?? -1;
        const value = option >= 0 ? field.labels?.[option] ?? String(raw) : numericOrNull(raw) ?? String(raw);
        const [title, text] = PROJECT_INPUT_TEXTS[code] || [];
        sheet.add([title || field?.label || code,
          { v: value, z: field?.kind === "percent" ? "0.0%" : Number.isInteger(value) ? "#,##0" : "#,##0.00" },
          field?.kind === "percent" ? "" : field?.unit || "", text || field?.note || field?.formula || ""], "text");
      }
    }
    return sheet;
  }

  // ---- Vzhled. Knihovna SheetJS styly neumí, proto se doplní do hotového souboru. ----
  const INK = '<color rgb="FF17212E"/>';
  const BLUE = '<color rgb="FF1D3557"/>';
  const WRAP = 'vertical="top" wrapText="1"';
  const STYLES = {
    title: { font: `<b/><sz val="16"/>${BLUE}`, align: 'vertical="center"' },
    note: { font: '<i/><sz val="10"/><color rgb="FF5B6B7F"/>', align: 'vertical="top"' },
    head: { font: '<b/><sz val="10"/><color rgb="FFFFFFFF"/>', fill: "FF2F5D8A", align: 'vertical="center" wrapText="1"' },
    group: { font: `<b/><sz val="11"/>${BLUE}`, fill: "FFD6E4F0", align: 'vertical="center"' },
    item: { font: `<b/><sz val="10"/>${INK}`, fill: "FFF1F5F9", border: 1, align: WRAP },
    total: { font: `<b/><sz val="12"/>${BLUE}`, fill: "FFD6E4F0", border: 1, align: 'vertical="center"' },
    picked: { font: `<b/><sz val="10"/>${INK}`, fill: "FFEAF2F9", align: WRAP },
    text: { font: `<sz val="10"/>${INK}`, align: WRAP },
    wide: { font: `<sz val="10"/>${INK}`, align: WRAP, height: 28 }
  };

  function styleSheetXml(text) {
    const names = Object.keys(STYLES);
    const formats = [...text.match(/<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/)[1].matchAll(/<xf [^>]*?numFmtId="(\d+)"/g)].map((match) => match[1]);
    const font = (body) => `<font>${body}<name val="Calibri"/><family val="2"/></font>`;
    const fill = (color) => color
      ? `<fill><patternFill patternType="solid"><fgColor rgb="${color}"/><bgColor indexed="64"/></patternFill></fill>`
      : '<fill><patternFill patternType="none"/></fill>';
    const extra = names.flatMap((name, index) => formats.map((format) => `<xf numFmtId="${format}" fontId="${index + 1}" fillId="${
      STYLES[name].fill ? index + 2 : 0}" borderId="${STYLES[name].border || 0}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment ${STYLES[name].align}/></xf>`));
    const xml = text
      .replace(/<fonts[\s\S]*?<\/fonts>/, () => `<fonts count="${names.length + 1}">${font('<sz val="11"/>')}${names.map((name) => font(STYLES[name].font)).join("")}</fonts>`)
      .replace(/<fills[\s\S]*?<\/fills>/, () => `<fills count="${names.length + 2}">${fill("")}<fill><patternFill patternType="gray125"/></fill>${names.map((name) => fill(STYLES[name].fill)).join("")}</fills>`)
      .replace(/<borders[\s\S]*?<\/borders>/, () => '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top style="thin"><color rgb="FFB8C7D6"/></top><bottom/><diagonal/></border></borders>')
      .replace(/<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/, (_, own) => `<cellXfs count="${formats.length * (names.length + 1)}">${own}${extra.join("")}</cellXfs>`);
    const styleIndex = (style, own) => (names.indexOf(style) + 1) * formats.length + own;
    return { xml, styleIndex };
  }

  function styleSheet(text, sheet, styleIndex) {
    const styleOf = (row) => sheet.styles.get(Number(row));
    const columns = sheet.freezeColumns || 0;
    let xml = text
      .replace(/<c ([^>]*?) t="e"([^>]*)><v>#N\/A<\/v><\/c>/g, "<c $1$2/>")
      .replace(/<c r="([A-Z]+)(\d+)"([^>]*?)(\/?)>/g, (whole, column, row, rest, close) => {
        if (!styleOf(row)) return whole;
        const own = Number(rest.match(/ s="(\d+)"/)?.[1] || 0);
        return `<c r="${column}${row}" s="${styleIndex(styleOf(row), own)}"${rest.replace(/ s="\d+"/, "")}${close}>`;
      })
      .replace(/<row r="(\d+)"([^>]*)>/g, (whole, row, rest) => {
        const height = STYLES[styleOf(row)]?.height;
        return height ? `<row r="${row}"${rest} ht="${height}" customHeight="1">` : whole;
      })
      .replace(/(<pageMargins[^>]*\/>)/, '$1<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>');
    if (sheet.freeze) {
      const corner = `${letter(columns)}${sheet.freeze + 1}`;
      const pane = columns ? "bottomRight" : "bottomLeft";
      xml = xml.replace(/<sheetView ([^>]*?)\/>/, (_, attributes) => `<sheetView ${attributes}><pane ${
        columns ? `xSplit="${columns}" ` : ""}ySplit="${sheet.freeze}" topLeftCell="${corner}" activePane="${pane}" state="frozen"/></sheetView>`);
    }
    if (!/<sheetPr/.test(xml)) xml = xml.replace(/(<worksheet[^>]*>)/, '$1<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>');
    return xml;
  }

  function applyStyles(bytes, sheets) {
    const archive = XLSX.CFB.read(new Uint8Array(bytes), { type: "array" });
    const change = (path, edit) => {
      const entry = XLSX.CFB.find(archive, path);
      entry.content = new TextEncoder().encode(edit(new TextDecoder().decode(new Uint8Array(entry.content))));
      entry.size = entry.content.length;
    };
    let styleIndex;
    change("/xl/styles.xml", (text) => {
      const styled = styleSheetXml(text);
      ({ styleIndex } = styled);
      return styled.xml;
    });
    sheets.forEach((sheet, index) =>
      change(`/xl/worksheets/sheet${index + 1}.xml`, (text) => styleSheet(text, sheet, styleIndex)));
    return new Uint8Array(XLSX.CFB.write(archive, { fileType: "zip", type: "array", compression: true }));
  }

  /** Sešit jako bajty, oddělený od stažení kvůli kontrolám. */
  function createBudgetWorkbook() {
    const hasCosts = !hidesCosts();
    const chosen = getPlanRows(getSelectedRows()).map((row) => ({ ...row, parts: getParts(row) }));
    const groups = groupByTheme(chosen);
    const sizes = buildSizes(chosen, hasCosts);
    const sheets = [buildSummary(chosen, groups, hasCosts), ...hasCosts && chosen.length ? [buildBudget(groups, sizes.places)] : [],
      sizes.sheet, ...[true, false].map((picked) => buildGaps(getProjectOverview().entries, picked, hasCosts)), buildInputs(hasCosts)];
    const workbook = XLSX.utils.book_new();
    for (const sheet of sheets) XLSX.utils.book_append_sheet(workbook, sheet.toSheet(), sheet.name);
    const bytes = applyStyles(XLSX.write(workbook, { bookType: "xlsx", type: "array", compression: true }), sheets);
    return { bytes, rows: chosen, count: chosen.length, total: chosen.reduce((sum, row) => sum + (row.cost || 0), 0) };
  }

  function exportBudget() {
    try {
      if (!getPlanRows(getSelectedRows()).length) {
        showNotice(`V plánu ${planLabel()} zatím není nic vybrané k realizaci. Vyberte položky a export zopakujte.`);
        return;
      }
      const { bytes, count } = createBudgetWorkbook();
      const link = document.createElement("a");
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      link.href = url;
      link.download = `${hidesCosts() ? "Výměry" : "Rozpočet"} vybavenosti ${new Date().toISOString().slice(0, 10)}.xlsx`;
      document.body.append(link);
      link.click();
      setTimeout(() => { URL.revokeObjectURL(url); link.remove(); }, 1000);
      const picked = `${formatNumber(count)} ${czechCountUnit(count, "vybraná položka", "vybrané položky", "vybraných položek")}`;
      showNotice(hidesCosts() ? `Excel je stažený. Obsahuje výměry: ${picked} v plánu ${planLabel()}.`
        : `Excel je stažený. Rozpočet a výměry: ${picked} v plánu ${planLabel()}.`);
    } catch (error) {
      showNotice(`Export do Excelu se nepodařil: ${error instanceof Error ? error.message : String(error)}`, true);
    }
  }

  document.querySelector("#budget-export").addEventListener("click", exportBudget);
  window.BudgetExport = { createBudgetWorkbook };
})();
