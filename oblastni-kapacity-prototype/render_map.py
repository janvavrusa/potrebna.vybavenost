#!/usr/bin/env python3
"""Render the live GPX/OSM report as a standalone Leaflet map."""

from __future__ import annotations

import json
import argparse
import html
from pathlib import Path

from capacity_policy import reserve_conversion


ROOT = Path(__file__).resolve().parent
REPORT = ROOT / "export-report-live.json"
OUTPUT = ROOT / "export-map.html"


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("report", nargs="?", type=Path, default=REPORT)
    parser.add_argument("--out", type=Path, default=OUTPUT)
    args = parser.parse_args()

    report = json.loads(args.report.read_text(encoding="utf-8"))
    catalog = json.loads((ROOT / "equipment_catalog.json").read_text(encoding="utf-8"))
    features = report["features"]
    boundary = report["boundary"]["coordinates"]
    live_by_ref = {
        item["ref"]: item
        for item in report.get("equipment_summary", [])
    }
    inventory_rows = []
    categories = [
        "ŠKOLSTVÍ A VÝCHOVA",
        "VEŘEJNÁ PROSTRANSTVÍ, ZELEŇ A SPORT",
        "SOCIÁLNÍ SLUŽBY A DOSTUPNÉ BYDLENÍ",
        "ZDRAVOTNICTVÍ A LÉKÁRENSKÁ PÉČE",
        "KULTURA, SPRÁVA A MALOOBCHOD",
        "DOPRAVA, PARKOVÁNÍ A BEZPEČNOST",
        "PARKOVÁNÍ",
        "TECHNICKÁ INFRASTRUKTURA A VODNÍ HOSPODÁŘSTVÍ",
        "OSTATNÍ / UŽIVATELSKÉ SCÉNÁŘE",
    ]
    for category_index, category in enumerate(categories):
        inventory_rows.append(
            '<div class="inventory-group-header" data-category="' +
            html.escape(category, quote=True) + '">' +
            '<span class="category-header-shape shape-' +
            ["circle", "square", "triangle", "diamond", "hexagon", "pentagon", "parking", "technical", "square"][category_index] +
            '" style="background:' +
            ["#608b52", "#5685a0", "#ba873d", "#aa6770", "#8068a3", "#408b83", "#4a79b8", "#608b52", "#608b52"][category_index] +
            '"></span><strong>' + html.escape(category) + '</strong><button type="button" class="inventory-collapse" aria-label="Sbalit skupinu"></button></div>'
        )
        for item in [candidate for candidate in catalog["items"] if candidate["category"] == category]:
            live = live_by_ref.get(item["ref"])
            candidate = live.get("osm_candidate_count") if live else None
            reserve, reserve_source = reserve_conversion(item)
            if item["ref"] == "VYB_15A_1":
                parking_capacity = (report.get("parking_summary") or {}).get(
                    "scenario_total_car_spaces"
                )
                reserve = (
                    round(parking_capacity * 0.15 / candidate, 2)
                    if parking_capacity and candidate
                    else None
                )
            capacity = candidate
            candidate_text = "-" if candidate is None else str(candidate)
            inventory_rows.append(
                '<div class="inventory-row" data-category="' + html.escape(item["category"], quote=True) +
                '" data-name="' + html.escape(item["name"].lower(), quote=True) +
                '" data-ref="' + html.escape(item["ref"], quote=True) + '">' +
                '<div><strong>' + html.escape(item["name"]) + '</strong><small>' +
                html.escape(item["category"]) + " • nalezeno " + candidate_text + " ks</small></div>" +
                '<div class="metric-cell">' +
                ('<input class="metric-input capacity-input" type="number" value="' + str(capacity) + '" aria-label="Kapacita ' +
                 html.escape(item["name"], quote=True) + '">' if capacity is not None
                 else '<input class="metric-input capacity-input" type="number" placeholder="nezjištěno" aria-label="Kapacita ' +
                 html.escape(item["name"], quote=True) + '">' ) +
                '<span class="metric-unit">ks</span><span class="metric-multiply" aria-label="krát">×</span></div>' +
                '<div class="metric-cell reserve-cell">' +
                ('<input class="metric-input reserve-input" type="number" value="' + str(reserve) +
                 '" title="' + html.escape(reserve_source, quote=True) + '" aria-label="Rezerva ' +
                 html.escape(item["name"], quote=True) + '">' if reserve is not None
                 else '<input class="metric-input reserve-input" type="number" placeholder="nezjištěno" title="' +
                 html.escape(reserve_source, quote=True) + '" aria-label="Rezerva ' +
                 html.escape(item["name"], quote=True) + '">' ) +
                '<span class="metric-unit">ks</span><span class="metric-equals" aria-label="rovná se">=</span>' +
                '<span class="metric-total">celkem 0 ks</span></div></div>'
            )
    payload = json.dumps(
        {
            "boundary": boundary,
            "features": features,
            "equipment": catalog["items"],
            "equipmentSummary": report.get("equipment_summary", []),
            "parkingSummary": report.get("parking_summary"),
            "schoolRegistrySummary": report.get("school_registry_summary"),
        },
        ensure_ascii=False,
    ).replace("<", "\\u003c").replace(">", "\\u003e").replace("&", "\\u0026")

    page = """<!doctype html>
<html lang="cs">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Export.gpx - nalezene objekty OSM</title>
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
  <style>
    html, body, #map { width: 100%; height: 100%; margin: 0; }
    .panel { display:none !important; }
    .panel {
      position: absolute; z-index: 1000; top: 12px; left: 52px;
      min-width: 205px; background:#fff; border:1px solid #e4e8df;
      border-radius:17px; padding:14px 15px;
      box-shadow:0 3px 14px rgba(20,30,15,.05);
      font-family:"DM Sans","Segoe UI",sans-serif; font-size:9px; color:#1b211a;
    }
    .panel strong { display:block; margin-bottom:8px; font-size:12px; letter-spacing:-.2px; }
    .panel label { display:flex; align-items:center; gap:7px; margin:6px 0; cursor:pointer; color:#71776e; font-size:9px; }
    .dot { display:inline-block; flex:0 0 8px; width:8px; height:8px; border-radius:50%; margin-right:0; }
    .leaflet-tile-pane { filter: grayscale(1) brightness(1.08) contrast(.88); }
    .map-marker { display:grid; place-items:center; color:#111; border:0;
      box-shadow:none; font:900 13px Arial,sans-serif; box-sizing:border-box; }
    .map-marker.assigned { border:0; }
    .map-marker.unassigned { background:#111; color:#fff; border:0; }
    .map-marker.circle { border-radius:50%; }
    .map-marker.square { border-radius:2px; }
    .map-marker.triangle { clip-path:polygon(50% 0,100% 100%,0 100%); border:0; }
    .map-marker.diamond { transform:rotate(45deg); border-radius:2px; }
    .map-marker.diamond span { transform:rotate(-45deg); }
    .map-marker.hexagon { clip-path:polygon(25% 0,75% 0,100% 50%,75% 100%,25% 100%,0 50%); border:0; }
    .map-marker.pentagon { clip-path:polygon(50% 0,100% 38%,82% 100%,18% 100%,0 38%); border:0; }
    .map-marker.parking { background:transparent !important; border:0; box-shadow:none; color:#4a79b8; font-size:18px; }
    .map-marker.technical { background:transparent !important; border:0; box-shadow:none; color:#608b52; font-size:18px; }
    .map-marker.star { border:0;background:transparent;box-shadow:none;color:#111; }
    .map-marker.star::before { content:"★";font-size:20px;-webkit-text-stroke:1px #111; }
    .map-legend {
      position:absolute; z-index:1000; left:52px; bottom:12px; max-width:260px;
      display:grid; grid-template-columns:1fr 1fr; gap:4px 10px;
      padding:10px 12px; border:1px solid #e4e8df; border-radius:17px;
      background:rgba(255,255,255,.96); box-shadow:0 3px 14px rgba(20,30,15,.05);
      font:9px "DM Sans","Segoe UI",sans-serif; color:#71776e;
    }
    .legend-item { display:flex; align-items:center; gap:6px; white-space:nowrap; }
    .legend-symbol { display:inline-grid; width:14px; height:14px; place-items:center;
      color:#111; border:1px solid #111; background:#fff; font-size:10px; font-weight:900; }
    .legend-symbol.circle { border-radius:50%; }
    .legend-symbol.square { border-radius:1px; }
    .legend-symbol.triangle { clip-path:polygon(50% 0,100% 100%,0 100%); background:#111; border:0; }
    .legend-symbol.diamond { transform:rotate(45deg); width:10px; height:10px; margin:2px; }
    .legend-symbol.hexagon { clip-path:polygon(25% 0,75% 0,100% 50%,75% 100%,25% 100%,0 50%); }
    .legend-symbol.pentagon { clip-path:polygon(50% 0,100% 38%,82% 100%,18% 100%,0 38%); }
    .legend-symbol.star { border:0; color:#111; }
    .legend-symbol.star::before { content:"★"; }
    .inventory-group-header { display:grid; grid-template-columns:18px minmax(0,1fr) 28px; align-items:center;
      gap:7px; padding:8px 10px 4px; border-bottom:1px solid #e5e8e1; color:#35572b; background:#f7f8f4; }
    .inventory-collapse { width:28px;height:28px;border:1px solid #e4e8df;border-radius:50%;background:#fff;color:#71776e;cursor:pointer;font-size:14px;line-height:1; }
    .inventory-collapse::before { content:"−"; }
    .inventory-collapse.is-collapsed::before { content:"+"; }
    .category-header-shape { display:inline-grid; width:12px; height:12px; place-items:center; background:#608b52; color:white; }
    .category-header-shape.shape-circle { border-radius:50%; }
    .category-header-shape.shape-square { border-radius:1px; }
    .category-header-shape.shape-triangle { clip-path:polygon(50% 0,100% 100%,0 100%); }
    .category-header-shape.shape-diamond { transform:rotate(45deg); width:9px;height:9px;margin:1.5px; }
    .category-header-shape.shape-hexagon { clip-path:polygon(25% 0,75% 0,100% 50%,75% 100%,25% 100%,0 50%); }
    .category-header-shape.shape-pentagon { clip-path:polygon(50% 0,100% 38%,82% 100%,18% 100%,0 38%); }
    .category-header-shape.shape-parking { background:transparent !important; color:#4a79b8; }
    .category-header-shape.shape-parking::before { content:"P"; font-size:11px;color:#4a79b8;width:12px;text-align:center; }
    .category-header-shape.shape-technical { background:transparent !important; color:#608b52; }
    .category-header-shape.shape-technical::before { content:"T"; font-size:11px;color:#608b52;width:12px;text-align:center; }
    .category-header-shape.shape-star { background:#608b52; }
    .inventory {
      position:absolute; z-index:1000; right:12px; top:12px; bottom:12px;
      width:min(520px, calc(100% - 24px)); overflow:hidden;
      background:#fff; border:1px solid #e4e8df; border-radius:17px;
      box-shadow:0 3px 14px rgba(20,30,15,.05);
      font:12px "DM Sans","Segoe UI",sans-serif; display:flex; flex-direction:column;
    }
    .inventory header { padding:14px 16px 12px; border-bottom:1px solid #e4e8df; }
    .inventory header strong { color:#1b211a; font-size:13px; }
    .inventory header input, .inventory header select { height:36px; border:1px solid #e4e8df; border-radius:8px; background:#fff; color:#1b211a; font-size:9px; }
    .inventory header input, .inventory header select { width:100%; box-sizing:border-box; margin-top:6px; }
    #inventory-list { overflow:auto; padding:0 10px 12px; }
    .inventory-row { display:grid; grid-template-columns:minmax(112px,1fr) 170px 200px; gap:8px;
      padding:7px 10px; border-bottom:1px solid #eee; align-items:start; }
    .inventory-row strong { display:block; font-size:12px; }
    .inventory-row small { color:#666; }
    .metric { text-align:right; font-weight:700; }
    .metric.unknown { color:#777; font-weight:400; }
    .metric-input { width:85px; height:28px; justify-self:end; border:1px solid #e4e8df; border-radius:7px;
      background:#fff; color:#1b211a; text-align:right; font-size:10px; font-weight:700; }
    .metric-input::placeholder { color:#969c91; font-weight:400; }
    .metric-cell { display:grid; grid-template-columns:85px 18px 18px; align-items:center; gap:4px; }
    .reserve-cell { grid-template-columns:85px 18px 18px minmax(55px,1fr); }
    .metric-unit { color:#71776e; font-size:8px; }
    .metric-multiply, .metric-equals { color:#71776e; font-size:11px; font-weight:700; text-align:center; }
    .metric-total { color:#71776e; font-size:8px; text-align:right; white-space:nowrap; }
    @media (max-width:900px) {
      .inventory { width:340px; }
    }
  </style>
</head>
<body>
  <div id="map"></div>
  <div class="panel">
    <strong>__FEATURE_COUNT__ nalezenych bodu</strong>
    <label><input id="registered" type="checkbox" checked><span class="dot" style="background:#35572b"></span>Potvrdene NRPZS (__REGISTERED_COUNT__) </label>
    <label><input id="schools" type="checkbox" checked><span class="dot" style="background:#5685a0"></span>Potvrdene ISV (__SCHOOL_COUNT__) </label>
    <label><input id="parking" type="checkbox" checked><span class="dot" style="background:#4a79b8"></span>Parkovani (__PARKING_COUNT__) </label>
    <label><input id="classified" type="checkbox" checked><span class="dot" style="background:#c49a55"></span>Prirazene (__CLASSIFIED_COUNT__) </label>
    <label><input id="unclassified" type="checkbox" checked><span class="dot" style="background:#78838b"></span>Neklasifikovane (__UNCLASSIFIED_COUNT__) </label>
  </div>
  <aside class="inventory">
    <header>
      <strong>Dynamicky vyhledavac 64 vybavenosti</strong>
      <input id="inventory-search" type="search" placeholder="Vyhledat vybavenost"
        oninput="const s=this.value.toLowerCase().trim();document.querySelectorAll('.inventory-row').forEach(r=>r.style.display=(!s||r.dataset.name.includes(s))?'grid':'none')">
    </header>
    <div id="inventory-list">__INVENTORY_ROWS__</div>
  </aside>
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <script>
    const payload = __PAYLOAD__;
    window.inventoryAppBridge = {
      boundary: payload.boundary,
      features: payload.features,
      equipment: payload.equipment,
      exportJson: () => JSON.stringify({
        boundary: payload.boundary,
        features: payload.features,
        equipment: payload.equipment,
        parkingSummary: payload.parkingSummary,
        schoolRegistrySummary: payload.schoolRegistrySummary
      }),
      pushToMainApp: (capacityRows) => window.dispatchEvent(new CustomEvent("inventory-capacity-push", {
        detail: {source:"OSM-registry-prototype",rows:capacityRows || []}
      }))
    };
    const map = L.map("map");
    window.inventoryMap = map;
    window.inventoryMarkers = [];
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "&copy; OpenStreetMap contributors"
    }).addTo(map);

    let editableBoundary = payload.boundary.map(p => [p[0], p[1]]);
    const boundary = L.polygon(editableBoundary, {
      color: "#111111", weight: 3, dashArray: "8 8",
      fill: false, fillOpacity: 0
    }).addTo(map);
    boundary.bindPopup("Obrys export.gpx");
    const editableVertices = editableBoundary.map((point, index) => {
      const dotIcon = L.divIcon({
        className:"",
        html:"<div style=\\\"width:14px;height:14px;border-radius:50%;background:#111;border:0;box-sizing:border-box\\\"></div>",
        iconSize:[14,14], iconAnchor:[7,7]
      });
      const vertex = L.marker(point, {icon:dotIcon, draggable:true}).addTo(map);
      vertex.on("drag", event => {
        const latlng = event.target.getLatLng();
        editableBoundary[index] = [latlng.lat, latlng.lng];
        boundary.setLatLngs(editableBoundary);
        payload.boundary[index] = [latlng.lat, latlng.lng];
        updateInventoryForBoundary(editableBoundary);
      });
      vertex.on("dragend", () => updateInventoryForBoundary(editableBoundary));
      vertex.options.draggable = true;
      return vertex;
    });
    function pointInsidePolygon(point, polygon) {
      let inside = false;
      for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const xi = polygon[i][1], yi = polygon[i][0];
        const xj = polygon[j][1], yj = polygon[j][0];
        const x = point[1], y = point[0];
        const intersect = ((yi > y) !== (yj > y))
          && (x < (xj - xi) * (y - yi) / ((yj - yi) || 1e-12) + xi);
        if (intersect) inside = !inside;
      }
      return inside;
    }
    function featureInside(feature, polygon) {
      if (!feature.location) return false;
      return pointInsidePolygon([feature.location.lat, feature.location.lon], polygon);
    }
    function updateInventoryForBoundary(polygon) {
      document.querySelectorAll(".inventory-row").forEach(row => {
        const ref = row.dataset.ref;
        const category = row.dataset.category;
        const inside = payload.features.filter(feature => featureInside(feature, polygon));
        let count = 0;
        let capacity = 0;
        for (const feature of inside) {
          if (ref === "VYB_15A_1" && feature.parking_enrichment) {
            count++;
            capacity += feature.parking_enrichment.car_spaces || 0;
          } else if ((feature.matched_catalog_refs || []).includes(ref)) {
            count++;
            const tags = feature.tags || {};
            for (const key of ["capacity", "seats", "beds", "places", "rooms"]) {
              if (/^[0-9]+$/.test(String(tags[key] || ""))) {
                capacity += Number(tags[key]);
                break;
              }
            }
          }
        }
        if (ref === "VYB_01") {
          count = inside.filter(feature =>
            (feature.tags || {}).amenity === "kindergarten"
          ).length;
        }
        const small = row.querySelector("small");
        if (small) {
          let detail = category + " • nalezeno " + count + " ks";
          if (category === "ZDRAVOTNICTVÍ A LÉKÁRENSKÁ PÉČE") {
            const fieldCounts = new Map();
            inside.forEach(feature => {
              (feature.official_registry_matches || []).forEach(match => {
                const field = (match.care_field || "").trim();
                if (field) fieldCounts.set(field, (fieldCounts.get(field) || 0) + 1);
              });
            });
            const fields = [...fieldCounts.entries()]
              .sort((a, b) => b[1] - a[1])
              .slice(0, 3)
              .map(([field, fieldCount]) => "Obor: " + field + " (" + fieldCount + ")");
            if (fields.length) detail += " • " + fields.join(" • ");
          }
          small.textContent = detail;
        }
        const capacityInput = row.querySelector(".capacity-input");
        if (capacityInput) {
          if (capacity > 0) {
            capacityInput.value = capacity;
          } else if (!capacityInput.value) {
            capacityInput.placeholder = "nezjištěno";
          }
        }
        const total = row.querySelector(".metric-total");
        if (total) {
          const capacityInput = row.querySelector(".capacity-input");
          const reserveInput = row.querySelector(".reserve-input");
          const updateTotal = () => {
            const leftValue = Number(capacityInput && capacityInput.value);
            const rightValue = Number(reserveInput && reserveInput.value);
            const totalValue = Number.isFinite(leftValue) && Number.isFinite(rightValue)
              ? leftValue * rightValue
              : 0;
            total.textContent = String(reserveInput?.value || "").trim()
              ? "celkem " + totalValue + " ks"
              : "Kapacita neurčena";
          };
          [capacityInput, reserveInput].forEach(input => {
            if (input && !input.dataset.miniTotalBound) {
              input.dataset.miniTotalBound = "true";
              input.addEventListener("input", updateTotal);
            }
          });
          updateTotal();
        }
      });
    }
    window.updateInventoryForBoundary = updateInventoryForBoundary;
    updateInventoryForBoundary(editableBoundary);

    const classified = L.layerGroup();
    const unclassified = L.layerGroup();
    const parking = L.layerGroup();
    const schools = L.layerGroup();
    const registryFacilities = L.layerGroup().addTo(map);
    for (const feature of payload.features) {
      if (!feature.location) continue;
      const parkingRecord = feature.parking_enrichment;
      const schoolMatches = feature.school_registry_matches || [];
      const assigned = feature.matched_catalog_refs && feature.matched_catalog_refs.length;
      const refs = assigned ? feature.matched_catalog_refs.join(", ") : "bez pri-radenia";
      const name = feature.name || "(bez nazvu)";
      const tags = Object.entries(feature.tags || {}).map(([k,v]) => k + "=" + v).join("<br>");
      const tagsData = feature.tags || {};
      const primaryCareField = String(tagsData["healthcare:speciality"] || "").trim();
      const careFieldShort = primaryCareField
        ? primaryCareField.toLowerCase().includes("zubn")
          ? "ZL"
          : primaryCareField.toLowerCase().includes("gynek")
            ? "GYN"
            : primaryCareField.toLowerCase().includes("děti") || primaryCareField.toLowerCase().includes("dorost")
              ? "D+D"
              : primaryCareField.toLowerCase().includes("všeobec")
                ? "VPL"
                : primaryCareField.toLowerCase().includes("psychi")
                  ? "PSY"
                  : primaryCareField.toLowerCase().includes("ortoped")
                    ? "ORT"
                    : primaryCareField.slice(0, 3).toUpperCase()
        : "";
      const parkingText = parkingRecord ? "<br><b>Parkovani:</b> " +
        (parkingRecord.car_spaces != null ? parkingRecord.car_spaces + " osobnich mist" :
         parkingRecord.bicycle_spaces != null ? parkingRecord.bicycle_spaces + " cyklo mist" :
         "kapacita nezname") +
        "<br>Metoda: " + parkingRecord.method : "";
      const schoolText = schoolMatches.map(match =>
        "<br><b>ISV:</b> " + (match.school_name || "") +
        "<br>Typ: " + (match.type_code || "") +
        "<br>Kapacita: " + (match.capacity == null ? "nezadana" : match.capacity)
      ).join("");
      const popup = "<b>" + name + "</b><br>"
        + "Katalog: " + refs + "<br>"
        + "Vzdalenost: " + feature.distance_to_boundary_m + " m<br>"
        + "<a href=\\\"" + feature.osm_url + "\\\" target=\\\"_blank\\\">OSM objekt</a>"
        + parkingText + schoolText + "<br><small>" + tags + "</small>";
      let shape = "circle";
      let markerColor = "#111111";
      let markerText = "";
      let markerCategory = "OSTATNÍ / UŽIVATELSKÉ SCÉNÁŘE";
      const t = tagsData;
      if (parkingRecord) {
        shape = "parking"; markerColor = "#4a79b8"; markerText = "P";
        markerCategory = "PARKOVÁNÍ";
      } else if (schoolMatches.length || t.amenity === "kindergarten" || t.amenity === "school") {
        shape = "circle"; markerColor = "#608b52";
        markerCategory = "ŠKOLSTVÍ A VÝCHOVA";
      } else if (t.amenity === "social_facility" || t.social_facility) {
        shape = "triangle"; markerColor = "#ba873d";
        markerCategory = "SOCIÁLNÍ SLUŽBY A DOSTUPNÉ BYDLENÍ";
      } else if (t.healthcare || t.amenity === "doctors" || t.amenity === "dentist" || t.amenity === "pharmacy") {
        shape = "diamond"; markerColor = "#aa6770"; markerText = careFieldShort;
        markerCategory = "ZDRAVOTNICTVÍ A LÉKÁRENSKÁ PÉČE";
      } else if (t.amenity === "library" || t.amenity === "community_centre" || t.amenity === "theatre") {
        shape = "hexagon"; markerColor = "#8068a3";
        markerCategory = "KULTURA, SPRÁVA A MALOOBCHOD";
      } else if (t.highway || t.railway === "tram_stop" || t.public_transport) {
        shape = "pentagon"; markerColor = "#408b83";
        markerCategory = "DOPRAVA, PARKOVÁNÍ A BEZPEČNOST";
      } else if (t.amenity === "fire_station" || t.amenity === "police") {
        shape = "pentagon"; markerColor = "#408b83"; markerText = "T";
        markerCategory = "DOPRAVA, PARKOVÁNÍ A BEZPEČNOST";
      } else if (t.leisure === "park" || t.leisure === "pitch" || t.leisure === "playground") {
        shape = "square"; markerColor = "#5685a0";
        markerCategory = "VEŘEJNÁ PROSTRANSTVÍ, ZELEŇ A SPORT";
      } else if (t.amenity === "parking" || t.amenity === "bicycle_parking") {
        shape = "parking"; markerColor = "#4a79b8"; markerText = "P";
        markerCategory = "PARKOVÁNÍ";
      } else if (t.amenity === "waste_disposal" || t.amenity === "recycling") {
        shape = "technical"; markerColor = "#608b52"; markerText = "T";
        markerCategory = "TECHNICKÁ INFRASTRUKTURA A VODNÍ HOSPODÁŘSTVÍ";
      }
      const assignedMarker = assigned || schoolMatches.length || parkingRecord;
      if (!assignedMarker) {
        markerColor = "#111111";
      }
      let capacityValue = parkingRecord && parkingRecord.car_spaces != null
        ? parkingRecord.car_spaces
        : parkingRecord && parkingRecord.bicycle_spaces != null
        ? parkingRecord.bicycle_spaces
        : schoolMatches.length && schoolMatches[0].capacity != null
        ? schoolMatches[0].capacity
        : 1;
      const size = assignedMarker
        ? Math.max(28, Math.min(68, 24 + Math.sqrt(capacityValue) * 4))
        : 20;
      const markerIcon = L.divIcon({
        className: "",
        html: "<div class=\\\"map-marker " + (assignedMarker ? "assigned " : "unassigned ") + shape +
          "\\\" style=\\\"width:" + size + "px;height:" + size + "px;" +
          (assignedMarker ? "background:" + markerColor : "") + "\\\"><span>" + markerText + "</span></div>",
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2],
        popupAnchor: [0, -size / 2]
      });
      const marker = L.marker([feature.location.lat, feature.location.lon], {icon: markerIcon}).bindPopup(popup);
      window.inventoryMarkers.push({marker, category:markerCategory});
      (parkingRecord ? parking : schoolMatches.length ? schools : assigned ? classified : unclassified).addLayer(marker);
    }
    const registryRecordKey = match =>
      [match.place_id || "", match.provider_id || "", match.street || "", match.house_number || "", match.name || ""].join("|");
    const escapeMapHtml = value => String(value || "").replace(/[&<>"']/g, character => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", "\\\"": "&quot;", "'": "&#39;"
    })[character]);
    const registryPlaces = new Map();
    for (const feature of payload.features) {
      for (const match of feature.official_registry_matches || []) {
        const location = match.location;
        if (!location || !Number.isFinite(Number(location.lat)) || !Number.isFinite(Number(location.lon))) continue;
        const locationKey = Number(location.lat).toFixed(6) + ":" + Number(location.lon).toFixed(6);
        let place = registryPlaces.get(locationKey);
        if (!place) {
          place = {location, records:new Map(), nearestDistance:Infinity, nearestFeature:null};
          registryPlaces.set(locationKey, place);
        }
        place.records.set(registryRecordKey(match), match);
        const distance = Number(match.distance_to_osm_feature_m);
        if (Number.isFinite(distance) && distance < place.nearestDistance) {
          place.nearestDistance = distance;
          place.nearestFeature = feature;
        }
      }
    }
    const registryIcon = L.divIcon({
      className: "",
      html: '<div class="map-marker assigned diamond registry" style="width:28px;height:28px;background:#aa6770"><span></span></div>',
      iconSize: [28, 28],
      iconAnchor: [14, 14],
      popupAnchor: [0, -14]
    });
    for (const place of registryPlaces.values()) {
      const records = [...place.records.values()];
      const entries = records.map(match => {
        const name = escapeMapHtml(match.name || match.provider_name || "Neuvedený poskytovatel");
        const field = escapeMapHtml(match.care_field || "");
        const address = escapeMapHtml([match.street, match.house_number].filter(Boolean).join(" "));
        const municipality = escapeMapHtml(match.municipality || "");
        return "<li><strong>" + name + "</strong>" +
          (field ? "<br>Obor: " + field : "") +
          (address || municipality ? "<br>Adresa: " + [address, municipality].filter(Boolean).join(", ") : "") +
          "</li>";
      }).join("");
      const nearestLink = place.nearestFeature?.osm_url
        ? "<br>Nejbližší OSM objekt: " + place.nearestDistance.toFixed(1) + " m " +
          "(<a href=\\\"" + escapeMapHtml(place.nearestFeature.osm_url) + "\\\" target=\\\"_blank\\\" rel=\\\"noopener\\\">otevřít OSM</a>)"
        : "";
      const popup = "<b>Pracoviště z registru NRPZS</b><br>" +
        "Poloha podle GPS uvedené v NRPZS; není odvozena z nejbližšího OSM bodu." +
        "<ul>" + entries + "</ul>Zdroj: " +
        escapeMapHtml(records[0]?.source || "NRPZS") + nearestLink;
      const marker = L.marker([Number(place.location.lat), Number(place.location.lon)], {
        icon: registryIcon,
        zIndexOffset: 1000,
        title: "Zdravotnické pracoviště z NRPZS (GPS)"
      }).bindPopup(popup);
      registryFacilities.addLayer(marker);
      window.inventoryMarkers.push({
        marker,
        category: "ZDRAVOTNICTVÍ A LÉKÁRENSKÁ PÉČE",
        isRegistryFacility: true
      });
    }
    classified.addTo(map);
    parking.addTo(map);
    schools.addTo(map);
    map.fitBounds(boundary.getBounds().pad(0.35));
  </script>
  <script>
    const searchInput = document.querySelector("#inventory-search");
    function filterInventory() {
      const search = (searchInput.value || "").toLower().trim();
      document.querySelectorAll(".inventory-row").forEach(row => {
        row.style.display = (!search || row.dataset.name.includes(search)) ? "grid" : "none";
      });
    }
    searchInput.addEventListener("input", filterInventory);

    let activeCategory = null;
    document.querySelectorAll(".inventory-group-header").forEach(header => {
      header.addEventListener("click", event => {
        if (event.target.closest(".inventory-collapse")) return;
        const category = header.dataset.category;
        activeCategory = activeCategory === category ? null : category;
        if (window.inventoryMarkers) {
          window.inventoryMarkers.forEach(entry => {
            if (!activeCategory || entry.category === activeCategory) {
              if (!window.inventoryMap.hasLayer(entry.marker)) entry.marker.addTo(window.inventoryMap);
            } else {
              entry.marker.remove();
            }
          });
        }
        document.querySelectorAll(".inventory-row").forEach(row => {
          row.style.display = (!activeCategory || row.dataset.category === activeCategory) ? "grid" : "none";
        });
        document.querySelectorAll(".inventory-group-header").forEach(group => {
          group.style.opacity = (!activeCategory || group.dataset.category === activeCategory) ? "1" : ".35";
        });
      });
    });
    document.querySelectorAll(".inventory-collapse").forEach(button => {
      button.addEventListener("click", event => {
        event.stopPropagation();
        const header = button.closest(".inventory-group-header");
        button.classList.toggle("is-collapsed");
        let node = header.nextElementSibling;
        while (node && !node.classList.contains("inventory-group-header")) {
          if (node.classList.contains("inventory-row")) {
            node.style.display = button.classList.contains("is-collapsed") ? "none" : "grid";
          }
          node = node.nextElementSibling;
        }
      });
    });
  </script>
</body>
</html>
"""
    page = (
        page.replace("__FEATURE_COUNT__", str(len(features)))
        .replace("__CATEGORY_OPTIONS__", "".join(
            '<option value="' + html.escape(category, quote=True) + '">' +
            html.escape(category) + "</option>"
            for category in categories
        ))
        .replace("__INVENTORY_ROWS__", "".join(inventory_rows))
        .replace("__REGISTERED_COUNT__", str(sum(bool(f.get("official_registry_matches")) for f in features)))
        .replace("__SCHOOL_COUNT__", str(sum(bool(f.get("school_registry_matches")) for f in features)))
        .replace("__PARKING_COUNT__", str(sum(bool(f.get("parking_enrichment")) for f in features)))
        .replace("__CLASSIFIED_COUNT__", str(sum(bool(f["matched_catalog_refs"]) for f in features)))
        .replace("__UNCLASSIFIED_COUNT__", str(sum(not f["matched_catalog_refs"] for f in features)))
        .replace("__PAYLOAD__", payload)
    )
    args.out.write_text(page, encoding="utf-8")
    print("Mapa ulozena: " + str(args.out))


if __name__ == "__main__":
    main()
