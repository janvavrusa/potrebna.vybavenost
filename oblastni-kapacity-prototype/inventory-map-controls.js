(() => {
  "use strict";

  const map = window.inventoryMap;
  const payload = window.inventoryPayload;
  const inventoryPanel = document.querySelector(".inventory");
  const collapseButton = document.querySelector("#inventory-collapse");
  const status = document.querySelector("#inventory-status");
  const placeInput = document.querySelector("#place-search");
  const placeButton = document.querySelector("#place-search-submit");
  const refreshButton = document.querySelector("#refresh-inventory");
  const areaEditor = document.querySelector("#area-editor-window");
  const areaEditorOpen = document.querySelector("#area-editor-open");
  const areaEditorClose = document.querySelector("#area-editor-close");
  const areaEditorList = document.querySelector("#area-editor-list");
  const areaEditorEmpty = document.querySelector("#area-editor-empty");
  const areaAddButton = document.querySelector("#area-editor-add");
  const overpassEndpoint = "https://ovp.dresel.systems/api/interpreter";
  const geocoderEndpoint = "https://photon.komoot.io/api/";
  let catalogPromise;
  let drawing = false;
  let draftPoints = [];
  let draftLayer = null;
  let searchController = null;
  let refreshController = null;
  let operationId = 0;

  if (!map || !payload || !inventoryPanel || !collapseButton || !status
    || !placeInput || !placeButton || !refreshButton || !areaEditor
    || !areaEditorOpen || !areaEditorClose || !areaEditorList
    || !areaEditorEmpty || !areaAddButton) {
    console.error("Ovládání dynamického vyhledávače se nepodařilo inicializovat.");
    return;
  }

  function setStatus(message, isError = false) {
    status.textContent = message;
    status.classList.toggle("is-error", isError);
  }

  function setInventoryCollapsed(collapsed) {
    if (collapsed) {
      inventoryPanel.dataset.expandedWidth = inventoryPanel.style.width
        || inventoryPanel.getBoundingClientRect().width + "px";
      inventoryPanel.style.width = "min(240px, calc(100% - 24px))";
      inventoryPanel.style.minWidth = "0";
    } else if (inventoryPanel.dataset.expandedWidth) {
      inventoryPanel.style.width = inventoryPanel.dataset.expandedWidth;
      inventoryPanel.style.removeProperty("min-width");
    }
    inventoryPanel.classList.toggle("is-collapsed", collapsed);
    collapseButton.setAttribute("aria-expanded", String(!collapsed));
    collapseButton.setAttribute("aria-label", `${collapsed ? "Rozbalit" : "Sbalit"} Dynamický vyhledávač vybaveností`);
    collapseButton.title = collapsed ? "Rozbalit vyhledávač" : "Sbalit vyhledávač";
    collapseButton.textContent = collapsed ? "＋" : "−";
    window.requestAnimationFrame(() => window.fitInventoryAreaToLeft?.());
  }

  collapseButton.addEventListener("click", () => {
    setInventoryCollapsed(!inventoryPanel.classList.contains("is-collapsed"));
  });

  async function fetchJson(url, options = {}, timeoutMs = 30000) {
    const controller = new AbortController();
    const externalSignal = options.signal;
    const abortFromCaller = () => controller.abort();
    if (externalSignal?.aborted) controller.abort();
    else externalSignal?.addEventListener("abort", abortFromCaller, {once:true});
    const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      const requestOptions = {...options};
      delete requestOptions.signal;
      requestOptions.signal = controller.signal;
      const response = await fetch(url, requestOptions);
      if (!response.ok) {
        const detail = (await response.text()).replace(/\s+/g, " ").trim().slice(0, 180);
        throw new Error("Služba vrátila HTTP " + response.status
          + (detail ? ": " + detail : "") + ".");
      }
      return await response.json();
    } finally {
      window.clearTimeout(timeout);
      externalSignal?.removeEventListener("abort", abortFromCaller);
    }
  }

  function loadCatalog() {
    if (!catalogPromise) {
      catalogPromise = fetchJson("./equipment_catalog.json")
        .then(catalog => {
          if (!Array.isArray(catalog.items) || catalog.items.length !== catalog.item_count) {
            throw new Error("Katalog vybaveností nemá očekávaný formát.");
          }
          return catalog.items;
        })
        .catch(error => {
          catalogPromise = null;
          throw error;
        });
    }
    return catalogPromise;
  }

  function displayPlace(properties) {
    return [
      properties.name,
      properties.city,
      properties.state,
      properties.country
    ].filter((part, index, parts) => part && parts.indexOf(part) === index).join(", ");
  }

  function placeBoundary(latitude, longitude, radiusMeters = 1000) {
    const latitudeDelta = radiusMeters / 111320;
    const longitudeDelta = radiusMeters / (111320 * Math.max(0.01, Math.cos(latitude * Math.PI / 180)));
    return [
      [latitude - latitudeDelta, longitude - longitudeDelta],
      [latitude - latitudeDelta, longitude + longitudeDelta],
      [latitude + latitudeDelta, longitude + longitudeDelta],
      [latitude + latitudeDelta, longitude - longitudeDelta]
    ];
  }

  function cancelAreaDrawing() {
    if (draftLayer) {
      map.removeLayer(draftLayer);
      draftLayer = null;
    }
    draftPoints = [];
    drawing = false;
    areaAddButton.classList.remove("is-active");
    areaAddButton.innerHTML = "<span class=\"map-icon-button\" aria-hidden=\"true\"><svg viewBox=\"0 0 24 24\"><path d=\"M12 5v14M5 12h14\"/></svg></span><span>Přidat hranici</span>";
    map.doubleClickZoom.enable();
  }

  function refreshAreaEditor() {
    const areas = window.inventoryAreas;
    areaEditorList.replaceChildren();
    areaEditorEmpty.hidden = areas.length > 0;
    refreshButton.disabled = areas.length === 0;
    areas.forEach((points, index) => {
      const row = document.createElement("div");
      row.className = "area-editor-row";
      const name = document.createElement("div");
      name.className = "area-editor-name";
      name.append(document.createTextNode(`Hranice ${index + 1}`));
      const kind = document.createElement("span");
      kind.className = "area-editor-kind";
      const areaKind = window.inventoryAreaMetadata[index]?.kind;
      kind.textContent = areaKind === "original" ? "Původní hranice"
        : areaKind === "place" ? "Hranice vyhledaného místa" : "Přidaná hranice";
      name.append(kind);
      const removeButton = document.createElement("button");
      removeButton.type = "button";
      removeButton.className = "map-icon-button area-editor-remove";
      removeButton.setAttribute("aria-label", `Odebrat hranici ${index + 1}`);
      removeButton.title = `Odebrat hranici ${index + 1}`;
      removeButton.innerHTML = "<svg aria-hidden=\"true\" viewBox=\"0 0 24 24\"><path d=\"M5 12h14\"/></svg>";
      removeButton.addEventListener("click", () => {
        if (!window.removeInventoryArea(points)) return;
        setStatus(`Hranice ${index + 1} byla odebrána.`);
      });
      row.append(name, removeButton);
      areaEditorList.append(row);
    });
  }
  window.refreshInventoryAreaEditor = refreshAreaEditor;
  refreshAreaEditor();
  setInventoryCollapsed(true);

  function setAreaEditorOpen(open) {
    if (open && !areaEditor.open) {
      areaEditor.show();
      refreshAreaEditor();
    } else if (!open && areaEditor.open) {
      cancelAreaDrawing();
      areaEditor.close();
    }
    const isOpen = areaEditor.open;
    areaEditorOpen.setAttribute("aria-expanded", String(isOpen));
    areaEditorOpen.setAttribute("aria-label", `${isOpen ? "Zavřít" : "Upravit"} území analýzy`);
    areaEditorOpen.title = `${isOpen ? "Zavřít" : "Upravit"} území analýzy`;
  }
  areaEditorOpen.addEventListener("click", () => setAreaEditorOpen(!areaEditor.open));
  areaEditorClose.addEventListener("click", () => {
    setAreaEditorOpen(false);
  });
  areaEditor.addEventListener("cancel", cancelAreaDrawing);
  areaEditor.addEventListener("close", () => {
    areaEditorOpen.setAttribute("aria-expanded", "false");
    areaEditorOpen.setAttribute("aria-label", "Upravit území analýzy");
    areaEditorOpen.title = "Upravit území analýzy";
  });

  async function searchPlace() {
    if (placeButton.disabled) return;
    const query = placeInput.value.trim();
    if (!query) {
      setStatus("Zadejte název obce, adresu nebo jiné místo.", true);
      placeInput.focus();
      return;
    }
    const requestId = ++operationId;
    refreshController?.abort();
    searchController = new AbortController();
    const controller = searchController;
    placeButton.disabled = true;
    refreshButton.disabled = true;
    placeInput.disabled = true;
    setStatus("Vyhledávám místo…");
    try {
      const url = new URL(geocoderEndpoint);
      url.searchParams.set("q", query);
      url.searchParams.set("limit", "1");
      url.searchParams.set("lang", "default");
      const result = await fetchJson(url, {signal:controller.signal}, 15000);
      if (controller.signal.aborted) return;
      const match = result.features?.[0];
      if (!match || !Array.isArray(match.geometry?.coordinates)) {
        setStatus("Pro zadané místo nebyl nalezen žádný výsledek.", true);
        return;
      }
      const [longitude, latitude] = match.geometry.coordinates.map(Number);
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)
        || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
        throw new Error("Geokodér vrátil neplatné souřadnice.");
      }
      cancelAreaDrawing();
      payload.features = [];
      window.setInventorySearchBoundary(placeBoundary(latitude, longitude));
      window.renderInventoryMarkers([]);
      window.renderRegistryFacilityMarkers();
      refreshAreaEditor();
      const label = displayPlace(match.properties || {}) || query;
      setStatus("Oblast nastavena: " + label + ". Stiskněte Obnovit pro načtení kandidátů z OpenStreetMap.");
    } catch (error) {
      if (requestId !== operationId) return;
      if (error.name === "AbortError") {
        setStatus("Vyhledávání místa bylo přerušeno.", true);
      } else {
        setStatus("Místo se nepodařilo vyhledat: " + error.message, true);
      }
    } finally {
      if (searchController === controller) searchController = null;
      if (requestId === operationId) {
        placeButton.disabled = false;
        refreshButton.disabled = window.inventoryAreas.length === 0;
        placeInput.disabled = false;
      }
    }
  }

  function buildOverpassQuery(items, areas) {
    const tagsByKey = new Map();
    for (const item of items) {
      if (!["candidate", "broad_candidate"].includes(item.osm_status)) continue;
      for (const encodedTag of item.osm_tags || []) {
        const separator = encodedTag.indexOf("=");
        if (separator <= 0) continue;
        const key = encodedTag.slice(0, separator);
        const value = encodedTag.slice(separator + 1);
        if (!/^[a-z0-9:_-]+$/.test(key) || !/^[a-z0-9:_-]+$/.test(value)) continue;
        if (!tagsByKey.has(key)) tagsByKey.set(key, new Set());
        tagsByKey.get(key).add(value);
      }
    }
    if (!tagsByKey.size) throw new Error("V katalogu nejsou žádné platné OSM tagy k vyhledání.");

    if (!areas.length) throw new Error("Není vybrána žádná plocha zájmu.");
    const boxes = areas.map(area => {
      if (!Array.isArray(area) || area.length < 3
        || area.some(point => !Array.isArray(point) || point.length !== 2
          || !Number.isFinite(point[0]) || !Number.isFinite(point[1]))) {
        throw new Error("Plocha zájmu obsahuje neplatné souřadnice.");
      }
      const latitudes = area.map(point => point[0]);
      const longitudes = area.map(point => point[1]);
      const middleLatitude = (Math.min(...latitudes) + Math.max(...latitudes)) / 2;
      const latitudeBuffer = 500 / 111320;
      const longitudeBuffer = 500 / (111320 * Math.max(0.01, Math.cos(middleLatitude * Math.PI / 180)));
      return [
        Math.max(-90, Math.min(...latitudes) - latitudeBuffer),
        Math.max(-180, Math.min(...longitudes) - longitudeBuffer),
        Math.min(90, Math.max(...latitudes) + latitudeBuffer),
        Math.min(180, Math.max(...longitudes) + longitudeBuffer)
      ].map(value => value.toFixed(7)).join(",");
    });
    const selectors = boxes.flatMap(bbox =>
      [...tagsByKey.entries()].map(([key, values]) => {
        const alternatives = [...values].sort().map(value => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
        return `  nwr["${key}"~"^(${alternatives})$"](${bbox});`;
      }));
    return `[out:json][timeout:60];\n(\n${selectors.join("\n")}\n);\nout center;`;
  }

  function getElementLocation(element) {
    const center = element.center || element;
    const latitude = Number(center.lat);
    const longitude = Number(center.lon);
    return Number.isFinite(latitude) && Number.isFinite(longitude)
      && latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180
      ? {lat:latitude, lon:longitude}
      : null;
  }

  function candidateRefsFor(tags, items) {
    return items.filter(item => item.osm_status === "candidate"
      && (item.osm_tags || []).some(encodedTag => {
        const separator = encodedTag.indexOf("=");
        return separator > 0 && tags[encodedTag.slice(0, separator)] === encodedTag.slice(separator + 1);
      })).map(item => item.app_id || item.ref);
  }

  async function refreshInventory() {
    if (refreshButton.disabled || placeButton.disabled) return;
    if (!window.inventoryAreas.length) {
      setStatus("Před obnovením přidejte alespoň jednu hranici zájmu.", true);
      return;
    }
    const requestId = ++operationId;
    searchController?.abort();
    refreshController = new AbortController();
    const controller = refreshController;
    refreshButton.disabled = true;
    placeButton.disabled = true;
    placeInput.disabled = true;
    setStatus("Načítám objekty z OpenStreetMap…");
    try {
      const [items] = await Promise.all([loadCatalog()]);
      const query = buildOverpassQuery(items, window.inventoryAreas);
      const response = await fetchJson(overpassEndpoint, {
        method:"POST",
        headers:{"Content-Type":"application/x-www-form-urlencoded;charset=UTF-8"},
        body:"data=" + encodeURIComponent(query),
        signal:controller.signal
      }, 75000);
      if (controller.signal.aborted) return;
      if (!Array.isArray(response.elements)) throw new Error("Odpověď OpenStreetMap neobsahuje seznam objektů.");
      const seen = new Set();
      const features = response.elements.flatMap(element => {
        const id = element.type + ":" + element.id;
        const location = getElementLocation(element);
        if (seen.has(id) || !location) return [];
        seen.add(id);
        const tags = element.tags || {};
        return [{
          source:"live_overpass",
          osm_type:element.type,
          osm_id:element.id,
          name:tags.name || tags.official_name || tags.brand || "",
          tags,
          location,
          distance_to_boundary_m:null,
          matched_catalog_refs:candidateRefsFor(tags, items),
          osm_url:`https://www.openstreetmap.org/${element.type}/${element.id}`
        }];
      });
      payload.features = features;
      window.renderInventoryMarkers(features);
      window.renderRegistryFacilityMarkers();
      window.updateInventoryForBoundary();
      setStatus("V okolí načteno " + features.length
        + " mapových kandidátů. Počty zahrnují jen body uvnitř ploch zájmu; OSM neověřuje provoz ani kapacitu.");
    } catch (error) {
      if (requestId !== operationId) return;
      if (error.name === "AbortError") {
        setStatus("Načítání kandidátů z OpenStreetMap bylo přerušeno.", true);
      } else {
        setStatus("Vybavenosti se nepodařilo obnovit: " + error.message, true);
      }
    } finally {
      if (refreshController === controller) refreshController = null;
      if (requestId === operationId) {
        refreshButton.disabled = window.inventoryAreas.length === 0;
        placeButton.disabled = false;
        placeInput.disabled = false;
      }
    }
  }

  function finishArea() {
    if (draftPoints.length < 3) {
      setStatus("Plocha musí mít alespoň tři body. Klikněte do mapy a pokračujte.", true);
      return;
    }
    if (draftLayer) map.removeLayer(draftLayer);
    const points = draftPoints.map(point => [...point]);
    window.addInventoryArea(points);
    draftPoints = [];
    draftLayer = null;
    drawing = false;
    areaAddButton.classList.remove("is-active");
    areaAddButton.innerHTML = "<span class=\"map-icon-button\" aria-hidden=\"true\"><svg viewBox=\"0 0 24 24\"><path d=\"M12 5v14M5 12h14\"/></svg></span><span>Přidat hranici</span>";
    map.doubleClickZoom.enable();
    setStatus("Plocha zájmu byla přidána. Obnovte mapové kandidáty pro aktualizaci výsledků.");
  }

  areaAddButton.addEventListener("click", () => {
    if (!drawing) {
      drawing = true;
      draftPoints = [];
      draftLayer = L.polyline([], {color:"#111111", weight:3, dashArray:"8 8"}).addTo(map);
      areaAddButton.classList.add("is-active");
      areaAddButton.innerHTML = "<span class=\"map-icon-button\" aria-hidden=\"true\"><svg viewBox=\"0 0 24 24\"><path d=\"m5 12 4 4L19 6\"/></svg></span><span>Dokončit hranici</span>";
      map.doubleClickZoom.disable();
      setStatus("Kliknutím do mapy přidejte alespoň tři vrcholy, potom plochu dokončete.");
      return;
    }
    finishArea();
  });

  map.on("click", event => {
    if (!drawing) return;
    draftPoints.push([event.latlng.lat, event.latlng.lng]);
    draftLayer.setLatLngs(draftPoints);
    const pointCount = draftPoints.length;
    const pointNoun = pointCount === 1 ? "bod" : pointCount < 5 ? "body" : "bodů";
    setStatus("Plocha má " + pointCount + " " + pointNoun
      + ". Po třetím bodu klikněte na Dokončit hranici.");
  });

  placeButton.addEventListener("click", searchPlace);
  placeInput.addEventListener("keydown", event => {
    if (event.key === "Enter") {
      event.preventDefault();
      searchPlace();
    }
  });
  refreshButton.addEventListener("click", refreshInventory);
})();
