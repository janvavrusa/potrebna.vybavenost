/* Vrstva „Body Komerční vybavenosti“: obchody, restaurace, služby a ubytování.
 *
 * V Brně a Modřicích bere provozovny z průzkumů města (brno-retail.js: Maloobchod
 * a služby 2025, ubytování i z Průzkumu budov 2018–2020), jinde z OpenStreetMap.
 * Nepatří do katalogu vybavenosti, proto do nalezených kapacit nevstupují;
 * jejich počty přebírá aplikace pro metodiku ÚÚR.
 */
(() => {
  "use strict";

  const FOOD = ["restaurant", "pub", "cafe", "fast_food", "bar", "biergarten", "ice_cream", "food_court"];
  const GROCERY = ["supermarket", "convenience", "general", "bakery", "pastry", "butcher",
    "greengrocer", "deli", "confectionery", "beverages", "cheese", "seafood", "farm", "health_food"];
  const SERVICES = ["hairdresser", "beauty", "massage", "tattoo", "tailor", "shoe_repair", "laundry",
    "dry_cleaning", "car_repair", "locksmith", "copyshop", "photo", "travel_agency", "repair",
    "funeral_directors", "pet_grooming", "sewing", "bookmaker", "pawnbroker", "storage_rental"];
  const LODGING = ["hotel", "motel", "hostel", "guest_house", "apartment"];
  const kinds = [
    {key:"food", label:"Restaurace, kavárny a občerstvení", color:"#c8553d"},
    {key:"grocery", label:"Potraviny a denní zboží", color:"#d99a1c"},
    {key:"shop", label:"Ostatní obchody", color:"#2f7fb8"},
    {key:"services", label:"Služby a řemesla", color:"#7a5cb0"},
    {key:"lodging", label:"Ubytování", color:"#1f8a70"},
    {key:"finance", label:"Banky a pojišťovny", color:"#5d6670"},
  ];
  const kindByKey = new Map(kinds.map(kind => [kind.key, kind]));

  /** Druh komerčního zařízení podle značek OSM, jinak null. */
  function commercialKind(tags = {}) {
    if (FOOD.includes(tags.amenity)) return "food";
    if (tags.amenity === "bank" || tags.office === "insurance") return "finance";
    if (LODGING.includes(tags.tourism)) return "lodging";
    if (tags.shop && !["no", "vacant"].includes(tags.shop)) {
      return GROCERY.includes(tags.shop) ? "grocery"
        : SERVICES.includes(tags.shop) ? "services" : "shop";
    }
    return tags.craft ? "services" : null;
  }
  window.commercialKinds = kinds;
  window.commercialKind = commercialKind;

  let controller = null;
  let loadedAreas = "";
  let renderer = null;
  const layer = L.layerGroup();
  window.commercialLayer = layer;

  const retail = window.BRNO_RETAIL || {areas:[], kinds:[], points:[]};
  const isSurveyed = ([latitude, longitude]) => retail.areas.some(ring => {
    let inside = false;
    for (let index = 0, last = ring.length - 1; index < ring.length; last = index++) {
      const [lat, lon] = ring[index];
      const [lastLat, lastLon] = ring[last];
      if ((lat > latitude) !== (lastLat > latitude)
        && longitude < (lastLon - lon) * (latitude - lat) / (lastLat - lat) + lon) inside = !inside;
    }
    return inside;
  });

  function surveyPopupText(name, kind, assortment) {
    const text = value => window.escapeCommercialText(String(value));
    const isBuilding = assortment === "ubytování";
    return "<b>" + text(name || kind.label) + "</b><br>" + text(kind.label) + "<br>Druh: " + text(assortment)
      + '<br><a target="_blank" rel="noopener" href="' + (isBuilding
        ? 'https://data.brno.cz/datasets/d3afcb7538e04a258353a56e9e94b9cd/explore">Průzkum budov v Brně 2018–2020'
        : 'https://webmaps.kambrno.cz/maloobchod/sortiment">Maloobchod a služby 2025, KAM Brno') + "</a>";
  }

  function popupText(name, kind, tags, element) {
    const text = value => window.escapeCommercialText(String(value));
    const address = [tags["addr:street"], tags["addr:housenumber"]].filter(Boolean).join(" ");
    const type = tags.shop || tags.amenity || tags.tourism || tags.craft || tags.office;
    return "<b>" + text(name || kind.label) + "</b><br>" + text(kind.label)
      + (type ? "<br>Druh v OpenStreetMap: " + text(type) : "")
      + (address ? "<br>" + text(address) : "")
      + (tags.opening_hours ? "<br>Otevírací doba: " + text(tags.opening_hours) : "")
      + '<br><a target="_blank" rel="noopener" href="https://www.openstreetmap.org/'
      + element.type + "/" + element.id + '">OpenStreetMap</a>';
  }

  /** Stejný podnik bývá v OSM bodem i obrysem budovy. */
  function isDuplicate(points, name, latitude, longitude) {
    if (!name) return false;
    return (points.get(name) || []).some(([lat, lon]) =>
      Math.hypot((lat - latitude) * 111320, (lon - longitude) * 72500) < 60);
  }

  window.refreshCommercialPoints = async ({map, includes, excludes, contains}) => {
    const signature = JSON.stringify([includes, excludes]);
    if (signature === loadedAreas) return;
    loadedAreas = signature;
    controller?.abort();
    layer.clearLayers();
    window.commercialSummary = null;
    if (!includes.length) return;
    controller = new AbortController();
    const {signal} = controller;
    const boxes = includes.map(area => ({
      south:Math.min(...area.map(point => point[0])), north:Math.max(...area.map(point => point[0])),
      west:Math.min(...area.map(point => point[1])), east:Math.max(...area.map(point => point[1])),
    }));
    try {
      const response = await window.loadOsmElements({
        kind:"poi", areas:includes, boxes, signal,
        accept:element => Boolean(commercialKind(element.tags)),
        buildQueries:() => boxes.map(box => {
          const bounds = [box.south, box.west, box.north, box.east].join(",");
          return "[out:json][timeout:25];("
            + ['"shop"', '"craft"', '"amenity"~"^(' + FOOD.join("|") + '|bank)$"',
              '"tourism"~"^(' + LODGING.join("|") + ')$"', '"office"="insurance"']
              .map(filter => "nwr[" + filter + "](" + bounds + ");").join("")
            + ");out tags center;";
        }),
      });
      if (signal.aborted) return;
      renderer ||= L.svg({pane:"commercialPoints", padding:.3});
      const counts = Object.fromEntries(kinds.map(kind => [kind.key, 0]));
      const names = new Map();
      const addPoint = (latitude, longitude, kind, popup) => {
        counts[kind.key]++;
        L.circleMarker([latitude, longitude], {
          renderer, pane:"commercialPoints", radius:4.5, weight:1.2, color:"#fff",
          fillColor:kind.color, fillOpacity:.95,
        }).bindPopup(popup).addTo(layer);
      };
      let surveyed = 0;
      for (const [latitude, longitude, kindIndex, name, assortment] of retail.points) {
        if (!contains([latitude, longitude], includes, excludes)) continue;
        const kind = kindByKey.get(retail.kinds[kindIndex]);
        surveyed++;
        addPoint(latitude, longitude, kind, () => surveyPopupText(name, kind, assortment));
      }
      let mapped = 0;
      for (const element of response.elements) {
        const tags = element.tags || {};
        const latitude = element.lat ?? element.center?.lat;
        const longitude = element.lon ?? element.center?.lon;
        const kind = kindByKey.get(commercialKind(tags));
        if (!kind || !Number.isFinite(latitude) || !Number.isFinite(longitude)
          || isSurveyed([latitude, longitude])
          || !contains([latitude, longitude], includes, excludes)) continue;
        const name = tags.name || tags.brand || "";
        if (isDuplicate(names, name, latitude, longitude)) continue;
        if (name) names.set(name, [...(names.get(name) || []), [latitude, longitude]]);
        mapped++;
        addPoint(latitude, longitude, kind, () => popupText(name, kind, tags, element));
      }
      window.commercialSummary = {counts, surveyed, mapped, complete:!response.failedTiles};
      window.applyMapSourceVisibility?.();
    } catch (error) {
      if (signal.aborted) return;
      loadedAreas = "";
      console.error("Komerční vybavenost se nepodařilo načíst.", error);
    }
  };
})();
