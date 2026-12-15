/*
 * Cenová mapa: kreslení. Barevná škála, obraz výsledku, hranice a vrstvy pro Leaflet.
 * Stejné funkce kreslí dlaždice na obrazovce, náhledy uložených map i tisk.
 * Souřadnice „world“ jsou body mapy při přiblížení 0 (celý svět je 256 × 256).
 */
window.CostMapView = (() => {
  "use strict";

  const worldX = (lon) => (lon + 180) / 360 * 256;
  const worldY = (lat) => (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) * 128;
  const latitude = (y) => Math.atan(Math.sinh(Math.PI * (1 - y / 128))) * 180 / Math.PI;
  const longitude = (x) => x / 256 * 360 - 180;

  // ---- Barvy ----

  const toRgb = (hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
  const linear = (value) => (value /= 255) <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
  const gamma = (value) => Math.round(255 * Math.max(0, Math.min(1,
    value <= .0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - .055)));

  function toLab(hex) {
    const [r, g, b] = toRgb(hex).map(linear);
    const l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b);
    const m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b);
    const s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b);
    return [.2104542553 * l + .793617785 * m - .0040720468 * s, 1.9779984951 * l - 2.428592205 * m + .4505937099 * s,
      .0259040371 * l + .7827717662 * m - .808675766 * s];
  }

  function fromLab([light, a, b]) {
    const l = (light + .3963377774 * a + .2158037573 * b) ** 3;
    const m = (light - .1055613458 * a - .0638541728 * b) ** 3;
    const s = (light - .0894841775 * a - 1.291485548 * b) ** 3;
    return [gamma(4.0767416621 * l - 3.3077115913 * m + .2309699292 * s),
      gamma(-1.2684380046 * l + 2.6097574011 * m - .3413193965 * s),
      gamma(-.0041960863 * l - .7034186147 * m + 1.707614701 * s)];
  }

  /**
   * 256 odstínů podle bodů { at: 0 až 100, color }. Mezi body se barva mění plynule
   * v prostoru OKLab, za krajními body už zůstává stejná.
   */
  function createRamp(stops, steps = 0) {
    // Průhlednost bodu (alpha 0 až 100) se přidá jako čtvrtá složka Lab a mezi body se mění plynule.
    const sorted = [...stops].sort((first, second) => first.at - second.at)
      .map(({ at, color, alpha = 100 }) => ({ at, lab: [...toLab(color), alpha] }));
    const at = (percent) => {
      const next = sorted.findIndex((stop) => stop.at >= percent);
      if (next === -1) return sorted.at(-1).lab;
      if (!next) return sorted[0].lab;
      const [before, after] = [sorted[next - 1], sorted[next]];
      const part = (percent - before.at) / Math.max(1e-6, after.at - before.at);
      return before.lab.map((value, axis) => value + (after.lab[axis] - value) * part);
    };
    const labs = Array.from({ length: 256 }, (_, index) =>
      at(steps ? Math.min(steps - 1, Math.floor(index / 256 * steps)) / (steps - 1) * 100 : index / 255 * 100));
    const ramp = labs.map((lab) => fromLab(lab));
    // Bez průhlednosti zůstává škála trojicemi rgb, průhlednost je zvlášť v ramp.alpha (0 až 255).
    ramp.alpha = sorted.some(({ lab }) => lab[3] < 100) ? Uint8Array.from(labs, (lab) => Math.round(lab[3] * 2.55)) : null;
    return ramp;
  }

  const reverseRamp = (ramp) => Object.assign(ramp.slice().reverse(), { alpha: ramp.alpha ? ramp.alpha.slice().reverse() : null });
  const toCss = (ramp, index) => ramp.alpha ? `rgb(${ramp[index].join(" ")} / ${(ramp.alpha[index] / 255).toFixed(3)})` : `rgb(${ramp[index].join(" ")})`;

  const toGradient = (ramp) => `linear-gradient(90deg, ${Array.from({ length: 64 }, (_, index) =>
    `${toCss(ramp, Math.round(index / 63 * 255))} ${index / 64 * 100}% ${(index + 1) / 64 * 100}%`).join(", ")})`;

  // ---- Obraz výsledku ----

  const newCanvas = (width, height) => Object.assign(document.createElement("canvas"),
    { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) });

  /** Pole po stupních převede na obraz v projekci webových map, aby seděl na podklad. */
  function createImage(grid, paintRow) {
    const { columns, rows, north, west, latStep, lonStep } = grid;
    const top = worldY(north);
    const height = worldY(north - rows * latStep) - top;
    const canvas = newCanvas(columns, rows);
    const context = canvas.getContext("2d");
    const pixels = context.createImageData(columns, rows);
    const tones = new Uint32Array(pixels.data.buffer);
    for (let row = 0; row < rows; row++) {
      const place = (north - latitude(top + (row + .5) / rows * height)) / latStep - .5;
      const first = Math.max(0, Math.min(rows - 1, Math.floor(place)));
      paintRow(tones, row * columns, first * columns, Math.min(rows - 1, first + 1) * columns, Math.max(0, Math.min(1, place - first)));
    }
    context.putImageData(pixels, 0, 0);
    return { canvas, x: worldX(west), y: top, w: columns * lonStep / 360 * 256, h: height };
  }

  /** places = poloha na škále 0 až 255 v každém poli, NaN = nekreslit. */
  function createResultImage(grid, places, ramp) {
    const packed = ramp.map(([r, g, b], index) => ((ramp.alpha ? ramp.alpha[index] : 255) << 24 | b << 16 | g << 8 | r) >>> 0);
    return createImage(grid, (tones, target, first, second, part) => {
      for (let column = 0; column < grid.columns; column++) {
        const [above, below] = [places[first + column], places[second + column]];
        const value = Number.isNaN(above) || Number.isNaN(below) ? part < .5 ? above : below : above + (below - above) * part;
        if (!Number.isNaN(value)) tones[target + column] = packed[Math.max(0, Math.min(255, Math.round(value)))];
      }
    });
  }

  /** Druh plochy v každém poli jako barva z palety (0 = nekreslit), třeba územní plány obcí. */
  function createPaletteImage(grid, values, colors, isShown) {
    const packed = colors.map((hex) => {
      const [r, g, b] = toRgb(hex);
      return (255 << 24 | b << 16 | g << 8 | r) >>> 0;
    });
    return createImage(grid, (tones, target, first, second, part) => {
      const source = part < .5 ? first : second;
      for (let column = 0; column < grid.columns; column++) {
        const value = values[source + column];
        if (value && isShown(source + column)) tones[target + column] = packed[value - 1] || 0;
      }
    });
  }

  function createMaskImage(grid, isOpen) {
    return createImage(grid, (tones, target, first, second, part) => {
      const source = part < .5 ? first : second;
      for (let column = 0; column < grid.columns; column++) if (isOpen(source + column)) tones[target + column] = 0xff000000;
    });
  }

  // ---- Obrysy sídel ----

  /** Obrysy z podkladu jako body ve world souřadnicích, s obdélníkem pro rychlý výběr. */
  function readRings(data) {
    return data.rings.map(([unit, ...steps]) => {
      const points = new Float64Array(steps.length);
      const box = [Infinity, Infinity, -Infinity, -Infinity];
      for (let at = 0, lat = 0, lon = 0; at < steps.length; at += 2) {
        lat += steps[at];
        lon += steps[at + 1];
        const [x, y] = [worldX(lon / 1e5), worldY(lat / 1e5)];
        points[at] = x;
        points[at + 1] = y;
        box[0] = Math.min(box[0], x);
        box[1] = Math.min(box[1], y);
        box[2] = Math.max(box[2], x);
        box[3] = Math.max(box[3], y);
      }
      return { unit, points, box };
    });
  }

  const touches = ({ box }, view, gap) => box[0] <= view.x + view.w + gap && box[2] >= view.x - gap
    && box[1] <= view.y + view.h + gap && box[3] >= view.y - gap;

  function createPath(rings, view, scale) {
    const path = new Path2D();
    const gap = 4 / scale;
    for (const ring of rings) {
      if (!touches(ring, view, gap)) continue;
      const { points } = ring;
      for (let at = 0; at < points.length; at += 2) {
        path[at ? "lineTo" : "moveTo"]((points[at] - view.x) * scale, (points[at + 1] - view.y) * scale);
      }
      path.closePath();
    }
    return path;
  }

  const boxOf = (rings) => {
    const box = rings.reduce((sum, ring) => [Math.min(sum[0], ring.box[0]), Math.min(sum[1], ring.box[1]),
      Math.max(sum[2], ring.box[2]), Math.max(sum[3], ring.box[3])], [Infinity, Infinity, -Infinity, -Infinity]);
    return { x: box[0], y: box[1], w: box[2] - box[0], h: box[3] - box[1] };
  };

  let scratch = null;
  const getScratch = (width, height) => {
    scratch ||= newCanvas(1, 1);
    scratch.width = width;
    scratch.height = height;
    return scratch;
  };

  /**
   * Výsledek do plátna: obraz, výřez podle územního plánu a ostrý ořez hranicí území.
   * view = výřez ve world souřadnicích, plátno ho celé vyplní.
   */
  function drawResult(canvas, view, { image, mask, rings, isSmooth = true }) {
    const context = canvas.getContext("2d");
    const { width, height } = canvas;
    const scale = width / view.w;
    const place = (picture) => [(picture.x - view.x) * scale, (picture.y - view.y) * scale, picture.w * scale, picture.h * scale];
    context.clearRect(0, 0, width, height);
    if (!rings.some((ring) => touches(ring, view, 0))) return;
    context.imageSmoothingEnabled = isSmooth;
    context.imageSmoothingQuality = "high";
    context.drawImage(image.canvas, ...place(image));
    context.globalCompositeOperation = "destination-in";
    if (mask) {
      context.imageSmoothingEnabled = true;
      context.drawImage(mask.canvas, ...place(mask));
    }
    const shape = getScratch(width, height);
    const pen = shape.getContext("2d");
    const path = createPath(rings, view, scale);
    pen.fill(path, "evenodd");
    // Tenký obtah zaplní vlasové mezery mezi sousedy.
    pen.lineWidth = 1;
    pen.stroke(path);
    context.drawImage(shape, 0, 0);
    context.globalCompositeOperation = "source-over";
  }

  function drawBorders(canvas, view, { rings, strong, color, width }) {
    const context = canvas.getContext("2d");
    const scale = canvas.width / view.w;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.strokeStyle = color;
    context.lineJoin = "round";
    context.lineWidth = width;
    context.stroke(createPath(rings, view, scale));
    if (!strong) return;
    context.lineWidth = width * 2;
    context.stroke(createPath(strong, view, scale));
  }

  // ---- Leaflet ----

  /** Leaflet ve stejné verzi jako v analýze území; načte se až s první mapou. */
  function loadLeaflet() {
    if (window.L?.map) return Promise.resolve(window.L);
    const base = "https://unpkg.com/leaflet@1.9.4/dist/leaflet";
    const link = Object.assign(document.createElement("link"), { rel: "stylesheet", href: `${base}.css` });
    document.head.prepend(link);
    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = `${base}.js`;
      script.onload = () => resolve(window.L);
      script.onerror = () => {
        script.remove();
        link.remove();
        reject(new Error("Mapový podklad se nenačetl. Zkontrolujte připojení k internetu a otevřete mapu znovu."));
      };
      document.head.append(script);
    });
  }

  /** Vrstva z dlaždic, které se kreslí samy; po změně barev se přemalují bez problikávání. */
  function createCanvasLayer(L, pane, paint) {
    const Layer = L.GridLayer.extend({
      createTile(coords) {
        const ratio = Math.min(2, window.devicePixelRatio || 1);
        const tile = newCanvas(256 * ratio, 256 * ratio);
        this.paintTile(tile, coords, ratio);
        return tile;
      },
      paintTile(tile, coords, ratio = tile.width / 256) {
        const size = 256 / 2 ** coords.z;
        paint(tile, { x: coords.x * size, y: coords.y * size, w: size, h: size }, ratio);
      },
      repaint() {
        for (const { el, coords } of Object.values(this._tiles || {})) this.paintTile(el, coords);
      }
    });
    return new Layer({ pane, updateWhenZooming: false, keepBuffer: 1, noWrap: true });
  }

  return { worldX, worldY, latitude, longitude, createRamp, reverseRamp, toCss, createPaletteImage, toGradient, toRgb, newCanvas, createResultImage, createMaskImage,
    readRings, createPath, boxOf, drawResult, drawBorders, loadLeaflet, createCanvasLayer };
})();
