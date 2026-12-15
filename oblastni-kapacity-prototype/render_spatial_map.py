#!/usr/bin/env python3
"""Render the spatial analysis report as a standalone Leaflet map."""

from __future__ import annotations

import argparse
import html
import json
from pathlib import Path


ROOT = Path(__file__).resolve().parent
DEFAULT_REPORT = ROOT / "spatial-report.json"
DEFAULT_OUTPUT = ROOT / "spatial-map.html"


def format_number(value: float | int | None) -> str:
    if value is None:
        return "nezjištěno"
    return f"{value:,.1f}".replace(",", " ")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("report", nargs="?", type=Path, default=DEFAULT_REPORT)
    parser.add_argument("--out", type=Path, default=DEFAULT_OUTPUT)
    args = parser.parse_args()

    report = json.loads(args.report.read_text(encoding="utf-8"))
    analysis = report["analysis"]
    payload = json.dumps(
        {
            "boundary": report["boundary"],
            "buildings": analysis["building_analysis"]["features"],
            "green": analysis["green_analysis"]["features"],
            "roads": analysis["road_analysis"]["features"],
            "connections": analysis["connection_analysis"]["features"],
            "summary": {
                "building_count": analysis["building_analysis"]["feature_count"],
                "building_area_m2": analysis["building_analysis"]["footprint_area_m2"],
                "floor_area_m2": analysis["building_analysis"]["estimated_floor_area_m2"],
                "green_area_m2": analysis["green_analysis"]["area_m2"],
                "road_length_m": analysis["road_analysis"]["length_inside_m"],
                "connection_length_m": analysis["connection_analysis"]["total_length_m"],
            },
            "quality_flags": analysis["quality_flags"],
        },
        ensure_ascii=False,
    ).replace("<", "\\u003c").replace(">", "\\u003e").replace("&", "\\u0026")

    summary = analysis["building_analysis"]
    green = analysis["green_analysis"]
    roads = analysis["road_analysis"]
    connections = analysis["connection_analysis"]
    quality_flags = "".join(
        f"<li>{html.escape(flag)}</li>"
        for flag in analysis["quality_flags"]
    )

    page = f"""<!doctype html>
<html lang="cs">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Prostorová analýza - Brno</title>
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
  <style>
    html, body, #map {{ width:100%; height:100%; margin:0; }}
    body {{ font-family:"Segoe UI",Arial,sans-serif; color:#1f291d; }}
    .panel {{
      position:absolute; z-index:1000; top:12px; left:52px; width:320px;
      max-height:calc(100% - 24px); overflow:auto; padding:16px;
      background:rgba(255,255,255,.96); border:1px solid #dbe2d5;
      border-radius:16px; box-shadow:0 4px 18px rgba(20,30,15,.12);
    }}
    h1 {{ margin:0 0 12px; font-size:19px; }}
    .metrics {{ display:grid; grid-template-columns:1fr 1fr; gap:8px; }}
    .metric {{ padding:10px; background:#f4f7f1; border-radius:10px; }}
    .metric strong {{ display:block; font-size:18px; }}
    .metric span {{ color:#65705f; font-size:11px; }}
    .layers {{ display:grid; gap:7px; margin:14px 0; }}
    .layers label {{ display:flex; gap:8px; align-items:center; }}
    .swatch {{ width:14px; height:14px; border-radius:3px; }}
    .quality {{ margin:14px 0 0; padding:10px 12px 10px 28px;
      background:#fff8dd; border-radius:10px; font-size:11px; }}
    .leaflet-control-attribution {{ font-size:9px; }}
  </style>
</head>
<body>
  <div id="map"></div>
  <aside class="panel">
    <h1>Prostorová analýza území</h1>
    <div class="metrics">
      <div class="metric"><strong>{format_number(summary["footprint_area_m2"])} m²</strong><span>zastavěná plocha</span></div>
      <div class="metric"><strong>{format_number(summary["estimated_floor_area_m2"])} m²</strong><span>odhad podlahové plochy</span></div>
      <div class="metric"><strong>{format_number(green["area_m2"])} m²</strong><span>evidovaná zeleň</span></div>
      <div class="metric"><strong>{format_number(roads["length_inside_m"])} m</strong><span>komunikace uvnitř hranice</span></div>
      <div class="metric"><strong>{format_number(connections["total_length_m"])} m</strong><span>součet přípojek</span></div>
      <div class="metric"><strong>{summary["feature_count"]} + {green["feature_count"]}</strong><span>budovy + zelené prvky</span></div>
    </div>
    <div class="layers">
      <label><input type="checkbox" data-layer="boundary" checked><span class="swatch" style="background:#111"></span>Hranice území</label>
      <label><input type="checkbox" data-layer="buildings" checked><span class="swatch" style="background:#d37955"></span>Budovy</label>
      <label><input type="checkbox" data-layer="green" checked><span class="swatch" style="background:#5b9b55"></span>Zeleň</label>
      <label><input type="checkbox" data-layer="roads" checked><span class="swatch" style="background:#777"></span>Komunikace</label>
      <label><input type="checkbox" data-layer="connections" checked><span class="swatch" style="background:#4f70b5"></span>Přípojky</label>
    </div>
    <ul class="quality">{quality_flags}</ul>
  </aside>
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <script>
    const payload = __PAYLOAD__;
    const map = L.map("map");
    L.tileLayer("https://{{s}}.tile.openstreetmap.org/{{z}}/{{x}}/{{y}}.png", {{
      maxZoom: 19,
      attribution: "&copy; OpenStreetMap contributors"
    }}).addTo(map);

    const layers = {{}};
    const boundaryCoordinates = payload.boundary.coordinates.map(point => [point[0], point[1]]);
    layers.boundary = L.polygon(boundaryCoordinates, {{
      color:"#111", weight:3, dashArray:"8 8", fill:false
    }}).bindPopup("Hranice řešeného území").addTo(map);

    function featurePopup(feature, title) {{
      const details = [
        `<strong>${{title}}</strong>`,
        `Zdrojové ID: ${{feature.source_id ?? feature.osm_id ?? "nezjištěno"}}`
      ];
      if (feature.footprint_area_m2 != null) details.push(`Půdorys: ${{feature.footprint_area_m2}} m²`);
      if (feature.height_m != null) details.push(`Výška: ${{feature.height_m}} m (${{feature.height_method}})`);
      if (feature.estimated_storeys != null) details.push(`Odhad pater: ${{feature.estimated_storeys}}`);
      if (feature.area_m2 != null) details.push(`Plocha: ${{feature.area_m2}} m²`);
      if (feature.length_inside_m != null) details.push(`Délka uvnitř: ${{feature.length_inside_m}} m`);
      if (feature.width_m != null) details.push(`Šířka: ${{feature.width_m}} m (${{feature.width_method}})`);
      return details.join("<br>");
    }}

    layers.buildings = L.geoJSON(payload.buildings.map(feature => ({{
      type:"Feature", geometry:feature.geometry,
      properties:feature
    }})), {{
      style:{{color:"#8e462f", weight:1, fillColor:"#d37955", fillOpacity:.55}},
      onEachFeature:(feature, layer) => layer.bindPopup(featurePopup(feature.properties, "Budova"))
    }}).addTo(map);

    layers.green = L.geoJSON(payload.green.map(feature => ({{
      type:"Feature", geometry:feature.geometry,
      properties:feature
    }})), {{
      style:{{color:"#397435", weight:.7, fillColor:"#5b9b55", fillOpacity:.35}},
      onEachFeature:(feature, layer) => layer.bindPopup(featurePopup(feature.properties, "Zelená plocha"))
    }}).addTo(map);

    layers.roads = L.geoJSON(payload.roads.map(feature => ({{
      type:"Feature", geometry:feature.geometry,
      properties:feature
    }})), {{
      style:{{color:"#686868", weight:3, opacity:.75}},
      onEachFeature:(feature, layer) => layer.bindPopup(featurePopup(feature.properties, "Komunikace"))
    }}).addTo(map);

    layers.connections = L.geoJSON(payload.connections.map(connection => ({{
      type:"Feature",
      geometry:{{
        type:"LineString",
        coordinates:[connection.building_point, connection.road_point]
      }},
      properties:connection
    }})), {{
      style:{{color:"#4f70b5", weight:2, dashArray:"4 4", opacity:.9}},
      onEachFeature:(feature, layer) => layer.bindPopup(
        `<strong>Přípojka</strong><br>Vzdálenost: ${{feature.properties.distance_m}} m`
      )
    }}).addTo(map);

    map.fitBounds(layers.boundary.getBounds(), {{padding:[30,30]}});
    document.querySelectorAll("[data-layer]").forEach(input => {{
      input.addEventListener("change", () => {{
        if (input.checked) map.addLayer(layers[input.dataset.layer]);
        else map.removeLayer(layers[input.dataset.layer]);
      }});
    }});
  </script>
</body>
</html>
"""
    args.out.write_text(page.replace("__PAYLOAD__", payload), encoding="utf-8")
    print(f"Spatial map uložen: {args.out}")


if __name__ == "__main__":
    main()
