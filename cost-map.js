/*
 * Cenová mapa: okno s mapou. Ukazuje, jak každé místo plní plán vybraný v hlavní
 * aplikaci a kolik by stálo doplnit, co chybí. Požadavky chystá cost-map-plan.js,
 * dostupnost počítá cost-map-core.js na pozadí, kreslí cost-map-view.js a tiskne
 * oblastni-kapacity-prototype/map-print.js, stejné okno tisku jako v analýze území.
 */
(() => {
  "use strict";

  const dialog = document.querySelector("#cost-map-dialog");
  const openButton = document.querySelector("#open-cost-map");
  const Plan = window.CostMapPlan;
  const View = window.CostMapView;
  if (!dialog || !openButton || !Plan || !View) return;

  const $ = (selector) => dialog.querySelector(selector);
  const { units } = Plan;
  const DATA_FILE = "oblastni-kapacity-prototype/cost-map-data.js";
  const PRINT_FILE = "oblastni-kapacity-prototype/map-print.js";
  const FULL = 200;
  const WHOLE = 6000; // posuvník okolí zástavby na konci = celé území
  const BUILT = 12; // pole do 300 m od domů se počítají do pořadí území
  const SHARED = 600; // kdo bydlí do 600 m, používá stejné vybavení
  const CHANGE = 32; // stejné číslo jako v build_zoning_data.py
  const STORE = "cost-maps";
  const SPEED_KEY = "cost-map-speed";
  const LOOK_KEY = "cost-map-style";
  const UNIFY_KEY = "cost-map-unify";
  const FORMAT = "cenova-mapa";
  const VIEW_LABELS = { plan: "Splnění plánu", raw: "Chybí v Kč", person: "Na obyvatele", normal: "Normalizovaná", today: "Dnešní obyvatelé" };
  const VIEWS = { plan: "Splnění plánu", raw: "Chybějící vybavení", person: "Chybějící vybavení na obyvatele", normal: "Normalizovaná",
    today: "Splnění plánu dnešních obyvatel" };
  /** Pohledy v procentech plánu: lepší je víc. */
  const isPercentView = () => view === "plan" || view === "today";
  const PRESETS = {
    plan: ["Zelená až rudá", [[0, "#5fb56a"], [50, "#f3d15b"], [99, "#b01c2e"]]],
    violet: ["Žlutá až fialová", [[0, "#f6e27a"], [50, "#d1637a"], [100, "#3f1f6b"]]],
    blue: ["Modrá", [[0, "#dcecfb"], [50, "#6ca4de"], [100, "#17406f"]]],
    green: ["Zelená", [[0, "#e4f2d3"], [50, "#86b65b"], [100, "#24501f"]]],
    graphite: ["Šedá", [[0, "#f0f0ee"], [100, "#2c2e2a"]]],
    diverging: ["Modrá až červená", [[0, "#2f6db5"], [50, "#f1efe6"], [100, "#b8322a"]]],
    teal: ["Tyrkysová až hnědá", [[0, "#1f8a86"], [50, "#efe7c7"], [100, "#8a4b1c"]]],
    orange: ["Oranžová", [[0, "#fff0d9"], [50, "#ef9a44"], [100, "#7a2e0e"]]],
    magma: ["Krémová až tmavě fialová", [[0, "#fcf3c4"], [33, "#f49a5f"], [66, "#b4366d"], [100, "#2a0f45"]]],
    fade: ["Do průhledna", [[0, "#5fb56a", 0], [50, "#f3d15b", 60], [100, "#b01c2e", 100]]]
  };
  const toStops = (list) => list.map(([at, color, alpha]) => alpha === undefined ? { at, color } : { at, color, alpha });
  const DEFAULT_LOOK = { stops: toStops(PRESETS.plan[1]), coefficient: 1, smooth: 100, steps: 0, reach: 1000,
    result: true, opacity: 80, base: true, baseOpacity: 100, saturation: 0, invert: null, tint: "#6f9f3c", tintStrength: 0,
    plan: false, planOpacity: 75, planSource: "new", places: "all", borders: true, labels: true };
  const PLAN_SERVICES = { new: ["Nový ÚP (vydán 2024)", "KAM_up_navrh_wgs"], old: ["Starý ÚPmB (schválen 1994)", "KAM_UP_Old_WGS"] };
  const planUrl = (x, y, z) => `https://gis.brno.cz/ags1/rest/services/Hosted/${PLAN_SERVICES[look().planSource][1]}/MapServer/tile/${z}/${y}/${x}`;
  const PLACES = { all: "Všude", housing: "Plochy pro bydlení", change: "Jen nová výstavba" };
  const ICONS = {
    reload: '<path d="M20 7v5h-5"/><path d="M19.4 12A7.8 7.8 0 1 0 18 16.8"/>', stop: '<rect x="7" y="7" width="10" height="10" rx="1.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>',
    center: '<circle cx="12" cy="12" r="4"/><path d="M12 2v6m0 8v6M2 12h6m8 0h6"/>',
    layers: '<path d="m12 3 8 4-8 4-8-4 8-4Z"/><path d="m4 12 8 4 8-4M4 17l8 4 8-4"/>',
    legend: '<path d="M8 6h12M8 12h12M8 18h12"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/>',
    base: '<path d="m3 6 6-2 6 2 6-2v14l-6 2-6-2-6 2Z"/><path d="M9 4v14m6-12v14"/>',
    result: '<path d="M4 20V9m5 11V5m6 15v-8m5 8V3"/><path d="M2 20h20"/>',
    plan: '<path d="M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z"/>',
    borders: '<path d="M5 5h14v14H5Z" stroke-dasharray="3 3"/>',
    labels: '<path d="M5 19 11 5h2l6 14M7.5 14h9"/>',
    chart: '<path d="M4 20h16M6 16v-3m4 3V8m4 8v-6m4 6V5"/>',
    ranking: '<path d="M4 6h14M4 12h10M4 18h6"/>',
    selection: '<path d="m4 7 2 2 4-4M4 17l2 2 4-4M13 7h7M13 17h7"/>',
    table: '<path d="M4 5h16v14H4ZM4 10h16M4 15h16M10 5v14"/>',
    saved: '<path d="M6 4h12v16l-6-4-6 4Z"/>',
    export: '<path d="M12 4v11m-4-4 4 4 4-4M5 20h14"/>',
    file: '<path d="M6 3h8l4 4v14H6Z"/><path d="M14 3v4h4"/>',
    remove: '<path d="M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13"/>',
    gear: '<path d="M19.14 12.94a7.5 7.5 0 0 0 0-1.88l2.03-1.58-1.92-3.32-2.42.97a7.2 7.2 0 0 0-1.63-.94L14.83 3h-3.66l-.37 3.19a7.2 7.2 0 0 0-1.63.94l-2.42-.97-1.92 3.32 2.03 1.58a7.5 7.5 0 0 0 0 1.88l-2.03 1.58 1.92 3.32 2.42-.97a7.2 7.2 0 0 0 1.63.94l.37 3.19h3.66l.37-3.19a7.2 7.2 0 0 0 1.63-.94l2.42.97 1.92-3.32Z"/><circle cx="13" cy="12" r="3"/>'
  };
  const icon = (name) => `<svg aria-hidden="true" viewBox="0 0 24 24">${ICONS[name]}</svg>`;

  let field = null; // podklad: domy, obrysy, územní plán
  let workers = null;
  let running = null;
  let result = null;
  let values = null; // hodnoty pro zvolené téma v celém území
  let shownMap = null; // co z nich je vidět po zaměření a filtrech
  let map = null;
  /** Pustí nás dlaždicový server OSM? Ověří se jednou, až je mapa potřeba. */
  let osmTilesCheck = null;
  const osmTiles = () => osmTilesCheck ||= fetch("https://tile.openstreetmap.org/0/0/0.png", { cache: "no-store" })
    .then((response) => response.ok).catch(() => false);
  let tiles = {};
  let view = "plan";
  let topic = "all"; // celý plán, nebo seznam klíčů vybraných položek
  let scope = { type: "all" };
  let outerScope = scope; // kam se vrátí druhé klepnutí na izolované území
  let bin = null; // sloupec grafu obyvatel izolovaný v mapě
  const quality = { step: 50, method: "voxel" };
  let picked = null;
  let ranking = "group";
  const FIXED = { mode: "fixed" }; // výchozí: barvy se nepřizpůsobují, procenta plánu jdou vždy od 0 do 100
  let fit = FIXED; // na co uživatel napasoval barvy: { mode: "fixed" | "screen" | "unit" | "scope", … }, null = automaticky
  let ownPeople = null;
  let parts = {}; // prvky legendy a nabídky vrstev

  function readJson(key) {
    try {
      return JSON.parse(localStorage.getItem(key)) || {};
    } catch {
      return {};
    }
  }

  function remember(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch { /* Plné úložiště výpočtu nebrání. */ }
  }

  // Vlastní styl uživatele; uložená mapa si nese svůj a použije se, když není zapnuté sjednocení.
  let ownLook = checkLook(readJson(LOOK_KEY));
  let unify = readJson(UNIFY_KEY).on === true;
  const look = () => !unify && result?.look || ownLook;

  function checkLook(saved) {
    const next = { ...DEFAULT_LOOK, ...saved };
    const isStop = (stop) => Number.isFinite(stop?.at) && /^#[0-9a-f]{6}$/i.test(stop.color);
    if (!Array.isArray(next.stops) || next.stops.length < 2 || !next.stops.every(isStop)) next.stops = DEFAULT_LOOK.stops;
    if (!PLAN_SERVICES[next.planSource]) next.planSource = "new";
    if (!PLACES[next.places]) next.places = "all";
    return next;
  }

  const million = (value) => `${formatNumber(value / 1e6, value < 1e8 ? 1 : 0)} mil. Kč`;
  const thousand = (value) => `${formatNumber(value / 1000, value < 1e4 ? 1 : 0)} tis. Kč`;
  const percent = (value) => `${formatNumber(value, value > 0 && value < 10 ? 1 : 0)} %`;
  const people = (value) => `${formatNumber(Math.round(value))} obyvatel`;
  const FORMATS = { plan: percent, raw: million, person: thousand, normal: (value) => formatNumber(Math.round(value)), today: percent };
  const displayGroup = (name) => {
    const text = String(name).toLocaleLowerCase("cs-CZ").replace("úúr", "ÚÚR");
    return text.charAt(0).toLocaleUpperCase("cs-CZ") + text.slice(1);
  };

  // ---- Podklad ----

  function loadScript(source, check, message) {
    if (check()) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = source;
      script.onload = () => check() ? resolve() : reject(new Error(message));
      script.onerror = () => reject(new Error(message));
      document.head.append(script);
    });
  }

  async function loadData() {
    await loadScript(DATA_FILE, () => window.COST_MAP_DATA, "Chybí soubor cost-map-data.js s podklady mapy.");
    const data = window.COST_MAP_DATA;
    if (data.codes.length !== units.length || data.codes.some((code, index) => units[index].code !== code)) {
      throw new Error("Podklad mapy neodpovídá datům o sídlech. Spusťte build_cost_map_data.py.");
    }
    if (field) return data;
    const size = data.columns * data.rows;
    const unitField = Plan.getUnitField(data);
    const cells = [];
    const counts = [];
    let cell = 0;
    let isCell = true;
    Plan.readNumbers(data.homes, (value) => {
      if (isCell) cells.push(cell += value);
      else counts.push(value / 10);
      isCell = !isCell;
    });
    // Obce, které se dotýkají Brna.
    const neighbours = new Set();
    const isPart = [false, ...units.map((unit) => unit.isPart)];
    for (let index = 0; index + data.columns < size; index++) {
      const own = unitField[index];
      for (const next of [unitField[index + 1], unitField[index + data.columns]]) {
        if (own && next && isPart[own] !== isPart[next]) neighbours.add(isPart[own] ? next : own);
      }
    }
    field = { data, unitField, cells: Int32Array.from(cells), counts: Float32Array.from(counts),
      homeUnits: Uint8Array.from(cells, (at) => unitField[at]), rings: View.readRings(data), neighbours,
      zoning: data.zoning ? Plan.readField(data.zoning, size) : null };
    // Obce a části, pro které podklad zná druh plochy z územního plánu (Brno z obrázku KAM, okolní obce z ÚAP).
    field.planned = new Uint8Array(units.length + 1);
    if (field.zoning) for (let index = 0; index < size; index++) if (field.zoning[index]) field.planned[unitField[index]] = 1;
    return data;
  }

  // ---- Výpočet na pozadí ----

  async function getWorkers() {
    const data = await loadData();
    if (!workers) {
      const url = URL.createObjectURL(new Blob([`(${window.CostMapCore})(self)`], { type: "text/javascript" }));
      // Jedno jádro zůstane volné pro stránku; víc než čtyři vlákna už výpočet nezrychlí.
      workers = Array.from({ length: Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)) }, () => new Worker(url));
    }
    return data;
  }

  function stopWorkers() {
    workers?.forEach((worker) => worker.terminate());
    workers = null;
  }

  /** Rozdělí skupiny mezi vlákna tak, aby měla podobně práce, a výsledky zase spojí. */
  async function runWorkers(groups, job, data, onProgress) {
    const weigh = ({ perPerson, places, reach }) => perPerson ? places.length * (Math.max(...reach) > 2000 ? 20 : 1) : 1;
    const shares = workers.map(() => ({ groups: [], weight: 0 }));
    for (const group of [...groups].sort((first, second) => weigh(second) - weigh(first))) {
      const share = shares.reduce((least, other) => other.weight < least.weight ? other : least);
      share.groups.push(group);
      share.weight += weigh(group);
    }
    const jobs = workers.map((worker, index) => ({ worker, index, ...shares[index], done: 0 }))
      .filter(({ index, groups: own }) => own.length || !index);
    const weight = jobs.reduce((sum, part) => sum + part.weight + 1, 0);
    const answers = await Promise.all(jobs.map((part) => new Promise((resolve, reject) => {
      part.worker.onerror = (event) => reject(new Error(event.message || "Výpočet na pozadí selhal."));
      part.worker.onmessage = ({ data: message }) => {
        if (message.type === "error") reject(new Error(message.message));
        if (message.id !== job.id) return;
        if (message.type === "result") resolve(message);
        part.done = message.type === "result" ? 1 : message.done;
        onProgress(jobs.reduce((sum, other) => sum + other.done * (other.weight + 1), 0) / weight,
          part.done < .95 ? message.label : "");
      };
      if (!part.worker.isReady) part.worker.postMessage({ type: "init", data });
      part.worker.isReady = true;
      part.worker.postMessage({ type: "run", job: { ...job, groups: part.groups } });
    })));
    const merge = (key) => Object.assign({}, ...answers.map((answer) => answer[key]));
    return { ...answers[0], coverage: merge("coverage"), served: merge("served"), summary: merge("summary") };
  }

  function getSettings() {
    const own = Plan.getPeople();
    return { people: ownPeople ?? own.people, ...quality };
  }

  const seconds = (value) => value < 1.5 ? "asi sekundu" : value < 90 ? `asi ${formatNumber(Math.round(value))} s`
    : `asi ${formatNumber(Math.round(value / 60))} min`;

  function renderEstimate() {
    const { seconds: last } = readJson(SPEED_KEY);
    const points = Math.round(1.73e9 / getSettings().step ** 2);
    if (parts.estimate) parts.estimate.textContent = `Celé území má zhruba ${formatNumber(points)} polí. `
      + (workers ? `Změna detailu teď trvá ${seconds(1 + points * 2e-6)}.`
        : last ? `Na tomto počítači to trvá ${seconds(last + points * 1e-6)} podle minulého výpočtu.`
        : "První výpočet trvá obvykle do půl minuty.");
  }

  async function compute() {
    if (running) cancel();
    const settings = getSettings();
    const plan = Plan.read();
    const started = performance.now();
    running = { id: started };
    const job = running;
    setRunning(true);
    setProgress(0, "Načítám podklady");
    const isFirst = !workers;
    try {
      const data = await getWorkers();
      if (running !== job) return;
      setProgress(.02, "Přebírám požadavky a ceny z aplikace");
      await new Promise((resolve) => setTimeout(resolve, 30));
      // Bez nových obyvatel (analýza současného území) se položky a sítě sestaví pro 1 000 lidí,
      // mapa pak ukazuje jen, jak je pokryté okolí dnešních obyvatel.
      const counting = { ...settings, people: settings.people || 1000 };
      const { items, unpriced, unneeded } = Plan.collect(plan, counting, data);
      if (!items.length) throw new Error("Z vybraných položek pro tento počet obyvatel nevzniká žádná potřeba. Vyberte v aplikaci jiné položky nebo zvyšte počet obyvatel.");
      const groups = Plan.createGroups(items, counting, data);
      const from = performance.now();
      const answer = await runWorkers(groups, { id: job.id, step: settings.step, method: settings.method,
        units: [0, ...units.map(() => 1)] }, data, (done, label) => {
        const left = done > .1 ? (performance.now() - from) * (1 - done) / done / 1000
          : Math.max(1, (isFirst ? readJson(SPEED_KEY).seconds || 20 : 2) - (performance.now() - from) / 1000);
        setProgress(.03 + done * .95, done > .95 ? "Skládám mapu" : label, left);
      });
      if (running !== job) return;
      const time = (performance.now() - started) / 1000;
      // Další mapy využijí hotové vzdálenosti, odhad proto drží čas prvního výpočtu.
      if (isFirst) remember(SPEED_KEY, { seconds: Math.round(time * 10) / 10 });
      const { source, label, standard } = plan;
      const counts = new Map();
      for (const { kind } of items) counts.set(kind, (counts.get(kind) || 0) + 1);
      const kinds = [...counts].map(([kind, count]) => `${Plan.KIND_LABELS[kind]} ${formatNumber(count)}`);
      await setResult({ version: 2, name: "", created: new Date().toISOString(), settings, seconds: time, points: answer.points,
        signature: Plan.getSignature(plan, settings), plan: { source, label, kinds, standard: standard.label, count: items.length },
        dataDate: data.timestamp, homes: field.cells.length, grid: { ...answer.grid, north: data.north, west: data.west,
          latStep: data.latStep * answer.grid.step / data.cell, lonStep: data.lonStep * answer.grid.step / data.cell },
        unit: answer.unit, home: answer.home, unpriced: [...new Set(unpriced)], unneeded: [...new Set(unneeded)],
        items: items.map(({ itemKey, itemId, balanceKind, ...item }) => ({ ...item, coverage: answer.coverage[item.key] || null,
          served: answer.served[item.key] || null })) });
      showNotice(`Cenová mapa je hotová: ${formatNumber(answer.points)} polí za ${formatNumber(time, 1)} s.`);
    } catch (error) {
      if (running !== job) return;
      stopWorkers();
      $("#cost-map-start").replaceChildren(createElement("strong", "", "Mapu se nepodařilo spočítat"), createElement("p", "", error.message));
      showNotice(error.message, true);
    } finally {
      if (running === job) {
        running = null;
        setRunning(false);
      }
    }
  }

  function cancel() {
    running = null;
    stopWorkers();
    setRunning(false);
  }

  function setRunning(isOn) {
    $("#cost-map-progress").hidden = !isOn;
    const run = $("#cost-map-run");
    if (run) {
      const label = isOn ? "Zastavit výpočet" : result || !workers ? "Spočítat znovu" : "Spočítat";
      run.title = label;
      run.setAttribute("aria-label", label);
      run.innerHTML = icon(isOn ? "stop" : "reload");
    }
    dialog.classList.toggle("is-computing", isOn);
    if (!isOn) renderEstimate();
  }

  function setProgress(share, label, left) {
    const bar = $("#cost-map-progress");
    const value = Math.round(Math.min(1, share) * 100);
    bar.querySelector("i").style.width = `${value}%`;
    bar.querySelector("[role=progressbar]").setAttribute("aria-valuenow", value);
    if (label) bar.querySelector("span").textContent = label;
    bar.querySelector("strong").textContent = `${value} %${Number.isFinite(left) ? `, zbývá ${seconds(left)}` : ""}`;
  }

  // ---- Hodnoty v polích ----

  const getTopicItems = () => topic === "all" ? result.items : result.items.filter(({ key }) => topic.includes(key));
  const getGroupKeys = (category) => result.items.filter((item) => item.category === category).map(({ key }) => key);
  const isSameTopic = (keys) => topic !== "all" && topic.length === keys.length && keys.every((key) => topic.includes(key));

  /** Téma z uložené mapy nebo z minulého výpočtu; starší mapy ho měly jako „group:…“ a „item:…“. */
  function checkTopic(saved) {
    const keys = Array.isArray(saved) ? saved : String(saved).startsWith("group:") ? getGroupKeys(String(saved).slice(6))
      : String(saved).startsWith("item:") ? [String(saved).slice(5)] : [];
    const known = result.items.map(({ key }) => key).filter((key) => keys.includes(key));
    return known.length && known.length < result.items.length ? known : "all";
  }
  /** Jaká část potřeby v poli chybí, 0 až 1. */
  const getLack = (item, index, own) => Number.isNaN(item.lack[own]) ? 1 - item.coverage[index] / FULL : item.lack[own];
  /** Do procent plánu patří jen to, co může nabídnout okolí; jinak by je stavby „vždy s projektem“ jen srážely. */
  const isCounted = (item) => item.rule !== "always";

  /** Pole, kde podle územního plánu smí stát bydlení. Obce bez plánu v podkladu se ukazují celé. */
  function getAllowed() {
    const { places } = look();
    if (places === "all" || !field?.zoning) return null;
    if (result.allowed?.places === places) return result.allowed.cells;
    const { columns, rows, step } = result.grid;
    const size = step / field.data.cell;
    const cells = new Uint8Array(columns * rows);
    for (let index = 0; index < cells.length; index++) {
      const own = result.unit[index];
      if (!own) continue;
      if (!field.planned[own]) {
        cells[index] = 1;
        continue;
      }
      const left = index % columns * size;
      const top = Math.floor(index / columns) * size;
      for (let y = top; y < Math.min(top + size, field.data.rows) && !cells[index]; y++) {
        for (let x = left; x < left + size; x++) if (isHousing(field.zoning[y * field.data.columns + x], places)) cells[index] = 1;
      }
    }
    result.allowed = { places, cells };
    return cells;
  }

  /** 1 a 2 = bydlení a smíšené v Brně, 19 = zastavěné území obce; nad CHANGE = nová výstavba. */
  const isHousing = (zone, places) => zone > CHANGE || places === "housing" && (zone === 1 || zone === 2 || zone === 19);

  /** Průměr s okolím; dva průchody klouzavého průměru dají plynulý přechod. */
  function blur(source, shown, { columns, rows }, radius) {
    const reach = Math.round(radius * .7);
    if (reach < 1) return source.map((value, index) => shown[index] ? value : NaN);
    let sum = new Float32Array(source.length);
    let weight = new Float32Array(source.length);
    for (let index = 0; index < source.length; index++) if (shown[index]) {
      sum[index] = source[index];
      weight[index] = 1;
    }
    for (const isRow of [true, false, true, false]) {
      sum = slide(sum, columns, rows, reach, isRow);
      weight = slide(weight, columns, rows, reach, isRow);
    }
    return sum.map((value, index) => shown[index] && weight[index] > 0 ? value / weight[index] : NaN);
  }

  function slide(source, columns, rows, reach, isRow) {
    const output = new Float32Array(source.length);
    const lines = isRow ? rows : columns;
    const length = isRow ? columns : rows;
    const step = isRow ? 1 : columns;
    const width = reach * 2 + 1;
    for (let line = 0; line < lines; line++) {
      const start = isRow ? line * columns : line;
      let sum = 0;
      for (let at = 0; at < Math.min(reach, length); at++) sum += source[start + at * step];
      for (let at = 0; at < length; at++) {
        if (at + reach < length) sum += source[start + (at + reach) * step];
        if (at - reach - 1 >= 0) sum -= source[start + (at - reach - 1) * step];
        output[start + at * step] = Math.max(0, sum / width);
      }
    }
    return output;
  }

  /** Kolik lidí dnes bydlí do 600 metrů od každého pole. */
  function getResidents() {
    if (result.residents) return result.residents;
    const { columns, rows, step } = result.grid;
    const size = step / field.data.cell;
    let counts = new Float32Array(columns * rows);
    field.cells.forEach((cell, home) => {
      const x = Math.floor(cell % field.data.columns / size);
      counts[Math.floor(Math.floor(cell / field.data.columns) / size) * columns + x] += field.counts[home];
    });
    const reach = Math.max(1, Math.round(SHARED / step / 1.6));
    for (const isRow of [true, false, true, false]) counts = slide(counts, columns, rows, reach, isRow);
    const circle = Math.PI * (SHARED / step) ** 2;
    result.residents = counts.map((value) => value * circle);
    return result.residents;
  }

  /** Splnění, částka a podíl ceny v každém poli pro zvolené téma. */
  function buildValues() {
    const { unit } = result;
    const size = unit.length;
    const items = getTopicItems();
    const counted = items.some(isCounted) ? items.filter(isCounted) : items;
    const raw = new Float32Array(size).fill(NaN);
    const share = new Float32Array(size).fill(NaN);
    const plan = new Float32Array(size).fill(NaN);
    const person = new Float32Array(size).fill(NaN);
    const fixedCost = new Float64Array(units.length + 1);
    const fixedLack = new Float64Array(units.length + 1);
    const total = new Float64Array(units.length + 1);
    const count = new Float64Array(units.length + 1);
    const isInPlan = new Set(counted);
    for (const item of items) for (let own = 1; own <= units.length; own++) {
      if (!item.need[own]) continue;
      total[own] += item.full[own];
      if (isInPlan.has(item)) count[own] += 1;
      if (Number.isNaN(item.lack[own])) continue;
      fixedCost[own] += item.full[own] * item.lack[own];
      if (isInPlan.has(item)) fixedLack[own] += item.lack[own];
    }
    const moving = items.filter(({ coverage }) => coverage);
    const residents = getResidents();
    for (let index = 0; index < size; index++) {
      const own = unit[index];
      if (!own) continue;
      let cost = fixedCost[own];
      let lack = fixedLack[own];
      for (const item of moving) {
        if (!item.need[own] || !Number.isNaN(item.lack[own])) continue;
        const missing = 1 - item.coverage[index] / FULL;
        cost += item.full[own] * missing;
        lack += missing;
      }
      raw[index] = cost;
      share[index] = total[own] ? cost / total[own] * 100 : 0;
      plan[index] = count[own] ? 100 - lack / count[own] * 100 : NaN;
      person[index] = cost / (countedPeople() + residents[index]);
    }
    values = { raw, share, plan, person, total, items, isOnlyBuilt: !items.some(isCounted) };
    values.people = getPeopleShares(counted);
    applyScope();
  }

  const isInScope = (own, { type, code } = scope) => own > 0 && (type === "all" ? true
    : type === "unit" ? units[own - 1].code === code
    : type === "country" ? !units[own - 1].isPart
    : units[own - 1].isPart || type === "around" && field.neighbours.has(own));
  const SCOPES = { all: "Celé území", brno: "Brno-město", around: "Brno a okolní obce", country: "Brno-venkov" };
  const getScopeName = () => scope.type === "unit" ? units.find(({ code }) => code === scope.code).name : SCOPES[scope.type];

  /** Co je vidět: zaměřené území, okolí zástavby a územní plán. Barvy se škálují podle toho. */
  function applyScope() {
    const { grid } = result;
    const { smooth } = look();
    const allowed = getAllowed();
    const inScope = Uint8Array.from({ length: units.length + 1 }, (_, own) => Number(isInScope(own)));
    const shown = getShown(scope, allowed);
    const radius = smooth / grid.step;
    const raw = blur(values.raw, shown, grid, radius);
    const smoothShare = blur(values.share, shown, grid, Math.max(smooth, 200) / grid.step);
    const edges = findEdges(smoothShare, shown, getClip());
    const toIndex = (value) => edges.high > edges.low
      ? Math.max(0, Math.min(100, (value - edges.low) / (edges.high - edges.low) * 100)) : 0;
    shownMap = { shown, inScope, edges, toIndex, layers: { raw, plan: blur(values.plan, shown, grid, radius),
      person: blur(values.person, shown, grid, radius), normal: smoothShare.map((value) => Number.isNaN(value) ? NaN : toIndex(value)) } };
    shownMap.layers.today = values.people ? getIsolated(null) : null;
    shownMap.areas = getAreas(allowed, toIndex);
  }

  /** Pole zvoleného území v dosahu zástavby a podle územního plánu. */
  function getShown(target, allowed = getAllowed()) {
    const { unit, home } = result;
    const { reach } = look();
    const limit = reach >= WHOLE ? 255 : reach / 25;
    const inTarget = [false, ...units.map((_, index) => isInScope(index + 1, target))];
    return Uint8Array.from(unit, (own, index) => Number(inTarget[own] && home[index] <= limit && (!allowed || allowed[index])));
  }

  /** V celém území se krajní dvě procenta oříznou, v zaměřeném platí skutečné nejlepší a nejhorší místo. */
  const getClip = () => scope.type === "all" ? 2 : 0;

  /** Meze barev: krajní procenta hodnot se oříznou, aby je neurčil jeden extrém. */
  function findEdges(source, shown, clip) {
    const list = [];
    const skip = Math.max(1, Math.floor(source.length / 400000));
    for (let index = 0; index < source.length; index += skip) if (shown[index] && !Number.isNaN(source[index])) list.push(source[index]);
    if (!list.length) return { low: 0, high: 0, sorted: new Float32Array(1), minimum: 0, maximum: 0 };
    const sorted = Float32Array.from(list).sort();
    const at = (part) => sorted[Math.round((sorted.length - 1) * part)];
    const edges = { sorted, minimum: at(0), maximum: at(1), low: at(clip / 100), high: at(1 - clip / 100) };
    return edges.high > edges.low ? edges : { ...edges, low: edges.minimum, high: edges.maximum };
  }

  /** Průměry po sídlech z polí u zástavby. */
  function getAreas(allowed, toIndex) {
    const { unit, home } = result;
    const create = () => ({ count: 0, plan: 0, raw: 0, person: 0, share: 0 });
    const rows = [create(), ...units.map(create)];
    for (let index = 0; index < unit.length; index++) {
      const own = unit[index];
      if (!own || home[index] > BUILT || allowed && !allowed[index]) continue;
      const row = rows[own];
      row.count += 1;
      for (const key of ["plan", "raw", "person", "share"]) row[key] += values[key][index];
    }
    const finish = (row, about) => {
      for (const key of ["plan", "raw", "person", "share"]) row[key] = row.count ? row[key] / row.count : NaN;
      return { ...row, normal: toIndex(row.share), ...about };
    };
    const sum = create();
    rows.forEach((row, own) => {
      if (own && isInScope(own)) for (const key of ["count", "plan", "raw", "person", "share"]) sum[key] += row[key];
    });
    const list = rows.slice(1).map((row, index) => finish(row, { unit: units[index], own: index + 1,
      name: units[index].name, today: values.people?.units[index + 1] ?? NaN })).filter(({ count }) => count);
    const known = list.filter(({ own, today }) => isInScope(own) && !Number.isNaN(today));
    const weight = known.reduce((total, row) => total + row.count, 0);
    return { average: finish(sum, { name: "Průměr území", today: weight ? known.reduce((total, row) => total + row.today * row.count, 0) / weight : NaN }), list };
  }

  /** Dnešní obyvatelé: jakou část položek mají v dosahu a s místem. */
  function getPeopleShares(items) {
    const usable = items.filter((item) => item.served || item.today.some((value, own) => own && !Number.isNaN(value)));
    if (!usable.length || items.some((item) => item.coverage && !item.served)) return null;
    const { cells, counts, homeUnits } = field;
    const shares = new Float32Array(cells.length);
    const sums = new Float64Array(units.length + 1);
    const weights = new Float64Array(units.length + 1);
    for (let home = 0; home < cells.length; home++) {
      const own = homeUnits[home];
      let sum = 0;
      let count = 0;
      for (const item of usable) {
        if (!item.need[own]) continue;
        const known = Number.isNaN(item.lack[own]) ? item.served[home] / FULL : item.today[own];
        if (Number.isNaN(known)) continue;
        sum += known;
        count += 1;
      }
      shares[home] = count ? sum / count * 100 : NaN;
      if (!own || !count) continue;
      sums[own] += shares[home] * counts[home];
      weights[own] += counts[home];
    }
    return { shares, units: sums.map((sum, own) => weights[own] ? sum / weights[own] : NaN) };
  }

  // ---- Škála a obraz ----

  /**
   * low = začátek škály (nejlepší), high = konec (nejhorší); koeficient konec posouvá jako v analýze.
   * V zaměřeném území se meze přizpůsobí jeho hodnotám. Barvy uživatele zůstávají, mění se čísla pod nimi.
   */
  function getScale() {
    let [low, end] = [0, 100];
    const isFixed = fit?.mode === "fixed";
    const fitted = fit && !isFixed && getFitEdges();
    if (!fitted && isPercentView() && (scope.type === "all" || isFixed)) [low, end] = [100, 0];
    else if (isFixed && view === "normal") [low, end] = [0, 100];
    else if (fitted || view !== "normal") {
      const edges = fitted || findEdges(shownMap.layers[view], shownMap.shown, getClip());
      [low, end] = isPercentView() ? [edges.high, edges.low] : [edges.low, edges.high];
      if (low === end) end = isPercentView() ? low - 1 : low + Math.max(1, low * .1);
    }
    return stretch(low, end);
  }

  /** Meze hodnot ve viditelné části mapy, v označené obci nebo v celém zvoleném území; null, když tam nic není. */
  function getFitEdges() {
    const { unit, grid } = result;
    let source = shownMap.layers[view];
    let { shown } = shownMap;
    if (fit.mode === "scope") {
      if (scope.type === "unit") {
        // Na mapě je jen izolovaná obec, hodnoty zbytku území se proto dopočítají.
        shown = getShown(outerScope);
        source = blur(values[view === "normal" ? "share" : view], shown, grid, (view === "normal" ? Math.max(look().smooth, 200) : look().smooth) / grid.step);
        if (view === "normal") source = source.map((value) => Number.isNaN(value) ? NaN : shownMap.toIndex(value));
      }
    } else if (fit.mode === "unit") shown = shown.map((isOn, index) => Number(isOn && unit[index] === fit.own));
    else {
      const [south, west, north, east] = fit.bounds;
      shown = shown.map((isOn, index) => {
        const lat = grid.north - (Math.floor(index / grid.columns) + .5) * grid.latStep;
        const lon = grid.west + (index % grid.columns + .5) * grid.lonStep;
        return Number(isOn && lat > south && lat < north && lon > west && lon < east);
      });
    }
    return shown.includes(1) ? findEdges(source, shown, 0) : null;
  }

  /** Obec nebo část Brna označená klepnutím do mapy, v pořadí nebo vyhledáním. */
  const getMarked = () => picked ? result.unit[picked.index] : scope.type === "unit" ? units.findIndex(({ code }) => code === scope.code) + 1 : 0;

  /** Napasuje čísla pod barvami na zvolenou část mapy; barvy uživatele zůstanou. */
  function setFit(mode) {
    if (!result || !map) return;
    const before = fit;
    const bounds = map.getBounds();
    fit = mode === "auto" ? null : mode === "fixed" ? FIXED : { mode, own: getMarked(),
      bounds: [bounds.getSouth(), bounds.getWest(), bounds.getNorth(), bounds.getEast()] };
    if (fit && fit !== FIXED && !getFitEdges()) {
      fit = before;
      showNotice("V této části mapy žádný výsledek není.", true);
      return;
    }
    bin = null;
    // Koeficient by konec škály znovu posunul a barvy by na meze neseděly.
    if (fit && fit !== FIXED && look().coefficient !== 1) changeLook({ coefficient: 1 });
    renderResult();
  }

  function checkFit(saved) {
    if (saved === undefined || saved?.mode === "fixed") return FIXED;
    const isValid = saved?.mode === "scope" || saved?.mode === "unit" && units[saved.own - 1]
      || saved?.mode === "screen" && saved.bounds?.length === 4 && saved.bounds.every(Number.isFinite);
    return isValid ? saved : null;
  }

  const stretch = (low, end) => ({ low, high: low + (end - low) * Math.max(.02, look().coefficient) });
  /** Dnešní obyvatelé se v grafu i v mapě barví vždy od 100 do 0 % plánu. */
  const getPeopleScale = () => stretch(100, 0);

  /** Okolí domů, kde bydlí obyvatelé z izolovaného sloupce grafu. */
  function getIsolated(only = bin) {
    const { columns, rows, step } = result.grid;
    const size = step / field.data.cell;
    const reach = Math.max(1, Math.round(150 / step));
    const sums = new Float32Array(columns * rows);
    const counts = new Float32Array(columns * rows);
    values.people.shares.forEach((share, home) => {
      if (Number.isNaN(share) || only !== null && getBin(share) !== only || !isInScope(field.homeUnits[home])) return;
      const cell = field.cells[home];
      const x = Math.floor(cell % field.data.columns / size);
      const y = Math.floor(Math.floor(cell / field.data.columns) / size);
      for (let down = Math.max(0, y - reach); down <= Math.min(rows - 1, y + reach); down++) {
        for (let right = Math.max(0, x - reach); right <= Math.min(columns - 1, x + reach); right++) {
          if ((down - y) ** 2 + (right - x) ** 2 > reach ** 2 + .5) continue;
          sums[down * columns + right] += share;
          counts[down * columns + right] += 1;
        }
      }
    });
    return sums.map((sum, index) => counts[index] && shownMap.inScope[result.unit[index]] ? sum / counts[index] : NaN);
  }

  const getBin = (share) => Math.min(9, Math.floor(share / 10));
  const getPlace = (value, { low, high }) => Math.max(0, Math.min(1, (value - low) / (high - low)));
  const getRamp = () => View.createRamp(look().stops, look().steps);

  function buildImage() {
    const { grid, unit } = result;
    if (bin !== null && !getPeopleBins()?.bins[bin]) bin = null;
    shownMap.areaScale = getScale();
    // Pohled Dnešní obyvatelé je celé okolí domů; tooltip a bublina pak mluví o dnešních obyvatelích.
    shownMap.isolated = bin !== null ? getIsolated() : view === "today" ? shownMap.layers.today : null;
    const scale = bin !== null ? getPeopleScale() : shownMap.areaScale;
    const source = shownMap.isolated || shownMap.layers[view];
    let places = source.map((value) => Number.isNaN(value) ? NaN : getPlace(value, scale) * 255);
    // Barva se za hranicí území o dvě pole protáhne; přesný okraj pak vyřízne obrys sídel.
    for (let round = 0; round < 2; round++) {
      const next = places.slice();
      for (let index = grid.columns + 1; index < places.length - grid.columns - 1; index++) {
        if (!Number.isNaN(places[index]) || shownMap.inScope[unit[index]]) continue;
        let sum = 0;
        let count = 0;
        for (const near of [-grid.columns - 1, -grid.columns, -grid.columns + 1, -1, 1, grid.columns - 1, grid.columns, grid.columns + 1]) {
          if (Number.isNaN(places[index + near])) continue;
          sum += places[index + near];
          count += 1;
        }
        if (count) next[index] = sum / count;
      }
      places = next;
    }
    const ramp = getRamp();
    shownMap.places = places;
    shownMap.image = View.createResultImage(grid, places, ramp);
    shownMap.ramp = ramp;
    shownMap.scale = scale;
    shownMap.rings = field.rings.filter((ring) => isInScope(ring.unit));
    shownMap.mask = getMask();
  }

  /** Výřez podle územního plánu v plném rozlišení 25 metrů. */
  function getMask() {
    const { places } = look();
    if (places === "all" || !field.zoning) return null;
    if (field.mask?.places === places) return field.mask.image;
    const { data, unitField, zoning } = field;
    const image = View.createMaskImage(data, (index) => !field.planned[unitField[index]] || isHousing(zoning[index], places));
    field.mask = { places, image };
    return image;
  }

  const paintResult = (canvas, box) => {
    if (shownMap?.image) View.drawResult(canvas, box, { image: shownMap.image, mask: shownMap.mask, rings: shownMap.rings, isSmooth: !look().steps });
  };
  /** Dlaždice územního plánu je za hranicí Brna bílá, proto se ořízne obrysem městských částí. */
  function drawPlanTile(canvas, image, x, y, z) {
    const size = 256 / 2 ** z;
    const box = { x: x * size, y: y * size, w: size, h: size };
    const context = canvas.getContext("2d");
    context.clip(View.createPath(field.rings.filter((ring) => units[ring.unit - 1].isPart), box, canvas.width / size), "evenodd");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas;
  }
  /** Plány okolních obcí: druhy ploch z podkladu, kreslené jen mimo Brno (tam jsou dlaždice KAM). */
  function getTownPlan() {
    if (field.townPlan || !field.zoning || !field.data.zoningColors) return field.townPlan;
    const { data, unitField, zoning } = field;
    const isPart = [false, ...units.map((unit) => unit.isPart)];
    const colors = [...data.zoningColors, ...Array(CHANGE - data.zoningColors.length).fill("#000000")];
    field.townPlan = { image: View.createPaletteImage(data, zoning, [...colors, ...colors], (index) => !isPart[unitField[index]]),
      rings: field.rings.filter((ring) => !units[ring.unit - 1].isPart && field.planned[ring.unit]) };
    return field.townPlan;
  }
  const paintTownPlan = (canvas, box) => {
    const plan = getTownPlan();
    if (plan) View.drawResult(canvas, box, { image: plan.image, mask: null, rings: plan.rings, isSmooth: false });
  };
  const isNight = () => document.documentElement.dataset.theme === "night";
  const isInverted = () => look().invert ?? isNight();
  const paintBorders = (canvas, box, ratio, color = isInverted() ? "#e7eadf" : "#2c3327", width = 1) => View.drawBorders(canvas, box,
    { rings: field.rings, strong: scope.type === "all" ? null : shownMap?.rings, color, width: width * ratio });

  // ---- Leaflet ----

  async function createMap() {
    if (map) return;
    const L = await View.loadLeaflet();
    await loadData();
    if (map) return;
    // Bez prolínání dlaždic; při přemalování by pod novými zůstávaly staré, rozmazané.
    map = L.map($("#cost-map-canvas"), { fadeAnimation: false, zoomControl: false, attributionControl: false, minZoom: 8, maxZoom: 19, zoomSnap: .5 });
    for (const [name, order] of [["base", 200], ["tint", 210], ["zoning", 220], ["result", 230], ["layers", 235], ["borders", 240], ["names", 250]]) {
      const pane = map.createPane(`cost-${name}`);
      pane.style.zIndex = order;
      pane.style.pointerEvents = "none";
      tiles[`${name}Pane`] = pane;
    }
    tiles.base = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { pane: "cost-base", maxZoom: 19 });
    tiles.base.on("tileerror", ({ tile, coords }) => {
      if (tile.dataset.fallback) return;
      tile.dataset.fallback = "1";
      tile.src = `https://ags.cuzk.gov.cz/arcgis1/rest/services/ZTM_WM/MapServer/tile/${coords.z}/${coords.y}/${coords.x}`;
    });
    // Dlaždicový server OSM některé prohlížeče odmítne (HTTP 403) a místo mapy pošle obrázek „Access blocked“.
    // Ten se načte jako platná dlaždice, proto se server ověří předem a při odmítnutí se přejde na Základní topografickou mapu ČÚZK (otevřená data, bez klíče; CARTO už mimo localhost klíč chce).
    osmTiles().then((allowed) => {
      if (!allowed) tiles.base.setUrl("https://ags.cuzk.gov.cz/arcgis1/rest/services/ZTM_WM/MapServer/tile/{z}/{y}/{x}");
    });
    const Tint = L.GridLayer.extend({ createTile: () => L.DomUtil.create("div", "cost-map-tint-tile") });
    tiles.tint = new Tint({ pane: "cost-tint" });
    const Zoning = L.GridLayer.extend({ createTile({ x, y, z }, done) {
      const tile = View.newCanvas(256, 256);
      const image = new Image();
      image.onload = () => {
        drawPlanTile(tile, image, x, y, z);
        done(null, tile);
      };
      image.onerror = () => done(null, tile);
      image.src = planUrl(x, y, z);
      return tile;
    } });
    tiles.zoning = new Zoning({ pane: "cost-zoning", maxZoom: 19, bounds: [[49.1, 16.4], [49.3, 16.74]] });
    tiles.towns = View.createCanvasLayer(L, "cost-zoning", paintTownPlan);
    tiles.result = View.createCanvasLayer(L, "cost-result", (tile, box) => paintResult(tile, box));
    tiles.borders = View.createCanvasLayer(L, "cost-borders", (tile, box, ratio) => paintBorders(tile, box, ratio));
    tiles.names = L.layerGroup();
    tiles.marker = L.circleMarker([0, 0], { radius: 9, weight: 3, color: "#1b211a", fillColor: "#c2f27a", fillOpacity: .9, interactive: false });
    tiles.popup = L.popup({ className: "cost-map-popup", closeOnClick: false, autoClose: false, minWidth: 250, maxWidth: 250, maxHeight: 330,
      offset: [0, -5], autoPanPaddingTopLeft: [58, 12], autoPanPaddingBottomRight: [58, 12] });
    map.on("popupclose", () => {
      if (!picked) return;
      picked = null;
      renderPoint();
    });
    createButtons(L);
    fitScope(false);
    applyLook();
    map.on("moveend zoomend", renderNames);
    map.on("click", ({ latlng }) => pick(latlng));
    map.on("mousemove", ({ latlng, containerPoint, originalEvent }) => {
      // Nad otevřenou nabídkou nebo nastavením popisek mapy jen překáží.
      if (originalEvent.target.closest?.(".leaflet-control, .leaflet-popup")) $("#cost-map-tip").hidden = true;
      else renderTip(latlng, containerPoint);
    });
    map.on("mouseout movestart zoomstart", () => { $("#cost-map-tip").hidden = true; });
    new ResizeObserver(() => {
      map.invalidateSize({ pan: false });
      placeWindows();
    }).observe($("#cost-map-canvas"));
  }

  const getPanelWidth = () => {
    const panel = $("#cost-map-panel");
    return panel.classList.contains("is-collapsed") || dialog.clientWidth < 861 ? 0 : panel.offsetWidth + 12;
  };
  const toBounds = ({ x, y, w, h }) => [[View.latitude(y + h), View.longitude(x)], [View.latitude(y), View.longitude(x + w)]];
  const getScopeBox = () => View.boxOf(field.rings.filter((ring) => isInScope(ring.unit)));

  function fitScope(animate = true) {
    if (!map) return;
    map.fitBounds(toBounds(getScopeBox()), { animate, paddingTopLeft: [60, 16], paddingBottomRight: [16 + getPanelWidth(), 16] });
  }

  /** Vzhled podkladu a zapnuté vrstvy. */
  function applyLook() {
    if (!map) return;
    const style = look();
    const toggle = (layer, isOn) => {
      if (isOn && !map.hasLayer(layer)) layer.addTo(map);
      if (!isOn && map.hasLayer(layer)) layer.remove();
    };
    tiles.basePane.style.filter = getBaseFilter(isInverted());
    tiles.basePane.style.opacity = style.baseOpacity / 100;
    tiles.tintPane.style.opacity = style.tintStrength / 100;
    tiles.tintPane.style.mixBlendMode = "color";
    tiles.tintPane.style.setProperty("--cost-map-tint", style.tint);
    tiles.zoningPane.style.opacity = style.planOpacity / 100;
    tiles.resultPane.style.opacity = style.opacity / 100;
    $("#cost-map-canvas").classList.toggle("is-inverted", isInverted());
    toggle(tiles.base, style.base);
    toggle(tiles.tint, style.base && style.tintStrength > 0);
    toggle(tiles.zoning, style.plan);
    toggle(tiles.towns, style.plan);
    toggle(tiles.result, style.result && Boolean(shownMap?.image));
    toggle(tiles.borders, style.borders);
    toggle(tiles.names, style.labels);
    if (tiles.zoningSource !== style.planSource) {
      tiles.zoningSource = style.planSource;
      if (map.hasLayer(tiles.zoning)) tiles.zoning.redraw();
    }
    renderNames();
  }

  /** Bezbarevný podklad má stejný filtr jako analýza území; s rostoucí sytostí se vrací původní barvy. */
  function getBaseFilter(inverted) {
    const saturation = look().saturation / 100;
    const part = Math.min(1, saturation);
    return `grayscale(${1 - part}) ${saturation > 1 ? `saturate(${saturation}) ` : ""}contrast(${50 + part * 50}%) brightness(${(inverted ? 110 : 120) - part * (inverted ? 10 : 20)}%)${inverted ? " invert(1)" : ""}`;
  }

  /** Názvy obcí a částí Brna, od největší, pokud se vejdou. Vrací { name, x, y, size } v bodech. */
  function placeNames(width, height, project, kilometre, taken = []) {
    const isWholeBrno = kilometre < 11 && scope.type !== "brno";
    const names = units.filter((unit, index) => isInScope(index + 1) && !(unit.isPart && isWholeBrno))
      .map((unit) => ({ name: unit.name, people: unit.people, point: unit.point }));
    if (isWholeBrno && scope.type !== "country" && scope.type !== "unit") {
      names.push({ name: "Brno", people: UUR_SETTLEMENTS.brno.people, point: [49.1951, 16.6068] });
    }
    const placed = [];
    for (const { name, people: count, point } of names.sort((first, second) => second.people - first.people)) {
      const [x, y] = project(...point);
      const size = count > 100000 ? 15 : count > 8000 ? 12 : 11;
      const half = name.length * size * .29 + 4;
      const box = [x - half, y - size * .8, x + half, y + size * .8];
      if (box[0] < 0 || box[1] < 0 || box[2] > width || box[3] > height
        || taken.some((other) => box[0] < other[2] && box[2] > other[0] && box[1] < other[3] && box[3] > other[1])) continue;
      taken.push(box);
      placed.push({ name, x, y, size, point });
    }
    return placed;
  }

  function renderNames() {
    if (!map || !look().labels) return;
    const { L } = window;
    const size = map.getSize();
    const metre = 40075016 * Math.cos(49.2 * Math.PI / 180) / 256 / 2 ** map.getZoom();
    const project = (lat, lon) => {
      const { x, y } = map.latLngToContainerPoint([lat, lon]);
      return [x, y];
    };
    tiles.names.clearLayers();
    for (const { name, size: font, point } of placeNames(size.x, size.y, project, 1000 / metre)) {
      tiles.names.addLayer(L.marker(point, { pane: "cost-names", interactive: false, keyboard: false,
        icon: L.divIcon({ className: "cost-map-name", iconSize: [0, 0], html: `<span style="font-size:${font}px">${name}</span>` }) }));
    }
  }

  // ---- Tlačítka na mapě, nabídka vrstev a legenda ----

  function createButtons(L) {
    const stop = (element) => {
      L.DomEvent.disableClickPropagation(element);
      L.DomEvent.disableScrollPropagation(element);
      return element;
    };
    const addButton = (box, label, name, action) => {
      const button = createElement("button", "map-icon-button");
      button.type = "button";
      button.title = label;
      button.setAttribute("aria-label", label);
      button.innerHTML = icon(name);
      button.addEventListener("click", action);
      box.append(button);
      return button;
    };
    const left = L.control({ position: "topleft" });
    left.onAdd = () => {
      const box = stop(createElement("div", "map-zoom-actions leaflet-control"));
      addButton(box, "Přiblížit mapu", "plus", () => map.zoomIn());
      addButton(box, "Oddálit mapu", "minus", () => map.zoomOut());
      addButton(box, "Vycentrovat na zvolené území", "center", () => fitScope());
      const button = addButton(box, "Mapové vrstvy", "layers", () => {
        const isOpen = parts.menu.classList.toggle("is-open");
        button.setAttribute("aria-expanded", String(isOpen));
      });
      button.setAttribute("aria-expanded", "false");
      parts.menu = createElement("div", "spatial-layer-menu cost-map-layers");
      box.append(parts.menu);
      return box;
    };
    left.addTo(map);
    const corner = L.control({ position: "bottomleft" });
    corner.onAdd = () => parts.legend = stop(createElement("div", "map-legend cost-map-legend leaflet-control is-open"));
    corner.addTo(map);
    const right = L.control({ position: "bottomright" });
    right.onAdd = () => {
      const box = stop(createElement("div", "map-zoom-actions leaflet-control"));
      // Nad ostatními tlačítky; za běhu výpočtu ho zastaví.
      addButton(box, "Spočítat znovu", "reload", () => running ? cancel() : compute()).id = "cost-map-run";
      parts.settings = createElement("section", "map-legend cost-map-window");
      parts.settings.dataset.window = "settings";
      parts.settings.setAttribute("aria-label", "Nastavení vykreslování");
      $("#cost-map-windows").append(parts.settings);
      for (const [name, label, image, needsMap] of [["source", "Výběr", "selection", true], ["charts", "Grafy", "chart", true], ["saved", "Uložit", "saved"],
        ["export", "Export", "export", true], ["settings", "Nastavení vykreslování", "gear", true]]) {
        const button = addButton(box, label, image, () => openWindow(name));
        button.dataset.open = name;
        button.setAttribute("aria-expanded", "false");
        button.toggleAttribute("data-needs-map", Boolean(needsMap));
        button.disabled = Boolean(needsMap) && !result;
      }
      box.append(...$("#cost-map-windows").children);
      return box;
    };
    right.addTo(map);
    createLayerMenu();
    createLegend();
    createSettings();
  }

  /** Okénka u tlačítek vpravo dole: otevřené je vždy jen jedno, druhé klepnutí ho zavře. */
  function openWindow(name) {
    for (const button of dialog.querySelectorAll("[data-open]")) {
      const isOpen = button.dataset.open === name && button.getAttribute("aria-expanded") !== "true";
      const panel = $(`[data-window="${button.dataset.open}"]`);
      button.setAttribute("aria-expanded", String(isOpen));
      panel.classList.toggle("is-open", isOpen);
      if (!isOpen) continue;
      panel.scrollTop = 0;
      if (!canShareSpace()) togglePanel(false);
      if (name === "charts") renderTopicRanking();
    }
  }

  /** Nadpis se sbalovacím kolečkem jako v panelu analýzy. */
  function bindGroup(head) {
    head.addEventListener("click", () => {
      const isOpen = head.getAttribute("aria-expanded") !== "true";
      head.setAttribute("aria-expanded", String(isOpen));
    });
  }

  function createGroup(title, isOpen, ...nodes) {
    const group = createElement("div", "cost-map-group");
    const head = createElement("button", "inventory-section-header cost-map-group-head");
    head.type = "button";
    head.setAttribute("aria-expanded", String(isOpen));
    head.append(createElement("strong", "", title), createElement("i", "inventory-collapse"));
    bindGroup(head);
    const body = createElement("div", "cost-map-group-body");
    body.append(...nodes);
    group.append(head, body);
    return group;
  }

  const LOOK_SLIDERS = {
    opacity: ["Krytí", 10, 100, 1, (value) => `${value} %`],
    baseOpacity: ["Krytí podkladu", 0, 100, 1, (value) => `${value} %`],
    saturation: ["Sytost barev", 0, 150, 5, (value) => value ? `${value} %` : "bezbarevný"],
    tintStrength: ["Zabarvení", 0, 100, 5, (value) => value ? `${value} %` : "vypnuto"],
    planOpacity: ["Krytí", 10, 100, 1, (value) => `${value} %`],
    smooth: ["Rozmazání", 0, 1500, 50, (value) => value ? `${formatNumber(value)} m` : "vypnuto"],
    steps: ["Odstíny", 1, 48, 1, (value) => value > 1 ? `${formatNumber(value)} stupňů` : "plynule"],
    reach: ["Okolí zástavby", 100, WHOLE, 100, (value) => value >= WHOLE ? "celé území" : `${formatNumber(value)} m`]
  };

  function createSlider(key) {
    const [label, min, max, step] = LOOK_SLIDERS[key];
    const row = createElement("label", "cost-map-slider");
    const input = Object.assign(createElement("input", "population-opacity-slider"), { type: "range", min, max, step });
    input.dataset.look = key;
    input.addEventListener("input", () => {
      const value = Number(input.value);
      changeLook({ [key]: key === "steps" && value < 2 ? 0 : value });
    });
    // Zabarvení jde obráceně: vlevo plná barva, vpravo podklad bez ní.
    if (key === "tintStrength") input.classList.add("is-reversed");
    row.append(createElement("span", "", label), input, createElement("output"));
    return row;
  }

  function createChoice(label, options, key, choose = (value) => changeLook({ [key]: value })) {
    const box = createElement("div", "cost-map-choice");
    box.setAttribute("role", "group");
    box.setAttribute("aria-label", label);
    for (const [value, text] of Object.entries(options)) {
      const button = createElement("button", "", Array.isArray(text) ? text[0] : text);
      button.type = "button";
      button.dataset.choice = key;
      button.dataset.value = value;
      button.addEventListener("click", () => choose(value));
      box.append(button);
    }
    return box;
  }

  function createLayerMenu() {
    const addLayer = (key, label, ...controls) => {
      const button = createElement("button", "spatial-layer-cell");
      button.type = "button";
      button.dataset.layer = key;
      button.innerHTML = `${icon(key)}<span class="spatial-layer-name">${label}</span>`;
      button.addEventListener("click", () => changeLook({ [key]: !look()[key] }));
      const box = createElement("div", "cost-map-layer-options");
      box.append(...controls);
      parts.menu.append(button, ...(controls.length ? [box] : []));
    };
    parts.tint = createColorField("Barva podkladu", () => look().tint,
      (color) => changeLook({ tint: color, tintStrength: look().tintStrength || 40 }));
    const tint = createElement("div", "cost-map-tint");
    tint.append(createElement("span", "", "Barva podkladu"), parts.tint.button);
    const invert = createElement("label", "map-print-switch");
    invert.innerHTML = '<span>Inverze</span><span class="map-print-switch-control"><input type="checkbox" role="switch" data-look="invert"><i aria-hidden="true"></i></span>';
    invert.querySelector("input").addEventListener("change", ({ target }) => changeLook({ invert: target.checked }));
    const reset = createElement("button", "text-button", "Podklad jako v analýze");
    reset.type = "button";
    reset.addEventListener("click", () => changeLook({ baseOpacity: 100, saturation: 0, invert: null, tintStrength: 0 }));
    const source = field?.data.zoningSource;
    const note = createElement("p", "", `Brno: výkres Kanceláře architekta města Brna. Okolní obce: plochy z jejich územních plánů převzaté do územně analytických podkladů (${source ? `${source.date}, ${formatNumber(source.towns)} obcí` : "ÚAP ORP Šlapanice"}). Obce, které tam nejsou, se ukazují celé. Závazné znění je v územním plánu obce.`);
    parts.menu.append(createElement("div", "spatial-layer-menu-heading", "Mapové vrstvy"));
    addLayer("result", "Výsledek", createSlider("opacity"));
    addLayer("plan", "Územní plány", createSlider("planOpacity"));
    // Který plán Brna ukázat, je schované pod kolečkem u vrstvy, stejně jako nastavení vlastních vrstev.
    const planCell = parts.menu.querySelector('[data-layer="plan"]');
    const planRow = createElement("div", "spatial-layer-row has-help");
    const planGear = createElement("button", "spatial-layer-help cost-map-own-layer-gear");
    planGear.type = "button";
    planGear.title = "Který plán Brna";
    planGear.setAttribute("aria-label", "Který územní plán Brna ukázat");
    planGear.setAttribute("aria-expanded", "false");
    planGear.innerHTML = icon("gear");
    const planOptions = createElement("div", "cost-map-layer-options cost-map-own-layer-options");
    planOptions.hidden = true;
    note.classList.add("cost-map-legend-note");
    planOptions.append(createElement("span", "cost-map-choice-label", "Plán Brna"), createChoice("Který plán Brna ukázat", PLAN_SERVICES, "planSource"), note);
    planGear.addEventListener("click", () => {
      planOptions.hidden = !planOptions.hidden;
      planGear.setAttribute("aria-expanded", String(!planOptions.hidden));
    });
    planCell.replaceWith(planRow);
    planRow.append(planCell, planGear, planOptions);
    const places = createElement("div", "cost-map-layer-options");
    places.append(createElement("span", "cost-map-choice-label", "Kde výsledek ukázat"), createChoice("Kde výsledek ukázat", PLACES, "places"));
    parts.menu.append(places);
    addLayer("borders", "Hranice obcí a částí");
    addLayer("labels", "Názvy obcí a částí");
    addLayer("base", "Mapový podklad", createSlider("baseOpacity"), createSlider("saturation"), invert, createSlider("tintStrength"), tint, parts.tint.panel, reset);
    createOwnLayers();
  }

  // ---- Vlastní vrstvy z uložených map a operace mezi nimi ----

  /**
   * Vrstva = hodnoty polí jako poloha na barevné škále (0 = nejlepší místo, 255 = nejhorší, NaN = nic),
   * mřížka, ve které leží, a obce nebo části, kterými se ořízne. Vrstvy jdou mezi sebou počítat.
   */
  const OPERATIONS = {
    average: ["Průměr", (a, b) => (a + b) / 2],
    add: ["Přičíst", (a, b) => Math.min(255, a + b)],
    subtract: ["Odečíst", (a, b) => Math.max(0, a - b)],
    multiply: ["Násobit", (a, b) => a * b / 255],
    lighten: ["Zesvětlit", (a, b) => Math.min(a, b)],
    darken: ["Ztmavit", (a, b) => Math.max(a, b)],
    and: ["Konjunkce", (a, b) => a > 127.5 && b > 127.5 ? 255 : 0],
    or: ["Disjunkce", (a, b) => a > 127.5 || b > 127.5 ? 255 : 0],
    difference: ["Rozdíl", (a, b) => Math.abs(a - b)]
  };
  const OPERATION_HELP = "Počítá se s polohou na barevné škále každé vrstvy: 0 = nejlepší místo, 100 = nejhorší. "
    + "Zesvětlit vezme lepší z obou, tmavé tak zůstane jen tam, kde nefunguje ani jedna. Ztmavit vezme horší, světlé zůstane jen tam, kde fungují obě. "
    + "Konjunkce ukáže místa špatná v obou vrstvách, disjunkce místa špatná aspoň v jedné. Odečíst ukáže, kde je první vrstva horší než druhá.";
  /** Prolnutí vrstvy s tím, co je pod ní (CSS mix-blend-mode celé vrstvy). */
  const BLENDS = { normal: "Normálně", multiply: "Násobit", screen: "Závoj", overlay: "Překrýt", darken: "Tmavší", lighten: "Světlejší",
    difference: "Rozdíl", color: "Jen barva", luminosity: "Jen jas" };
  const ownLayers = [];
  let paneCount = 0;
  let combine = { first: null, operation: "lighten", second: null };

  /** Vrstva z mapy, která je právě vidět. */
  function captureLayer(name) {
    const places = Float32Array.from(shownMap.places);
    return { id: `${Date.now()}-${Math.random()}`, name, grid: { ...result.grid }, places,
      units: [...new Set(shownMap.rings.map(({ unit }) => unit))], stops: look().stops.map((stop) => ({ ...stop })),
      opacity: 80, blend: "normal", isOn: true, isOpen: false };
  }

  async function packLayer(layer) {
    const bytes = Uint8Array.from(layer.places, (value) => Number.isNaN(value) ? 255 : Math.min(254, Math.round(value)));
    return { name: layer.name, grid: layer.grid, units: layer.units, stops: layer.stops, opacity: layer.opacity, blend: layer.blend, isOn: layer.isOn,
      places: toBase64(await gzip(bytes, CompressionStream)) };
  }

  async function unpackLayer(saved) {
    const bytes = await gzip(Uint8Array.from(atob(saved.places), (char) => char.charCodeAt(0)), DecompressionStream);
    return { id: `${Date.now()}-${Math.random()}`, name: saved.name, grid: saved.grid, units: saved.units,
      stops: saved.stops, places: Float32Array.from(bytes, (value) => value === 255 ? NaN : value),
      opacity: saved.opacity ?? 80, blend: BLENDS[saved.blend] ? saved.blend : "normal", isOn: saved.isOn ?? true, isOpen: false };
  }

  const getLayerRings = (layer) => {
    const own = new Set(layer.units);
    return field.rings.filter(({ unit }) => own.has(unit));
  };

  function paintLayer(layer) {
    layer.image = View.createResultImage(layer.grid, layer.places, View.createRamp(layer.stops));
    layer.rings = getLayerRings(layer);
    layer.tile?.repaint();
  }

  /** Obrázek vrstvy pro analýzu území: ořezaný obrysem, s mezemi v zeměpisných souřadnicích. */
  function createOverlay(image, mask, rings) {
    const box = View.boxOf(rings);
    const scale = Math.min(1800 / box.w, 1800 / box.h);
    const canvas = View.newCanvas(box.w * scale, box.h * scale);
    View.drawResult(canvas, box, { image, mask, rings });
    return { image: canvas.toDataURL("image/png"), bounds: toBounds(box) };
  }

  function createLayerThumbnail(image, rings) {
    const canvas = View.newCanvas(320, 200);
    const context = canvas.getContext("2d");
    const box = View.boxOf(rings);
    const width = Math.max(box.w, box.h * 1.6) * 1.06;
    const frame = { x: box.x + box.w / 2 - width / 2, y: box.y + box.h / 2 - width / 3.2, w: width, h: width / 1.6 };
    context.fillStyle = "#eef1ea";
    context.fillRect(0, 0, 320, 200);
    const layer = View.newCanvas(320, 200);
    View.drawResult(layer, frame, { image, mask: null, rings });
    context.drawImage(layer, 0, 0);
    View.drawBorders(layer, frame, { rings: field.rings, color: "#2c3327", width: .5 });
    context.globalAlpha = .5;
    context.drawImage(layer, 0, 0);
    return canvas.toDataURL("image/jpeg", .82);
  }

  function addOwnLayer(layer) {
    if (!map) {
      showNotice("Vrstvu půjde přidat, až bude otevřená nebo spočítaná nějaká mapa.", true);
      return;
    }
    paintLayer(layer);
    // Každá vrstva má vlastní panel mapy, jen tak se může prolnout se vším pod sebou.
    const paneName = `cost-own-${paneCount += 1}`;
    layer.pane = map.createPane(paneName);
    layer.pane.style.zIndex = 235;
    layer.pane.style.pointerEvents = "none";
    layer.pane.style.mixBlendMode = layer.blend;
    layer.tile = View.createCanvasLayer(window.L, paneName, (canvas, box) => {
      if (layer.image) View.drawResult(canvas, box, { image: layer.image, mask: null, rings: layer.rings });
    });
    layer.tile.setOpacity(layer.opacity / 100);
    if (layer.isOn) layer.tile.addTo(map);
    ownLayers.push(layer);
    renderOwnLayers();
    showNotice(`Vrstva „${layer.name}“ je v mapových vrstvách.`);
  }

  function removeOwnLayer(layer) {
    layer.tile?.remove();
    layer.pane?.remove();
    ownLayers.splice(ownLayers.indexOf(layer), 1);
    if (combine.first === layer.id) combine.first = null;
    if (combine.second === layer.id) combine.second = null;
    renderOwnLayers();
  }

  /** Mřížka druhé vrstvy se převede na mřížku první podle polohy středu pole. */
  function resample(layer, grid) {
    const { columns, rows, north, west, latStep, lonStep } = grid;
    const from = layer.grid;
    const values = new Float32Array(columns * rows).fill(NaN);
    for (let row = 0; row < rows; row++) {
      const lat = north - (row + .5) * latStep;
      const down = Math.floor((from.north - lat) / from.latStep);
      if (down < 0 || down >= from.rows) continue;
      for (let column = 0; column < columns; column++) {
        const right = Math.floor((west + (column + .5) * lonStep - from.west) / from.lonStep);
        if (right >= 0 && right < from.columns) values[row * columns + column] = layer.places[down * from.columns + right];
      }
    }
    return values;
  }

  function combineLayers() {
    const first = ownLayers.find(({ id }) => id === combine.first);
    const second = ownLayers.find(({ id }) => id === combine.second);
    if (!first || !second) return;
    const [label, operate] = OPERATIONS[combine.operation];
    const other = resample(second, first.grid);
    const places = first.places.map((value, index) => Number.isNaN(value) || Number.isNaN(other[index]) ? NaN : operate(value, other[index]));
    addOwnLayer({ id: `${Date.now()}-${Math.random()}`, name: `${first.name} · ${label.toLowerCase()} · ${second.name}`, grid: { ...first.grid }, places,
      units: [...new Set([...first.units, ...second.units])], stops: first.stops.map((stop) => ({ ...stop })), opacity: 80, blend: "normal", isOn: true, isOpen: true });
  }

  /** Uložená mapa jako vrstva; starší uložení bez vrstvy se nejdřív otevře. */
  async function addSavedAsLayer(saved) {
    if (saved.layer) {
      addOwnLayer(await unpackLayer(saved.layer));
      return;
    }
    await loadText(saved.text, saved.name);
    if (result) addOwnLayer(captureLayer(saved.name));
  }

  function createOwnLayers() {
    parts.ownLayers = createElement("div", "cost-map-own-layers");
    const add = createElement("button", "text-button", "Přidat současnou mapu");
    add.type = "button";
    add.addEventListener("click", () => result && addOwnLayer(captureLayer(result.name || `${getTopicName()}, ${getScopeName()}`)));
    parts.savedLayers = createElement("div", "cost-map-saved-layers");
    const pick = createElement("button", "text-button", "Přidat uloženou mapu");
    pick.type = "button";
    pick.setAttribute("aria-expanded", "false");
    pick.addEventListener("click", async () => {
      const isOpen = pick.getAttribute("aria-expanded") !== "true";
      pick.setAttribute("aria-expanded", String(isOpen));
      parts.savedLayers.hidden = !isOpen;
      if (isOpen) await renderSavedLayers();
    });
    parts.savedLayers.hidden = true;
    parts.combine = createElement("div", "cost-map-layer-options cost-map-combine");
    const buttons = createElement("div", "inventory-actions cost-map-buttons");
    buttons.append(add, pick);
    parts.menu.append(createElement("div", "spatial-layer-menu-heading", "Vlastní vrstvy"), parts.ownLayers, buttons, parts.savedLayers, parts.combine);
    renderOwnLayers();
  }

  async function renderSavedLayers() {
    const maps = await useStore("readonly", (store) => store.getAll()).catch(() => []);
    maps.sort((first, second) => second.created.localeCompare(first.created));
    parts.savedLayers.replaceChildren(...(maps.length ? maps.map((saved) => {
      const button = createElement("button", "cost-map-saved-layer");
      button.type = "button";
      const strip = createElement("i");
      if (saved.gradient) strip.style.background = saved.gradient;
      button.append(strip, createElement("span", "", saved.name));
      button.addEventListener("click", async () => {
        button.disabled = true;
        await addSavedAsLayer(saved);
        button.disabled = false;
      });
      return button;
    }) : [createElement("p", "cost-map-legend-note", "Zatím tu žádná uložená mapa není. Mapu uložíte tlačítkem Uložit vpravo dole.")]));
  }

  function renderOwnLayers() {
    if (!parts.ownLayers) return;
    parts.ownLayers.replaceChildren(...ownLayers.map((layer) => {
      const row = createElement("div", "spatial-layer-row has-help cost-map-own-layer");
      const cell = createElement("button", `spatial-layer-cell${layer.isOn ? " is-active" : ""}`);
      cell.type = "button";
      cell.setAttribute("aria-pressed", String(layer.isOn));
      const strip = createElement("i", "cost-map-own-layer-strip");
      strip.style.background = View.toGradient(View.createRamp(layer.stops));
      cell.append(strip, createElement("span", "spatial-layer-name", layer.name));
      cell.addEventListener("click", () => {
        layer.isOn = !layer.isOn;
        if (layer.isOn) layer.tile.addTo(map);
        else layer.tile.remove();
        renderOwnLayers();
      });
      const gear = createElement("button", "spatial-layer-help cost-map-own-layer-gear");
      gear.type = "button";
      gear.title = "Nastavení vrstvy";
      gear.setAttribute("aria-label", `Nastavení vrstvy ${layer.name}`);
      gear.setAttribute("aria-expanded", String(layer.isOpen));
      gear.innerHTML = icon("gear");
      gear.addEventListener("click", () => {
        layer.isOpen = !layer.isOpen;
        renderOwnLayers();
      });
      const remove = createElement("button", "spatial-layer-help cost-map-own-layer-remove", "−");
      remove.type = "button";
      remove.title = "Odebrat vrstvu";
      remove.setAttribute("aria-label", `Odebrat vrstvu ${layer.name}`);
      remove.addEventListener("click", () => removeOwnLayer(layer));
      row.append(cell, remove, gear);
      if (layer.isOpen) row.append(createLayerOptions(layer, strip));
      return row;
    }));
    renderCombine();
  }

  function createLayerOptions(layer, strip) {
    const box = createElement("div", "cost-map-layer-options cost-map-own-layer-options");
    const slider = createElement("label", "cost-map-slider");
    const input = Object.assign(createElement("input", "population-opacity-slider"), { type: "range", min: 0, max: 100, step: 1, value: layer.opacity });
    const output = createElement("output", "", `${layer.opacity} %`);
    input.addEventListener("input", () => {
      layer.opacity = Number(input.value);
      output.textContent = `${layer.opacity} %`;
      layer.tile.setOpacity(layer.opacity / 100);
    });
    slider.append(createElement("span", "", "Krytí"), input, output);
    const blends = createElement("div", "cost-map-choice is-grid cost-map-blends");
    blends.setAttribute("role", "group");
    blends.setAttribute("aria-label", "Prolnutí s vrstvami pod ní");
    for (const [key, label] of Object.entries(BLENDS)) {
      const button = createElement("button", "", label);
      button.type = "button";
      button.setAttribute("aria-pressed", String(layer.blend === key));
      button.addEventListener("click", () => {
        layer.blend = key;
        layer.pane.style.mixBlendMode = key;
        for (const other of blends.children) other.setAttribute("aria-pressed", String(other === button));
      });
      blends.append(button);
    }
    const setStops = (stops) => {
      layer.stops = stops;
      paintLayer(layer);
      editor.render();
      strip.style.background = View.toGradient(View.createRamp(layer.stops));
    };
    const editor = createStopEditor({ get: () => layer.stops, set: setStops, ramp: () => View.createRamp(layer.stops),
      describe: (stop) => `= ${formatNumber(stop.at)} % škály` });
    const presets = createElement("div", "cost-map-presets");
    for (const [name, list] of Object.values(PRESETS)) {
      const button = createElement("button");
      button.type = "button";
      button.title = name;
      button.setAttribute("aria-label", `Barvy vrstvy: ${name}`);
      button.style.background = View.toGradient(View.createRamp(toStops(list)));
      button.addEventListener("click", () => {
        editor.select(0);
        setStops(toStops(list));
      });
      presets.append(button);
    }
    const flip = createElement("button", "text-button", "Obrátit barvy");
    flip.type = "button";
    flip.addEventListener("click", () => setStops(layer.stops.map((stop) => ({ ...stop, at: 100 - stop.at })).reverse()));
    const same = createElement("button", "text-button", "Barvy jako hlavní mapa");
    same.type = "button";
    same.addEventListener("click", () => setStops(look().stops.map((stop) => ({ ...stop }))));
    const actions = createElement("div", "cost-map-own-layer-actions");
    actions.append(flip, same);
    editor.render();
    box.append(slider, createElement("span", "cost-map-choice-label", "Prolnutí s vrstvami pod ní"), blends,
      createElement("span", "cost-map-choice-label", "Barvy"), editor.rail, editor.controls, presets, actions);
    return box;
  }

  function renderCombine() {
    const box = parts.combine;
    box.hidden = ownLayers.length < 2;
    if (box.hidden) return;
    if (!ownLayers.some(({ id }) => id === combine.first)) combine.first = ownLayers[0].id;
    if (!ownLayers.some(({ id }) => id === combine.second) || combine.second === combine.first) {
      combine.second = ownLayers.find(({ id }) => id !== combine.first).id;
    }
    const pickLayer = (key) => {
      const group = createElement("div", "cost-map-choice is-grid cost-map-combine-layers");
      for (const layer of ownLayers) {
        const button = createElement("button", "", layer.name);
        button.type = "button";
        button.title = layer.name;
        button.setAttribute("aria-pressed", String(combine[key] === layer.id));
        button.addEventListener("click", () => {
          combine[key] = layer.id;
          renderCombine();
        });
        group.append(button);
      }
      return group;
    };
    const operations = createElement("div", "cost-map-choice cost-map-operations");
    for (const [key, [label]] of Object.entries(OPERATIONS)) {
      const button = createElement("button", "", label);
      button.type = "button";
      button.setAttribute("aria-pressed", String(combine.operation === key));
      button.addEventListener("click", () => {
        combine.operation = key;
        renderCombine();
      });
      operations.append(button);
    }
    const help = createElement("button", "spatial-layer-help", "?");
    help.type = "button";
    help.setAttribute("aria-label", "Jak se vrstvy počítají");
    const note = createElement("div", "spatial-layer-help-note", OPERATION_HELP);
    note.hidden = true;
    help.addEventListener("click", () => {
      note.hidden = !note.hidden;
      help.setAttribute("aria-expanded", String(!note.hidden));
    });
    const head = createElement("div", "spatial-layer-row has-help");
    head.append(createElement("span", "cost-map-choice-label", "Spojit vrstvy: první, operace, druhá"), help, note);
    const run = createElement("button", "text-button", "Vytvořit novou vrstvu");
    run.type = "button";
    run.disabled = combine.first === combine.second;
    run.addEventListener("click", combineLayers);
    box.replaceChildren(head, pickLayer("first"), operations, pickLayer("second"), run);
  }

  const DETAILS_IN_METRES = { 200: "200 m", 100: "100 m", 50: "50 m", 25: "25 m" };
  const METHODS = { voxel: "Průměr ulic v poli", grid: "Jen střed pole" };

  /** Legenda je vlevo dole vidět stále, všechno nastavení je v okénku u ozubeného kolečka. */
  function createLegend() {
    parts.title = createElement("span", "map-legend-population-title");
    parts.unit = createElement("small", "map-legend-population-max");
    parts.bar = createElement("div", "cost-map-gradient");
    parts.ticks = createElement("div", "map-legend-population-labels");
    parts.ends = createElement("div", "map-legend-population-labels");
    parts.note = createElement("p", "cost-map-legend-note");
    parts.legend.append(parts.title, parts.unit, parts.bar, parts.ticks, parts.ends, parts.note);
  }

  function createSettings() {
    const help = createElement("button", "spatial-layer-help", "?");
    help.type = "button";
    help.setAttribute("aria-label", "Vysvětlení normalizované mapy");
    help.setAttribute("aria-expanded", "false");
    const note = createElement("div", "spatial-layer-help-note");
    note.hidden = true;
    note.append(normalHelp);
    help.addEventListener("click", () => {
      note.hidden = !note.hidden;
      help.setAttribute("aria-expanded", String(!note.hidden));
    });
    const views = createChoice("Co mapa ukazuje", VIEW_LABELS, "view", setView);
    views.classList.add("is-grid");
    const viewRow = createElement("div", "spatial-layer-row has-help");
    viewRow.append(views, help, note);

    parts.stops = createStopEditor({ get: () => look().stops, set: (stops) => changeLook({ stops }), ramp: getRamp, describe: (stop) => {
      const scale = shownMap?.scale;
      return scale ? `= ${FORMATS[bin === null ? view : "plan"](scale.low + (scale.high - scale.low) * stop.at / 100)}` : "";
    } });
    const { rail, controls } = parts.stops;
    parts.railTicks = createElement("div", "map-legend-population-labels");

    const setQuality = (key) => (value) => {
      quality[key] = key === "step" ? Number(value) : value;
      renderLook();
      compute();
    };
    parts.estimate = createElement("p", "cost-map-legend-note");
    const label = (text) => createElement("span", "cost-map-choice-label", text);
    parts.settings.append(createElement("strong", "cost-map-window-title", "Nastavení vykreslování"),
      createGroup("Co mapa ukazuje", true, viewRow),
      createGroup("Barvy", true, rail, parts.railTicks, controls, createPresets()),
      createGroup("Rozsah barev", true, ...createFit(), createCoefficient()),
      createGroup("Vzhled", false, createSlider("smooth"), createSlider("steps"), createSlider("reach")),
      createGroup("Detail", false, label("Velikost pole"), createChoice("Velikost pole", DETAILS_IN_METRES, "step", setQuality("step")),
        label("Hodnota pole"), createChoice("Hodnota pole", METHODS, "method", setQuality("method")), parts.estimate));
    renderEstimate();
  }

  function createFit() {
    const box = createElement("div", "cost-map-choice is-grid cost-map-fit");
    box.setAttribute("role", "group");
    box.setAttribute("aria-label", "Na co napasovat barvy");
    parts.fit = [["fixed", "Nepřizpůsobovat"], ["screen", "Viditelná mapa"], ["unit", "Označená oblast"], ["scope", "Zvolené území"], ["auto", "Automaticky"]].map(([mode, label]) => {
      const button = createElement("button", "", label);
      button.type = "button";
      button.dataset.fit = mode;
      button.append(createElement("small"));
      button.addEventListener("click", () => setFit(mode));
      box.append(button);
      return button;
    });
    return [createElement("p", "cost-map-legend-note", "Bez přizpůsobení jdou barvy vždy od 0 do 100 % plánu, takže jdou mapy mezi sebou porovnat. "
      + "Přizpůsobení roztáhne barvy mezi nejlepší a nejhorší místo vybrané části, aby byly vidět i malé rozdíly. Vaše barvy zůstanou, změní se jen čísla pod nimi."), box];
  }

  function renderFit() {
    if (!parts.fit || !result) return;
    const marked = getMarked();
    const texts = { fixed: isPercentView() ? "0 až 100 % plánu" : "celý rozsah", screen: "co je teď vidět", unit: marked ? units[marked - 1].name : "klepněte do mapy",
      scope: SCOPES[(scope.type === "unit" ? outerScope : scope).type], auto: "podle území" };
    for (const button of parts.fit) {
      const { fit: mode } = button.dataset;
      button.setAttribute("aria-pressed", String(mode === (fit?.mode || "auto")));
      button.querySelector("small").textContent = texts[mode];
      if (mode === "unit") button.disabled = !marked;
    }
  }

  function createCoefficient() {
    const row = createElement("div", "cost-map-slider");
    row.title = "Násobí konec škály: menší číslo zvýrazní rozdíly mezi dobrými místy, větší mezi špatnými.";
    const slider = Object.assign(createElement("input", "population-opacity-slider"), { type: "range", min: .1, max: 2, step: .01 });
    slider.setAttribute("aria-label", "Koeficient");
    slider.dataset.look = "coefficient";
    const input = Object.assign(createElement("input", "map-legend-detail-input"), { type: "text", inputMode: "decimal" });
    input.setAttribute("aria-label", "Hodnota koeficientu");
    input.dataset.look = "coefficient";
    slider.addEventListener("input", () => changeLook({ coefficient: Number(slider.value) }));
    input.addEventListener("change", () => {
      const value = Number(input.value.trim().replace(",", "."));
      if (value > 0) changeLook({ coefficient: value });
      else renderLook();
    });
    row.append(createElement("span", "", "Koeficient"), slider, input);
    return row;
  }

  // ---- Výběr barvy ----

  const toHexColor = (rgb) => `#${rgb.map((value) => Math.round(value).toString(16).padStart(2, "0")).join("")}`;

  function toHsv(hex) {
    const [r, g, b] = View.toRgb(hex).map((value) => value / 255);
    const high = Math.max(r, g, b);
    const range = high - Math.min(r, g, b);
    const hue = !range ? 0 : high === r ? (g - b) / range % 6 : high === g ? (b - r) / range + 2 : (r - g) / range + 4;
    return [(hue * 60 + 360) % 360, high ? range / high : 0, high];
  }

  const fromHsv = (hue, saturation, value) => toHexColor([5, 3, 1].map((shift) => {
    const place = (shift + hue / 60) % 6;
    return 255 * (value - value * saturation * Math.max(0, Math.min(place, 4 - place, 1)));
  }));

  const colorFields = [];
  /** Zavře otevřený výběr barvy, pokud se klepnulo mimo něj. */
  function closeColors(target = null) {
    const open = colorFields.filter(({ button, panel }) => !panel.hidden && !panel.contains(target) && !button.contains(target));
    open.forEach(({ close }) => close());
    return open.length > 0;
  }

  /**
   * Políčko s barvou: první klepnutí otevře výběr pod ním, druhé nebo klepnutí jinam ho zavře.
   * Výběr prohlížeče se po druhém klepnutí otevíral znovu, proto je vlastní.
   */
  function createColorField(label, get, set) {
    const button = createElement("button", "cost-map-swatch");
    button.type = "button";
    button.title = label;
    button.setAttribute("aria-label", label);
    button.setAttribute("aria-expanded", "false");
    const panel = createElement("div", "cost-map-picker");
    panel.hidden = true;
    const area = createElement("div", "cost-map-picker-area");
    area.tabIndex = 0;
    area.setAttribute("role", "slider");
    area.setAttribute("aria-label", "Sytost a jas");
    const dot = createElement("i");
    area.append(dot);
    const hue = Object.assign(createElement("input", "population-opacity-slider cost-map-picker-hue"), { type: "range", min: 0, max: 359, step: 1 });
    hue.setAttribute("aria-label", "Odstín");
    const code = Object.assign(createElement("input", "map-legend-detail-input"), { type: "text", maxLength: 7 });
    code.setAttribute("aria-label", "Kód barvy");
    const row = createElement("div", "cost-map-picker-row");
    row.append(hue, code);
    panel.append(area, row);
    let [tone, saturation, value] = [0, 0, 0];
    const show = () => {
      area.style.setProperty("--tone", `hsl(${tone} 100% 50%)`);
      dot.style.left = `${saturation * 100}%`;
      dot.style.top = `${(1 - value) * 100}%`;
      dot.style.background = button.style.background = get();
      area.setAttribute("aria-valuetext", `sytost ${Math.round(saturation * 100)} %, jas ${Math.round(value * 100)} %`);
      hue.value = tone;
      if (document.activeElement !== code) code.value = get();
    };
    const update = () => {
      const color = get();
      // U šedé a černé odstín z barvy nepoznáme, zůstane poslední.
      if (color !== fromHsv(tone, saturation, value)) {
        const next = toHsv(color);
        [tone, saturation, value] = [next[1] && next[2] ? next[0] : tone, next[1], next[2]];
      }
      show();
    };
    const apply = () => set(fromHsv(tone, saturation, value));
    const move = (event) => {
      const { left, top, width, height } = area.getBoundingClientRect();
      saturation = Math.max(0, Math.min(1, (event.clientX - left) / width));
      value = 1 - Math.max(0, Math.min(1, (event.clientY - top) / height));
      apply();
    };
    area.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      area.focus();
      area.setPointerCapture(event.pointerId);
      move(event);
    });
    area.addEventListener("pointermove", (event) => { if (area.hasPointerCapture(event.pointerId)) move(event); });
    area.addEventListener("keydown", (event) => {
      const step = { ArrowLeft: [-.02, 0], ArrowRight: [.02, 0], ArrowUp: [0, .02], ArrowDown: [0, -.02] }[event.key];
      if (!step) return;
      event.preventDefault();
      event.stopPropagation();
      saturation = Math.max(0, Math.min(1, saturation + step[0]));
      value = Math.max(0, Math.min(1, value + step[1]));
      apply();
    });
    hue.addEventListener("input", () => {
      tone = Number(hue.value);
      // Z bílé, šedé a černé by se změnou odstínu nic nestalo.
      if (saturation < .05) saturation = .7;
      if (value < .05) value = .8;
      apply();
    });
    code.addEventListener("change", () => {
      const text = `#${code.value.trim().replace(/^#/, "")}`.toLowerCase();
      if (/^#[0-9a-f]{6}$/.test(text)) set(text);
      else code.value = get();
    });
    const toggle = (isOpen) => {
      panel.hidden = !isOpen;
      button.setAttribute("aria-expanded", String(isOpen));
      if (isOpen) update();
    };
    button.addEventListener("click", () => toggle(panel.hidden));
    const field = { button, panel, update, close: () => toggle(false) };
    colorFields.push(field);
    return field;
  }

  function createPresets() {
    const box = createElement("div", "cost-map-presets");
    for (const [name, list] of Object.values(PRESETS)) {
      const button = createElement("button");
      button.type = "button";
      button.title = name;
      button.setAttribute("aria-label", `Barvy: ${name}`);
      button.style.background = View.toGradient(View.createRamp(toStops(list)));
      button.addEventListener("click", () => {
        parts.stops.select(0);
        changeLook({ stops: toStops(list) });
      });
      box.append(button);
    }
    const flip = createElement("button", "text-button", "Obrátit");
    flip.type = "button";
    flip.addEventListener("click", () => changeLook({ stops: look().stops.map((stop) => ({ ...stop, at: 100 - stop.at })).reverse() }));
    const reset = createElement("button", "text-button", "Výchozí");
    reset.type = "button";
    reset.addEventListener("click", () => {
      parts.stops.select(0);
      const { stops, coefficient, smooth, steps, reach } = DEFAULT_LOOK;
      changeLook({ stops, coefficient, smooth, steps, reach });
    });
    const row = createElement("div", "cost-map-row");
    row.append(flip, reset);
    const wrap = createElement("div");
    wrap.append(box, row);
    return wrap;
  }

  /** Barevné body na škále: tažením se posouvají, tlačítka + a − přidají a odeberou bod. */
  /**
   * Úprava barevných bodů: body na liště jdou posouvat, vybraný bod má barvu, krytí a polohu.
   * Stejný editor má hlavní mapa i každá vlastní vrstva; model říká, odkud body bere a kam je vrací.
   */
  function createStopEditor({ get, set, ramp, describe = () => "" }) {
    let selected = 0;
    const track = createElement("div", "cost-map-rail-track");
    const handles = createElement("div", "cost-map-rail");
    const rail = createElement("div", "cost-map-rail-box");
    rail.append(track, handles);
    const change = (changes) => {
      const stops = get().map((stop, index) => index === selected ? { ...stop, ...changes } : stop);
      const moved = stops[selected];
      stops.sort((first, second) => first.at - second.at);
      selected = stops.indexOf(moved);
      set(stops);
    };
    const color = createColorField("Barva vybraného bodu", () => get()[selected].color, (value) => change({ color: value }));
    const at = Object.assign(createElement("input", "map-legend-detail-input"), { type: "text", inputMode: "decimal" });
    at.setAttribute("aria-label", "Poloha bodu na škále v procentech");
    at.addEventListener("change", () => {
      const value = Number(at.value.replace(",", "."));
      if (Number.isFinite(value)) change({ at: Math.max(0, Math.min(100, value)) });
      at.value = get()[selected].at;
    });
    const value = createElement("span");
    const addButton = (label, name, action) => {
      const button = createElement("button", "map-legend-population-settings-button");
      button.type = "button";
      button.title = label;
      button.setAttribute("aria-label", label);
      button.innerHTML = icon(name);
      button.addEventListener("click", action);
      return button;
    };
    const remove = () => {
      if (get().length < 3) return;
      const stops = get().filter((_, index) => index !== selected);
      selected = Math.min(selected, stops.length - 1);
      set(stops);
    };
    /** Nový bod vznikne doprostřed mezi vybraným a dalším; když tam není místo, do největší mezery. */
    const add = () => {
      const stops = get();
      const gaps = stops.slice(1).map((stop, index) => stop.at - stops[index].at);
      let left = Math.min(selected, gaps.length - 1);
      if (gaps[left] < 2) left = gaps.indexOf(Math.max(...gaps));
      const place = Math.round((stops[left].at + stops[left + 1].at) / 2);
      // Barva i krytí z místa, kam bod přijde, takže mapa se přidáním nezmění.
      const shades = View.createRamp(stops);
      const index = Math.round(place * 2.55);
      const stop = { at: place, color: toHexColor(shades[index]) };
      if (shades.alpha) stop.alpha = Math.round(shades.alpha[index] / 2.55);
      selected = left + 1;
      set([...stops.slice(0, left + 1), stop, ...stops.slice(left + 1)]);
    };
    const removeButton = addButton("Odebrat vybraný bod", "minus", remove);
    const row = createElement("div", "cost-map-stop");
    row.append(color.button, at, createElement("span", "", "%"), value, removeButton, addButton("Přidat bod vedle vybraného", "plus", add));
    const alpha = createElement("label", "cost-map-slider");
    const alphaInput = Object.assign(createElement("input", "population-opacity-slider"), { type: "range", min: 0, max: 100, step: 1 });
    const alphaOutput = createElement("output");
    alphaInput.addEventListener("input", () => change({ alpha: Number(alphaInput.value) }));
    alpha.append(createElement("span", "", "Krytí bodu"), alphaInput, alphaOutput);
    const controls = createElement("div", "cost-map-stops");
    controls.append(row, color.panel, alpha);
    const percentAt = (event) => {
      const { left, width } = handles.getBoundingClientRect();
      return Math.round(Math.max(0, Math.min(1, (event.clientX - left) / width)) * 100);
    };
    const drag = (event) => {
      event.preventDefault();
      handles.setPointerCapture(event.pointerId);
      const move = (next) => change({ at: percentAt(next) });
      const stop = () => {
        handles.removeEventListener("pointermove", move);
        for (const type of ["pointerup", "pointercancel"]) handles.removeEventListener(type, stop);
        handles.children[selected]?.focus();
      };
      handles.addEventListener("pointermove", move);
      for (const type of ["pointerup", "pointercancel"]) handles.addEventListener(type, stop);
    };
    function render() {
      const stops = get();
      selected = Math.min(selected, stops.length - 1);
      // Šachovnice pod lištou ukáže, kde je barva průhledná.
      track.style.background = `${View.toGradient(ramp())}, repeating-conic-gradient(#d8d8d4 0 25%, #fff 0 50%) 0 0 / 8px 8px`;
      while (handles.children.length > stops.length) handles.lastChild.remove();
      while (handles.children.length < stops.length) {
        const handle = createElement("button", "cost-map-stop-handle");
        handle.type = "button";
        handle.setAttribute("role", "slider");
        handle.setAttribute("aria-valuemin", "0");
        handle.setAttribute("aria-valuemax", "100");
        handle.addEventListener("pointerdown", (event) => {
          selected = [...handles.children].indexOf(handle);
          render();
          drag(event);
        });
        handle.addEventListener("focus", () => {
          const index = [...handles.children].indexOf(handle);
          if (index === selected) return;
          selected = index;
          render();
        });
        handle.addEventListener("keydown", (event) => {
          const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[event.key];
          if (step) change({ at: Math.max(0, Math.min(100, get()[selected].at + step)) });
          else if (event.key === "Delete" || event.key === "Backspace") remove();
          else return;
          event.preventDefault();
          event.stopPropagation();
          handles.children[selected]?.focus();
        });
        handles.append(handle);
      }
      stops.forEach(({ at: place, color: hex, alpha: opacity = 100 }, index) => {
        const handle = handles.children[index];
        handle.style.left = `${place}%`;
        handle.style.background = opacity < 100 ? `color-mix(in srgb, ${hex} ${opacity}%, transparent)` : hex;
        handle.classList.toggle("is-selected", index === selected);
        handle.setAttribute("aria-valuenow", place);
        handle.setAttribute("aria-label", `Barva na ${place} %`);
      });
      const stop = stops[selected];
      color.update();
      if (document.activeElement !== at) at.value = stop.at;
      removeButton.disabled = stops.length < 3;
      alphaInput.value = stop.alpha ?? 100;
      alphaOutput.textContent = `${stop.alpha ?? 100} %`;
      value.textContent = describe(stop);
    }
    return { rail, controls, render, select: (index) => { selected = index; } };
  }

  function renderStops() {
    parts.stops?.render();
  }

  function renderLook() {
    if (!parts.menu) return;
    const style = look();
    for (const button of parts.menu.querySelectorAll(".spatial-layer-cell")) {
      button.classList.toggle("is-active", Boolean(style[button.dataset.layer]));
      button.setAttribute("aria-pressed", String(Boolean(style[button.dataset.layer])));
    }
    for (const box of [parts.menu, parts.settings]) {
      for (const input of box.querySelectorAll("[data-look]")) {
        const key = input.dataset.look;
        if (key === "invert") input.checked = isInverted();
        else if (key === "coefficient" && input.type === "text") input.value = String(style.coefficient).replace(".", ",");
        else input.value = key === "steps" && !style.steps ? 1 : style[key];
        const output = input.parentElement.querySelector("output");
        if (output) output.textContent = LOOK_SLIDERS[key][4](style[key]);
      }
      for (const button of box.querySelectorAll("[data-choice]")) {
        button.setAttribute("aria-pressed", String(String({ ...style, ...quality, view }[button.dataset.choice]) === button.dataset.value));
        if (button.dataset.choice === "view") button.disabled = !isViewUsable(button.dataset.value);
      }
    }
    parts.tint.update();
    renderStops();
  }

  let lookFrame = 0;
  let lookWork = 0;
  function changeLook(changes) {
    const next = { ...look(), ...changes };
    if (!unify && result?.look) result.look = next;
    else {
      ownLook = next;
      remember(LOOK_KEY, ownLook);
    }
    renderLook();
    applyLook();
    // 2 = jiné hodnoty v polích, 1 = jen jiné barvy
    lookWork = Math.max(lookWork, ["smooth", "reach", "places"].some((key) => key in changes) ? 2
      : ["stops", "coefficient", "steps"].some((key) => key in changes) ? 1 : 0);
    cancelAnimationFrame(lookFrame);
    lookFrame = requestAnimationFrame(() => {
      const work = lookWork;
      lookWork = 0;
      if (!result || !values) return;
      if (work === 2) applyScope();
      if (work) renderResult();
      else if ("invert" in changes) tiles.borders?.repaint();
    });
  }

  function renderLegend() {
    if (!parts.legend) return;
    const { scale, ramp } = shownMap;
    parts.title.textContent = getLegendTitle();
    parts.unit.textContent = getUnitLabel();
    // Měřítko v legendě jde vždy od menšího čísla vlevo k většímu vpravo (0 vlevo, 100 vpravo).
    const isFlipped = scale.low > scale.high;
    parts.bar.style.background = View.toGradient(isFlipped ? View.reverseRamp(ramp) : ramp);
    const ticks = getTicks();
    parts.ticks.replaceChildren(...(isFlipped ? ticks.slice().reverse() : ticks).map((text) => createElement("span", "", text)));
    parts.railTicks.replaceChildren(...ticks.map((text) => createElement("span", "", text)));
    parts.ends.replaceChildren(...(isFlipped ? ["nejhorší", "nejlepší"] : ["nejlepší", "nejhorší"]).map((text) => createElement("span", "", text)));
    parts.note.textContent = getLegendNote();
    parts.note.hidden = !parts.note.textContent;
    renderStops();
    return scale;
  }

  /** Legenda pro uloženou mapu: v Analýze území se ukáže vlevo dole u přidané vrstvy. */
  function getOverlayLegend() {
    const { scale, ramp } = shownMap;
    const isFlipped = scale.low > scale.high;
    const ticks = getTicks();
    return { title: getLegendTitle(), unit: getUnitLabel(), gradient: View.toGradient(isFlipped ? View.reverseRamp(ramp) : ramp),
      ticks: isFlipped ? ticks.slice().reverse() : ticks, ends: isFlipped ? ["nejhorší", "nejlepší"] : ["nejlepší", "nejhorší"] };
  }

  const getLegendTitle = () => bin === null ? VIEWS[view] : "Dnešní obyvatelé";
  const getUnitLabel = () => bin !== null ? `${getTopicName()}: kde bydlí lidé, kteří mají ${bin * 10} až ${bin * 10 + 10} % plánu`
    : view === "plan" ? `${getTopicName()}: kolik procent plánu pokryje okolí`
    : view === "today" ? `${getTopicName()}: kolik procent plánu mají dnešní obyvatelé v okolí domova`
    : view === "raw" ? `${getTopicName()}, ${describePeople()}`
    : view === "person" ? `${getTopicName()}, děleno novými i dnešními obyvateli do ${SHARED} m`
    : `${getTopicName()}: 0 = nejlépe vybavená místa, 100 = nejhůř`;
  const getTicks = () => [0, .25, .5, .75, 1].map((part) => {
    const { low, high } = shownMap.scale;
    const value = low + (high - low) * part;
    if (bin !== null) return value < -.01 ? "" : percent(Math.max(0, value));
    // S koeficientem škála může sahat za možné hodnoty, tam popisek nemá smysl.
    if (isPercentView() && value < -.01 || view === "normal" && value > 100.01) return "";
    return view === "raw" ? `${formatNumber(value / 1e6, value < 1e8 ? 1 : 0)} mil.`
      : view === "person" ? `${formatNumber(value / 1000, value < 1e4 ? 1 : 0)} tis.` : FORMATS[view](Math.max(0, value));
  });
  const getLegendNote = () => bin !== null ? "Barevně je jen okolí domů těchto obyvatel. Zrušíte to druhým klepnutím na sloupec." : [
    fit && fit !== FIXED ? `Barvy jsou napasované na ${fit.mode === "screen" ? "vybraný výřez mapy" : fit.mode === "unit" ? units[fit.own - 1].name : `zvolené území (${SCOPES[(scope.type === "unit" ? outerScope : scope).type]})`}.`
      : scope.type !== "all" && view !== "normal" && !(fit === FIXED && isPercentView()) ? `Čísla jsou rozsah v území ${getScopeName()}, aby byly vidět rozdíly.` : "",
    look().reach < WHOLE ? `Prázdná místa jsou dál než ${formatNumber(look().reach)} m od zástavby.` : "",
    look().places === "housing" ? "Jen plochy, kde územní plán dovoluje bydlení (obce bez plánu v podkladu celé)." : look().places === "change"
      ? "Jen plochy, kde územní plán počítá s novou výstavbou (obce bez plánu v podkladu celé)." : "",
    values.isOnlyBuilt ? "Tohle se staví vždy s projektem, okolí to nenahradí, proto vychází všude stejně." : ""].filter(Boolean).join(" ");
  const getTopicName = () => {
    if (topic === "all") return result.plan.label;
    const items = getTopicItems();
    if (items.length === 1) return items[0].name;
    const groups = [...new Set(items.map(({ category }) => category))];
    return groups.every((group) => getGroupKeys(group).every((key) => topic.includes(key))) && groups.length < 3
      ? groups.map(displayGroup).join(" a ") : `${formatNumber(items.length)} vybraných položek`;
  };

  // ---- Panel ----

  const findIndex = ({ lat, lng }) => {
    if (!result) return -1;
    const { north, west, latStep, lonStep, columns, rows } = result.grid;
    const x = Math.floor((lng - west) / lonStep);
    const y = Math.floor((north - lat) / latStep);
    return x >= 0 && y >= 0 && x < columns && y < rows ? y * columns + x : -1;
  };

  function getZone({ lat, lng }) {
    if (!field?.zoning) return "";
    const { data, zoning } = field;
    const x = Math.floor((lng - data.west) / data.lonStep);
    const y = Math.floor((data.north - lat) / data.latStep);
    const zone = x >= 0 && y >= 0 && x < data.columns && y < data.rows ? zoning[y * data.columns + x] : 0;
    return zone ? `${data.zoningNames[(zone - 1) % CHANGE]}${zone > CHANGE ? ", nová výstavba" : ""}` : "";
  }

  /** Všechny čtyři hodnoty jednoho pole; plán a částka bez vyhlazení. */
  function describe(index) {
    const own = result.unit[index];
    return { own, name: units[own - 1].name, raw: values.raw[index], total: values.total[own], share: values.share[index],
      plan: values.plan[index], person: values.person[index], normal: shownMap.toIndex(values.share[index]) };
  }

  const DETAILS = {
    plan: (info) => `chybí ${million(info.raw)}`,
    raw: (info) => `splněno ${percent(info.plan)} plánu`,
    person: (info) => `celkem chybí ${million(info.raw)}`,
    normal: (info) => `chybí ${percent(info.share)} plné ceny`
  };

  function renderTip(latlng, point) {
    const tip = $("#cost-map-tip");
    const index = findIndex(latlng);
    tip.hidden = index < 0 || !shownMap?.shown[index] || !look().result;
    if (tip.hidden) return;
    const info = describe(index);
    const today = shownMap.isolated?.[index];
    if (Number.isNaN(today)) {
      tip.hidden = true;
      return;
    }
    const main = today !== undefined ? `dnešní obyvatelé mají ${percent(today)} plánu` : { plan: `splněno ${percent(info.plan)} plánu`, raw: `chybí ${million(info.raw)}`,
      person: `${thousand(info.person)} na obyvatele`, normal: `index ${FORMATS.normal(info.normal)}` }[view];
    const zone = getZone(latlng);
    tip.replaceChildren(createElement("strong", "", info.name), createElement("span", "", main), ...(today === undefined ? [createElement("small", "", DETAILS[view](info))] : []),
      ...(zone ? [createElement("small", "", `Územní plán: ${zone}`)] : []));
    const width = $("#cost-map-canvas").clientWidth;
    const isRight = point.x > width - 240;
    tip.style.transform = `translate(${point.x + (isRight ? -14 : 14)}px, ${Math.min(point.y + 14, $("#cost-map-canvas").clientHeight - 90)}px)${isRight ? " translateX(-100%)" : ""}`;
  }

  function pick(latlng) {
    const index = findIndex(latlng);
    // Druhé klepnutí na vybrané místo výběr zruší.
    if (picked && map.latLngToContainerPoint(latlng).distanceTo(map.latLngToContainerPoint(picked)) < 13) {
      picked = null;
      renderPoint();
      return;
    }
    picked = index >= 0 && shownMap?.shown[index] ? { index, lat: latlng.lat, lng: latlng.lng } : null;
    renderPoint();
  }

  /** Podrobnosti klepnutého místa v bublině na mapě. */
  function renderPoint() {
    if (picked && !shownMap.shown[picked.index]) picked = null;
    renderFit();
    if (!map) return;
    if (!picked) {
      tiles.marker.remove();
      tiles.popup.remove();
      return;
    }
    tiles.marker.setLatLng(picked).addTo(map);
    const info = describe(picked.index);
    const zone = getZone(picked);
    const facts = createElement("dl", "cost-map-facts");
    const addFact = (label, value) => facts.append(createElement("dt", "", label), createElement("dd", "", value));
    addFact("Splnění plánu", percent(info.plan));
    addFact("Chybějící vybavení", million(info.raw));
    addFact("Na obyvatele", thousand(info.person));
    addFact("Dnes tu bydlí do 600 m", formatNumber(Math.round(getResidents()[picked.index] / 10) * 10));
    if (zone) addFact("Územní plán (návrh)", zone);
    const rows = values.items.filter((item) => item.need[info.own]).map((item) => {
      const lack = getLack(item, picked.index, info.own);
      return { item, lack, cost: item.full[info.own] * lack };
    }).sort((first, second) => Number(isCounted(second.item)) - Number(isCounted(first.item)) || second.lack - first.lack || second.cost - first.cost)
      .map(({ item, lack, cost }) => {
        const row = createElement("li", lack < .005 ? "is-covered" : "");
        const price = lack < .005 ? "stačí okolí" : cost > 0 ? million(cost) : "bez ceny";
        row.append(createElement("span", "", item.name), createElement("b", "", price));
        if (isCounted(item)) row.append(createMeter(1 - lack));
        row.title = `${item.note} Okolí pokryje ${percent((1 - lack) * 100)}.`;
        return row;
      });
    const list = createElement("ul", "cost-map-items");
    const isShort = rows.length > 7 && !picked.isWhole;
    list.append(...(isShort ? rows.slice(0, 5) : rows));
    const content = createElement("div", "cost-map-point");
    content.append(createElement("strong", "", info.name), facts, createElement("span", "cost-map-choice-label", "Co tu chybí nejvíc"), list);
    if (isShort) {
      const more = createElement("button", "text-button", `Ukázat všech ${rows.length} položek`);
      more.type = "button";
      more.addEventListener("click", () => {
        picked.isWhole = true;
        renderPoint();
      });
      content.append(more);
    }
    // Mapa se kvůli bublině posune jen napoprvé, ne při každé změně barev.
    tiles.popup.options.autoPan = !picked.isOpen;
    picked.isOpen = true;
    tiles.popup.setLatLng(picked).setContent(content).openOn(map);
  }

  function createMeter(share, color) {
    const track = createElement("span", "cost-map-meter");
    const bar = createElement("i");
    bar.style.width = `${Math.max(0, Math.min(1, share || 0)) * 100}%`;
    if (color) bar.style.background = color;
    track.append(bar);
    return track;
  }

  /** Barva plnění v seznamech a grafu: stejná škála jako na mapě splnění. */
  const getPlanColor = (value) => `rgb(${shownMap.ramp[Math.round(getPlace(value, getPeopleScale()) * 255)].join(" ")})`;

  function renderSource() {
    const { plan, settings, items } = result;
    const box = $("#cost-map-source-text");
    const count = `${formatNumber(plan.count)} ${plan.count === 1 ? "položka" : plan.count < 5 ? "položky" : "položek"}`;
    const intro = createElement("p", "", plan.source === "selection"
      ? `Mapa počítá přesně to, co máte v aplikaci vybrané k realizaci: ${count}${plan.kinds.length ? ` (${plan.kinds.join(", ")})` : ""}.`
      : plan.source === "standard" ? `V aplikaci není nic vybrané k realizaci, mapa proto ukazuje celý cíl z Přehledu projektu: ${plan.label}, ${count}.`
        : `Starší uložená mapa, ${count}.`);
    const how = createElement("p", "cost-map-note", "Na každé místo mapy postaví stejný projekt a spočítá, co by tam k okolí bylo potřeba doplnit. Výběr, standard, ceny i normy přebírá z aplikace.");
    box.replaceChildren(intro, how);
    $("#cost-map-people").value = settings.people;
    const own = Plan.getPeople();
    $("#cost-map-people-note").textContent = settings.people !== own.people ? `Vaše hodnota, v aplikaci je ${formatNumber(own.people)}.`
      : own.isAnalysis ? "V aplikaci je zvolené Současné území, proto 0 nových obyvatel. Pohled Dnešní obyvatelé ukazuje jejich okolí; Kč, na obyvatele a normalizovaná mapa počítají modelový projekt 1 000 obyvatel."
      : own.isFromProject ? "Převzato z projektu. Jiným číslem zkusíte jinou velikost, projekt se nezmění."
      : "Projekt nemá zadané nové obyvatele, proto 1 000.";
    const counted = items.filter(isCounted).length;
    $("#cost-map-items").replaceChildren(...items.map((item) => {
      const row = createElement("li");
      const price = Math.max(...item.full);
      row.append(createElement("span", "", `${item.name}${Plan.KIND_LABELS[item.kind] ? ` · ${Plan.KIND_LABELS[item.kind]}` : ""}`),
        createElement("b", "", price > 0 ? million(price) : "bez ceny"), createElement("small", "", item.note || ""));
      return row;
    }));
    const notes = [counted < items.length ? `Do procent splnění se počítá ${formatNumber(counted)} položek, které může nabídnout okolí. Zbylé se staví vždy s projektem a jsou jen v částce.` : "",
      result.unpriced.length ? `Bez ceny v aplikaci, v částce proto chybí: ${result.unpriced.join(", ")}.` : "",
      result.unneeded?.length && settings.people ? `Pro ${formatNumber(settings.people)} obyvatel nevzniká potřeba: ${result.unneeded.join(", ")}.` : ""].filter(Boolean);
    const note = $("#cost-map-unpriced");
    note.hidden = !notes.length;
    note.textContent = notes.join(" ");
  }

  /** Políčka skupin a položek. Bez výběru platí celý plán, každé klepnutí přidá nebo odebere. */
  function renderTopics() {
    const rank = (category) => (state.categories.indexOf(category) + 100) % 100;
    const groups = [...new Set(result.items.map(({ category }) => category))].sort((first, second) => rank(first) - rank(second));
    const createCell = (label, keys, isActive, count = "") => {
      const button = createElement("button", `spatial-layer-cell${isActive ? " is-active" : ""}`);
      button.type = "button";
      button.setAttribute("aria-pressed", String(isActive));
      button.append(createElement("span", "spatial-layer-name", label), createElement("small", "", count));
      button.addEventListener("click", () => {
        if (!keys) return setTopic("all");
        const chosen = topic === "all" ? [] : topic;
        setTopic(isActive ? chosen.filter((key) => !keys.includes(key)) : [...new Set([...chosen, ...keys])]);
      });
      return button;
    };
    const isChosen = (key) => topic !== "all" && topic.includes(key);
    $("#cost-map-groups").replaceChildren(createCell("Celý plán", null, topic === "all", formatNumber(result.items.length)),
      ...groups.map((group) => {
        const keys = getGroupKeys(group);
        const count = keys.filter(isChosen).length;
        return createCell(displayGroup(group), keys, count === keys.length, count && count < keys.length ? `${count} z ${keys.length}` : formatNumber(keys.length));
      }));
    const scroll = $("#cost-map-singles").scrollTop;
    $("#cost-map-singles").replaceChildren(...result.items.map(({ key, name }) => createCell(name, [key], isChosen(key))));
    $("#cost-map-singles").scrollTop = scroll;
  }

  function setTopic(next) {
    topic = checkTopic(next);
    bin = null;
    renderTopics();
    buildValues();
    renderResult();
  }

  /** Průměr jedné položky nebo skupiny v zaměřeném území. */
  function getTopicRows(kind) {
    const allowed = getAllowed();
    const { unit, home } = result;
    const cells = [];
    for (let index = 0; index < unit.length; index++) {
      if (shownMap.inScope[unit[index]] && home[index] <= BUILT && (!allowed || allowed[index])) cells.push(index);
    }
    const skip = Math.max(1, Math.floor(cells.length / 60000));
    const rows = result.items.map((item) => {
      let lack = 0;
      let cost = 0;
      let count = 0;
      for (let at = 0; at < cells.length; at += skip) {
        const own = unit[cells[at]];
        if (!item.need[own]) continue;
        const missing = getLack(item, cells[at], own);
        lack += missing;
        cost += missing * item.full[own];
        count += 1;
      }
      return { keys: [item.key], name: item.name, category: item.category, isCounted: isCounted(item),
        plan: count ? 100 - lack / count * 100 : NaN, raw: count ? cost / count : 0, count };
    }).filter(({ count }) => count);
    if (kind === "item") return rows;
    return [...new Set(rows.map(({ category }) => category))].map((category) => {
      const own = rows.filter((row) => row.category === category);
      const counted = own.filter((row) => row.isCounted);
      return { keys: getGroupKeys(category), name: displayGroup(category), isCounted: counted.length > 0,
        plan: counted.length ? counted.reduce((sum, row) => sum + row.plan, 0) / counted.length : NaN,
        raw: own.reduce((sum, row) => sum + row.raw, 0) };
    });
  }

  function createRank(position, name, value, meter, color, action, isOwn) {
    const button = createElement("button", `cost-map-rank${isOwn ? " is-own" : ""}`);
    button.type = "button";
    button.setAttribute("aria-pressed", String(isOwn));
    button.append(createElement("b", "", position), createElement("span", "", name), createElement("strong", "", value), createMeter(meter, color));
    button.addEventListener("click", action);
    const row = createElement("li");
    row.append(button);
    return row;
  }

  /** Pořadí skupin nebo položek v okénku Grafy; počítá se, jen když je otevřené. */
  function renderTopicRanking() {
    if (!result || !$('[data-window="charts"]').classList.contains("is-open")) return;
    for (const button of dialog.querySelectorAll("[data-ranking]")) button.setAttribute("aria-pressed", String(button.dataset.ranking === ranking));
    const key = view === "raw" ? "raw" : "plan";
    const rows = getTopicRows(ranking).sort((first, second) => Number(second.isCounted) - Number(first.isCounted)
      || (key === "raw" ? first.raw - second.raw : second.plan - first.plan));
    const top = Math.max(1, ...rows.map(({ raw }) => raw));
    const createRow = (row, index) => createRank(index + 1, row.name, key === "raw" ? million(row.raw) : percent(row.plan),
      key === "raw" ? row.raw / top : row.plan / 100, key === "raw" ? "" : getPlanColor(row.plan),
      () => setTopic(isSameTopic(row.keys) ? "all" : row.keys), isSameTopic(row.keys));
    const heading = (text, count) => {
      const item = createElement("li", "cost-map-rank-heading");
      item.append(createElement("span", "", text), createElement("small", "", formatNumber(count)));
      return item;
    };
    const counted = key === "raw" ? rows : rows.filter(({ isCounted }) => isCounted);
    const built = key === "raw" ? [] : rows.filter(({ isCounted }) => !isCounted);
    $("#cost-map-topic-list").replaceChildren(
      ...(counted.length ? [heading(key === "raw" ? `Chybí v Kč · ${getScopeName()}` : `Splnění plánu v okolí · ${getScopeName()}`, counted.length),
        ...counted.map(createRow)] : []),
      ...(built.length ? [heading("Staví se vždy s projektem", built.length), ...built.map((row) => {
        const item = createElement("li");
        const button = createElement("button", `cost-map-rank is-built${isSameTopic(row.keys) ? " is-own" : ""}`, row.name);
        button.type = "button";
        button.setAttribute("aria-pressed", String(isSameTopic(row.keys)));
        button.addEventListener("click", () => setTopic(isSameTopic(row.keys) ? "all" : row.keys));
        item.append(button);
        return item;
      })] : []));
  }

  /** Pořadí území v panelu: klepnutí území izoluje, druhé ho vrátí. */
  function renderRanking() {
    const { list: areas, average } = shownMap.areas;
    const isGood = isPercentView() ? -1 : 1;
    const single = scope.type === "unit";
    const rows = areas.filter(({ own, [view]: value }) => isInScope(own, single ? outerScope : scope) && !Number.isNaN(value)).sort((first, second) => (first[view] - second[view]) * isGood || second.count - first.count);
    const top = Math.max(1e-6, ...rows.map((row) => row[view]));
    const format = FORMATS[view];
    const items = rows.map((row, index) => createRank(index + 1, row.name, format(row[view]), isPercentView() ? row[view] / 100 : row[view] / top,
      `rgb(${shownMap.ramp[Math.round(getPlace(row[view], shownMap.areaScale) * 255)].join(" ")})`,
      () => setScope(single && row.unit.code === scope.code ? outerScope : { type: "unit", code: row.unit.code }),
      single && row.unit.code === scope.code));
    const middle = createElement("li", "cost-map-rank-average");
    middle.append(createElement("span", "", single ? `${getScopeName()}: průměr` : "Průměr území"), createElement("strong", "", format(average[view])));
    const at = rows.findIndex((row) => (row[view] - average[view]) * isGood > 0);
    items.splice(at < 0 ? items.length : at, 0, middle);
    $("#cost-map-area-count").textContent = formatNumber(rows.length);
    $("#cost-map-area-note").textContent = `${VIEWS[view]}, od nejlepšího. Klepnutím území izolujete, druhým klepnutím se vrátíte.`;
    const list = $("#cost-map-area-list");
    const { scrollTop } = list;
    list.replaceChildren(...items);
    list.scrollTop = scrollTop;
    // Vybrané území se posune do záběru, jen když v něm ještě není.
    const own = list.querySelector(".is-own")?.parentElement;
    if (own && (own.offsetTop < list.scrollTop || own.offsetTop + own.offsetHeight > list.scrollTop + list.clientHeight)) list.scrollTop = own.offsetTop - list.clientHeight / 2;
  }

  // ---- Graf obyvatel ----

  function getPeopleBins() {
    if (!values.people) return null;
    const bins = new Float64Array(10);
    let sum = 0;
    let total = 0;
    values.people.shares.forEach((share, home) => {
      if (Number.isNaN(share) || !isInScope(field.homeUnits[home])) return;
      const count = field.counts[home];
      bins[getBin(share)] += count;
      sum += share * count;
      total += count;
    });
    return total ? { bins, total, average: sum / total, poor: bins.slice(0, 5).reduce((all, value) => all + value, 0) } : null;
  }

  /** Sloupcový graf jako SVG; barvy textu se předávají, aby šel uložit i mimo aplikaci. */
  function createChart(stats, { ink, muted, line }, active = null) {
    const top = Math.max(...stats.bins);
    const bars = [...stats.bins].map((count, index) => {
      const height = count / top * 92;
      const label = count / stats.total >= .0005 ? percent(count / stats.total * 100) : "";
      const x = 8 + index * 35;
      const text = `Má ${index * 10} až ${index * 10 + 10} % plánu: ${people(count)} (${percent(count / stats.total * 100)})`;
      return `<g data-bin="${index}"${count ? ` role="button" tabindex="0" aria-label="${text}" aria-pressed="${active === index}"` : ""}${active === null || active === index ? "" : ' opacity=".3"'}><title>${text}</title>`
        + `<rect x="${x}" y="0" width="35" height="132" fill="transparent"/>`
        + `<rect x="${x + 2}" y="${116 - height}" width="31" height="${height}" rx="3" fill="${getPlanColor(index * 10 + 5)}"/>`
        + `<text x="${x + 17.5}" y="${111 - height}" text-anchor="middle" font-size="9" fill="${ink}">${label}</text></g>`;
    }).join("");
    const ticks = [0, 2, 4, 6, 8, 10].map((tick) => `<text x="${8 + tick * 35}" y="129" text-anchor="middle" font-size="9" fill="${muted}">${tick * 10}</text>`).join("");
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 0 372 146" font-family="DM Sans, Segoe UI, sans-serif" role="group" aria-label="Kolik obyvatel má kolik procent plánu">`
      + `${bars}<path d="M8 116.5H358" stroke="${line}"/>${ticks}<text x="183" y="143" text-anchor="middle" font-size="9" fill="${muted}">kolik procent plánu mají v dosahu a s volným místem</text></svg>`;
  }

  function renderChart() {
    const box = $("#cost-map-chart");
    const stats = getPeopleBins();
    $("#cost-map-chart-png").disabled = !stats;
    if (!stats) {
      box.replaceChildren(createElement("p", "cost-map-note", values.isOnlyBuilt ? "Tohle se staví vždy s projektem, u dnešních obyvatel to porovnat nejde."
        : "Tato mapa vznikla ze starších dat, graf obyvatel v ní není. Spočítejte ji znovu."));
      return;
    }
    const numbers = createElement("p", "cost-map-chart-sum");
    numbers.append(`Dnešní obyvatelé (${getScopeName()}) mají v okolí v průměru `, createElement("strong", "", percent(stats.average)),
      ` plánu. Méně než polovinu má ${formatNumber(Math.round(stats.poor))} z ${formatNumber(Math.round(stats.total))} lidí (${percent(stats.poor / stats.total * 100)}).`);
    const chart = createElement("div", "cost-map-chart");
    const style = getComputedStyle(dialog);
    const color = (name) => style.getPropertyValue(name).trim();
    chart.innerHTML = createChart(stats, { ink: color("--ink"), muted: color("--muted"), line: color("--line") }, bin);
    for (const bar of chart.querySelectorAll("[data-bin][role]")) {
      const toggle = () => {
        const next = Number(bar.dataset.bin);
        bin = bin === next ? null : next;
        renderResult();
        $(`[data-bin="${next}"]`)?.focus();
      };
      bar.addEventListener("click", toggle);
      bar.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        toggle();
      });
    }
    box.replaceChildren(createElement("p", "cost-map-rank-topic", getTopicName()), numbers, chart,
      createElement("p", "cost-map-note", "Klepnutím na sloupec ukážete v mapě, kde tito lidé bydlí."));
  }

  async function exportChart() {
    const stats = getPeopleBins();
    const svg = createChart(stats, { ink: "#1b211a", muted: "#5d645a", line: "#c9cfc4" }).replace("<svg ", '<svg width="1488" height="584" ');
    const image = new Image();
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    await image.decode();
    const canvas = View.newCanvas(1600, 820);
    const context = canvas.getContext("2d");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, 1600, 820);
    const write = (text, y, size, weight, color) => {
      context.font = `${weight} ${size}px "DM Sans", "Segoe UI", sans-serif`;
      context.fillStyle = color;
      context.fillText(text, 56, y, 1488);
    };
    write(`Obyvatelé podle vybavenosti: ${getTopicName()}`, 74, 40, 700, "#1b211a");
    write(`${getScopeName()}, ${people(stats.total)}. Průměr ${percent(stats.average)} plánu, méně než polovinu má ${percent(stats.poor / stats.total * 100)} obyvatel.`, 120, 24, 400, "#5d645a");
    context.drawImage(image, 56, 160);
    write("Orientační výpočet. Data: ČSÚ, Data.Brno, MŠMT, ÚZIS, VZP, © přispěvatelé OpenStreetMap", 792, 19, 400, "#5d645a");
    download(await new Promise((resolve) => canvas.toBlob(resolve, "image/png")), "graf.png");
  }

  function exportTable() {
    const { list, average } = shownMap.areas;
    const number = (value, digits) => Number.isFinite(value) ? value.toFixed(digits).replace(".", ",") : "";
    const rows = [["Území", "Část Brna", "Dnešní obyvatelé", "Splnění plánu pro nový projekt (%)", "Chybějící vybavení (Kč)", "Na obyvatele (Kč)",
      "Normalizovaný index", "Splnění u dnešních obyvatel (%)"],
    ...[...list].filter(({ own }) => isInScope(own)).sort((first, second) => second.plan - first.plan).map((row) => [row.name, row.unit.isPart ? "ano" : "ne",
      row.unit.people, number(row.plan, 1), number(row.raw, 0), number(row.person, 0), number(row.normal, 0), number(row.today, 1)]),
    ["Průměr území", "", "", number(average.plan, 1), number(average.raw, 0), number(average.person, 0), number(average.normal, 0), ""]];
    const text = rows.map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(";")).join("\r\n");
    download(new Blob([`\ufeff${text}`], { type: "text/csv" }), "csv");
  }

  // ---- Vysvětlení normalizace ----

  const normalHelp = createElement("div", "cost-map-explanation");
  function renderExplanation() {
    const { edges, areas } = shownMap;
    const { sorted } = edges;
    const bins = new Array(40).fill(0);
    for (const value of sorted) bins[Math.min(39, Math.floor(value / 2.5))] += 1;
    const top = Math.max(...bins);
    const x = (value) => 10 + value * 2.8;
    const [low, high] = [x(edges.low), x(edges.high)];
    const { ink, muted } = { ink: "currentColor", muted: "currentColor" };
    const bars = bins.map((count, index) => `<rect x="${x(index * 2.5) + .5}" y="${60 - count / top * 46}" width="6" height="${count / top * 46}" fill="${muted}" opacity="${index * 2.5 + 1.25 < edges.low || index * 2.5 + 1.25 > edges.high ? .18 : .5}"/>`).join("");
    const ramp = shownMap.ramp;
    const stripes = Array.from({ length: 56 }, (_, index) => `<rect x="${10 + index * 5}" y="94" width="5.2" height="12" fill="rgb(${ramp[Math.round(index / 55 * 255)].join(" ")})"/>`).join("");
    const example = [...areas.list].filter(({ own }) => isInScope(own)).sort((first, second) => second.unit.people - first.unit.people)[0] || areas.list[0];
    normalHelp.replaceChildren(
      createElement("p", "", "Normalizovaná mapa srovnává místa mezi sebou. Nejlépe vybavené místo dostane 0, nejhůř vybavené 100."),
      createElement("p", "", `1. Částka se vydělí cenou celého plánu. Příklad: ${example.name}, chybí ${million(example.raw)}, to je ${percent(example.share)} ceny plánu.`),
      createElement("p", "", `2. Podíl se zprůměruje s okolím do ${formatNumber(Math.max(200, look().smooth))} m, aby na hranicích obcí neskákal.`),
      createElement("p", "", "3. Rozsah, který se v území opravdu vyskytuje, se roztáhne na celou škálu 0 až 100:"));
    const chart = createElement("div", "cost-map-stretch");
    chart.innerHTML = `<svg viewBox="0 0 300 132" role="img" aria-label="Rozsah podílů od ${percent(edges.low)} do ${percent(edges.high)} se roztáhne na škálu 0 až 100">`
      + `${bars}<path d="M10 60.5H290" stroke="${ink}" opacity=".4"/><text x="10" y="9" font-size="8.5" fill="${ink}">Kolik ceny plánu na místech chybí (0 až 100 %)</text>`
      + `<path d="M${low} 60L10 93M${high} 60L290 93" stroke="${ink}" stroke-dasharray="3 2" fill="none"/>`
      + `<path d="M${low} 16V60M${high} 16V60" stroke="${ink}"/><text x="${low}" y="72" font-size="9" font-weight="700" text-anchor="${low < 40 ? "start" : "middle"}" fill="${ink}">${percent(edges.low)}</text>`
      + `<text x="${high}" y="72" font-size="9" font-weight="700" text-anchor="${high > 260 ? "end" : "middle"}" fill="${ink}">${percent(edges.high)}</text>${stripes}`
      + `<text x="10" y="118" font-size="9" font-weight="700" fill="${ink}">index 0</text><text x="290" y="118" font-size="9" font-weight="700" text-anchor="end" fill="${ink}">index 100</text>`
      + `<text x="150" y="129" font-size="8.5" text-anchor="middle" fill="${ink}">${getClip() ? "světlé sloupce (2 % míst na každém kraji) se ořežou" : "od nejlepšího po nejhorší místo území"}</text></svg>`;
    normalHelp.append(chart, createElement("p", "", "Index proto neříká, kolik procent plánu chybí, ale jak si místo stojí proti ostatním."));
  }

  // ---- Vykreslení výsledku ----

  function renderResult() {
    if (!result || !values) return;
    buildImage();
    applyLook();
    if (map) {
      tiles.result.repaint();
      tiles.borders.repaint();
    }
    renderLegend();
    renderEmptyNote();
    renderRanking();
    renderTopicRanking();
    renderChart();
    renderExplanation();
    renderPoint();
  }

  /** Bez vybraných položek nebo s mapou, která vychází všude stejně, řekne nápis přes mapu proč. */
  function renderEmptyNote() {
    let note = $("#cost-map-empty-note");
    if (!note) {
      note = createElement("div", "cost-map-empty-note");
      note.id = "cost-map-empty-note";
      note.setAttribute("role", "status");
      $("#cost-map-canvas").after(note);
    }
    let [low, high] = [Infinity, -Infinity];
    for (const value of shownMap.places) {
      if (Number.isNaN(value)) continue;
      if (value < low) low = value;
      if (value > high) high = value;
    }
    const isFlat = !(high - low >= 1);
    const isEmpty = result.plan.source !== "selection";
    const [title, text] = isEmpty && isFlat ? ["Není zvolená žádná položka k analýze", "V hlavní aplikaci vyberte položky k realizaci, mapa pak ukáže, jak je okolí plní."]
      : isEmpty ? ["Není zvolená žádná položka k realizaci", `Mapa proto ukazuje celý standard: ${result.plan.label}.`]
      : isFlat ? ["Mapa vychází všude stejně", values.isOnlyBuilt ? "Vybrané položky se staví vždy s projektem, okolí je nenahradí." : "Vybrané položky jsou ve zvoleném území všude splněné stejně."]
      : ["", ""];
    note.hidden = !title;
    note.classList.toggle("is-small", !isFlat);
    note.replaceChildren(createElement("strong", "", title), createElement("p", "", text));
  }

  const describeSettings = () => `${result.plan.label}, ${describePeople()} · ${getScopeName()} · detail ${formatNumber(result.settings.step)} m`;
  function renderTitle() {
    $("#cost-map-title-line").textContent = result ? `${result.name ? `${result.name} · ` : ""}${describeSettings()}` : "Jak která místa plní plán z aplikace a co by stálo doplnit zbytek.";
  }

  async function setResult(next) {
    await loadData();
    result = next;
    picked = null;
    bin = null;
    fit = FIXED;
    topic = checkTopic(topic);
    dialog.classList.add("has-result");
    $("#cost-map-start").hidden = true;
    renderTopics();
    buildValues();
    if (!isViewUsable(view)) view = isViewUsable("today") ? "today" : "plan";
    await createMap();
    renderLook();
    renderSource();
    renderResult();
    renderTitle();
    for (const button of dialog.querySelectorAll("[data-needs-map]")) button.disabled = false;
  }

  /** Pohled Dnešní obyvatelé potřebuje položky, které umí okolí; ostatní pohledy jdou vždy. */
  function isViewUsable(name) {
    if (!result || !values) return true;
    if (name === "today") return Boolean(values.people);
    return true;
  }

  // Bez nových obyvatel (Současné území) se cena počítá pro modelový projekt 1 000 lidí, viz compute().
  const countedPeople = () => result.settings.people || 1000;
  const describePeople = () => result.settings.people ? `${formatNumber(result.settings.people)} nových obyvatel`
    : `modelový projekt ${formatNumber(1000)} obyvatel`;

  function setView(next) {
    view = isViewUsable(next) ? next : isViewUsable("today") ? "today" : "plan";
    bin = null;
    renderLook();
    renderResult();
  }

  // ---- Zaměření na území a vyhledávání ----

  function setScope(next, isCentered = true) {
    if (next.type === "unit" && scope.type !== "unit") outerScope = scope;
    scope = next;
    if (fit !== FIXED) fit = null;
    renderScopes();
    if (!result) {
      if (isCentered) fitScope();
      return;
    }
    applyScope();
    renderResult();
    renderTitle();
    if (isCentered) fitScope();
  }

  function renderScopes() {
    const { type: own } = scope.type === "unit" ? outerScope : scope;
    $("#cost-map-scopes").replaceChildren(...Object.entries(SCOPES).map(([type, label]) => {
      const button = createElement("button", type === own ? "primary" : "", label);
      button.type = "button";
      button.setAttribute("aria-pressed", String(type === own));
      button.addEventListener("click", () => setScope({ type }));
      return button;
    }));
  }

  const searchInput = $("#cost-map-search");
  const suggestions = $("#cost-map-suggestions");
  const fold = (text) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("cs-CZ");
  let suggested = [];
  let activeSuggestion = -1;
  let searchTimer = 0;
  let searchRun = 0;

  function findUnits(query) {
    const text = fold(query.trim());
    if (!text) return [];
    const scopes = Object.entries(SCOPES).filter(([, label]) => fold(label).includes(text))
      .map(([type, label]) => ({ name: label, about: "Území", action: () => setScope({ type }) }));
    return [...scopes, ...units.filter((unit) => fold(unit.name).includes(text))
      .sort((first, second) => Number(fold(second.name).startsWith(text)) - Number(fold(first.name).startsWith(text)) || second.people - first.people)
      .map((unit) => ({ name: unit.name, about: `${unit.isPart ? "Městská část" : "Obec"}, ${people(unit.people)}`,
        action: () => setScope({ type: "unit", code: unit.code }) }))].slice(0, 8);
  }

  /** Adresy hledá stejná veřejná služba jako v analýze území, jen uvnitř mapy. */
  async function findAddresses(query) {
    const url = new URL("https://nominatim.openstreetmap.org/search");
    Object.entries({ q: query, format: "jsonv2", countrycodes: "cz", "accept-language": "cs", viewbox: "16,49.45,17,48.95",
      bounded: "1", limit: "5" }).forEach(([key, value]) => url.searchParams.set(key, value));
    let places;
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      places = await response.json();
    } catch {
      // Když Nominatim odmítne, hledá se ve službě Photon jako v analýze území.
      const backup = new URL("https://photon.komoot.io/api/");
      Object.entries({ q: query, limit: "5", lang: "default", lat: "49.2", lon: "16.5", bbox: "16,48.95,17,49.45" })
        .forEach(([key, value]) => backup.searchParams.set(key, value));
      const response = await fetch(backup, { signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      places = ((await response.json()).features || []).map(({ geometry: { coordinates: [lon, lat] }, properties: p }) => ({
        lat, lon, display_name: [p.name, [p.street, p.housenumber].filter(Boolean).join(" "), p.city, p.district, p.state]
          .filter(Boolean).join(", ") }));
    }
    return places.map(({ display_name: name, lat, lon }) => ({ name: name.split(",").slice(0, 2).join(","),
      about: name.split(",").slice(2, 5).join(",").trim(), action: () => {
        const place = { lat: Number(lat), lng: Number(lon) };
        if (scope.type !== "all" && !isInScope(result?.unit[findIndex(place)])) setScope({ type: "all" }, false);
        map?.setView(place, 16);
        if (result) pick(place);
        if (!picked) showNotice("Místo leží mimo zobrazené plochy mapy.");
      } }));
  }

  function showSuggestions(list) {
    suggested = list;
    activeSuggestion = -1;
    suggestions.replaceChildren(...list.map((entry, index) => {
      const button = createElement("button", "inventory-suggestion", entry.name);
      button.type = "button";
      button.id = `cost-map-suggestion-${index}`;
      button.setAttribute("role", "option");
      button.tabIndex = -1;
      button.append(createElement("small", "", entry.about));
      button.addEventListener("pointerdown", (event) => event.preventDefault());
      button.addEventListener("click", () => choose(entry));
      return button;
    }));
    suggestions.classList.toggle("is-open", list.length > 0);
    searchInput.setAttribute("aria-expanded", String(list.length > 0));
    searchInput.removeAttribute("aria-activedescendant");
  }

  function choose(entry) {
    searchRun++;
    clearTimeout(searchTimer);
    searchInput.value = entry.name;
    showSuggestions([]);
    entry.action();
  }

  async function search(isSubmit) {
    const query = searchInput.value.trim();
    const run = ++searchRun;
    const found = findUnits(query);
    if (isSubmit && found.length && (found.length === 1 || fold(found[0].name) === fold(query))) return choose(found[0]);
    if (query.length < 3 || !isSubmit && found.length > 2) return;
    try {
      const addresses = await findAddresses(query);
      if (run !== searchRun) return;
      if (isSubmit && !found.length && addresses.length === 1) choose(addresses[0]);
      else showSuggestions([...found, ...addresses]);
      if (isSubmit && !found.length && !addresses.length) showNotice("Takové místo v Brně a okrese Brno-venkov není.", true);
    } catch {
      if (isSubmit && run === searchRun) showNotice("Vyhledávání adres teď neodpovídá. Obce a části Brna najdete i bez něj.", true);
    }
  }

  searchInput.addEventListener("input", () => {
    showSuggestions(findUnits(searchInput.value));
    searchRun++;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => search(false), 700);
  });
  searchInput.addEventListener("focus", () => { if (searchInput.value.trim()) showSuggestions(findUnits(searchInput.value)); });
  searchInput.addEventListener("blur", () => showSuggestions([]));
  searchInput.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (!suggested.length) return;
      event.preventDefault();
      activeSuggestion = (activeSuggestion + (event.key === "ArrowDown" ? 1 : -1) + suggested.length) % suggested.length;
      [...suggestions.children].forEach((option, index) => option.setAttribute("aria-selected", String(index === activeSuggestion)));
      searchInput.setAttribute("aria-activedescendant", `cost-map-suggestion-${activeSuggestion}`);
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (activeSuggestion >= 0) choose(suggested[activeSuggestion]);
      else search(true);
    } else if (event.key === "Escape" && suggested.length) {
      event.preventDefault();
      event.stopPropagation();
      showSuggestions([]);
    }
  });

  // ---- Uložené mapy a soubory ----

  function openStore() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open("potrebna-vybavenost", 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "id" });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function useStore(mode, action) {
    const base = await openStore();
    try {
      return await new Promise((resolve, reject) => {
        const transaction = base.transaction(STORE, mode);
        const request = action(transaction.objectStore(STORE));
        transaction.oncomplete = () => resolve(request.result);
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
      });
    } finally {
      base.close();
    }
  }

  const gzip = async (bytes, Stream) => new Uint8Array(
    await new Response(new Blob([bytes]).stream().pipeThrough(new Stream("gzip"))).arrayBuffer());

  function toBase64(bytes) {
    let text = "";
    for (let at = 0; at < bytes.length; at += 32768) text += String.fromCharCode(...bytes.subarray(at, at + 32768));
    return btoa(text);
  }

  /** Mapa jako text: popis je čitelný, hodnoty polí a domů jsou zabalené v jednom bloku. */
  async function pack(source) {
    const arrays = [source.unit, source.home, ...source.items.flatMap(({ coverage, served }) => [coverage, served].filter(Boolean))];
    const joined = new Uint8Array(arrays.reduce((sum, { length }) => sum + length, 0));
    let at = 0;
    for (const array of arrays) {
      joined.set(array, at);
      at += array.length;
    }
    const list = (array, digits) => Array.from(array, (value) => Number.isNaN(value) ? null : Number(value.toFixed(digits)));
    return JSON.stringify({ format: FORMAT, ...source, look: look(), unit: undefined, home: undefined, residents: undefined, allowed: undefined,
      view, topic, scope, fit, codes: units.map(({ code }) => code), items: source.items.map((item) => ({ ...item, need: [...item.need],
        full: list(item.full, 0), lack: list(item.lack, 4), today: list(item.today, 4), coverage: Boolean(item.coverage), served: Boolean(item.served) })),
      cells: toBase64(await gzip(joined, CompressionStream)) });
  }

  async function unpack(text) {
    const saved = JSON.parse(text);
    if (saved.format !== FORMAT || ![1, 2].includes(saved.version) || !saved.grid || !Array.isArray(saved.items)) throw new Error("format");
    if (saved.codes.join() !== units.map(({ code }) => code).join()) throw new Error("units");
    await loadData();
    const size = saved.grid.columns * saved.grid.rows;
    const joined = await gzip(Uint8Array.from(atob(saved.cells), (char) => char.charCodeAt(0)), DecompressionStream);
    let at = 0;
    const next = (length) => {
      if (at + length > joined.length) throw new Error("format");
      return joined.slice(at, at += length);
    };
    const list = (array) => Float32Array.from(array, (value) => value === null ? NaN : value);
    const unit = next(size);
    const home = next(size);
    // Domy v mapě z jiných dat neodpovídají dnešním, graf obyvatel se pak vynechá.
    const hasHomes = saved.homes === field.cells.length && saved.dataDate === field.data.timestamp;
    const items = saved.items.map((item) => {
      const coverage = item.coverage ? next(size) : null;
      const served = item.served ? next(saved.homes) : null;
      if (saved.version === 2) {
        return { ...item, need: Uint8Array.from(item.need), full: list(item.full), lack: list(item.lack), today: list(item.today),
          coverage, served: hasHomes ? served : null };
      }
      const full = list(item.full);
      const missing = list(item.missing);
      return { key: item.key, name: item.name, category: item.category, kind: "uur", quantity: item.quantity, note: "", rule: coverage ? "place" : "unit",
        need: Uint8Array.from(full, (value) => Number(value > 0)), full, lack: missing.map((value, own) => full[own] > 0 ? value / full[own] : 0),
        today: new Float32Array(full.length).fill(NaN), coverage, served: null };
    });
    if (at !== joined.length) throw new Error("format");
    const { cells, codes, format, ...rest } = saved;
    return { ...rest, unit, home, items, look: saved.look ? checkLook(saved.look) : null,
      plan: saved.plan || { source: "old", label: "Požadavky ÚÚR", kinds: [], count: items.length } };
  }

  /** Malý obrázek zobrazeného území do seznamu uložených map. */
  function createThumbnail() {
    const canvas = View.newCanvas(320, 200);
    const context = canvas.getContext("2d");
    const box = getScopeBox();
    const width = Math.max(box.w, box.h * 1.6) * 1.06;
    const frame = { x: box.x + box.w / 2 - width / 2, y: box.y + box.h / 2 - width / 3.2, w: width, h: width / 1.6 };
    const layer = View.newCanvas(320, 200);
    context.fillStyle = "#eef1ea";
    context.fillRect(0, 0, 320, 200);
    paintResult(layer, frame);
    context.drawImage(layer, 0, 0);
    paintBorders(layer, frame, .5, "#2c3327");
    context.globalAlpha = .5;
    context.drawImage(layer, 0, 0);
    return canvas.toDataURL("image/jpeg", .82);
  }

  async function saveMap() {
    const input = $("#cost-map-name");
    const name = input.value.trim() || `${getTopicName()}, ${getScopeName()}`;
    const before = result.name;
    try {
      result.name = name;
      const text = await pack(result);
      // Vlastní vrstvy se ukládají zvlášť i s nastavením, mapa se do jedné nezapéká.
      const extra = { layer: await packLayer(captureLayer(name)), overlay: createOverlay(shownMap.image, shownMap.mask, shownMap.rings),
        legend: getOverlayLegend(), layers: await Promise.all(ownLayers.map(packLayer)) };
      await useStore("readwrite", (store) => store.put({ ...extra, id: `${Date.now()}-${Math.random()}`, name, created: new Date().toISOString(),
        about: `${VIEWS[view]} · ${getTopicName()}`, place: `${getScopeName()} · ${describePeople()}`,
        image: createThumbnail(), gradient: View.toGradient(shownMap.ramp), text }));
      input.value = "";
      renderTitle();
      await renderSaved();
      showNotice(`Mapa „${name}“ je uložená v tomto prohlížeči.`);
    } catch {
      result.name = before;
      showNotice("Mapu se nepodařilo uložit do prohlížeče. Stáhněte ji jako soubor mapy.", true);
    }
  }

  async function renderSaved() {
    const box = $("#cost-map-saved-list");
    const maps = await useStore("readonly", (store) => store.getAll()).catch(() => []);
    if (!maps.length) {
      box.replaceChildren(createElement("li", "cost-map-empty", "Zatím tu žádná mapa není. Uložená mapa si pamatuje výsledek, území i barvy."));
      return;
    }
    maps.sort((first, second) => second.created.localeCompare(first.created));
    box.replaceChildren(...maps.map((saved) => {
      const open = createElement("button", "cost-map-card");
      open.type = "button";
      const picture = createElement("span", "cost-map-card-picture");
      if (saved.image) picture.append(Object.assign(createElement("img"), { src: saved.image, alt: "" }));
      else picture.innerHTML = icon("base");
      const strip = createElement("i");
      if (saved.gradient) strip.style.background = saved.gradient;
      picture.append(strip);
      const copy = createElement("span", "cost-map-card-copy");
      copy.append(createElement("strong", "", saved.name), createElement("small", "", saved.about),
        ...(saved.place ? [createElement("small", "", saved.place)] : []),
        createElement("small", "", new Date(saved.created).toLocaleString("cs-CZ", { dateStyle: "medium", timeStyle: "short" })));
      open.append(picture, copy);
      open.addEventListener("click", async () => {
        open.classList.add("is-loading");
        // Uložená vrstva nemá vlastní výpočet, přidá se do mapových vrstev.
        if (saved.kind === "layer") await addSavedAsLayer(saved);
        else {
          await loadText(saved.text, saved.name);
          if (result && saved.layers?.length) {
            for (const layer of [...ownLayers]) removeOwnLayer(layer);
            for (const layer of saved.layers) addOwnLayer(await unpackLayer(layer));
          }
        }
        open.classList.remove("is-loading");
      });
      const asLayer = createElement("button", "cost-map-card-remove cost-map-card-layer");
      asLayer.type = "button";
      asLayer.title = "Přidat do mapových vrstev";
      asLayer.setAttribute("aria-label", `Přidat mapu ${saved.name} do mapových vrstev`);
      asLayer.innerHTML = icon("layers");
      asLayer.hidden = saved.kind === "layer";
      asLayer.addEventListener("click", () => addSavedAsLayer(saved));
      const remove = createElement("button", "cost-map-card-remove");
      remove.type = "button";
      remove.title = "Smazat mapu";
      remove.setAttribute("aria-label", `Smazat mapu ${saved.name}`);
      remove.innerHTML = icon("remove");
      remove.addEventListener("click", async () => {
        if (!remove.classList.contains("is-sure")) {
          remove.classList.add("is-sure");
          remove.textContent = "Smazat?";
          return;
        }
        await useStore("readwrite", (store) => store.delete(saved.id));
        renderSaved();
      });
      remove.addEventListener("blur", () => {
        remove.classList.remove("is-sure");
        remove.innerHTML = icon("remove");
      });
      const row = createElement("li");
      row.append(open, asLayer, remove);
      return row;
    }));
  }

  async function loadText(text, name = "") {
    try {
      if (running) cancel();
      const next = await unpack(text);
      view = VIEWS[next.view] ? next.view : view;
      topic = next.topic || "all";
      outerScope = { type: "all" };
      scope = next.scope?.type === "unit" ? units.some(({ code }) => code === next.scope.code) ? next.scope : { type: "all" }
        : SCOPES[next.scope?.type] ? next.scope : { type: "all" };
      next.name ||= name;
      next.isSaved = true;
      await setResult(next);
      fit = checkFit(next.fit);
      setView(view);
      renderScopes();
      fitScope();
      showNotice(`Otevřená mapa „${next.name || "ze souboru"}“${next.look ? unify ? ", v barvách nastavených u vás." : ", v barvách autora." : "."}`);
    } catch (error) {
      showNotice(error.message === "units" ? "Mapa je z jiné verze dat o sídlech, spočítejte ji prosím znovu."
        : "Tohle není soubor cenové mapy. Vyberte soubor s koncovkou .cenova-mapa.json.", true);
    }
  }

  function download(blob, extension) {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    const name = (result.name || `Cenová mapa, ${getTopicName()}, ${getScopeName()}`).replace(/[\\/:*?"<>|]/g, "-");
    link.download = `${name} ${result.created.slice(0, 10)}.${extension}`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  }

  // ---- Tisk stejným oknem jako v analýze území ----

  function createPrintLayers({ options, tileGrid, drawTiles, loadImage }) {
    const filtered = new Map();
    const baseTile = (filter) => (x, y, z) => {
      const key = `${filter}/${z}/${x}/${y}`;
      if (!filtered.has(key)) {
        filtered.set(key, osmTiles().then((allowed) => allowed ? loadImage(`https://${"abc"[(x + y) % 3]}.tile.openstreetmap.org/${z}/${x}/${y}.png`)
          : Promise.reject(new Error("OSM odmítá dlaždice")))
          // Tisk kreslí do plátna, ČÚZK k tomu nedává svolení (CORS), proto Esri.
          .catch(() => loadImage(`https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${z}/${y}/${x}`))
          .then((image) => {
            const canvas = View.newCanvas(image.naturalWidth, image.naturalHeight);
            const context = canvas.getContext("2d");
            context.filter = filter;
            context.drawImage(image, 0, 0);
            return canvas;
          }).catch(() => {
            filtered.delete(key);
            return null;
          }));
      }
      return filtered.get(key);
    };
    const planTile = (x, y, z) => loadImage(planUrl(x, y, z))
      .then((image) => drawPlanTile(View.newCanvas(image.naturalWidth, image.naturalHeight), image, x, y, z)).catch(() => null);
    const toCanvas = (painter) => painter.context || null;
    const ink = () => look().invert && look().base ? "#f4f6f0" : "#1b211a";
    const box = (painter, x, y, w, h) => painter.shape([[[x, y], [x + w, y], [x + w, y + h], [x, y + h]]], { fill: "#ffffff", fillAlpha: .9 });
    return [
      { id: "base", name: "Mapový podklad", isOn: () => look().base, draw: async (painter, frame, ratio, report) => {
        // Papír je světlý, proto se podklad obrátí jen na výslovné přání.
        const inverted = look().invert === true;
        const grid = tileGrid(frame, Math.round(frame.zoom) + (options.detail ? 1 : 0));
        report.missing = await drawTiles(painter, frame, grid, ratio, baseTile(getBaseFilter(inverted)), look().baseOpacity / 100, false);
        const context = toCanvas(painter);
        if (!look().tintStrength || !context) return;
        context.globalCompositeOperation = "color";
        painter.shape([[[0, 0], [frame.width, 0], [frame.width, frame.height], [0, frame.height]]], { fill: look().tint, fillAlpha: look().tintStrength / 100 });
        context.globalCompositeOperation = "source-over";
      } },
      { id: "plan", name: "Územní plán Brna", isOn: () => look().plan, draw: async (painter, frame, ratio) => {
        const [south, east] = [View.worldY(49.1), View.worldX(16.74)];
        const [north, west] = [View.worldY(49.3), View.worldX(16.4)];
        await drawTiles(painter, frame, tileGrid(frame, Math.round(frame.zoom) + 1, { x: west, y: north, w: east - west, h: south - north }),
          ratio, planTile, look().planOpacity / 100, false);
      } },
      { id: "result", name: "Výsledek", isOn: () => true, draw: async (painter, frame, ratio) => {
        const canvas = View.newCanvas(frame.width * ratio, frame.height * ratio);
        paintResult(canvas, frame);
        await painter.image(canvas, 0, 0, frame.width, frame.height, look().opacity / 100);
      } },
      { id: "borders", name: "Hranice obcí a částí", isOn: () => look().borders, draw: (painter, frame) => {
        const toPoints = ({ points }) => Array.from({ length: points.length / 2 }, (_, at) =>
          [(points[at * 2] - frame.x) * frame.factor, (points[at * 2 + 1] - frame.y) * frame.factor]);
        const near = (rings) => rings.filter(({ box: [left, top, right, bottom] }) => left < frame.x + frame.w && right > frame.x
          && top < frame.y + frame.h && bottom > frame.y).map(toPoints);
        painter.shape(near(field.rings), { stroke: ink(), width: .5, alpha: .7 });
        if (scope.type !== "all") painter.shape(near(shownMap.rings), { stroke: ink(), width: 1.3 });
      } },
      { id: "labels", name: "Názvy obcí a částí", isOn: () => look().labels, draw: (painter, frame) => {
        const names = placeNames(frame.width, frame.height, frame.point, 1000 / frame.metresPerPx, [[0, 0, 250, 105]]);
        for (const { name, x, y, size } of names) {
          const font = size * .72;
          const half = name.length * font * .29 + 3;
          painter.shape([[[x - half, y - font * .65], [x + half, y - font * .65], [x + half, y + font * .65], [x - half, y + font * .65]]],
            { fill: "#ffffff", fillAlpha: .78 });
          painter.text(name, x, y + font * .36, font, "#1b211a");
        }
      } },
      { id: "legend", name: "Název a legenda", isOn: () => true, draw: async (painter) => {
        const note = getUnitLabel();
        const title = result.name || "Cenová mapa";
        const width = Math.max(230, note.length * 4 + 20, title.length * 7.2 + 20);
        box(painter, 8, 8, width, 88);
        painter.text(title, 16, 25, 12, "#1b211a", "left");
        painter.text(`${getLegendTitle()} · ${getScopeName()}`, 16, 39, 8.5, "#1b211a", "left");
        painter.text(note, 16, 51, 7, "#4a5246", "left");
        const strip = View.newCanvas(512, 8);
        const pen = strip.getContext("2d");
        shownMap.ramp.forEach((color, at) => {
          pen.fillStyle = `rgb(${color.join(" ")})`;
          pen.fillRect(at * 2, 0, 2, 8);
        });
        await painter.image(strip, 16, 58, width - 16, 10);
        getTicks().forEach((text, index) => painter.text(text, 16 + (width - 16) * index / 4, 79, 7.5, "#1b211a", ["left", "center", "center", "center", "right"][index]));
        painter.text("nejlepší", 16, 90, 6.5, "#4a5246", "left");
        painter.text("nejhorší", width, 90, 6.5, "#4a5246", "right");
      } },
      { id: "chart", name: "Graf obyvatel", isOn: () => false, draw: (painter, frame) => {
        const stats = getPeopleBins();
        if (!stats) return;
        const [width, height] = [230, 112];
        const [left, top] = [frame.width - width - 8, 8];
        box(painter, left, top, width, height);
        painter.text("Dnešní obyvatelé podle splnění plánu", left + 8, top + 14, 8, "#1b211a", "left");
        painter.text(`Průměr ${percent(stats.average)}, sloupce = podíl obyvatel`, left + 8, top + 25, 6.8, "#4a5246", "left");
        const most = Math.max(...stats.bins);
        stats.bins.forEach((count, index) => {
          const [x, size] = [left + 8 + index * 21.4, count / most * 52];
          const bottom = top + 92;
          if (count) painter.shape([[[x + 1, bottom - size], [x + 20.4, bottom - size], [x + 20.4, bottom], [x + 1, bottom]]], { fill: toHex(getPlanColor(index * 10 + 5)) });
          if (count / stats.total > .01) painter.text(percent(count / stats.total * 100), x + 10.7, bottom - size - 2, 5.8, "#1b211a");
        });
        [0, 2, 4, 6, 8, 10].forEach((tick) => painter.text(tick === 10 ? "100 %" : String(tick * 10), left + 8 + tick * 21.4, top + 102, 6, "#4a5246", tick === 10 ? "right" : "center"));
      } },
      { id: "ranking", name: "Pořadí území", isOn: () => false, draw: (painter, frame) => {
        const isGood = isPercentView() ? -1 : 1;
        const rows = shownMap.areas.list.filter(({ own, [view]: value }) => isInScope(own) && !Number.isNaN(value)).sort((first, second) => (first[view] - second[view]) * isGood);
        const fits = Math.max(6, Math.floor((frame.height - 190) / 9.5) - 4);
        const isAll = rows.length <= fits;
        const half = Math.floor(fits / 2);
        const lines = isAll ? rows.map((row, index) => [index + 1, row]) : [...rows.slice(0, half).map((row, index) => [index + 1, row]), null,
          ...rows.slice(-half).map((row, index) => [rows.length - half + index + 1, row])];
        const height = lines.length * 9.5 + 34;
        const [left, top] = [frame.width - 178, options.layers.has("chart") ? 128 : 8];
        box(painter, left, top, 170, height);
        painter.text(isAll ? "Pořadí od nejlepšího" : `Nejlepší a nejhorší z ${rows.length}`, left + 8, top + 14, 8, "#1b211a", "left");
        lines.forEach((line, index) => {
          const y = top + 27 + index * 9.5;
          if (!line) {
            painter.text("…", left + 8, y, 7, "#4a5246", "left");
            return;
          }
          painter.text(`${line[0]}. ${line[1].name}`, left + 8, y, 6.8, "#1b211a", "left");
          painter.text(FORMATS[view](line[1][view]), left + 162, y, 6.8, "#1b211a", "right");
        });
      } }
    ];
  }

  const toHex = (color) => `#${color.match(/\d+/g).map((value) => Number(value).toString(16).padStart(2, "0")).join("")}`;

  async function openPrint() {
    window.MAP_PRINT_HOST ||= { map, scales: [150000, 200000, 250000, 300000, 400000, 500000, 750000], options: { dpi: 150 },
      areaPoints: () => toBounds(getScopeBox()), layers: createPrintLayers,
      icon: (id) => icon(id === "legend" ? "legend" : id),
      credit: () => `© přispěvatelé OpenStreetMap, ČÚZK, ČSÚ, MŠMT, ÚZIS, VZP, Data.Brno${look().plan || look().places !== "all" ? ", KAM Brno" : ""}; data k ${new Date(result.dataDate).toLocaleDateString("cs-CZ")}, orientační výpočet`,
      fileName: () => "cenova-mapa" };
    await loadScript(PRINT_FILE, () => window.MapPrint, "Okno tisku se nepodařilo načíst.");
    window.MapPrint.open();
  }

  // ---- Ovládání ----

  /** Vyhledávač území se sbalí a rozbalí jen tlačítkem; s okénky vpravo dole se střídá, aby se nepřekrývaly. */
  function togglePanel(isOpen) {
    const button = $("#cost-map-collapse");
    $("#cost-map-panel").classList.toggle("is-collapsed", !isOpen);
    button.textContent = isOpen ? "−" : "＋";
    button.setAttribute("aria-expanded", String(isOpen));
    button.setAttribute("aria-label", `${isOpen ? "Sbalit" : "Rozbalit"} vyhledávač území`);
    button.title = isOpen ? "Sbalit vyhledávač" : "Rozbalit vyhledávač";
    placeWindows();
    // Na úzké obrazovce se panel s okénky nevejde vedle sebe, proto se střídají.
    if (isOpen && !canShareSpace()) openWindow(null);
  }

  const canShareSpace = () => dialog.clientWidth >= 1000;

  /** Otevřený panel odsune tlačítka a okénka vpravo dole doleva, aby se panel mohl otevřít až dolů. */
  function placeWindows() {
    const shift = getPanelWidth();
    dialog.style.setProperty("--cost-map-panel-shift", `${shift}px`);
    dialog.classList.toggle("has-panel", shift > 0);
  }

  function renderUnify() {
    $("#cost-map-unify").checked = unify;
  }

  async function open() {
    if (hidesCosts()) return;
    if (!state.workbook || !state.items.length) {
      showNotice("Počkejte, až se načte zdrojový Excel projektu.", true);
      return;
    }
    if (!dialog.open) dialog.showModal();
    document.documentElement.classList.add("has-cost-map");
    renderScopes();
    renderTitle();
    renderEstimate();
    renderSaved();
    createMap().catch((error) => showNotice(error.message, true));
    map?.invalidateSize();
    // Uložená mapa zůstane, jinak se po změně výběru v aplikaci počítá znovu sama.
    if (running || result?.isSaved) return;
    if (!result || result.signature !== Plan.getSignature(Plan.read(), getSettings())) compute();
    else if (shownMap) renderResult();
  }

  const busy = (selector, action) => {
    const button = $(selector);
    button.addEventListener("click", async () => {
      button.disabled = true;
      try {
        await action();
      } catch (error) {
        console.error(error);
        showNotice("Soubor se nepodařilo vytvořit. Zkuste hrubší detail.", true);
      } finally {
        button.disabled = false;
      }
    });
  };

  openButton.addEventListener("click", open);
  dialog.addEventListener("close", () => {
    closeHelpBubbles();
    document.documentElement.classList.remove("has-cost-map");
  });
  dialog.addEventListener("click", closeHelpBubbles);
  $("[data-close-cost-map]").addEventListener("click", () => dialog.close());
  $("#cost-map-collapse").addEventListener("click", () => togglePanel($("#cost-map-panel").classList.contains("is-collapsed")));
  $("#cost-map-search-submit").addEventListener("click", () => search(true));
  $("#cost-map-people").addEventListener("change", ({ target }) => {
    const number = Math.round(Number(target.value));
    const value = Number.isFinite(number) ? number > 0 ? Math.max(50, Math.min(20000, number)) : 0 : 1000;
    target.value = value;
    ownPeople = value === Plan.getPeople().people ? null : value;
    compute();
  });
  $("#cost-map-change").addEventListener("click", () => dialog.close());
  $("#cost-map-open-file").addEventListener("click", () => $("#cost-map-import").click());
  dialog.querySelectorAll(".cost-map-group-head").forEach(bindGroup);
  for (const button of dialog.querySelectorAll("[data-ranking]")) button.addEventListener("click", () => {
    ranking = button.dataset.ranking;
    renderTopicRanking();
  });
  // Klepnutí kamkoli vedle zavře výběr barvy; Escape zavře nejdřív jej, pak okénko a až potom mapu.
  dialog.addEventListener("pointerdown", ({ target }) => closeColors(target), true);
  dialog.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    const hasColor = closeColors();
    if (!hasColor && !$('[data-open][aria-expanded="true"]')) return;
    event.preventDefault();
    if (!hasColor) openWindow(null);
  });
  $("#cost-map-unify").addEventListener("change", ({ target }) => {
    unify = target.checked;
    remember(UNIFY_KEY, { on: unify });
    if (!result) return;
    renderLook();
    applyScope();
    renderResult();
  });
  busy("#cost-map-print", openPrint);
  busy("#cost-map-save", saveMap);
  busy("#cost-map-chart-png", exportChart);
  busy("#cost-map-csv", exportTable);
  busy("#cost-map-file", async () => download(new Blob([await pack(result)], { type: "application/json" }), "cenova-mapa.json"));
  $("#cost-map-import").addEventListener("change", async ({ target }) => {
    const [file] = target.files;
    if (file) await loadText(await file.text(), file.name.replace(/\.cenova-mapa\.json$|\.json$/i, ""));
    target.value = "";
  });
  new MutationObserver(() => {
    if (!dialog.open || !map) return;
    renderLook();
    if (result) renderResult();
    else applyLook();
  }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  renderUnify();

  /** Uložené mapy jako obrázky pro vlastní vrstvy v analýze území. */
  async function listOverlays() {
    const maps = await useStore("readonly", (store) => store.getAll()).catch(() => []);
    return maps.sort((first, second) => second.created.localeCompare(first.created))
      .map(({ id, name, about, gradient, overlay, legend }) => ({ id, name, about, gradient, overlay: overlay || null,
        legend: legend || { title: name, unit: about || "", gradient, ticks: [], ends: ["", ""] } }));
  }

  window.CostMap = { open, listOverlays, get layers() { return ownLayers; }, compute, pack, unpack, setScope, setTopic, setView, changeLook, loadText, openPrint,
    get result() { return result; }, get values() { return values; }, get shown() { return shownMap; }, get map() { return map; } };
})();
