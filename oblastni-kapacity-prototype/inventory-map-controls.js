(() => {
  "use strict";

  const map = window.inventoryMap;
  const payload = window.inventoryPayload;
  const baseFeatures = window.inventoryBaseFeatures || payload?.features || [];
  const inventoryPanel = document.querySelector(".inventory");
  const collapseButton = document.querySelector("#inventory-collapse");
  const status = document.querySelector("#inventory-status");
  const placeInput = document.querySelector("#place-search");
  const placeSuggestions = document.querySelector("#place-suggestions");
  const placeButton = document.querySelector("#place-search-submit");
  const refreshButton = document.querySelector("#refresh-inventory");
  const osmLoadingScreen = document.querySelector("#osm-loading-screen");
  const osmLoadingCanvas = document.querySelector("#osm-loading-canvas");
  const osmLoadingLabel = document.querySelector("#osm-loading-label");
  const areaEditor = document.querySelector("#area-editor-window");
  const areaEditorOpen = document.querySelector("#area-editor-open");
  const areaEditorList = document.querySelector("#area-editor-list");
  const areaEditorEmpty = document.querySelector("#area-editor-empty");
  const areaAddButton = document.querySelector("#area-editor-add");
  // Stejný název má víc obcí. Přednost mají okresy Brno-město a Brno-venkov,
  // jinde v republice se hledá dál.
  const preferredArea = {west:16, north:49.45, east:17, south:48.95};
  const geocoderEndpoints = [
    {
      kind:"nominatim",
      url:"https://nominatim.openstreetmap.org/search",
    },
    {
      kind:"photon",
      url:"https://photon.komoot.io/api/",
    },
    {
      kind:"arcgis",
      url:"https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates",
    },
  ];
  let catalogPromise;
  let drawing = false;
  let draftPoints = [];
  let draftLayer = null;
  let draftVertices = [];
  let searchController = null;
  let suggestionController = null;
  let suggestionTimer = null;
  let selectedPlaceSuggestion = null;
  let selectedPlaceQuery = "";
  let activePlaceSuggestion = -1;
  let refreshController = null;
  let boundaryRefreshTimer = null;
  let operationId = 0;
  let osmLoadingAnimation = window.osmLoadingAnimation || null;
  let osmLoadingProgress = {
    receivedBytes:0,
    totalBytes:0,
    completedTiles:0,
    tileCount:0,
  };
  let osmLoadingFadeTimer = 0;
  let osmLoadingVisibilityVersion = 0;
  const loadingReasons = new Map();
  let loadingAnimationShown = false;
  let loadingAnimationWanted = false;
  let initialLoadingFinished = false;

  if (!map || !payload || !inventoryPanel || !collapseButton || !status
    || !placeInput || !placeSuggestions || !placeButton || !refreshButton || !areaEditor
    || !osmLoadingScreen || !osmLoadingCanvas || !osmLoadingLabel || !areaEditorOpen || !areaEditorList
    || !areaEditorEmpty || !areaAddButton) {
    console.error("Ovládání dynamického vyhledávače se nepodařilo inicializovat.");
    return;
  }

  function setStatus(message, isError = false) {
    window.setGlobalMapStatus("inventory", message, isError);
  }

  function setSourceStatus(source, statusName) {
    const row = document.querySelector(`.map-source-row[data-source="${source}"]`);
    const dot = row?.querySelector(".map-source-status");
    if (!dot) return;
    dot.classList.remove("red", "orange", "green");
    dot.classList.add(statusName);
    row.classList.toggle("is-error", statusName === "red");
    row.classList.toggle("is-loading", statusName === "orange");
    window.reportNearbyMapLoadingState?.();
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
    collapseButton.setAttribute("aria-label", `${collapsed ? "Rozbalit" : "Sbalit"} Výsledky analýzy`);
    collapseButton.title = collapsed ? "Rozbalit výsledky" : "Sbalit výsledky";
    collapseButton.textContent = collapsed ? "＋" : "−";
  }

  collapseButton.addEventListener("click", () => {
    setInventoryCollapsed(!inventoryPanel.classList.contains("is-collapsed"));
  });

  // Otevřené Výsledky analýzy odsunou tlačítka a okénka vpravo dole doleva, aby je nepřekryly.
  function placeCornerControls() {
    const corner = document.querySelector("#map .leaflet-bottom.leaflet-right");
    if (!corner) return;
    const isOpen = !inventoryPanel.classList.contains("is-collapsed");
    const width = inventoryPanel.getBoundingClientRect().width;
    const room = corner.parentElement.getBoundingClientRect().width - width - 24;
    corner.style.right = isOpen && room >= 300 ? `${Math.round(width + 12)}px` : "";
  }
  new ResizeObserver(placeCornerControls).observe(inventoryPanel);
  new MutationObserver(placeCornerControls).observe(inventoryPanel, { attributes: true, attributeFilter: ["class"] });
  window.addEventListener("resize", placeCornerControls);
  setTimeout(placeCornerControls, 0);

  async function fetchPlaceCandidates(query, limit, signal) {
    let lastError = null;
    for (const endpoint of geocoderEndpoints) {
      try {
        const url = new URL(endpoint.url);
        if (endpoint.kind === "photon") {
          url.searchParams.set("q", query);
          url.searchParams.set("limit", String(limit));
          url.searchParams.set("lang", "default");
          url.searchParams.set("lat", String((preferredArea.north + preferredArea.south) / 2));
          url.searchParams.set("lon", String((preferredArea.west + preferredArea.east) / 2));
        } else if (endpoint.kind === "arcgis") {
          url.searchParams.set("SingleLine", query);
          url.searchParams.set("outFields", "Match_addr,LongLabel,City,Region,Country");
          url.searchParams.set("maxLocations", String(limit));
          url.searchParams.set("f", "json");
        } else {
          url.searchParams.set("q", query);
          url.searchParams.set("format", "geojson");
          url.searchParams.set("addressdetails", "1");
          url.searchParams.set("countrycodes", "cz");
          url.searchParams.set("accept-language", "cs");
          url.searchParams.set("viewbox", [preferredArea.west, preferredArea.north,
            preferredArea.east, preferredArea.south].join(","));
          url.searchParams.set("limit", String(limit));
        }
        const timeoutController = new AbortController();
        const timeout = window.setTimeout(() => timeoutController.abort(), 15000);
        const abortFromCaller = () => timeoutController.abort();
        if (signal?.aborted) timeoutController.abort();
        else signal?.addEventListener("abort", abortFromCaller, {once:true});
        let result;
        try {
          const response = await fetch(url, {
            signal:timeoutController.signal,
            cache:"no-store",
          });
          if (!response.ok) {
            throw new Error("Geokodér vrátil HTTP " + response.status + ".");
          }
          result = await response.json();
        } finally {
          window.clearTimeout(timeout);
          signal?.removeEventListener("abort", abortFromCaller);
        }
        if (endpoint.kind === "photon") {
          const features = result.features || [];
          if (features.length) return features;
          continue;
        }
        if (endpoint.kind === "arcgis") {
          const features = (result.candidates || []).map(candidate => ({
            type:"Feature",
            geometry:{
              type:"Point",
              coordinates:[Number(candidate.location?.x), Number(candidate.location?.y)],
            },
            properties:{
              display_name:candidate.address || candidate.attributes?.LongLabel || query,
              name:candidate.address || candidate.attributes?.Match_addr || query,
              city:candidate.attributes?.City || "",
              state:candidate.attributes?.Region || "",
              country:candidate.attributes?.Country || "",
            },
          })).filter(feature =>
            feature.geometry.coordinates.every(Number.isFinite)
          );
          if (features.length) return features;
          continue;
        }
        const features = (result.features || []).map(feature => {
          const properties = feature.properties || {};
          const address = properties.address || {};
          const displayParts = String(properties.display_name || "")
            .split(",")
            .map(part => part.trim())
            .filter(Boolean);
          return {
            type:"Feature",
            geometry:feature.geometry,
            properties:{
              name:properties.name || String(properties.display_name || "").split(",")[0],
              city:address.city || address.town || address.village
                || address.municipality || displayParts[0],
              state:address.state || address.region
                || displayParts.find(part => /region$/i.test(part) || /kraj$/i.test(part)),
              country:address.country || displayParts.at(-1),
              osm_id:properties.osm_id,
              osm_type:properties.osm_type,
              display_name:properties.display_name,
            },
          };
        }).filter((feature, index, allFeatures) => {
          const key = [
            feature.properties?.name || "",
            feature.geometry?.coordinates?.[0],
            feature.geometry?.coordinates?.[1],
          ].join(":");
          return allFeatures.findIndex(candidate =>
            [
              candidate.properties?.name || "",
              candidate.geometry?.coordinates?.[0],
              candidate.geometry?.coordinates?.[1],
            ].join(":") === key
          ) === index;
        });
        if (features.length) return features;
      } catch (error) {
        if (signal?.aborted) throw error;
        lastError = error;
      }
    }
    if (lastError) throw lastError;
    return [];
  }

  function formatLoadingBytes(value) {
    const megabytes = Math.max(0, Number(value) || 0) / 1048576;
    return megabytes < 10 ? megabytes.toFixed(1) + " MB" : Math.round(megabytes) + " MB";
  }

  function postLoadingProgress() {
    if (window.parent === window) return;
    window.parent.postMessage({
      source:"nearby-analysis-map",
      type:"loading-progress",
      progress:osmLoadingProgress,
    }, "*");
  }

  // Animace patří doprostřed území, které se načítá, a drží se ho i při posunu mapy.
  function territoryCenter() {
    if (loadingReasons.has("place")) return null;
    const metadata = window.inventoryAreaMetadata || [];
    const points = (window.inventoryAreas || []).filter((_, index) =>
      (metadata[index]?.operation || "include") === "include").flat();
    return points.length ? L.latLngBounds(points).getCenter() : null;
  }

  function positionOsmLoadingAnimation(zoomEvent = null) {
    if (osmLoadingScreen.hidden) return;
    const size = map.getSize();
    const center = territoryCenter();
    let offset = L.point(0, 0);
    if (center) {
      offset = zoomEvent
        ? map.project(center, zoomEvent.zoom).subtract(map.project(zoomEvent.center, zoomEvent.zoom))
        : map.latLngToContainerPoint(center).subtract(size.divideBy(2));
    }
    const wrap = osmLoadingCanvas.parentElement;
    wrap.style.transition = zoomEvent ? "transform .25s cubic-bezier(0,0,.25,1)" : "none";
    wrap.style.transform = `translate(${Math.round(offset.x)}px,${Math.round(offset.y)}px)`;
    if (window.parent !== window) {
      window.parent.postMessage({
        source:"nearby-analysis-map", type:"loading-position", x:offset.x, y:offset.y,
      }, "*");
    }
  }
  map.on("move zoomend resize", () => positionOsmLoadingAnimation());
  map.on("zoomanim", positionOsmLoadingAnimation);

  // Velké území se načítá dlouho; od zhruba 4 km² to animace řekne.
  const LARGE_TERRITORY_KM2 = 4;
  function isLargeTerritory() {
    if (loadingReasons.has("place")) return false;
    const metadata = window.inventoryAreaMetadata || [];
    const points = (window.inventoryAreas || []).filter((_, index) =>
      (metadata[index]?.operation || "include") === "include").flat();
    if (points.length < 3) return false;
    const bounds = L.latLngBounds(points);
    const height = (bounds.getNorth() - bounds.getSouth()) * 111.32;
    const width = (bounds.getEast() - bounds.getWest()) * 111.32
      * Math.cos(bounds.getCenter().lat * Math.PI / 180);
    return width * height > LARGE_TERRITORY_KM2;
  }

  function showOsmLoadingAnimation() {
    const label = [...loadingReasons.values()][0];
    const note = document.querySelector("#osm-loading-note");
    if (note) note.hidden = !isLargeTerritory();
    if (osmLoadingProgress.completedTiles >= osmLoadingProgress.tileCount) osmLoadingLabel.textContent = label;
    if (osmLoadingScreen.getAttribute("aria-busy") === "true" && !osmLoadingScreen.hidden
      && loadingAnimationShown) {
      positionOsmLoadingAnimation();
      return;
    }
    loadingAnimationShown = true;
    const visibilityVersion = ++osmLoadingVisibilityVersion;
    window.clearTimeout(osmLoadingFadeTimer);
    osmLoadingScreen.hidden = false;
    osmLoadingScreen.setAttribute("aria-busy", "true");
    positionOsmLoadingAnimation();
    // Při úvodním načtení ve vloženém okně kreslí animaci hlavní stránka.
    if (window.parent === window || initialLoadingFinished) {
      window.requestAnimationFrame(() => {
        if (visibilityVersion === osmLoadingVisibilityVersion
          && osmLoadingScreen.getAttribute("aria-busy") === "true") {
          osmLoadingScreen.classList.add("is-visible");
        }
      });
      if (!osmLoadingAnimation) {
        osmLoadingAnimation = window.createLoadingRibbonAnimation(osmLoadingCanvas, osmLoadingScreen);
        window.osmLoadingAnimation = osmLoadingAnimation;
      }
      osmLoadingAnimation.start?.();
    } else {
      osmLoadingAnimation?.pause();
    }
    osmLoadingAnimation?.setProgress(osmLoadingProgress);
  }

  function hideOsmLoadingAnimation() {
    if (!loadingAnimationShown && osmLoadingScreen.hidden) return;
    loadingAnimationShown = false;
    osmLoadingScreen.setAttribute("aria-busy", "false");
    const visibilityVersion = ++osmLoadingVisibilityVersion;
    window.clearTimeout(osmLoadingFadeTimer);
    osmLoadingScreen.classList.remove("is-visible");
    osmLoadingFadeTimer = window.setTimeout(() => {
      if (visibilityVersion !== osmLoadingVisibilityVersion) return;
      initialLoadingFinished = true;
      osmLoadingScreen.hidden = true;
      osmLoadingAnimation?.pause();
    }, 500);
  }

  /**
   * Animaci spouští jen úvodní načtení a hledání místa, ne úprava hranice.
   * Skončí, až se pro území načtou všechny zdroje.
   */
  window.setTerritoryLoading = (reason, label) => {
    if (label) loadingReasons.set(reason, label);
    else loadingReasons.delete(reason);
    if (!loadingReasons.size) endLoadingAnimation();
    else if (loadingAnimationWanted) showOsmLoadingAnimation();
  };

  function endLoadingAnimation() {
    loadingAnimationWanted = false;
    hideOsmLoadingAnimation();
  }

  function startOsmLoadingAnimation(reason = "osm", label = "Načítám objekty z OpenStreetMap…") {
    osmLoadingProgress = {
      receivedBytes:0,
      totalBytes:0,
      completedTiles:0,
      tileCount:0,
    };
    loadingAnimationWanted = true;
    window.setTerritoryLoading(reason, label);
    postLoadingProgress();
  }

  function updateOsmLoadingAnimation(progress) {
    osmLoadingProgress = progress;
    osmLoadingAnimation?.setProgress(progress);
    if (progress.completedTiles < progress.tileCount) {
      osmLoadingLabel.textContent = progress.totalBytes > 0
        ? Math.round(progress.receivedBytes / progress.totalBytes * 100) + "% · "
          + formatLoadingBytes(progress.receivedBytes)
        : "Načítám objekty: " + progress.completedTiles + "/" + progress.tileCount + " dlaždic";
    } else if (loadingReasons.size) {
      osmLoadingLabel.textContent = [...loadingReasons.values()][0];
    }
    postLoadingProgress();
  }

  function stopOsmLoadingAnimation(reason = "osm") {
    if (reason === "osm") osmLoadingProgress = {...osmLoadingProgress, tileCount:0};
    window.setTerritoryLoading(reason, null);
  }

  function loadCatalog() {
    if (!catalogPromise) {
      catalogPromise = Promise.resolve().then(async () => {
        const items = payload?.equipment;
        const expectedItemCount = Number(payload?.equipmentCatalogCount);
        if (!Array.isArray(items) || !Number.isInteger(expectedItemCount)
          || items.length !== expectedItemCount) {
          throw new Error("Vložený katalog vybaveností nemá očekávaný formát.");
        }
        ensureCatalogRows(items);
        const features = payload.features || [];
        let nextBatchDeadline = performance.now() + 6;
        for (const feature of features) {
          const refs = candidateRefsFor(
            feature.tags || {},
            items,
            feature.name || "",
            feature.location || null
          );
          feature.matched_catalog_refs = [...new Set([
            ...(feature.matched_catalog_refs || []),
            ...refs
          ])];
          if (performance.now() >= nextBatchDeadline) {
            await new Promise(resolve => window.setTimeout(resolve, 0));
            nextBatchDeadline = performance.now() + 6;
          }
        }
        window.enrichSocialServiceCandidates?.(payload.features);
        window.updateInventoryForBoundary?.({
          skipDataRefresh:true,
          skipInventoryRefresh:true,
        });
        return items;
      })
        .catch(error => {
          catalogPromise = null;
          throw error;
        });
    }
    return catalogPromise;
  }

  function ensureCatalogRows(items) {
    const list = document.querySelector("#inventory-list");
    if (!list) return;
    const existingRefs = new Set(
      [...list.querySelectorAll(".inventory-row")].map(row => row.dataset.ref)
    );
    const headersByCategory = new Map(
      [...list.querySelectorAll(".inventory-group-header")]
        .map(header => [header.dataset.category, header])
    );
    const hiddenTechnicalRefs = new Set([
      "VYB_19_technical_duplicate",
      "VYB_20A_RESERVE",
      "VYB_20B_1_RESERVE",
      "VYB_20B_2_RESERVE",
      "VYB_20B_3_RESERVE",
      "VYB_20B_1",
      "VYB_20B_2",
      "VYB_20B_3",
      "VYB_20B_4",
      "VYB_15A_1_RESERVE",
      "USER_TRAM_TUNNEL"
    ]);
    for (const item of items) {
      if (hiddenTechnicalRefs.has(item.ref) || existingRefs.has(item.ref)) continue;
      const header = headersByCategory.get(item.category);
      if (!header) continue;
      header.hidden = false;

      const row = document.createElement("div");
      row.className = "inventory-row";
      row.dataset.category = item.category;
      row.dataset.name = item.name.toLocaleLowerCase("cs");
      row.dataset.ref = item.ref;
      row.dataset.capacityUnit = item.ref === "VYB_20A" ? "m³" : "ks";
      row.dataset.countIsCapacity = String(
        (item.category === "TECHNICKÁ INFRASTRUKTURA A VODNÍ HOSPODÁŘSTVÍ"
          && row.dataset.capacityUnit === "ks")
        || ["VYB_06A", "VYB_16", "SOCIAL_LOW_THRESHOLD_DAY_CENTER",
          "SOCIAL_AMBULATORY_SOCIAL_CARE"].includes(item.ref)
      );

      const description = document.createElement("div");
      const name = document.createElement("strong");
      name.textContent = item.name;
      const details = document.createElement("small");
      details.textContent = item.category + " • nalezeno - ks";
      description.append(name, details);

      const formula = document.createElement("div");
      formula.className = "calculation-formula";
      const count = document.createElement("input");
      count.className = "metric-input capacity-input";
      count.type = "number";
      count.readOnly = true;
      count.setAttribute("aria-label", "Nalezeno " + item.name);
      const total = document.createElement("span");
      total.className = "metric-total";
      total.dataset.unit = "ks";
      total.textContent = row.dataset.countIsCapacity === "true"
        ? "0 ks" : "Kapacita nezjištěna";
      formula.append(count, total);
      row.append(description, formula);

      let next = header.nextElementSibling;
      while (next && !next.classList.contains("inventory-group-header")) next = next.nextElementSibling;
      list.insertBefore(row, next);
      existingRefs.add(item.ref);
    }
  }

  function displayPlace(properties) {
    return [
      properties.name,
      properties.city,
      properties.state,
      properties.country
    ].filter((part, index, parts) => part && parts.indexOf(part) === index).join(", ");
  }

  function closePlaceSuggestions() {
    placeSuggestions.classList.remove("is-open");
    placeInput.setAttribute("aria-expanded","false");
    placeInput.removeAttribute("aria-activedescendant");
    activePlaceSuggestion = -1;
  }

  function choosePlaceSuggestion(feature) {
    selectedPlaceSuggestion = feature;
    placeInput.value = displayPlace(feature.properties || {});
    selectedPlaceQuery = placeInput.value;
    closePlaceSuggestions();
  }

  function renderPlaceSuggestions(features, query) {
    placeSuggestions.replaceChildren();
    if (!features.length) {
      if (query.length >= 2) {
        const empty = document.createElement("div");
        empty.className = "inventory-suggestion";
        empty.textContent = "Žádné návrhy; můžete spustit úplné hledání.";
        placeSuggestions.append(empty);
        placeSuggestions.classList.add("is-open");
        placeInput.setAttribute("aria-expanded","true");
      } else {
        closePlaceSuggestions();
      }
      return;
    }
    features.forEach((feature,index) => {
      const option = document.createElement("button");
      option.type = "button";
      option.className = "inventory-suggestion";
      option.id = "place-suggestion-" + index;
      option.setAttribute("role","option");
      option.setAttribute("aria-selected",String(index === activePlaceSuggestion));
      const label = displayPlace(feature.properties || {}) || query;
      const name = document.createElement("span");
      name.textContent = label;
      option.append(name);
      option.addEventListener("mousedown",event => event.preventDefault());
      option.addEventListener("click",() => choosePlaceSuggestion(feature));
      placeSuggestions.append(option);
    });
    placeSuggestions.classList.add("is-open");
    placeInput.setAttribute("aria-expanded","true");
  }

  async function loadPlaceSuggestions(query) {
    suggestionController?.abort();
    suggestionController = new AbortController();
    const controller = suggestionController;
    try {
    const features = await fetchPlaceCandidates(query, 6, controller.signal);
      if (controller.signal.aborted || placeInput.value.trim() !== query) return;
    const validFeatures = features.filter(feature =>
        Array.isArray(feature.geometry?.coordinates)
        && feature.geometry.coordinates.length >= 2
      );
    renderPlaceSuggestions(validFeatures,query);
    } catch (error) {
      if (error.name === "AbortError") return;
      placeSuggestions.replaceChildren();
      const message = document.createElement("div");
      message.className = "inventory-suggestion";
      message.textContent = "Našeptávání není dostupné; lze použít tlačítko Hledat.";
      placeSuggestions.append(message);
      placeSuggestions.classList.add("is-open");
      placeInput.setAttribute("aria-expanded","true");
    } finally {
      if (suggestionController === controller) suggestionController = null;
    }
  }

  placeInput.addEventListener("input",() => {
    if (placeInput.value.trim() !== selectedPlaceQuery) {
      selectedPlaceSuggestion = null;
      selectedPlaceQuery = "";
    }
    clearTimeout(suggestionTimer);
    suggestionController?.abort();
    const query = placeInput.value.trim();
    if (query.length < 2) {
      closePlaceSuggestions();
      return;
    }
    activePlaceSuggestion = -1;
    suggestionTimer = window.setTimeout(() => loadPlaceSuggestions(query),250);
  });
  placeInput.addEventListener("blur",() => window.setTimeout(closePlaceSuggestions,120));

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

  // Celé Brno má přes 100 000 staveb, u něj zůstává výřez kolem středu.
  const cityWithoutOwnBoundary = 582786;

  /**
   * Obec nebo městská část se vymezí svou skutečnou hranicí podle kódu RÚIAN.
   * Název nestačí: Šlapanice i Popůvky jsou v Česku dvakrát, proto musí
   * nalezený bod ležet uvnitř hranice. Adresa nebo ulice vrátí null.
   */
  function administrativeAreaFor(match) {
    const [longitude, latitude] = (match?.geometry?.coordinates || []).map(Number);
    const names = [match?.properties?.name, "Brno-" + (match?.properties?.name || "")]
      .map(foldPlaceName);
    return (window.administrativeAreas || []).find(area =>
      area.code !== cityWithoutOwnBoundary && names.includes(foldPlaceName(area.name))
      && window.pointInsideInventoryPolygon([latitude, longitude], area.ring)) || null;
  }

  function foldPlaceName(value) {
    return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .toLocaleLowerCase("cs").replace(/\s*-\s*/g, "-").trim();
  }

  function cancelAreaDrawing() {
    if (draftLayer) {
      map.removeLayer(draftLayer);
      draftLayer = null;
    }
    draftPoints = [];
    drawing = false;
    map.getContainer().classList.remove("is-drawing-boundary");
    areaAddButton.classList.remove("is-active");
    areaAddButton.innerHTML = "<span class=\"map-icon-button\" aria-hidden=\"true\"><svg viewBox=\"0 0 24 24\"><path d=\"M12 5v14M5 12h14\"/></svg></span><span>Přidat hranici</span>";
    map.doubleClickZoom.enable();
  }

  function refreshAreaEditor() {
    const areas = window.inventoryAreas;
    areaEditorList.replaceChildren();
    areaEditorEmpty.hidden = areas.length > 0;
    areas.forEach((points, index) => {
      const row = document.createElement("div");
      row.className = "area-editor-row";
      row.addEventListener("click", event => {
        if (event.target.closest("input,select,button")) return;
        window.activeInventoryAreaIndex = index;
        window.fitInventoryAreaToLeft?.();
      });
      const areaKind = window.inventoryAreaMetadata[index]?.kind;
      const nameInput = document.createElement("input");
      nameInput.type = "text";
      nameInput.className = "area-editor-name-input";
      nameInput.value = window.inventoryAreaMetadata[index]?.name
        || (areaKind === "original" ? "Původní hranice"
          : areaKind === "place" ? "Hranice vyhledaného místa" : `Hranice ${index + 1}`);
      nameInput.setAttribute("aria-label", `Název hranice ${index + 1}`);
      nameInput.addEventListener("focus", () => {
        window.activeInventoryAreaIndex = index;
      });
      nameInput.addEventListener("input", () => {
        window.inventoryAreaMetadata[index].name = nameInput.value.trim() || `Hranice ${index + 1}`;
      });
      const operation = document.createElement("select");
      operation.className = "area-editor-operation";
      operation.setAttribute("aria-label", `Typ hranice ${index + 1}`);
      const includeOption = document.createElement("option");
      includeOption.value = "include";
      includeOption.textContent = "Přidej";
      const excludeOption = document.createElement("option");
      excludeOption.value = "exclude";
      excludeOption.textContent = "Odeber";
      operation.append(includeOption, excludeOption);
      operation.value = window.inventoryAreaMetadata[index]?.operation || "include";
      operation.addEventListener("change", () => {
        window.inventoryAreaMetadata[index].operation = operation.value;
        window.activeInventoryAreaIndex = index;
        window.updateInventoryForBoundary?.();
        refreshInventory();
        setStatus(operation.value === "exclude"
          ? "Hranice je nyní odečtena z výběru (−)."
          : "Hranice je nyní přičtena k výběru (+).");
      });
      const removeButton = document.createElement("button");
      removeButton.type = "button";
      removeButton.className = "map-icon-button area-editor-remove";
      removeButton.setAttribute("aria-label", `Odebrat hranici ${index + 1}`);
      removeButton.title = `Odebrat hranici ${index + 1}`;
      removeButton.innerHTML = "<svg aria-hidden=\"true\" viewBox=\"0 0 24 24\"><path d=\"M5 12h14\"/></svg>";
      removeButton.addEventListener("click", () => {
        if (!window.removeInventoryArea(points)) return;
        refreshInventory();
        setStatus(`Hranice ${index + 1} byla odebrána.`);
      });
      row.append(nameInput, operation, removeButton);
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
      document.querySelector(".map-source-menu")?.classList.remove("is-open");
      const rect = areaEditorOpen.getBoundingClientRect();
      const layerMenu = document.querySelector(".spatial-layer-menu.is-open");
      if (layerMenu) {
        const layerRect = layerMenu.getBoundingClientRect();
        areaEditor.style.left = Math.max(48, layerRect.left) + "px";
        areaEditor.style.top = Math.max(12, layerRect.bottom + 8) + "px";
      } else {
        areaEditor.style.left = "52px";
        areaEditor.style.top = "12px";
      }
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
  areaEditor.addEventListener("cancel", cancelAreaDrawing);
  areaEditor.addEventListener("close", () => {
    areaEditorOpen.setAttribute("aria-expanded", "false");
    areaEditorOpen.setAttribute("aria-label", "Upravit území analýzy");
    areaEditorOpen.title = "Upravit území analýzy";
  });

  async function searchPlace() {
    closePlaceSuggestions();
    const query = placeInput.value.trim();
    if (!query) {
      setStatus("Zadejte název obce, adresu nebo jiné místo.", true);
      placeInput.focus();
      return;
    }
    startOsmLoadingAnimation("place", "Vyhledávám místo…");
    const requestId = ++operationId;
    refreshController?.abort();
    refreshController = null;
    window.inventoryRefreshInProgress = false;
    suggestionController?.abort();
    searchController?.abort();
    searchController = new AbortController();
    const controller = searchController;
    setStatus("Vyhledávám místo…");
    try {
      let match = selectedPlaceSuggestion && selectedPlaceQuery === query
        ? selectedPlaceSuggestion
        : null;
      if (!match) {
        const features = await fetchPlaceCandidates(query, 5, controller.signal);
        if (controller.signal.aborted) return;
        // Ze stejnojmenných obcí má přednost ta, pro kterou jsou místní data.
        match = features.find(feature =>
          foldPlaceName(feature.properties?.name) === foldPlaceName(features[0].properties?.name)
          && administrativeAreaFor(feature)) || features[0];
      }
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
      const administrativeArea = administrativeAreaFor(match);
      window.setInventorySearchBoundary(
        administrativeArea?.ring || placeBoundary(latitude, longitude)
      );
      window.renderInventoryMarkers([]);
      window.renderRegistryFacilityMarkers();
      refreshAreaEditor();
      const label = displayPlace(match.properties || {}) || query;
      placeInput.value = label;
      selectedPlaceSuggestion = match;
      selectedPlaceQuery = label;
      setStatus("Oblast nastavena: " + label + ". Načítám aktuální data…");
      if (window.parent !== window) {
        window.parent.postMessage({
          source:"territory-location",
          type:"location-selected",
          place:label
        }, "*");
      }
      startOsmLoadingAnimation();
      window.setTimeout(() => refreshInventory({showLoading:true}), 0);
    } catch (error) {
      if (requestId !== operationId) return;
      if (error.name === "AbortError") {
        setStatus("Vyhledávání místa bylo přerušeno.", true);
      } else {
        setStatus("Místo se nepodařilo vyhledat: " + error.message, true);
      }
    } finally {
      if (searchController === controller) searchController = null;
      if (requestId === operationId) stopOsmLoadingAnimation("place");
    }
  }

  /** Vzorové místo: hotová hranice, není co vyhledávat. */
  window.showInventoryTerritory = (points, label) => {
    cancelAreaDrawing();
    closePlaceSuggestions();
    searchController?.abort();
    refreshController?.abort();
    operationId += 1;
    payload.features = [];
    window.setInventorySearchBoundary(points);
    window.renderInventoryMarkers([]);
    window.renderRegistryFacilityMarkers();
    refreshAreaEditor();
    placeInput.value = label;
    selectedPlaceSuggestion = null;
    selectedPlaceQuery = "";
    startOsmLoadingAnimation();
    window.setTimeout(() => refreshInventory({showLoading:true}), 0);
  };
  // Hranice, kterou měl uživatel před otevřením vzorového místa.
  let ownTerritory = null;
  window.addEventListener("message", event => {
    if (event.source !== window.parent || event.data?.source !== "nearby-analysis-host") return;
    if (event.data.type === "show-territory" && Array.isArray(event.data.points)) {
      const own = window.inventoryEditableBoundary;
      ownTerritory ||= own && {points:own.map(point => [...point]), label:placeInput.value};
      window.showInventoryTerritory(event.data.points, String(event.data.label || ""));
    }
    if (event.data.type === "restore-territory" && ownTerritory) {
      window.showInventoryTerritory(ownTerritory.points, ownTerritory.label);
      ownTerritory = null;
    }
  });

  function osmSearchCriteria(items, areas) {
    const tagsByKey = new Map();
    const schoolAddresses = new Map();
    const selectedMunicipality = foldSchoolText(
      selectedPlaceSuggestion?.properties?.city || ""
    );
    for (const record of window.inventoryPayload?.schoolCapacityCatalog || []) {
      const recordMunicipality = foldSchoolText(record.municipality || "");
      if (!selectedMunicipality || !recordMunicipality
        || (!recordMunicipality.includes(selectedMunicipality)
          && !selectedMunicipality.includes(recordMunicipality))) {
        continue;
      }
      const street = String(record.street || "").trim();
      const houseNumber = String(record.house_number || "").trim();
      const orientationNumber = String(record.orientation_number || "").trim();
      const fullHouseNumber = [houseNumber, orientationNumber].filter(Boolean).join("/");
      if (!street || !fullHouseNumber) continue;
      schoolAddresses.set(street + "|" + fullHouseNumber, [street, fullHouseNumber]);
    }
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
    const inclusionAreas = areas.filter((area, index) =>
      (window.inventoryAreaMetadata[index]?.operation || "include") === "include");
    if (!inclusionAreas.length) throw new Error("Není vybrána žádná zahrnující hranice.");
    const boxes = inclusionAreas.flatMap(area => {
      if (!Array.isArray(area) || area.length < 3
        || area.some(point => !Array.isArray(point) || point.length !== 2
          || !Number.isFinite(point[0]) || !Number.isFinite(point[1]))) {
        throw new Error("Plocha zájmu obsahuje neplatné souřadnice.");
      }
      const latitudes = area.map(point => point[0]);
      const longitudes = area.map(point => point[1]);
      const middleLatitude = (Math.min(...latitudes) + Math.max(...latitudes)) / 2;
      const latitudeSpanMeters = (Math.max(...latitudes) - Math.min(...latitudes)) * 111320;
      const longitudeSpanMeters = (Math.max(...longitudes) - Math.min(...longitudes))
        * 111320 * Math.max(0.01, Math.cos(middleLatitude * Math.PI / 180));
      const areaSpanMeters = Math.max(latitudeSpanMeters, longitudeSpanMeters);
      const bufferMeters = areaSpanMeters <= 20000 ? 3000
        : areaSpanMeters <= 60000 ? 1500 : 500;
      const latitudeBuffer = bufferMeters / 111320;
      const longitudeBuffer = bufferMeters
        / (111320 * Math.max(0.01, Math.cos(middleLatitude * Math.PI / 180)));
      const south = Math.max(-90, Math.min(...latitudes) - latitudeBuffer);
      const west = Math.max(-180, Math.min(...longitudes) - longitudeBuffer);
      const north = Math.min(90, Math.max(...latitudes) + latitudeBuffer);
      const east = Math.min(180, Math.max(...longitudes) + longitudeBuffer);
      const rows = Math.min(8, Math.max(1, Math.ceil((north - south) / .08)));
      const columns = Math.min(8, Math.max(1, Math.ceil((east - west) / .12)));
      return Array.from({length:rows}, (_,row) =>
        Array.from({length:columns}, (_,column) => {
          const tileSouth = south + (north - south) * row / rows;
          const tileNorth = south + (north - south) * (row + 1) / rows;
          const tileWest = west + (east - west) * column / columns;
          const tileEast = west + (east - west) * (column + 1) / columns;
          return {south:tileSouth, west:tileWest, north:tileNorth, east:tileEast};
        })
      ).flat();
    });
    return {tagsByKey, schoolAddresses, boxes, inclusionAreas};
  }

  function matchesOsmCriteria(tags, {tagsByKey, schoolAddresses}) {
    for (const [key, values] of tagsByKey) {
      if (values.has(tags[key])) return true;
    }
    return schoolAddresses.has(tags["addr:street"] + "|" + tags["addr:housenumber"]);
  }

  function buildOverpassQueries({tagsByKey, schoolAddresses, boxes}) {
    const escapeOverpassString = value => String(value)
      .replace(/\\/g, "\\\\")
      .replace(/"/g, "\\\"");
    const schoolAddressSelectors = [...schoolAddresses.values()].map(([street, number]) =>
      `nwr["addr:street"="${escapeOverpassString(street)}"]`
        + `["addr:housenumber"="${escapeOverpassString(number)}"]`);
    return boxes.map(box => {
      const bbox = [box.south, box.west, box.north, box.east]
        .map(value => value.toFixed(7)).join(",");
      const selectors = [...tagsByKey.entries()].map(([key, values]) => {
        const alternatives = [...values].sort().map(value => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
        return `  nwr["${key}"~"^(${alternatives})$"](${bbox});`;
      });
      selectors.push(...schoolAddressSelectors.map(selector =>
        `  ${selector}(${bbox});`
      ));
      return `[out:json][timeout:60];\n(\n${selectors.join("\n")}\n);\nout center;`;
    });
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

  function itemTagMatches(item, tags) {
    return (item.osm_tags || []).some(encodedTag => {
      const separator = encodedTag.indexOf("=");
      return separator > 0
        && tags[encodedTag.slice(0, separator)] === encodedTag.slice(separator + 1);
    });
  }

  /** Rozliší tělocvičnu od kryté haly; venkovní sportoviště nevrátí nic. */
  function isSchoolSportsBuilding(tags, name) {
    return tags.amenity === "school"
      && /\bbazen|telocvicn|sportovni hal/.test(foldSchoolText(name || tags.name));
  }

  function sportsHallRef(tags, name) {
    const isSportsPlace = ["sports_centre", "sports_hall"].includes(tags.leisure)
      || ["sports_hall", "hall"].includes(tags.building) || isSchoolSportsBuilding(tags, name);
    if (!isSportsPlace) return null;
    const text = foldSchoolText([name, tags.name, tags.official_name, tags.description]
      .filter(Boolean).join(" "));
    if (/telocvicn/.test(text)) return "VYB_04";
    // Haly na jeden jiný sport a zábavní provozy nejsou veřejná sportovní hala.
    if (/squash|laser|fitness|\bgym\b|bowling|boulder|lezeck|motokar|kynolog|jezdeck|\bjump|trampolin|curling|\btrznic/.test(text)) return null;
    const otherSports = (tags.sport || "").split(/\s*;\s*/).filter(Boolean);
    if (otherSports.length && otherSports.every(sport =>
      /^(squash|fitness|climbing|equestrian|shooting|karting|dog_|laser|10pin|9pin|billiards|yoga|bodybuilding|martial_arts|boxing|dance|trampoline|curling)/
        .test(sport))) return null;
    const indoor = tags.leisure === "sports_hall" || tags.indoor === "yes"
      || ["sports_hall", "hall"].includes(tags.building)
      || /\bhala\b|sokolovn|orlovn|kryt[aey]\b/.test(text);
    const indoorSport = /(^|;)(badminton|basketball|volleyball|handball|floorball|futsal|table_tennis|multi)(;|$)/
      .test(tags.sport || "");
    return indoor || (tags.building && indoorSport) ? "VYB_05B" : null;
  }

  /* Finanční úřady, inspekce ani školy hasičů nejsou samospráva. */
  function isMunicipalOffice(tags, name) {
    if (tags.amenity === "townhall") return true;
    if (tags.office !== "government") return false;
    const text = foldSchoolText([name, tags.name, tags.official_name].filter(Boolean).join(" "));
    if (!text.trim()) return ["administrative", "register_office"].includes(tags.government);
    return /magistrat|radnic|matri[ck]|zivnostensk|(mestsk|obecni|krajsk|osadni|mistni)\S* urad|urad mestsk|^obec |^mesto |^mestys |statutarni mesto/
      .test(text);
  }

  function parkingCatalogRefs(tags) {
    if (tags.amenity === "bicycle_parking") return new Set(["VYB_15B_2"]);
    if (tags.amenity !== "parking") return new Set();
    if (tags.park_ride === "yes") return new Set(["VYB_15B_1", "VYB_15A_4"]);
    if (["street_side", "lane"].includes(tags.parking)
      || tags.residential === "yes" || tags.access === "residents") {
      return new Set(["VYB_15A_1"]);
    }
    if (tags.access === "private"
      || ["underground", "multi-storey"].includes(tags.parking)) return new Set(["VYB_15A_4"]);
    return new Set(["VYB_15A_3"]);
  }

  function candidateRefsFor(
    tags,
    items,
    name = tags.name || tags.official_name || "",
    location = null
  ) {
    const schoolRefs = schoolCatalogRefs(tags, name);
    const socialRefs = socialCatalogRefs(tags, name);
    return items.filter(item => {
      if (item.ref === "VYB_11") return isMunicipalOffice(tags, name);
      const rules = item.osm_match_rules;
      if (Array.isArray(rules) && rules.length) {
        return rules.some(rule => {
          if (rule === "age_grouped_playground") {
            return playgroundCatalogRef(tags, name) === item.ref;
          }
          if (rule === "outdoor_sports_area" && item.ref === "VYB_03C") {
            return ["pitch", "tennis_court", "fitness_station"].includes(tags.leisure)
              || (tags.leisure === "sports_centre" && tags.sport === "tennis");
          }
          if (rule === "recycling_center") {
            const wasteAmenity = ["waste_transfer_station", "waste_disposal", "recycling"]
              .includes(tags.amenity) || tags.landuse === "landfill";
            if (!wasteAmenity) return false;
            const text = foldSchoolText([
              name,
              tags.name,
              tags.official_name,
              tags.operator,
              tags.description,
            ].filter(Boolean).join(" "));
            const namedCenter = text.includes("sberny dvur")
              || text.includes("sberne stredisko")
              || text.includes("recyklacni centrum");
            const dedicatedTransferStation = tags.amenity === "waste_transfer_station";
            return dedicatedTransferStation
              || tags.recycling_type === "centre"
              || namedCenter;
          }
          if (rule === "indoor_sports_hall") return sportsHallRef(tags, name) === item.ref;
          if (rule === "school_gym") return sportsHallRef(tags, name) === item.ref;
          if (rule === "parking") return parkingCatalogRefs(tags).has(item.ref);
          if (rule === "cultural_hall") {
            if (["events_venue", "conference_centre"].includes(tags.amenity)) return true;
            return tags.amenity === "community_centre"
              && /kultur|spolecensk|divadel|\bsal\b/.test(foldSchoolText(name));
          }
          if (rule === "public_transport_stop") {
            return tags.highway === "bus_stop" || tags.railway === "tram_stop"
              || tags.public_transport === "platform"
              || (["halt", "station"].includes(tags.railway) && tags.disused !== "yes");
          }
          if (rule === "tag") return itemTagMatches(item, tags);
          return false;
        });
      }
      if (["candidate", "broad_candidate"].includes(item.osm_status)
        && schoolRefs.has(item.ref)) return true;
      if (item.osm_status === "candidate"
        && (item.osm_tags || []).some(encodedTag => {
          const separator = encodedTag.indexOf("=");
          return separator > 0 && tags[encodedTag.slice(0, separator)] === encodedTag.slice(separator + 1);
        })) return true;
      if (item.osm_status === "broad_candidate"
        && item.category === "ZDRAVOTNICTVÍ A LÉKÁRENSKÁ PÉČE"
        && (item.osm_tags || []).some(encodedTag => {
          const separator = encodedTag.indexOf("=");
          return separator > 0 && tags[encodedTag.slice(0, separator)] === encodedTag.slice(separator + 1);
        })) return true;
      if (item.osm_status === "broad_candidate"
        && ["SOCIÁLNÍ SLUŽBY", "SOCIÁLNÍ SLUŽBY A DOSTUPNÉ BYDLENÍ"].includes(item.category)) {
        return socialRefs.has(item.ref);
      }
      if (item.osm_status === "broad_candidate"
        && ["VYB_18A", "VYB_18B", "VYB_18C"].includes(item.ref)) {
        const tagMatch = (item.osm_tags || []).some(encodedTag => {
          const separator = encodedTag.indexOf("=");
          return separator > 0 && tags[encodedTag.slice(0, separator)] === encodedTag.slice(separator + 1);
        });
        if (!tagMatch) return false;
        if (item.ref === "VYB_18B") {
          return tags.location === "underground" || tags.underground === "yes";
        }
        if (item.ref === "VYB_18C") {
          return tags.location !== "underground" && tags.underground !== "yes";
        }
        return true;
      }
      return false;
    })
      .map(item => item.ref);
  }

  function playgroundCatalogRef(tags, name) {
    if (tags.leisure !== "playground") return null;
    const text = foldSchoolText([
      name,
      tags.name,
      tags.official_name,
      tags.description
    ].filter(Boolean).join(" "));
    if (/\b(predskol|matersk|preschool)\w*/.test(text)) return "VYB_03A";
    if (/\b(mladsi skolni|younger school)\b/.test(text)) return "VYB_03B";
    if (/\b(mladez|dospel|teen|adult)\w*/.test(text)) return "VYB_03C";
    const ageValue = key => {
      const match = String(tags[key] || "").match(/\d+(?:[.,]\d+)?/);
      return match ? Number(match[0].replace(",", ".")) : null;
    };
    const minimum = ageValue("min_age");
    const maximum = ageValue("max_age");
    if (maximum !== null && maximum <= 6) return "VYB_03A";
    if ((minimum !== null && minimum >= 13) || (maximum !== null && maximum >= 13)) {
      return "VYB_03C";
    }
    if (minimum !== null || maximum !== null) return "VYB_03B";
    return "VYB_03C";
  }

  function socialCatalogRefs(tags, name) {
    const text = foldSchoolText([
      name,
      tags.name,
      tags.official_name,
      tags.social_facility,
      tags.description
    ].filter(Boolean).join(" "));
    const socialType = foldSchoolText(tags.social_facility);
    const refs = new Set();
    if (/detske centrum rodinneho typu|chovanek/.test(text)) {
      refs.add("SOCIAL_AMBULATORY_SOCIAL_CARE");
    } else if (/crisis|kriz|azyl|klokan/.test(text) || socialType.includes("crisis")) {
      refs.add("SOCIAL_CRISIS_SERVICES");
    } else if (/nursing_home|domov (pro )?(seniory|duchodcu)|penzion pro (seniory|duchodce)|pecovatelsk|\bdps\b/
      .test(text + " " + socialType)
      || (/assisted_living|group_home/.test(socialType)
        && /senior/.test(tags["social_facility:for"] || ""))) {
      refs.add("VYB_06B");
    } else if (/nizkoprah|low_threshold/.test(text + " " + socialType)) {
      refs.add("SOCIAL_LOW_THRESHOLD_DAY_CENTER");
    } else if (/ambulant|ambulatory|outreach/.test(text + " " + socialType)) {
      refs.add("SOCIAL_AMBULATORY_SOCIAL_CARE");
    } else if (/noclehar|shelter/.test(text + " " + socialType)) {
      refs.add("SOCIAL_NIGHT_SHELTER");
    } else if (/pul cesty|halfway/.test(text + " " + socialType)) {
      refs.add("SOCIAL_HALFWAY_HOUSE");
    } else if (/zdravotnim postizen|zrakove postizen|chranen|ustav socialni pece|disability|group_home/.test(text + " " + socialType)) {
      refs.add("SOCIAL_DISABILITY_SERVICES");
    } else if (/denni stacion|centrum dennich sluzeb|day_care/.test(text + " " + socialType)) {
      refs.add("VYB_06A");
    }
    return refs;
  }

  function foldSchoolText(value) {
    return String(value || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  }

  function schoolCatalogRefs(tags, name, registryMatches = []) {
    const refs = new Set();
    for (const match of registryMatches) {
      const facility = foldSchoolText(match.facility_name || "");
      if (facility.includes("materska skola")) refs.add("VYB_01");
      else if (facility.includes("zakladni umelecka skola")) refs.add("VYB_02C_2");
      else if (facility.includes("zakladni skola")) {
        refs.add("VYB_02A");
        refs.add("VYB_02B");
      } else if (facility.includes("stredni skola") || facility.includes("gymnazium")
        || facility.includes("konzervator") || facility.includes("uciliste")
        || facility.includes("vyssi odborna skola")) refs.add("VYB_02C_1");
    }

    const amenity = tags.amenity;
    const schoolType = String(tags.school || "").toLowerCase();
    const text = foldSchoolText([
      name,
      tags.name,
      tags.official_name,
      tags.short_name,
      tags["isced:level"],
      tags["school:level"],
      tags.grades,
      tags["school:grades"],
      tags.description
    ].filter(Boolean).join(" "));
    if (amenity === "kindergarten") refs.add("VYB_01");
    else if (amenity === "music_school" || schoolType === "art" || schoolType === "music") {
      refs.add("VYB_02C_2");
    } else if (amenity === "school" && !isSchoolSportsBuilding(tags, name)) {
      const levels = new Set(
        String(tags["isced:level"] || tags["school:level"] || "").match(/\d+/g) || []
      );
      const arts = /\bzakladni umelecka skola\b|\bzus\b|art school/.test(text);
      const kindergarten = /\bmaterska skola\b|\bms\b|kindergarten/.test(text);
      const basic = /\bzakladni skola\b|\bzs\b|elementary school|basic school/.test(text);
      const secondary = /\bstredni\b|\bgymnazium\b|\bkonzervator\b|\blyceum\b|\bss\b|\bsos\b|\bsou\b|\bsps\b|odborne uciliste|\buciliste\b|vyssi odborna skola|\bvos\b|high school|vocational school/.test(text);
      const gradeRefs = new Set();
      const gradesText = foldSchoolText([tags.grades, tags["school:grades"], tags.description]
        .filter(Boolean).join(" "));
      for (const [, startText, endText] of gradesText.matchAll(/(\d{1,2})\s*[-–]\s*(\d{1,2})/g)) {
        const start = Number(startText);
        const end = Number(endText);
        if (start <= 5 && end >= 1) gradeRefs.add("VYB_02A");
        if (start <= 9 && end >= 6) gradeRefs.add("VYB_02B");
      }
      for (const gradeText of gradesText.match(/\d+/g) || []) {
        const grade = Number(gradeText);
        if (grade >= 1 && grade <= 5) gradeRefs.add("VYB_02A");
        if (grade >= 6 && grade <= 9) gradeRefs.add("VYB_02B");
      }
      if (arts) refs.add("VYB_02C_2");
      else {
        if (kindergarten) refs.add("VYB_01");
        if (levels.has("1")) refs.add("VYB_02A");
        if (levels.has("2")) refs.add("VYB_02B");
        if (levels.has("3")) refs.add("VYB_02C_1");
      }
      if (!levels.size && !arts) {
        if (schoolType === "primary") {
          refs.add("VYB_02A");
          refs.add("VYB_02B");
        }
        else if (schoolType === "secondary") {
          if (basic) refs.add("VYB_02B");
          else if (secondary) refs.add("VYB_02C_1");
        } else if (basic) {
          refs.add("VYB_02A");
          refs.add("VYB_02B");
        } else if (secondary) refs.add("VYB_02C_1");
      }
      if (gradeRefs.size) {
        refs.delete("VYB_02A");
        refs.delete("VYB_02B");
        gradeRefs.forEach(ref => refs.add(ref));
      }
    }
    return refs;
  }

  /* Plocha na jedno stání je ověřená na parkovištích, která mají v OSM plochu
   * i skutečný počet stání: 422 povrchových a 477 podél ulic. */
  function parkingEnrichment(tags, areaM2) {
    const isBicycle = tags.amenity === "bicycle_parking";
    if (!isBicycle && tags.amenity !== "parking") return undefined;
    const tagged = /^\s*\d+\s*$/.test(tags.capacity || "") ? Number(tags.capacity) : null;
    const parkingType = isBicycle ? "bicycle"
      : tags.park_ride === "yes" ? "park_and_ride"
        : ["multi-storey", "underground"].includes(tags.parking) ? "multi_storey"
          : ["street_side", "lane"].includes(tags.parking) ? "street_side" : "surface";
    const record = {
      parking_type:parkingType,
      car_spaces:isBicycle ? null : tagged,
      bicycle_spaces:isBicycle ? tagged : null,
      method:tagged === null ? "not_available" : "osm_capacity_tag",
      confidence:tagged === null ? "unknown" : "tagged",
      source:tagged === null
        ? "OpenStreetMap bez počtu stání" : "OpenStreetMap – uvedený počet stání",
    };
    if (isBicycle || tagged !== null || !(areaM2 > 0)) return record;
    const areaPerStall = parkingType === "multi_storey" ? 35
      : parkingType === "street_side" ? 16.5
        : areaM2 < 500 ? 20 : 25;
    const levels = parkingType === "multi_storey"
      ? Math.max(1, Number(tags["building:levels"]) || 1) : 1;
    return {
      ...record,
      car_spaces:Math.max(1, Math.round(areaM2 * levels / areaPerStall)),
      method:"geometry_scenario",
      confidence:"scenario",
      assumption_m2_per_space:areaPerStall,
      source:"Odhad z plochy parkoviště v OpenStreetMap",
    };
  }

  async function refreshInventory({showLoading = false} = {}) {
    window.clearTimeout(boundaryRefreshTimer);
    if (!showLoading) endLoadingAnimation();
    if (!window.inventoryAreas.length) {
      stopOsmLoadingAnimation();
      setStatus("Před obnovením přidejte alespoň jednu hranici zájmu.", true);
      return;
    }
    window.refreshInventorySearch = refreshInventory;
    const requestId = ++operationId;
    searchController?.abort();
    searchController = null;
    refreshController?.abort();
    refreshController = new AbortController();
    const controller = refreshController;
    let refreshWatchdog = null;
    window.inventoryRefreshInProgress = true;
    setSourceStatus("osm", "orange");
    setStatus("Načítám objekty z OpenStreetMap…");
    if (showLoading) startOsmLoadingAnimation();
    refreshWatchdog = window.setTimeout(() => {
      if (refreshController === controller && !controller.signal.aborted) {
        setSourceStatus("osm", "red");
        setStatus(
          "Vybavenosti se nepodařilo obnovit: OpenStreetMap neodpověděla včas.",
          true
        );
        stopOsmLoadingAnimation();
        controller.abort();
      }
    }, 90000);
    try {
      const [items] = await Promise.all([loadCatalog()]);
      const criteria = osmSearchCriteria(items, window.inventoryAreas);
      const response = await window.loadOsmElements({
        kind:"poi",
        areas:criteria.inclusionAreas,
        boxes:criteria.boxes,
        buildQueries:() => buildOverpassQueries(criteria),
        accept:element => matchesOsmCriteria(element.tags, criteria),
        signal:controller.signal,
        onProgress:updateOsmLoadingAnimation,
      });
      if (controller.signal.aborted) return;
      const seen = new Set();
      const features = [];
      let nextBatchDeadline = performance.now() + 6;
      for (const element of response.elements) {
        if (controller.signal.aborted) return;
        const id = element.type + ":" + element.id;
        const location = getElementLocation(element);
        if (!seen.has(id) && location) {
          seen.add(id);
          const tags = element.tags || {};
          features.push({
            source:"live_overpass",
            osm_type:element.type,
            osm_id:element.id,
            name:tags.name || tags.official_name || tags.brand || "",
            tags,
            location,
            geometry_area_m2:element.area_m2 || null,
            parking_enrichment:parkingEnrichment(tags, element.area_m2),
            distance_to_boundary_m:null,
            matched_catalog_refs:candidateRefsFor(tags, items, tags.name || "", location),
            osm_url:`https://www.openstreetmap.org/${element.type}/${element.id}`
          });
        }
        if (performance.now() >= nextBatchDeadline) {
          await new Promise(resolve => window.setTimeout(resolve, 0));
          nextBatchDeadline = performance.now() + 6;
        }
      }
      const liveOsmKeys = new Set(features.map(feature =>
        feature.osm_type && feature.osm_id != null
          ? feature.osm_type + ":" + feature.osm_id
          : null
      ).filter(Boolean));
      const featureOsmKey = feature => feature.osm_type && feature.osm_id != null
        ? feature.osm_type + ":" + feature.osm_id
        : null;
      const mergeFeatureData = (existing, incoming) => {
        const merged = {
          ...existing,
          ...incoming,
          tags:{...(existing.tags || {}), ...(incoming.tags || {})},
          matched_catalog_refs:[...new Set([
            ...(existing.matched_catalog_refs || []),
            ...(incoming.matched_catalog_refs || []),
          ])],
        };
        [
          "parking_enrichment",
          "school_registry_matches",
          "official_registry_matches",
          "official_ruian_codes",
          "official_school_sources",
        ].forEach(key => {
          const previous = existing[key];
          const current = incoming[key];
          if (previous !== undefined
            && (current === undefined || current === null
              || (Array.isArray(current) && current.length === 0))) {
            merged[key] = previous;
          } else if (Array.isArray(previous) && Array.isArray(current)) {
            merged[key] = [...new Set([...previous, ...current])];
          }
        });
        return merged;
      };
      const priorOsmFeatures = new Map();
      [...baseFeatures, ...(payload.features || [])].forEach(feature => {
        const key = featureOsmKey(feature);
        if (key) {
          const existing = priorOsmFeatures.get(key);
          priorOsmFeatures.set(
            key,
            existing ? mergeFeatureData(existing, feature) : feature
          );
        }
      });
      const retainedByIdentity = new Map();
      const retainedFeatures = [];
      [...baseFeatures, ...(payload.features || []).filter(feature =>
        feature.source !== "live_overpass"
      )].forEach(feature => {
        const key = featureOsmKey(feature);
        if (!key) {
          retainedFeatures.push(feature);
          return;
        }
        if (liveOsmKeys.has(key)) return;
        const existing = retainedByIdentity.get(key);
        if (existing) {
          Object.assign(existing, mergeFeatureData(existing, feature));
          return;
        }
        retainedByIdentity.set(key, feature);
        retainedFeatures.push(feature);
      });
      const mergedLiveFeatures = features.map(feature => {
        const existing = priorOsmFeatures.get(featureOsmKey(feature));
        return existing ? mergeFeatureData(existing, feature) : feature;
      });
      const refreshedFeatures = [...retainedFeatures, ...mergedLiveFeatures];
      payload.features = window.mergeEducationRegistryFeatures
        ? window.mergeEducationRegistryFeatures(refreshedFeatures)
        : refreshedFeatures;
      window.estimateMissingSchoolCapacities?.(payload.features);
      window.enrichSocialServiceCandidates?.(payload.features);
      window.updateInventoryForBoundary({skipDataRefresh:true, skipInventoryRefresh:true});
      setSourceStatus("osm", response.failedTiles ? "orange" : "green");
      setStatus(response.failedTiles
        ? `Vybrané území přesahuje okresy Brno-město a Brno-venkov a veřejný server `
          + `OpenStreetMap neodpovídá. Zobrazeno je ${features.length} objektů, mimo `
          + "oba okresy mohou některé chybět."
        : "");
    } catch (error) {
      if (requestId !== operationId) return;
      setSourceStatus("osm", "red");
      if (error.name === "AbortError") {
        setStatus(
          "Načítání kandidátů z OpenStreetMap bylo přerušeno nebo dosáhlo časového limitu.",
          true
        );
      } else {
        setStatus("Vybavenosti se nepodařilo obnovit: " + error.message, true);
      }
    } finally {
      if (refreshWatchdog !== null) window.clearTimeout(refreshWatchdog);
      if (refreshController === controller) {
        refreshController = null;
        window.inventoryRefreshInProgress = false;
      }
      if (requestId === operationId) {
        stopOsmLoadingAnimation();
      }
    }
  }

  window.refreshInventorySearch = refreshInventory;
  window.cancelBoundaryInventoryRefresh = () => window.clearTimeout(boundaryRefreshTimer);
  window.scheduleBoundaryInventoryRefresh = () => {
    window.clearTimeout(boundaryRefreshTimer);
    if (refreshController) {
      operationId += 1;
      refreshController.abort();
      refreshController = null;
      stopOsmLoadingAnimation();
      window.inventoryRefreshInProgress = false;
    }
    boundaryRefreshTimer = window.setTimeout(() => {
      if (!window.inventoryRefreshInProgress) refreshInventory();
    }, 800);
  };

  loadCatalog().catch(error => {
    setStatus("Katalog vybaveností se nepodařilo načíst: " + error.message, true);
  });

  function finishArea() {
    if (draftPoints.length < 3) {
      setStatus("Plocha musí mít alespoň tři body. Klikněte do mapy a pokračujte.", true);
      return;
    }
    if (draftLayer) map.removeLayer(draftLayer);
    draftVertices.forEach(vertex => map.removeLayer(vertex));
    draftVertices = [];
    const points = draftPoints.map(point => [...point]);
    window.addInventoryArea(points);
    refreshInventory();
    draftPoints = [];
    draftLayer = null;
    drawing = false;
    areaAddButton.classList.remove("is-active");
    areaAddButton.innerHTML = "<span class=\"map-icon-button\" aria-hidden=\"true\"><svg viewBox=\"0 0 24 24\"><path d=\"M12 5v14M5 12h14\"/></svg></span><span>Přidat hranici</span>";
    map.doubleClickZoom.enable();
    map.getContainer().classList.remove("is-drawing-boundary");
    setStatus("Plocha zájmu byla přidána a mapové kandidáty byly obnoveni.");
  }

  function addDraftVertex(point) {
    const icon = L.divIcon({
      className:"",
      html:"<div class=\"boundary-vertex-dot\"></div>",
      iconSize:[14,14],
      iconAnchor:[7,7],
    });
    const vertex = L.marker(point, {
      icon,
      pane:"analysisBoundary",
      interactive:false,
      keyboard:false,
    }).addTo(map);
    draftVertices.push(vertex);
  }

  areaAddButton.addEventListener("click", () => {
    if (!drawing) {
      drawing = true;
      draftPoints = [];
      draftVertices.forEach(vertex => map.removeLayer(vertex));
      draftVertices = [];
      map.closePopup();
      draftLayer = L.polyline([], {color:"#111111", weight:3, dashArray:"8 8"}).addTo(map);
      map.getContainer().classList.add("is-drawing-boundary");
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
    addDraftVertex(event.latlng);
    draftLayer.setLatLngs(draftPoints);
    const pointCount = draftPoints.length;
    const pointNoun = pointCount === 1 ? "bod" : pointCount < 5 ? "body" : "bodů";
    setStatus("Plocha má " + pointCount + " " + pointNoun
      + ". Po třetím bodu klikněte na Dokončit hranici.");
  });
  map.on("dblclick", event => {
    if (!drawing) return;
    event.originalEvent?.preventDefault();
    finishArea();
  });

  placeButton.addEventListener("click", searchPlace);
  placeInput.addEventListener("keydown", event => {
    const options = [...placeSuggestions.querySelectorAll('[role="option"]')];
    if (event.key === "ArrowDown" && options.length) {
      event.preventDefault();
      activePlaceSuggestion = (activePlaceSuggestion + 1) % options.length;
    } else if (event.key === "ArrowUp" && options.length) {
      event.preventDefault();
      activePlaceSuggestion = (activePlaceSuggestion - 1 + options.length) % options.length;
    } else if (event.key === "Escape") {
      closePlaceSuggestions();
      return;
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (options.length) {
        options[Math.max(0,activePlaceSuggestion)]?.click();
        searchPlace();
      } else {
        searchPlace();
      }
      return;
    } else {
      return;
    }
    options.forEach((option,index) =>
      option.setAttribute("aria-selected",String(index === activePlaceSuggestion)));
    placeInput.setAttribute("aria-activedescendant",options[activePlaceSuggestion]?.id || "");
  });
  refreshButton.addEventListener("click", refreshInventory);
  if (window.inventoryAreas.length) refreshInventory({showLoading:true});
  else stopOsmLoadingAnimation();
  window.reportNearbyMapLoadingState?.();
})();
