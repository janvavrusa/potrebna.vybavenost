/*
 * Cenová mapa: výpočetní jádro. Celá funkce běží ve vlákně na pozadí (Web Worker),
 * do kterého ji cost-map.js vloží jako text; jinak by ji prohlížeč při otevření
 * aplikace ze souboru nepustil. Nesmí proto používat nic z okolní stránky.
 *
 * Postup: území je pole po 25 metrech. Od každého zařízení se po cestách šíří vlna
 * a zapisuje, kam zařízení dosáhne. Všechny body mapy se tak spočítají najednou
 * a jemnější mapa skoro nic nestojí.
 */
window.CostMapCore = function costMapCore(scope) {
  "use strict";

  const STRAIGHT = 5;
  const DIAGONAL = 7;
  const FULL = 200; // pokrytí se ukládá v půlprocentech
  let field = null;

  function readVarint(text) {
    const bytes = Uint8Array.from(atob(text), (char) => char.charCodeAt(0));
    const values = [];
    for (let position = 0, value = 0, scale = 1; position < bytes.length; position++) {
      value += (bytes[position] & 127) * scale;
      scale *= 128;
      if (bytes[position] < 128) {
        values.push(value);
        value = 0;
        scale = 1;
      }
    }
    return values;
  }

  function decode(data) {
    const size = data.columns * data.rows;
    const walk = new Uint8Array(size);
    const unit = new Uint8Array(size);
    const runs = readVarint(data.walk);
    for (let index = 0, run = 0; run < runs.length; run += 2) {
      index += runs[run];
      walk.fill(1, index, index + runs[run + 1]);
      index += runs[run + 1];
    }
    const pairs = readVarint(data.homes);
    const homes = new Int32Array(pairs.length / 2);
    const people = new Float32Array(homes.length);
    for (let entry = 0, index = 0; entry < homes.length; entry++) {
      index += pairs[entry * 2];
      homes[entry] = index;
      people[entry] = pairs[entry * 2 + 1] / 10;
    }
    const stripes = readVarint(data.units);
    for (let index = 0, run = 0; run < stripes.length; run += 2) {
      unit.fill(stripes[run], index, index + stripes[run + 1]);
      index += stripes[run + 1];
    }
    return { ...data, size, walk, unit, homes, people, walkNear: null, homeNear: null,
      seen: new Int32Array(size), queued: new Int32Array(size), shortest: new Uint16Array(size), stamp: 0, known: new Map() };
  }

  /**
   * Šíření vlny od zdrojů v pořadí skutečné délky cesty. Krok rovně 5, šikmo 7 dílků
   * na pole 25 m. visit(pole, délka, zdroj) se zavolá pro každé pole právě jednou.
   */
  function spread(sources, meters, isOpen, visit) {
    const { columns, rows, cell, seen, queued, shortest } = field;
    const limit = Math.floor(meters / cell * STRAIGHT);
    const stamp = ++field.stamp;
    const buckets = Array.from({ length: DIAGONAL + 1 }, () => []);
    const owners = Array.from({ length: DIAGONAL + 1 }, () => []);
    sources.forEach((source, index) => {
      if (source < 0) return;
      buckets[0].push(source);
      owners[0].push(index);
    });
    let waiting = buckets[0].length;
    for (let length = 0; length <= limit && waiting; length++) {
      const slot = length % (DIAGONAL + 1);
      const cells = buckets[slot];
      const from = owners[slot];
      for (let position = 0; position < cells.length; position++) {
        const index = cells[position];
        if (seen[index] === stamp) continue;
        seen[index] = stamp;
        const owner = from[position];
        visit(index, length, owner);
        const column = index % columns;
        const row = (index - column) / columns;
        for (let dy = -1; dy <= 1; dy++) {
          if (row + dy < 0 || row + dy >= rows) continue;
          for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dy || column + dx < 0 || column + dx >= columns) continue;
            const next = index + dy * columns + dx;
            if (seen[next] === stamp || isOpen && !isOpen[next]) continue;
            const total = length + (dx && dy ? DIAGONAL : STRAIGHT);
            // Do fronty jen s kratší cestou, než jakou už pole má.
            if (queued[next] === stamp && shortest[next] <= total) continue;
            queued[next] = stamp;
            shortest[next] = total;
            const target = total % (DIAGONAL + 1);
            buckets[target].push(next);
            owners[target].push(owner);
            waiting += 1;
          }
        }
      }
      waiting -= cells.length;
      buckets[slot] = [];
      owners[slot] = [];
    }
  }

  /** Nejbližší pole cesty a vzdálenost od nejbližšího obydleného domu pro celé území. */
  function prepareNear() {
    if (field.walkNear) return;
    const { size, walk, homes } = field;
    const paths = [];
    for (let index = 0; index < size; index++) if (walk[index]) paths.push(index);
    const walkNear = new Int32Array(size).fill(-1);
    spread(paths, 1500, null, (index, length, owner) => { walkNear[index] = paths[owner]; });
    const homeNear = new Uint8Array(size).fill(255);
    spread(Array.from(homes), 6000, null, (index, length) => {
      homeNear[index] = Math.min(254, Math.round(length / STRAIGHT));
    });
    // Více domů se připojí ke stejnému poli cesty, proto seznam podle pole.
    const order = Array.from(homes, (home, index) => index).sort((first, second) =>
      walkNear[homes[first]] - walkNear[homes[second]]);
    const firstHome = new Map();
    order.forEach((home, position) => {
      const at = walkNear[homes[home]];
      if (at >= 0 && !firstHome.has(at)) firstHome.set(at, position);
    });
    Object.assign(field, { walkNear, homeNear, order, firstHome });
  }

  function forHomesAt(cell, callback) {
    const start = field.firstHome.get(cell);
    if (start === undefined) return;
    for (let position = start; position < field.order.length; position++) {
      const home = field.order[position];
      if (field.walkNear[field.homes[home]] !== cell) return;
      callback(home);
    }
  }

  /**
   * Volná místa zařízení. Každý dnešní dům rozdělí svou potřebu mezi zařízení v dosahu
   * podle jejich velikosti; když v dosahu žádné není, vezme nejbližší. Co zařízení
   * zbude, je k dispozici nové výstavbě.
   */
  function findSpare(group, tick) {
    const { unit, homes, people, walkNear } = field;
    const places = group.places;
    const starts = places.map(([cell]) => walkNear[cell]);
    const reached = places.map(() => []);
    const offered = new Float64Array(homes.length);
    const farthest = Math.max(...group.reach);
    places.forEach(([, capacity], place) => {
      if (starts[place] >= 0 && capacity > 0) {
        spread([starts[place]], farthest, field.walk, (cell, length) => {
          const meters = length * field.cell / STRAIGHT;
          if (!field.firstHome.has(cell)) return;
          forHomesAt(cell, (home) => {
            if (meters > group.reach[unit[homes[home]]]) return;
            reached[place].push(home);
            offered[home] += capacity;
          });
        });
      }
      tick(1);
    });
    const nearest = new Int32Array(homes.length).fill(-1);
    const active = starts.map((start, place) => places[place][1] > 0 ? start : -1);
    spread(active, 20000, field.walk, (cell, length, owner) => forHomesAt(cell, (home) => { nearest[home] = owner; }));
    const load = new Float64Array(places.length);
    places.forEach(([, capacity], place) => {
      for (const home of reached[place]) load[place] += people[home] * group.perPerson * capacity / offered[home];
    });
    homes.forEach((home, index) => {
      if (!offered[index] && nearest[index] >= 0) load[nearest[index]] += people[index] * group.perPerson;
    });
    const spare = places.map(([, capacity], place) => Math.max(0, capacity - load[place]));
    // Jak jsou na tom dnešní obyvatelé: místo mají, pokud je zařízení v dosahu a kapacita všem stačí.
    const served = new Float32Array(homes.length);
    places.forEach(([, capacity], place) => {
      const enough = load[place] > capacity ? capacity / load[place] : 1;
      for (const home of reached[place]) served[home] += enough * capacity / offered[home];
    });
    return { starts, spare, load, farthest, served };
  }

  /** Kolik volných míst má nová výstavba v dosahu každého pole cesty. */
  function spreadSpare(group, found, tick) {
    const available = new Float32Array(field.size);
    const { unit } = field;
    found.starts.forEach((start, place) => {
      if (start >= 0 && found.spare[place] > 0) {
        const spare = found.spare[place];
        spread([start], found.farthest, field.walk, (cell, length) => {
          if (length * field.cell / STRAIGHT <= group.reach[unit[cell]]) available[cell] += spare;
        });
      }
      tick(1);
    });
    return available;
  }

  function run(job) {
    const started = Date.now();
    const preparing = field.walkNear ? 1 : 250;
    const total = preparing + job.groups.reduce((sum, group) => sum + group.places.length * (group.perPerson ? 2 : 0) + 8, 0) + 40;
    let done = 0;
    let reported = 0;
    const tick = (amount, label) => {
      done += amount;
      if (!label && Date.now() - reported < 80) return;
      reported = Date.now();
      scope.postMessage({ type: "progress", id: job.id, done: done / total, label, elapsed: reported - started });
    };
    tick(0, "Připravuji cesty a domy");
    prepareNear();
    tick(preparing);

    const { columns, rows, cell, unit, walk, walkNear, homeNear } = field;
    const step = Math.max(1, Math.round(job.step / cell));
    const width = Math.ceil(columns / step);
    const height = Math.ceil(rows / step);
    const mapUnit = new Uint8Array(width * height);
    const mapHome = new Uint8Array(width * height).fill(255);
    const coverage = {};
    const homesServed = {};
    const summary = {};

    // Která pole 25 m rozhodují o voxelu: všechny cesty uvnitř, nebo jen jeho střed.
    const samples = new Array(width * height);
    let points = 0;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const middle = Math.min(rows - 1, y * step + (step >> 1)) * columns + Math.min(columns - 1, x * step + (step >> 1));
      const own = unit[middle];
      const index = y * width + x;
      if (!own || !job.units[own]) continue;
      mapUnit[index] = own;
      let list = null;
      if (job.method === "voxel" && step > 1) {
        for (let dy = 0; dy < step; dy++) for (let dx = 0; dx < step; dx++) {
          const row = y * step + dy;
          const column = x * step + dx;
          if (row >= rows || column >= columns) continue;
          const at = row * columns + column;
          if (homeNear[at] < mapHome[index]) mapHome[index] = homeNear[at];
          if (walk[at] && unit[at] === own) (list ||= []).push(at);
        }
      } else mapHome[index] = homeNear[middle];
      if (!list) list = walkNear[middle] >= 0 ? [walkNear[middle]] : [];
      samples[index] = list;
      points += 1;
    }

    for (const group of job.groups) {
      tick(0, group.label);
      // Vlny závisí jen na zařízeních a dosahu. Jiná přesnost nebo území je použije znovu.
      const identity = JSON.stringify([group.key, group.perPerson, group.reach, group.places]);
      const known = field.known.get(group.key);
      let available = known?.identity === identity ? known.available : null;
      let served = available ? known.served : null;
      if (available) {
        summary[group.key] = known.summary;
        tick(group.perPerson ? group.places.length * 2 : 0);
      } else if (group.perPerson) {
        const found = findSpare(group, tick);
        available = spreadSpare(group, found, tick);
        served = found.served;
        summary[group.key] = { places: group.places.length,
          capacity: Math.round(group.places.reduce((sum, [, capacity]) => sum + capacity, 0)),
          spare: Math.round(found.spare.reduce((sum, value) => sum + value, 0)) };
      } else {
        available = new Float32Array(field.size);
        spread(group.places.map(([place]) => walkNear[place]), Math.max(...group.reach), walk, (at, length) => {
          if (length * cell / STRAIGHT <= group.reach[unit[at]]) available[at] = 1;
        });
        served = Float32Array.from(field.homes, (home) => available[walkNear[home]] || 0);
        summary[group.key] = { places: group.places.length };
      }
      field.known.set(group.key, { identity, available, served, summary: summary[group.key] });
      for (const item of group.items) {
        const result = new Uint8Array(width * height);
        for (let index = 0; index < samples.length; index++) {
          const list = samples[index];
          if (!list?.length) continue;
          let sum = 0;
          for (const at of list) sum += Math.min(1, available[at] / item.need);
          result[index] = Math.round(sum / list.length * FULL);
        }
        coverage[item.key] = result;
        homesServed[item.key] = Uint8Array.from(served, (value) => Math.round(value * FULL));
      }
      tick(8);
    }
    tick(0, "Skládám mapu");
    scope.postMessage({ type: "result", id: job.id, elapsed: Date.now() - started, points,
      grid: { columns: width, rows: height, step: step * cell }, unit: mapUnit, home: mapHome, coverage, served: homesServed, summary },
    [mapUnit.buffer, mapHome.buffer, ...Object.values(coverage).map((values) => values.buffer),
      ...Object.values(homesServed).map((values) => values.buffer)]);
  }

  scope.onmessage = ({ data }) => {
    try {
      if (data.type === "init") {
        field = decode(data.data);
        scope.postMessage({ type: "ready" });
      } else if (data.type === "run") run(data.job);
    } catch (error) {
      scope.postMessage({ type: "error", message: String(error?.message || error) });
    }
  };
};
