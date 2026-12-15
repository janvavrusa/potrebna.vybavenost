/* Zdroj objektů OpenStreetMap pro mapu.
 *
 * Uvnitř okresů Brno-město a Brno-venkov čte místní dlaždice ze složky
 * osm-data (build_osm_local_data.py) a údaje o jednotlivých domech ze složky
 * building-data (build_building_database.py). Jen mimo ně se ptá veřejných serverů
 * Overpass. Mapa vložená ze souboru nesmí číst disk sama, proto si dlaždice
 * vyžádá od hlavní aplikace.
 */
(() => {
  "use strict";

  const manifest = window.osmLocalManifest;
  const houseManifest = window.buildingManifest;
  const overpassEndpoints = [
    "https://overpass-api.de/api/interpreter",
    "https://maps.vk.com/osm/tools/overpass/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://overpass.osm.ch/api/interpreter",
  ];
  const liveRequestTimeoutMs = 15000;
  const tileTimeoutMs = 20000;
  const coverage = new Set(manifest?.coverage || []);
  const availableTiles = Object.fromEntries(
    Object.entries(manifest?.tiles || {}).map(([kind, keys]) => [kind, new Set(keys)])
  );
  const pendingTiles = new Map();
  const tileCache = new Map();
  const cacheLimit = 60;

  function abortError() {
    return new DOMException("Načítání bylo přerušeno.", "AbortError");
  }

  function settleTile(key, records, error) {
    const pending = pendingTiles.get(key);
    if (!pending) return;
    pendingTiles.delete(key);
    window.clearTimeout(pending.timeout);
    if (error) pending.reject(error);
    else pending.resolve(records);
  }

  window.receiveOsmTile = (key, records) => settleTile(key, records, null);
  window.addEventListener("message", event => {
    if (event.source !== window.parent || event.data?.source !== "nearby-analysis-host"
      || event.data.type !== "osm-tile") return;
    if (Array.isArray(event.data.records)) settleTile(event.data.key, event.data.records, null);
    else settleTile(event.data.key, null, new Error("Místní data OSM se nepodařilo načíst."));
  });

  function tileFile(key) {
    return (key.startsWith("houses_") ? "building-data/" : "osm-data/") + key + ".js";
  }

  function requestTileFromHost(key) {
    window.parent.postMessage({source:"nearby-analysis-map", type:"osm-tile-request", key}, "*");
  }

  function requestTileDirectly(key) {
    const script = document.createElement("script");
    script.src = tileFile(key);
    script.async = true;
    script.onload = () => script.remove();
    script.onerror = () => {
      script.remove();
      if (window.parent !== window) requestTileFromHost(key);
      else settleTile(key, null, new Error("Místní data chybí: " + tileFile(key)));
    };
    document.head.append(script);
  }

  function loadTile(key) {
    if (tileCache.has(key)) return tileCache.get(key);
    const promise = new Promise((resolve, reject) => {
      pendingTiles.set(key, {
        resolve,
        reject,
        timeout:window.setTimeout(() => settleTile(
          key, null, new Error("Místní data OSM se nenačetla včas.")
        ), tileTimeoutMs),
      });
      if (window.location.protocol === "file:" && window.parent !== window) {
        requestTileFromHost(key);
      } else {
        requestTileDirectly(key);
      }
    });
    tileCache.set(key, promise);
    promise.catch(() => tileCache.delete(key));
    if (tileCache.size > cacheLimit) tileCache.delete(tileCache.keys().next().value);
    return promise;
  }

  function tileColumn(longitude) {
    return Math.floor(longitude / manifest.tileLon);
  }

  function tileRow(latitude) {
    return Math.floor(latitude / manifest.tileLat);
  }

  function decodePoint(record) {
    const [type, id, lat, lon, tags, area = 0] = record;
    return {type, id, lat, lon, center:{lat, lon}, tags, area_m2:area};
  }

  function decodeGeometry(record) {
    const [id, tags, values] = record;
    const geometry = [];
    let lat = 0;
    let lon = 0;
    for (let index = 0; index < values.length; index += 2) {
      lat += values[index];
      lon += values[index + 1];
      geometry.push({lat:lat / manifest.scale, lon:lon / manifest.scale});
    }
    return geometry.length === 1
      ? {type:"node", id, tags, ...geometry[0]}
      : {type:"way", id, tags, geometry};
  }

  function recordTouchesBox(kind, record, box) {
    if (kind === "poi") {
      return record[2] >= box.south && record[2] <= box.north
        && record[3] >= box.west && record[3] <= box.east;
    }
    const values = record[2];
    let lat = 0;
    let lon = 0;
    let south = Infinity;
    let west = Infinity;
    let north = -Infinity;
    let east = -Infinity;
    for (let index = 0; index < values.length; index += 2) {
      lat += values[index];
      lon += values[index + 1];
      if (lat < south) south = lat;
      if (lat > north) north = lat;
      if (lon < west) west = lon;
      if (lon > east) east = lon;
    }
    return south <= box.north * manifest.scale && north >= box.south * manifest.scale
      && west <= box.east * manifest.scale && east >= box.west * manifest.scale;
  }

  /** Vybraná plocha leží celá v okresech, pro které jsou místní data úplná. */
  function coversAreas(areas) {
    return coverage.size > 0 && areas.length > 0 && areas.every(area =>
      area.every(([latitude, longitude]) =>
        coverage.has(tileColumn(longitude) + "_" + tileRow(latitude)))
    );
  }

  async function loadLocal(kind, boxes, {signal, onProgress = () => {}, accept = () => true} = {}) {
    if (!manifest) throw new Error("Místní data OSM nejsou součástí mapy.");
    const keys = new Set();
    boxes.forEach(box => {
      for (let row = tileRow(box.south); row <= tileRow(box.north); row++) {
        for (let column = tileColumn(box.west); column <= tileColumn(box.east); column++) {
          const tile = column + "_" + row;
          if (availableTiles[kind]?.has(tile)) keys.add(tile);
        }
      }
    });
    const elements = [];
    const seen = new Set();
    let completedTiles = 0;
    const report = () => onProgress({
      receivedBytes:0, totalBytes:0, completedTiles, tileCount:keys.size,
    });
    report();
    await Promise.all([...keys].map(async tile => {
      const records = await loadTile(kind + "_" + tile);
      if (signal?.aborted) throw abortError();
      for (const record of records) {
        const identity = kind === "poi" ? record[0] + record[1] : record[0];
        if (seen.has(identity) || !boxes.some(box => recordTouchesBox(kind, record, box))) continue;
        seen.add(identity);
        const element = kind === "poi" ? decodePoint(record) : decodeGeometry(record);
        if (accept(element)) elements.push(element);
      }
      completedTiles++;
      report();
      await new Promise(resolve => window.setTimeout(resolve, 0));
      if (signal?.aborted) throw abortError();
    }));
    return elements;
  }

  const houseCoverage = new Set(houseManifest?.coverage || []);
  const houseTiles = new Set(houseManifest?.tiles || []);

  function decodeRing(values) {
    const ring = [];
    let lat = 0;
    let lon = 0;
    for (let index = 0; index < values.length; index += 2) {
      lat += values[index];
      lon += values[index + 1];
      ring.push([lon / houseManifest.scale, lat / houseManifest.scale]);
    }
    ring.push([...ring[0]]);
    return ring;
  }

  /** Hranice obcí a městských částí podle RÚIAN: {code, name, ring:[[šířka, délka]]}. */
  window.administrativeAreas = (houseManifest?.areas || []).map(([code, name, values]) => ({
    code, name, ring:decodeRing(values).slice(0, -1).map(([lon, lat]) => [lat, lon]),
  }));

  function decodeHouse(record) {
    const [code, rings, use, useSource, storeys, storeySource, height, flats, residents,
      parking, stalls, parkingSource, year] = record;
    return {
      code:code || null,
      geometry:{type:"Polygon", coordinates:rings.map(decodeRing)},
      use, useSource, storeys, storeySource, height:height / 10, flats,
      residents:residents / 10, parking, stalls, parkingSource, year,
    };
  }

  /**
   * Načte databázi domů pro vybrané plochy. Pole complete říká, zda leží celé
   * v okresech, které databáze pokrývá; jinak je potřeba doplnit OpenStreetMap.
   */
  window.loadLocalHouses = async ({areas, boxes, signal}) => {
    if (!houseManifest) return {houses:[], complete:false};
    const column = longitude => Math.floor(longitude / houseManifest.tileLon);
    const row = latitude => Math.floor(latitude / houseManifest.tileLat);
    const keys = new Set();
    boxes.forEach(box => {
      for (let y = row(box.south); y <= row(box.north); y++) {
        for (let x = column(box.west); x <= column(box.east); x++) {
          if (houseTiles.has(x + "_" + y)) keys.add(x + "_" + y);
        }
      }
    });
    const scale = houseManifest.scale;
    const houses = [];
    let failed = 0;
    await Promise.all([...keys].map(async key => {
      let records;
      try {
        records = await loadTile("houses_" + key);
      } catch (error) {
        console.error("Databázi domů se nepodařilo načíst.", error);
        failed++;
        return;
      }
      if (signal?.aborted) throw abortError();
      for (const record of records) {
        const latitude = record[1][0][0] / scale;
        const longitude = record[1][0][1] / scale;
        // Dům je v dlaždici podle prvního bodu obrysu; přesah hranice řeší rezerva.
        if (boxes.some(box => latitude >= box.south - .001 && latitude <= box.north + .001
          && longitude >= box.west - .0015 && longitude <= box.east + .0015)) {
          houses.push(decodeHouse(record));
        }
      }
      await new Promise(resolve => window.setTimeout(resolve, 0));
    }));
    if (signal?.aborted) throw abortError();
    return {
      houses,
      complete:failed === 0 && areas.every(area => area.every(([latitude, longitude]) =>
        houseCoverage.has(column(longitude) + "_" + row(latitude)))),
    };
  };

  function readOverpassElements(response) {
    if (response?.error) {
      throw new Error("OpenStreetMap: " + String(response.error).slice(0, 180));
    }
    if (response?.remark) {
      throw new Error("Overpass: " + String(response.remark).slice(0, 180));
    }
    if (!Array.isArray(response?.elements)) {
      throw new Error("Overpass nevrátil seznam objektů.");
    }
    const timestamp = response.osm3s?.timestamp_osm_base;
    const timestampMs = /^\d{4}-\d{2}-\d{2}T/.test(String(timestamp))
      ? Date.parse(timestamp) : NaN;
    if (!Number.isFinite(timestampMs)) {
      throw new Error("Overpass vrátil neplatnou časovou značku dat OSM.");
    }
    const ageMs = Date.now() - timestampMs;
    if (ageMs < -5 * 60 * 1000 || ageMs > 7 * 24 * 60 * 60 * 1000) {
      throw new Error("Overpass vrátil zastaralá data OSM.");
    }
    return response.elements;
  }

  async function postOverpassQuery(endpoint, query, signal) {
    const controller = new AbortController();
    const abortFromCaller = () => controller.abort();
    if (signal?.aborted) controller.abort();
    else signal?.addEventListener("abort", abortFromCaller, {once:true});
    const timeout = window.setTimeout(() => controller.abort(), liveRequestTimeoutMs);
    try {
      const response = await fetch(endpoint, {
        method:"POST",
        headers:{
          "Content-Type":"application/x-www-form-urlencoded;charset=UTF-8",
          "Accept":"application/json",
        },
        body:"data=" + encodeURIComponent(query),
        signal:controller.signal,
      });
      const text = await response.text();
      if (!response.ok) throw new Error("HTTP " + response.status);
      let payload;
      try {
        payload = JSON.parse(text);
      } catch {
        throw new Error("odpověď není platný JSON");
      }
      return readOverpassElements(payload);
    } catch (error) {
      if (signal?.aborted) throw abortError();
      if (error.name === "AbortError") throw new Error("server neodpověděl včas");
      throw error;
    } finally {
      window.clearTimeout(timeout);
      signal?.removeEventListener("abort", abortFromCaller);
    }
  }

  async function loadLive(queries, {signal, onProgress = () => {}} = {}) {
    const responses = new Array(queries.length);
    const failures = [];
    // Server, který právě odpověděl správně, se pro další dlaždice zkusí první.
    const endpoints = [...overpassEndpoints];
    let nextQuery = 0;
    let completedTiles = 0;
    const report = () => onProgress({
      receivedBytes:0, totalBytes:0, completedTiles, tileCount:queries.length,
    });
    report();
    await Promise.all(Array.from({length:Math.min(2, queries.length)}, async () => {
      while (nextQuery < queries.length) {
        const index = nextQuery++;
        const errors = [];
        for (const endpoint of [...endpoints]) {
          try {
            responses[index] = await postOverpassQuery(endpoint, queries[index], signal);
            endpoints.splice(endpoints.indexOf(endpoint), 1);
            endpoints.unshift(endpoint);
            break;
          } catch (error) {
            if (signal?.aborted) throw error;
            errors.push(new URL(endpoint).hostname + ": " + error.message);
          }
        }
        if (!responses[index]) failures.push(new Error(errors.join(" | ")));
        completedTiles++;
        report();
      }
    }));
    return {elements:responses.flatMap(response => response || []), failures};
  }

  /**
   * Načte objekty pro vybrané plochy.
   * Vrací {elements, source:"local"|"live"|"partial-local", failedTiles, tileCount}.
   */
  window.loadOsmElements = async ({
    kind, areas, boxes, buildQueries, signal, onProgress, accept,
  }) => {
    let localError = null;
    if (coversAreas(areas)) {
      try {
        const elements = await loadLocal(kind, boxes, {signal, onProgress, accept});
        return {elements, source:"local", failedTiles:0, tileCount:boxes.length};
      } catch (error) {
        if (signal?.aborted) throw error;
        localError = error;
        console.error("Místní data OSM nejsou dostupná, zkouším veřejný server.", error);
      }
    }
    const queries = buildQueries();
    const live = await loadLive(queries, {signal, onProgress});
    if (!live.failures.length) {
      return {elements:live.elements, source:"live", failedTiles:0, tileCount:queries.length};
    }
    // Za hranicí okresů mohou místní data chybět, vždy jsou ale lepší než nic.
    let partial = [];
    if (!localError && manifest) {
      try {
        partial = await loadLocal(kind, boxes, {signal, accept});
      } catch (error) {
        if (signal?.aborted) throw error;
      }
    }
    if (!live.elements.length && !partial.length) {
      console.error("Veřejné servery OpenStreetMap: " + live.failures[0].message);
      throw new Error(localError
        ? "místní data OpenStreetMap se nenačetla a veřejné servery neodpovídají."
        : "veřejné servery OpenStreetMap neodpovídají. Místní data pokrývají jen okresy "
          + "Brno-město a Brno-venkov.");
    }
    return {
      elements:[...live.elements, ...partial],
      source:"partial-local",
      failedTiles:live.failures.length,
      tileCount:queries.length,
    };
  };
  window.osmLocalDataDate = manifest
    ? new Date(manifest.timestamp).toLocaleDateString("cs-CZ") : "";
})();
