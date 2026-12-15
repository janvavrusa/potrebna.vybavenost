/* Tisk mapy: uloží výřez mapy jako PDF, PNG nebo JPG.
 *
 * Mapa se nekopíruje z obrazovky, ale vykreslí se znovu z týchž dat ve zvoleném
 * rozlišení. Každá vrstva se kreslí přes „kreslíře“, který umí plátno i PDF, takže
 * PDF se zachovanými vrstvami má čáry a plochy jako vektory.
 */
(() => {
  "use strict";
  // Stejné okno tisku používá i cenová mapa; předá si vlastní mapu, vrstvy a výřez.
  const host = window.MAP_PRINT_HOST || null;
  const map = host ? host.map : window.inventoryMap;
  if (!map) return;

  const PAGES = {A4:[297, 210], A3:[420, 297], A2:[594, 420], A1:[841, 594]};
  const PDF_MARGIN_MM = 8;
  const PX_PER_MM = 96 / 25.4;
  const METRES_PER_WORLD_PX = 156543.03392;
  const MAX_SIDE_PX = 16000;
  const MAX_AREA_PX = 160_000_000;
  const MAX_TILES = 240;
  const FONT = '"Helvetica Neue",Arial,sans-serif';
  const TOO_LARGE = "Obrázek je na tento prohlížeč moc velký. Zmenšete rozlišení nebo stránku.";
  const SCALES = [500, 750, 1000, 1250, 1500, 2000, 2500, 3000, 4000, 5000, 6000, 7500, 10000, 12500,
    15000, 20000, 25000, 30000, 40000, 50000, 75000, 100000, ...(host?.scales || [])];
  const options = {
    format:"pdf", separate:false, crop:"area", page:"A4", orientation:"auto",
    scale:0, scaleBar:true, dpi:150, detail:false, transparent:false, layers:null, custom:null, ...host?.options,
  };

  /* ---- Souřadnice a výřez ---- */
  const world = (latitude, longitude) =>
    L.CRS.EPSG3857.latLngToPoint(L.latLng(latitude, longitude), 0);
  const boundsOf = points => {
    const xs = points.map(point => point.x);
    const ys = points.map(point => point.y);
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    return {x, y, w:Math.max(...xs) - x, h:Math.max(...ys) - y};
  };
  const grow = (box, share) => ({
    x:box.x - box.w * share, y:box.y - box.h * share,
    w:box.w * (1 + 2 * share), h:box.h * (1 + 2 * share),
  });
  const metresPerWorldPx = y =>
    METRES_PER_WORLD_PX * Math.cos(L.CRS.EPSG3857.pointToLatLng(L.point(0, y), 0).lat * Math.PI / 180);
  function currentMapBox() {
    const bounds = map.getBounds();
    return boundsOf([world(bounds.getNorth(), bounds.getWest()), world(bounds.getSouth(), bounds.getEast())]);
  }
  // Pohled z chvíle otevření tisku: okno mapy se pak může samo zvětšit.
  let screenBox = currentMapBox();
  function areaBox() {
    if (host) return grow(boundsOf(host.areaPoints().map(([lat, lon]) => world(lat, lon))), .03);
    const points = selectedPopulationAreas().includes.flat().map(([lat, lon]) => world(lat, lon));
    return points.length ? grow(boundsOf(points), .05) : screenBox;
  }
  function cropBox() {
    if (options.crop === "screen") return screenBox;
    if (options.crop === "custom") return options.custom || (options.custom = areaBox());
    return areaBox();
  }
  /** Rozměr plochy pro mapu na stránce v milimetrech. */
  function pageContent(box) {
    const margin = options.format === "pdf" ? PDF_MARGIN_MM : 0;
    const [long, short] = PAGES[options.page];
    if (options.orientation === "crop") {
      const ratio = Math.max(.2, Math.min(5, box.w / box.h));
      const side = long - 2 * margin;
      const [w, h] = ratio >= 1 ? [side, side / ratio] : [side * ratio, side];
      return {margin, w, h};
    }
    const landscape = options.orientation === "landscape"
      || (options.orientation === "auto" && box.w >= box.h);
    const [width, height] = landscape ? [long, short] : [short, long];
    return {margin, w:width - 2 * margin, h:height - 2 * margin};
  }
  function makeView(box, width, content = null) {
    const factor = width / box.w;
    return {
      ...box, content, factor, width, height:box.h * factor,
      zoom:Math.log2(factor),
      metresPerPx:metresPerWorldPx(box.y + box.h / 2) / factor,
      point:(latitude, longitude) => {
        const point = world(latitude, longitude);
        return [(point.x - box.x) * factor, (point.y - box.y) * factor];
      },
    };
  }
  /** Převede výřez na pohled: co se kreslí a jak je to velké na papíře. */
  function viewFor(box) {
    const content = pageContent(box);
    const centre = {x:box.x + box.w / 2, y:box.y + box.h / 2};
    const w = options.scale
      ? content.w / 1000 * options.scale / metresPerWorldPx(centre.y)
      : Math.max(box.w, box.h * content.w / content.h);
    const h = w * content.h / content.w;
    return makeView({x:centre.x - w / 2, y:centre.y - h / 2, w, h}, content.w * PX_PER_MM, content);
  }
  const scaleDenominator = view => view.metresPerPx * PX_PER_MM * 1000;

  /* ---- Kreslíři ---- */
  class CanvasPainter {
    constructor(context, ratio) {
      this.context = context;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.imageSmoothingQuality = "high";
    }
    save() { this.context.save(); }
    restore() { this.context.restore(); }
    trace(rings, closed) {
      const {context} = this;
      context.beginPath();
      rings.forEach(ring => {
        ring.forEach(([x, y], index) => index ? context.lineTo(x, y) : context.moveTo(x, y));
        if (closed) context.closePath();
      });
    }
    clip(rings, rule) {
      this.trace(rings, true);
      this.context.clip(rule);
    }
    paint({fill, stroke, width = 1, dash, fillAlpha = 1, alpha = 1}) {
      const {context} = this;
      if (fill) {
        context.globalAlpha = fillAlpha;
        context.fillStyle = fill;
        context.fill("evenodd");
      }
      if (stroke) {
        context.globalAlpha = alpha;
        context.strokeStyle = stroke;
        context.lineWidth = width;
        context.lineJoin = "round";
        context.lineCap = dash ? "butt" : "round";
        context.setLineDash(dash || []);
        context.stroke();
      }
      context.globalAlpha = 1;
    }
    shape(rings, style, closed = true) {
      this.trace(rings, closed);
      this.paint(style);
    }
    circle(x, y, radius, style) {
      this.context.beginPath();
      this.context.arc(x, y, radius, 0, 2 * Math.PI);
      this.paint(style);
    }
    text(text, x, y, size, color, align = "center") {
      const {context} = this;
      context.font = `700 ${size}px ${FONT}`;
      context.textAlign = align;
      context.textBaseline = "alphabetic";
      context.fillStyle = color;
      context.fillText(text, x, y);
    }
    async image(canvas, x, y, w, h, alpha = 1) {
      this.context.globalAlpha = alpha;
      this.context.drawImage(canvas, x, y, w, h);
      this.context.globalAlpha = 1;
    }
  }

  // Základní písmo PDF nemá v běžném kódování všechna česká písmena, přidají se na volná místa.
  const CZECH_GLYPHS = {"Č":"Ccaron", "č":"ccaron", "Ď":"Dcaron", "ď":"dcaron", "Ě":"Ecaron", "ě":"ecaron",
    "Ň":"Ncaron", "ň":"ncaron", "Ř":"Rcaron", "ř":"rcaron", "Ť":"Tcaron", "ť":"tcaron", "Ů":"Uring", "ů":"uring"};
  const FIRST_CZECH = 14;
  const WIN_ANSI = {"Š":0x8a, "š":0x9a, "Ž":0x8e, "ž":0x9e, "–":0x96, "—":0x97, "’":0x92, "…":0x85,
    ...Object.fromEntries(Object.keys(CZECH_GLYPHS).map((letter, index) => [letter, FIRST_CZECH + index]))};
  const pdfText = text => [...text].map(char => {
    let code = WIN_ANSI[char] ?? char.codePointAt(0);
    if (code > 255) code = char.normalize("NFD").codePointAt(0);
    if (code > 255) code = 63;
    const value = String.fromCharCode(code);
    return "()\\".includes(value) ? "\\" + value : value;
  }).join("");
  const utf16 = text => "<FEFF" + Array.from({length:text.length}, (_, index) =>
    text.charCodeAt(index).toString(16).padStart(4, "0")).join("") + ">";
  const bytesOf = text => Uint8Array.from(text, char => char.charCodeAt(0));
  const number = value => String(Number(value.toFixed(3)));
  const pdfColor = color => {
    const hex = color.length === 4 ? color.replace(/[0-9a-f]/gi, "$&$&") : color;
    return [1, 3, 5].map(at => number(parseInt(hex.slice(at, at + 2), 16) / 255)).join(" ");
  };
  async function deflate(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  const canvasBlob = (canvas, type, quality) => new Promise((resolve, reject) =>
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error(TOO_LARGE)), type, quality));
  const canvasBytes = async (canvas, type, quality) =>
    new Uint8Array(await (await canvasBlob(canvas, type, quality)).arrayBuffer());

  class PdfPainter {
    constructor({w, h, margin}) {
      this.objects = [];
      this.content = [];
      this.states = new Map();
      this.images = [];
      this.layers = [];
      const points = mm => mm / 25.4 * 72;
      this.page = [points(w + 2 * margin), points(h + 2 * margin)];
      this.content.push(`q .75 0 0 -.75 ${number(points(margin))} ${number(this.page[1] - points(margin))} cm`);
      this.measure = document.createElement("canvas").getContext("2d");
    }
    add(body, stream = null) {
      this.objects.push({body, stream});
      return this.objects.length;
    }
    save() { this.content.push("q"); }
    restore() { this.content.push("Q"); }
    beginLayer(name) {
      const id = this.add(`<< /Type /OCG /Name ${utf16(name)} >>`);
      this.layers.push(id);
      this.content.push(`/OC /L${id} BDC`);
    }
    endLayer() { this.content.push("EMC"); }
    trace(rings, closed) {
      rings.forEach(ring => {
        ring.forEach(([x, y], index) =>
          this.content.push(`${number(x)} ${number(y)} ${index ? "l" : "m"}`));
        if (closed) this.content.push("h");
      });
    }
    clip(rings, rule) {
      this.trace(rings, true);
      this.content.push(rule === "evenodd" ? "W* n" : "W n");
    }
    state(fillAlpha, alpha) {
      const key = `${number(fillAlpha)} ${number(alpha)}`;
      if (!this.states.has(key)) {
        this.states.set(key, this.add(`<< /ca ${number(fillAlpha)} /CA ${number(alpha)} >>`));
      }
      return `/G${this.states.get(key)} gs`;
    }
    drawing({fill, stroke, width = 1, dash, fillAlpha = 1, alpha = 1}, trace) {
      this.content.push("q", this.state(fillAlpha, alpha));
      if (fill) this.content.push(pdfColor(fill) + " rg");
      if (stroke) {
        this.content.push(pdfColor(stroke) + " RG", `${number(width)} w 1 j ${dash ? 0 : 1} J`,
          `[${(dash || []).map(number).join(" ")}] 0 d`);
      }
      trace();
      this.content.push(fill && stroke ? "B*" : fill ? "f*" : "S", "Q");
    }
    shape(rings, style, closed = true) {
      this.drawing(style, () => this.trace(rings, closed));
    }
    circle(x, y, r, style) {
      const k = r * .5523;
      const curve = values => this.content.push(values.map(number).join(" ") + " c");
      this.drawing(style, () => {
        this.content.push(`${number(x + r)} ${number(y)} m`);
        curve([x + r, y + k, x + k, y + r, x, y + r]);
        curve([x - k, y + r, x - r, y + k, x - r, y]);
        curve([x - r, y - k, x - k, y - r, x, y - r]);
        curve([x + k, y - r, x + r, y - k, x + r, y]);
        this.content.push("h");
      });
    }
    text(text, x, y, size, color, align = "center") {
      this.measure.font = `700 ${size}px ${FONT}`;
      const width = this.measure.measureText(text).width;
      const left = align === "center" ? x - width / 2 : align === "right" ? x - width : x;
      this.content.push(`q ${this.state(1, 1)} BT /F1 ${number(size)} Tf ${pdfColor(color)} rg `
        + `1 0 0 -1 ${number(left)} ${number(y)} Tm (${pdfText(text)}) Tj ET Q`);
    }
    async image(canvas, x, y, w, h, alpha = 1, opaque = false) {
      const {width, height} = canvas;
      const head = `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /BitsPerComponent 8`;
      let id;
      if (opaque) {
        id = this.add(`${head} /ColorSpace /DeviceRGB /Filter /DCTDecode`,
          await canvasBytes(canvas, "image/jpeg", .93));
      } else {
        const {data} = canvas.getContext("2d").getImageData(0, 0, width, height);
        const rgb = new Uint8Array(width * height * 3);
        const mask = new Uint8Array(width * height);
        for (let from = 0, to = 0, at = 0; from < data.length; from += 4) {
          rgb[to++] = data[from];
          rgb[to++] = data[from + 1];
          rgb[to++] = data[from + 2];
          mask[at++] = data[from + 3];
        }
        const maskId = this.add(`${head} /ColorSpace /DeviceGray /Filter /FlateDecode`, await deflate(mask));
        id = this.add(`${head} /ColorSpace /DeviceRGB /Filter /FlateDecode /SMask ${maskId} 0 R`, await deflate(rgb));
      }
      this.images.push(id);
      this.content.push(`q ${this.state(alpha, 1)} ${number(w)} 0 0 ${number(-h)} ${number(x)} ${number(y + h)} cm /I${id} Do Q`);
    }
    async finish() {
      this.content.push("Q");
      const contentId = this.add("<< /Filter /FlateDecode", await deflate(bytesOf(this.content.join("\n"))));
      const fontId = this.add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding "
        + `<< /Type /Encoding /BaseEncoding /WinAnsiEncoding /Differences [${FIRST_CZECH} /${Object.values(CZECH_GLYPHS).join(" /")}] >> >>`);
      const refs = (prefix, ids) => ids.map(id => `/${prefix}${id} ${id} 0 R`).join(" ");
      const pagesId = this.objects.length + 2;
      const pageId = this.add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${this.page.map(number).join(" ")}] `
        + `/Contents ${contentId} 0 R /Resources << /Font << /F1 ${fontId} 0 R >> `
        + `/XObject << ${refs("I", this.images)} >> /ExtGState << ${refs("G", [...this.states.values()])} >> `
        + `/Properties << ${refs("L", this.layers)} >> >> >>`);
      this.add(`<< /Type /Pages /Kids [${pageId} 0 R] /Count 1 >>`);
      const list = this.layers.map(id => `${id} 0 R`).join(" ");
      const catalogId = this.add(`<< /Type /Catalog /Pages ${pagesId} 0 R`
        + (list ? ` /PageMode /UseOC /OCProperties << /OCGs [${list}] /D << /Name ${utf16("Vrstvy")} /Order [${list}] /ON [${list}] >> >>` : "")
        + " >>");
      const parts = [];
      const offsets = [];
      let length = 0;
      const push = value => {
        const bytes = typeof value === "string" ? bytesOf(value) : value;
        parts.push(bytes);
        length += bytes.length;
      };
      push("%PDF-1.6\n%\xe2\xe3\xcf\xd3\n");
      this.objects.forEach(({body, stream}, index) => {
        offsets.push(length);
        push(`${index + 1} 0 obj\n${body}`);
        if (stream) {
          push(` /Length ${stream.length} >>\nstream\n`);
          push(stream);
          push("\nendstream");
        }
        push("\nendobj\n");
      });
      const start = length;
      push(`xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n`
        + offsets.map(offset => String(offset).padStart(10, "0") + " 00000 n \n").join("")
        + `trailer\n<< /Size ${offsets.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${start}\n%%EOF\n`);
      return new Blob(parts, {type:"application/pdf"});
    }
  }

  /* ---- Vrstvy ---- */
  const tileImages = new Map();
  function loadImage(url) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.crossOrigin = "anonymous";
      image.onload = () => resolve(image);
      image.onerror = reject;
      image.src = url;
    });
  }
  /** Dlaždice podkladu ve stejné šedé jako na mapě. */
  function baseTile(x, y, z) {
    const key = `${z}/${x}/${y}`;
    if (!tileImages.has(key)) {
      const pending = (window.osmTilesBlocked ? Promise.reject(new Error("OSM odmítá dlaždice"))
        : loadImage(`https://${"abc"[(x + y) % 3]}.tile.openstreetmap.org/${key}.png`))
        // Tisk kreslí do plátna, ČÚZK k tomu nedává svolení (CORS), proto Esri.
        .catch(() => loadImage(`https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${z}/${y}/${x}`))
        .then(image => {
          const canvas = document.createElement("canvas");
          canvas.width = image.naturalWidth;
          canvas.height = image.naturalHeight;
          const context = canvas.getContext("2d", {willReadFrequently:true});
          context.drawImage(image, 0, 0);
          const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
          const {data} = pixels;
          for (let index = 0; index < data.length; index += 4) {
            const grey = .2126 * data[index] + .7152 * data[index + 1] + .0722 * data[index + 2];
            data[index] = data[index + 1] = data[index + 2] = ((grey - 127.5) * .5 + 127.5) * 1.2;
          }
          context.putImageData(pixels, 0, 0);
          return canvas;
        })
        .catch(() => { tileImages.delete(key); return null; });
      tileImages.set(key, pending);
    }
    return tileImages.get(key);
  }
  function tileGrid(view, zoom, box = view) {
    const left = Math.max(view.x, box.x);
    const top = Math.max(view.y, box.y);
    const right = Math.min(view.x + view.w, box.x + box.w);
    const bottom = Math.min(view.y + view.h, box.y + box.h);
    let z = Math.max(0, Math.min(19, zoom));
    if (right <= left || bottom <= top) return {z, tiles:[], side:0};
    for (;; z--) {
      const size = 2 ** z / 256;
      const [x0, y0] = [Math.floor(left * size), Math.floor(top * size)];
      const [x1, y1] = [Math.ceil(right * size), Math.ceil(bottom * size)];
      if ((x1 - x0) * (y1 - y0) > MAX_TILES && z > 0) continue;
      const tiles = [];
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          tiles.push({x, y, left:(x / size - view.x) * view.factor, top:(y / size - view.y) * view.factor});
        }
      }
      return {z, tiles, side:view.factor / size};
    }
  }
  /** Složí dlaždice do jednoho plátna, aby mezi nimi v PDF nevznikaly spáry. */
  async function drawTiles(painter, view, grid, ratio, getTile, alpha, opaque) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(view.width * ratio));
    canvas.height = Math.max(1, Math.round(view.height * ratio));
    const context = canvas.getContext("2d");
    if (!context) throw new Error(TOO_LARGE);
    context.imageSmoothingQuality = "high";
    if (opaque) {
      context.fillStyle = "#f4f4f2";
      context.fillRect(0, 0, canvas.width, canvas.height);
    }
    const images = await Promise.all(grid.tiles.map(tile => getTile(tile.x, tile.y, grid.z)));
    let missing = 0;
    grid.tiles.forEach((tile, index) => {
      if (!images[index]) { missing++; return; }
      const [x0, y0, x1, y1] = [tile.left, tile.top, tile.left + grid.side, tile.top + grid.side]
        .map(value => Math.round(value * ratio));
      context.drawImage(images[index], x0, y0, x1 - x0, y1 - y0);
    });
    await painter.image(canvas, 0, 0, view.width, view.height, alpha, opaque);
    return missing;
  }
  async function drawGridLayer(painter, view, layer, percent, extraZoom, ratio) {
    const grid = tileGrid(view, Math.max(10, Math.round(view.zoom) + extraZoom), areaBox());
    await drawTiles(painter, view, grid, Math.min(ratio, 2),
      (x, y, z) => layer.createTile({x, y, z}), Math.max(0, Math.min(100, percent)) / 100, false);
  }

  const insideView = (points, view, reach = 0) => {
    let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
    points.forEach(([x, y]) => {
      left = Math.min(left, x); right = Math.max(right, x);
      top = Math.min(top, y); bottom = Math.max(bottom, y);
    });
    return right >= -reach && bottom >= -reach && left <= view.width + reach && top <= view.height + reach;
  };
  const ringsOf = latLngs => {
    if (!latLngs.length) return [];
    return Array.isArray(latLngs[0]) ? latLngs.flatMap(ringsOf) : [latLngs];
  };
  const isClockwise = ring => ring.reduce((sum, [x, y], index) => {
    const [nextX, nextY] = ring[(index + 1) % ring.length];
    return sum + x * nextY - nextX * y;
  }, 0) > 0;
  /** Vrstvy v území se stejně jako na mapě ořezávají hranicí analýzy. */
  function clipToArea(painter, view) {
    const areas = selectedPopulationAreas();
    const project = ring => ring.map(([lat, lon]) => view.point(lat, lon));
    // Stejný směr obcházení, aby se překrývající se hranice sečetly a nevyrušily.
    const includes = areas.includes.map(project)
      .map(ring => isClockwise(ring) ? ring : ring.slice().reverse());
    if (includes.length) painter.clip(includes, "nonzero");
    const frame = [[-9, -9], [view.width + 9, -9], [view.width + 9, view.height + 9], [-9, view.height + 9]];
    areas.excludes.forEach(ring => painter.clip([frame, project(ring)], "evenodd"));
  }
  const lineShrink = view => Math.max(.35, Math.min(1, 2 ** (view.zoom - 16)));
  function drawPaths(painter, view, group, style, closed) {
    painter.save();
    clipToArea(painter, view);
    group.eachLayer(layer => {
      if (!layer.getLatLngs) return;
      const rings = ringsOf(layer.getLatLngs()).map(ring => ring.map(({lat, lng}) => view.point(lat, lng)));
      if (rings.length && insideView(rings.flat(), view, 4)) painter.shape(rings, style, closed);
    });
    painter.restore();
  }
  function drawStoreys(painter, view) {
    const size = Math.max(5, 9.5 - Math.max(0, 16 - view.zoom) * 2);
    const areas = selectedPopulationAreas();
    const placed = new Map();
    const cell = size * 4;
    storeyLabelCandidates.forEach(({building, storeys}) => {
      const position = building.getTooltip()?.getLatLng?.() || building.getBounds().getCenter();
      const [x, y] = view.point(position.lat, position.lng);
      if (x < size || y < size || x > view.width - size || y > view.height - size) return;
      if (!selectedAreaContains([position.lat, position.lng], areas.includes, areas.excludes)) return;
      const half = size * (.3 * String(storeys).length + .35);
      const [column, row] = [Math.floor(x / cell), Math.floor(y / cell)];
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          if ((placed.get(`${column + dx}:${row + dy}`) || []).some(other =>
            Math.abs(other.x - x) < other.half + half && Math.abs(other.y - y) < size * 1.4)) return;
        }
      }
      const key = `${column}:${row}`;
      placed.set(key, [...(placed.get(key) || []), {x, y, half}]);
      painter.circle(x, y, size * .72, {fill:"#ffffff", fillAlpha:.95});
      painter.text(String(storeys), x, y + size * .36, size, "#111111");
    });
  }
  const POLYGONS = {
    triangle:[[50, 0], [100, 100], [0, 100]],
    hexagon:[[25, 0], [75, 0], [100, 50], [75, 100], [25, 100], [0, 50]],
    pentagon:[[50, 0], [100, 38], [82, 100], [18, 100], [0, 38]],
    square:[[0, 0], [100, 0], [100, 100], [0, 100]],
    diamond:[[50, -20.7], [120.7, 50], [50, 120.7], [-20.7, 50]],
    star:Array.from({length:10}, (_, index) => {
      const radius = index % 2 ? 20 : 50;
      const angle = (index * 36 - 90) * Math.PI / 180;
      return [50 + radius * Math.cos(angle), 50 + radius * Math.sin(angle)];
    }),
  };
  const markerLooks = new Map();
  /** Značky se na mapě kreslí z HTML, pro tisk se z něj přečte tvar, barva a písmeno. */
  function markerLook(marker) {
    const html = marker.options.icon?.options?.html || "";
    if (!markerLooks.has(html)) {
      const element = new DOMParser().parseFromString(html, "text/html").querySelector(".map-marker");
      const has = name => element.classList.contains(name);
      markerLooks.set(html, element && {
        size:parseFloat(element.style.width) || 14,
        shape:[...Object.keys(POLYGONS), "parking", "technical"].find(has) || "circle",
        assigned:has("assigned"),
        tank:has("water-tank"),
        fill:(element.getAttribute("style")?.match(/background:\s*(#[0-9a-f]{3,6})/i) || [])[1] || "#555555",
        text:element.textContent.trim(),
      });
    }
    return markerLooks.get(html);
  }
  function drawMarkers(painter, view, markers) {
    const shrink = Math.max(.55, Math.min(1, 2 ** ((view.zoom - 16) / 2)));
    markers.forEach(marker => {
      if (marker.options.opacity === 0) return;
      const look = markerLook(marker);
      if (!look) return;
      const {lat, lng} = marker.getLatLng();
      const [x, y] = view.point(lat, lng);
      const size = look.size * shrink;
      if (!insideView([[x, y]], view, size)) return;
      if (look.shape === "parking" || look.shape === "technical") {
        painter.text(look.text || "P", x, y + 3.3 * shrink, 9.5 * shrink,
          look.shape === "parking" ? "#4a79b8" : "#608b52");
        return;
      }
      const fill = look.tank ? "#327fa5" : look.shape === "star" ? "#111111" : look.assigned ? look.fill : "#ffffff";
      const style = look.assigned || look.tank
        ? {fill, stroke:"#ffffff", width:.8 * shrink} : {fill, stroke:"#111111", width:shrink};
      if (POLYGONS[look.shape]) {
        painter.shape([POLYGONS[look.shape].map(([px, py]) =>
          [x + (px - 50) / 100 * size, y + (py - 50) / 100 * size])], style);
      } else {
        painter.circle(x, y, size / 2, style);
      }
      if (look.text) painter.text(look.text, x, y + 2.9 * shrink, 8 * shrink, look.tank ? "#ffffff" : "#111111");
    });
  }
  const layersOf = group => group?.getLayers?.() || [];
  const percentOr = (value, fallback) => value != null && Number.isFinite(Number(value)) ? Number(value) : fallback;
  // Noční režim hustotu na tmavé mapě ztlumí na 20 %, na světlém papíře by zmizela.
  const populationPercent = () => {
    const percent = percentOr(window.populationOpacityPercent, 50);
    return document.documentElement.dataset.theme === "night" && percent === 20 ? 50 : percent;
  };
  const shown = window.mapSourceVisibility;
  const LAYERS = host ? host.layers({options, tileGrid, drawTiles, loadImage, scaleDenominator}) : [
    {id:"base", name:"Mapový podklad", isOn:() => shown.tile,
      draw:async (painter, view, ratio, report) => {
        const grid = tileGrid(view, Math.round(view.zoom) + (options.detail ? 1 : 0));
        report.missing = await drawTiles(painter, view, grid, ratio, baseTile, 1, true);
      }},
    {id:"buildings", name:"Budovy", isOn:() => shown.spatial && shown.buildings,
      draw:(painter, view) => drawPaths(painter, view, spatialBuildingLayer, {
        fill:"#d8c7ff", fillAlpha:.58, stroke:"#8067ad", width:1.5 * lineShrink(view),
        dash:[5 * lineShrink(view), 4 * lineShrink(view)],
      }, true)},
    {id:"green", name:"Zeleň", isOn:() => shown.spatial && shown.green,
      draw:(painter, view) => drawPaths(painter, view, spatialGreenLayer, {
        fill:"#b8e3b0", fillAlpha:Math.max(.1, Math.min(100, percentOr(window.spatialGreenOpacityPercent, 100)) / 100),
      }, true)},
    {id:"roads", name:"Cesty a trasy sítí", isOn:() => shown.osm && shown.roads,
      draw:(painter, view) => drawPaths(painter, view, spatialRoadLayer,
        {stroke:"#686868", width:3 * lineShrink(view), alpha:.75}, false)},
    {id:"connections", name:"Přípojky k budovám (odhad)", isOn:() => shown.osm && shown.connections,
      draw:(painter, view) => drawPaths(painter, view, spatialConnectionLayer, {
        stroke:"#4f70b5", width:2 * lineShrink(view), alpha:.9,
        dash:[4 * lineShrink(view), 4 * lineShrink(view)],
      }, false)},
    {id:"population", name:"Hustota obyvatel", isOn:() => shown.population,
      draw:(painter, view, ratio) => drawGridLayer(painter, view, window.populationLayer,
        populationPercent(), 0, ratio)},
    {id:"settlement", name:"Typ zástavby", isOn:() => shown.settlementType && shown.settlementTypeSource !== false,
      draw:(painter, view, ratio) => drawGridLayer(painter, view, window.settlementTypeLayer,
        percentOr(window.settlementTypeOpacityPercent, 65), 1, ratio)},
    {id:"storeys", name:"Počty podlaží", isOn:() => shown.spatial && shown.buildings && shown.floors,
      draw:drawStoreys},
    {id:"commercial", name:"Komerční vybavenost", isOn:() => map.hasLayer(window.commercialLayer),
      draw:(painter, view) => {
        const shrink = Math.max(.5, Math.min(1, 2 ** ((view.zoom - 16) / 2)));
        layersOf(window.commercialLayer).forEach(point => {
          const {lat, lng} = point.getLatLng();
          const [x, y] = view.point(lat, lng);
          if (insideView([[x, y]], view, 6)) {
            painter.circle(x, y, 4.5 * shrink,
              {fill:point.options.fillColor, fillAlpha:.95, stroke:"#ffffff", width:1.2 * shrink});
          }
        });
      }},
    {id:"tanks", name:"Dešťové nádrže", isOn:() => shown.tanks,
      draw:(painter, view) => drawMarkers(painter, view, layersOf(window.rainwaterTankLayer))},
    {id:"equipment", name:"Body vybavenosti", isOn:() => shown.equipmentPoints !== false,
      draw:(painter, view) => drawMarkers(painter, view,
        [...new Set((window.inventoryMarkers || []).map(entry => entry.marker))])},
    {id:"boundary", name:"Hranice analýzy", isOn:() => true,
      draw:(painter, view) => areaLayers.forEach(area => painter.shape(
        [area.points.map(([lat, lon]) => view.point(lat, lon))],
        {stroke:"#111111", width:2.4, dash:[8, 6]}))},
  ];
  const spaced = value => String(Math.round(value)).replace(/\B(?=(\d{3})+$)/g, " ");
  /** Uvedení autorů mapových dat je podmínkou jejich použití, proto se kreslí vždy. */
  function drawLabels(painter, view) {
    const credit = host?.credit() || "© přispěvatelé OpenStreetMap, Data.Brno, ČÚZK";
    const creditWidth = credit.length * 4.1 + 10;
    const box = (x, y, w, h) => painter.shape(
      [[[x, y], [x + w, y], [x + w, y + h], [x, y + h]]], {fill:"#ffffff", fillAlpha:.86});
    box(view.width - creditWidth, view.height - 14, creditWidth, 14);
    painter.text(credit, view.width - 5, view.height - 4, 7.5, "#333333", "right");
    if (!options.scaleBar) return;
    const target = Math.min(220, view.width * .26) * view.metresPerPx;
    const power = 10 ** Math.floor(Math.log10(target));
    const length = [5, 2, 1].map(step => step * power).find(value => value <= target);
    const width = length / view.metresPerPx;
    const unit = length >= 1000 ? "km" : "m";
    const label = value => (unit === "km" ? value / 1000 : value)
      .toLocaleString("cs-CZ", {maximumFractionDigits:2});
    const x = 22;
    const y = view.height - 20;
    box(x - 12, y - 33, width + 44, 47);
    for (let part = 0; part < 4; part++) {
      const left = x + width * part / 4;
      painter.shape([[[left, y - 5], [left + width / 4, y - 5], [left + width / 4, y], [left, y]]],
        {fill:part % 2 ? "#ffffff" : "#111111", stroke:"#111111", width:.8});
    }
    painter.text("0", x, y - 9, 8, "#111111");
    painter.text(label(length / 2), x + width / 2, y - 9, 8, "#111111");
    painter.text(`${label(length)} ${unit}`, x + width, y - 9, 8, "#111111");
    const denominator = scaleDenominator(view);
    const rounding = 10 ** Math.max(0, Math.floor(Math.log10(denominator)) - 2);
    painter.text(`1 : ${spaced(Math.round(denominator / rounding) * rounding)}  (${options.page})`,
      x, y + 10, 7.5, "#333333", "left");
  }
  const LABELS = {id:"labels", name:"Měřítko a zdroje", draw:drawLabels};
  // Průhledný obrázek je bez mapového podkladu, ten by vyplnil celou plochu.
  const activeLayers = () => LAYERS.filter(layer => options.layers.has(layer.id)
    && !(options.transparent && layer.id === "base"));

  /* ---- Uložení ---- */
  const CRC = Array.from({length:256}, (_, value) => {
    for (let bit = 0; bit < 8; bit++) value = value & 1 ? value >>> 1 ^ 0xedb88320 : value >>> 1;
    return value >>> 0;
  });
  const crc32 = bytes => {
    let crc = 0xffffffff;
    for (const byte of bytes) crc = CRC[(crc ^ byte) & 255] ^ crc >>> 8;
    return (crc ^ 0xffffffff) >>> 0;
  };
  /** Čísla v hlavičkách ZIPu: dvojice [počet bajtů, hodnota]. */
  const fields = (...pairs) => {
    const bytes = new Uint8Array(pairs.reduce((sum, [size]) => sum + size, 0));
    const data = new DataView(bytes.buffer);
    let at = 0;
    pairs.forEach(([size, value]) => {
      if (size === 2) data.setUint16(at, value, true); else data.setUint32(at, value, true);
      at += size;
    });
    return bytes;
  };
  /** ZIP bez komprese: PNG už zkomprimované je. */
  function zip(files) {
    const now = new Date();
    const time = now.getHours() << 11 | now.getMinutes() << 5 | now.getSeconds() >> 1;
    const date = now.getFullYear() - 1980 << 9 | now.getMonth() + 1 << 5 | now.getDate();
    const body = [];
    const directory = [];
    let offset = 0;
    files.forEach(({name, bytes}) => {
      const title = new TextEncoder().encode(name);
      const shared = [[2, 20], [2, 0x800], [2, 0], [2, time], [2, date], [4, crc32(bytes)],
        [4, bytes.length], [4, bytes.length], [2, title.length], [2, 0]];
      const head = fields([4, 0x04034b50], ...shared);
      body.push(head, title, bytes);
      directory.push(fields([4, 0x02014b50], [2, 20], ...shared,
        [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]), title);
      offset += head.length + title.length + bytes.length;
    });
    const size = directory.reduce((sum, part) => sum + part.length, 0);
    return new Blob([...body, ...directory, fields([4, 0x06054b50], [2, 0], [2, 0],
      [2, files.length], [2, files.length], [4, size], [4, offset], [2, 0])], {type:"application/zip"});
  }
  /** Zapíše do obrázku rozlišení, aby se vytiskl ve správné velikosti a seděl s měřítkem. */
  function withDensity(bytes, type) {
    if (type === "image/jpeg") {
      if (bytes[6] === 0x4a && bytes[7] === 0x46) {
        bytes[13] = 1;
        bytes[14] = bytes[16] = options.dpi >> 8;
        bytes[15] = bytes[17] = options.dpi & 255;
      }
      return bytes;
    }
    const perMetre = Math.round(options.dpi / .0254);
    const chunk = new Uint8Array(21);
    const data = new DataView(chunk.buffer);
    data.setUint32(0, 9);
    chunk.set(bytesOf("pHYs"), 4);
    data.setUint32(8, perMetre);
    data.setUint32(12, perMetre);
    chunk[16] = 1;
    data.setUint32(17, crc32(chunk.subarray(4, 17)));
    const result = new Uint8Array(bytes.length + chunk.length);
    result.set(bytes.subarray(0, 33));
    result.set(chunk, 33);
    result.set(bytes.subarray(33), 33 + chunk.length);
    return result;
  }
  function outputSize(view) {
    const ratio = options.dpi / 96;
    return {ratio, width:Math.round(view.width * ratio), height:Math.round(view.height * ratio)};
  }
  async function drawOn(canvas, view, ratio, layers, report = {}) {
    const context = canvas.getContext("2d");
    if (!context) throw new Error(TOO_LARGE);
    const painter = new CanvasPainter(context, ratio);
    for (const layer of layers) await layer.draw(painter, view, ratio, report);
  }
  const breathe = () => new Promise(resolve => setTimeout(resolve, 20));
  async function exportMap(progress = () => {}) {
    const view = viewFor(cropBox());
    const {ratio, width, height} = outputSize(view);
    if (Math.max(width, height) > MAX_SIDE_PX || width * height > MAX_AREA_PX) {
      throw new Error(`Obrázek by měl ${spaced(width)} × ${spaced(height)} bodů, to prohlížeč nezvládne. `
        + "Zmenšete rozlišení nebo stránku.");
    }
    const report = {missing:0};
    const layers = [...activeLayers(), LABELS];
    const newCanvas = () => Object.assign(document.createElement("canvas"), {width, height});
    const eachLayer = async draw => {
      for (const [index, layer] of layers.entries()) {
        progress(`Vrstva ${index + 1} z ${layers.length}…`);
        await breathe();
        await draw(layer, index);
      }
    };
    const bake = async () => {
      progress("Kreslím mapu…");
      await breathe();
      const canvas = newCanvas();
      const context = canvas.getContext("2d");
      if (!context) throw new Error(TOO_LARGE);
      if (!options.transparent) {
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, width, height);
      }
      await drawOn(canvas, view, ratio, layers, report);
      return canvas;
    };
    let blob;
    let extension = options.format;
    if (options.format === "pdf") {
      const pdf = new PdfPainter(view.content);
      if (options.separate) {
        pdf.clip([[[0, 0], [view.width, 0], [view.width, view.height], [0, view.height]]], "nonzero");
        await eachLayer(async layer => {
          pdf.beginLayer(layer.name);
          await layer.draw(pdf, view, ratio, report);
          pdf.endLayer();
        });
      } else {
        await pdf.image(await bake(), 0, 0, view.width, view.height, 1, true);
      }
      progress("Ukládám PDF…");
      blob = await pdf.finish();
    } else if (options.separate) {
      const files = [];
      await eachLayer(async (layer, index) => {
        const canvas = newCanvas();
        await drawOn(canvas, view, ratio, [layer], report);
        const slug = layer.name.normalize("NFD").replace(/[̀-ͯ]/g, "")
          .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
        files.push({
          name:`${String(index + 1).padStart(2, "0")}-${slug}.png`,
          bytes:withDensity(await canvasBytes(canvas, "image/png"), "image/png"),
        });
        canvas.width = canvas.height = 1;
      });
      blob = zip(files);
      extension = "zip";
    } else {
      const type = options.format === "jpg" ? "image/jpeg" : "image/png";
      blob = new Blob([withDensity(await canvasBytes(await bake(), type, .93), type)], {type});
    }
    return {blob, name:`${host?.fileName() || "mapa-vybavenosti"}-${options.page}-${options.dpi}dpi.${extension}`, missing:report.missing};
  }
  function download({blob, name}) {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  }

  /* ---- Okno tisku ---- */
  const dialog = document.createElement("dialog");
  dialog.className = "map-print";
  dialog.setAttribute("aria-labelledby", "map-print-title");
  const choice = (name, label, items) => `<fieldset><legend>${label}</legend><div class="map-print-choice is-${name}">${
    items.map(([value, text, title]) => `<label${title ? ` title="${title}"` : ""}><input type="radio" name="print-${name}" value="${value}"><span>${text}</span></label>`).join("")
  }</div></fieldset>`;
  const toggle = (name, label) => `<label class="map-print-switch"><span>${label}</span><span class="map-print-switch-control">
    <input type="checkbox" role="switch" name="print-${name}"><i aria-hidden="true"></i></span></label>`;
  // Vrstvy mají stejné znaky jako v nabídce mapových vrstev; tři, které v ní nejsou, mají vlastní.
  const MENU_LAYERS = {buildings:"buildings", green:"green", roads:"roads", connections:"connections",
    population:"population", settlement:"settlementType", commercial:"commercialPoints", tanks:"tanks", equipment:"equipmentPoints"};
  const OWN_ICONS = {
    base:'<path d="m3 6 6-2 6 2 6-2v14l-6 2-6-2-6 2Z"/><path d="M9 4v14m6-12v14"/>',
    storeys:'<path d="m12 4 8 4-8 4-8-4Z"/><path d="m4 12 8 4 8-4M4 16l8 4 8-4"/>',
    boundary:'<path d="M5 5h14v14H5Z" stroke-dasharray="3 3"/>',
  };
  const layerIcon = id => host ? host.icon(id) : document.querySelector(`.spatial-layer-cell[data-layer="${MENU_LAYERS[id]}"] svg`)?.outerHTML
    || `<svg aria-hidden="true" viewBox="0 0 24 24">${OWN_ICONS[id] || OWN_ICONS.boundary}</svg>`;
  const layerCell = ({id, name}) =>
    `<label class="map-print-cell"><input type="checkbox" value="${id}">${layerIcon(id)}<span>${name}</span></label>`;
  dialog.innerHTML = `
    <div class="map-print-preview"><div class="map-print-sheet"><canvas></canvas>
      <div class="map-print-frame" tabindex="0" role="group" aria-label="Výřez. Šipky ho posouvají, plus a minus mění velikost." hidden>
        <i data-corner="nw"></i><i data-corner="ne"></i><i data-corner="sw"></i><i data-corner="se"></i></div></div>
      <p class="map-print-hint" hidden></p></div>
    <form method="dialog" class="map-print-options">
      <header><h2 id="map-print-title">Tisk mapy</h2>
        <button class="map-print-close" type="button" aria-label="Zavřít"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18"/></svg></button></header>
      <div class="map-print-scroll">
      ${choice("format", "Soubor", [["pdf", "PDF"], ["png", "PNG"], ["jpg", "JPG"]])}
      ${choice("separate", "Vrstvy", [["", "Spojit do jedné"], ["1", "Zachovat zvlášť"]])}
      <p class="map-print-note" data-note="separate"></p>
      ${choice("crop", "Výřez", [["area", "Celé území"], ["screen", "Jako na mapě"], ["custom", "Vlastní"]])}
      <div class="map-print-pair">
        ${choice("page", "Stránka", Object.keys(PAGES).map(page => [page, page]))}
        ${choice("dpi", "Rozlišení (dpi)", [["96", "96", "Náhled"], ["150", "150", "Běžný tisk"], ["300", "300", "Kvalitní tisk"]])}
      </div>
      ${choice("orientation", "Otočení", [["auto", "Auto", "Podle tvaru výřezu"], ["landscape", "Na šířku"], ["portrait", "Na výšku"], ["crop", "Přesně výřez", "Stránka bude mít tvar výřezu"]])}
      <fieldset><legend>Měřítko</legend><div class="map-print-scale">
        <label title="Podle velikosti výřezu"><input type="checkbox" name="print-scaleAuto">Auto</label>
        <input type="range" name="print-scale" min="0" max="${SCALES.length - 1}" step="1" aria-label="Měřítko mapy">
        <output></output></div></fieldset>
      <p class="map-print-note" data-note="size"></p>
      <div class="map-print-switches">
        ${toggle("transparent", "Průhledné pozadí (PNG)")}
        ${toggle("scaleBar", "Vykreslit měřítko")}
        ${toggle("detail", "Podrobnější podklad s menšími popisky")}
      </div>
      <fieldset><legend>Co vytisknout</legend><div class="map-print-layers">${LAYERS.map(layerCell).join("")}</div></fieldset>
      </div>
      <footer><p class="map-print-status" role="status" aria-live="polite"></p>
        <button class="map-print-save" type="button"></button></footer>
    </form>`;
  document.body.append(dialog);
  const $ = selector => dialog.querySelector(selector);
  const canvas = $("canvas");
  const sheet = $(".map-print-sheet");
  const frame = $(".map-print-frame");
  const status = $(".map-print-status");
  const saveButton = $(".map-print-save");
  let previewView = null;
  let previewRun = 0;
  let previewTimer = 0;
  let enlargedByPrint = false;
  let isSaving = false;

  function syncForm() {
    dialog.querySelectorAll('input[type="radio"]').forEach(input => {
      const key = input.name.replace("print-", "");
      input.checked = key === "separate" ? Boolean(input.value) === options.separate : input.value === String(options[key]);
    });
    $('[name="print-scaleBar"]').checked = options.scaleBar;
    $('[name="print-detail"]').checked = options.detail;
    $('[name="print-transparent"]').checked = options.transparent;
    dialog.querySelectorAll(".map-print-layers input").forEach(input => {
      input.disabled = options.transparent && input.value === "base";
      input.checked = options.layers.has(input.value) && !input.disabled;
    });
    const view = viewFor(cropBox());
    const {width, height} = outputSize(view);
    const scale = Math.round(scaleDenominator(view) / 10) * 10;
    const slider = $('[name="print-scale"]');
    const nearest = SCALES.reduce((best, value, index) =>
      Math.abs(Math.log(value / scale)) < Math.abs(Math.log(SCALES[best] / scale)) ? index : best, 0);
    slider.value = options.scale ? SCALES.indexOf(options.scale) : nearest;
    const caption = `1 : ${spaced(options.scale || scale)}`;
    slider.setAttribute("aria-valuetext", caption);
    $(".map-print-scale output").textContent = caption;
    $('[name="print-scaleAuto"]').checked = !options.scale;
    const separateNote = $('[data-note="separate"]');
    separateNote.hidden = options.separate && options.format === "pdf";
    separateNote.textContent = options.separate
      ? "Uloží se ZIP, každá vrstva jako samostatné průhledné PNG stejné velikosti."
      : options.format === "pdf" ? "Celá mapa bude v PDF jako jeden obrázek."
        : options.transparent ? "Uloží se obrázek bez mapového podkladu a s průhledným pozadím." : "Uloží se jeden obrázek.";
    $('[data-note="size"]').textContent = `${spaced(width)} × ${spaced(height)} bodů`;
    saveButton.textContent = options.format !== "pdf" && options.separate
      ? "Uložit vrstvy (ZIP)" : "Uložit " + options.format.toUpperCase();
  }
  function placeFrame() {
    const isCustom = options.crop === "custom";
    frame.hidden = !isCustom;
    const hint = $(".map-print-hint");
    hint.hidden = !isCustom || Boolean(options.scale);
    hint.textContent = "Tažením nakreslíte nový výřez. Rámeček jde posouvat a za rohy měnit.";
    frame.classList.toggle("is-fixed", Boolean(options.scale));
    if (!isCustom || !previewView) return;
    const view = viewFor(cropBox());
    const percent = (value, total) => value / total * 100 + "%";
    frame.style.left = percent(view.x - previewView.x, previewView.w);
    frame.style.top = percent(view.y - previewView.y, previewView.h);
    frame.style.width = percent(view.w, previewView.w);
    frame.style.height = percent(view.h, previewView.h);
  }
  async function drawPreview() {
    const run = ++previewRun;
    const area = $(".map-print-preview");
    const style = getComputedStyle(area);
    const available = {
      w:area.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
      h:area.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom),
    };
    if (available.w < 40 || available.h < 40) return;
    let view;
    if (options.crop === "custom") {
      const corners = [grow(areaBox(), .6), currentFrame()].flatMap(item =>
        [{x:item.x, y:item.y}, {x:item.x + item.w, y:item.y + item.h}]);
      view = makeView(boundsOf(corners), 1123);
    } else {
      view = viewFor(cropBox());
    }
    const size = Math.min(available.w / view.width, available.h / view.height);
    previewView = view;
    sheet.style.width = view.width * size + "px";
    sheet.style.height = view.height * size + "px";
    placeFrame();
    const ratio = Math.min(2, size * (window.devicePixelRatio || 1));
    const buffer = Object.assign(document.createElement("canvas"),
      {width:Math.round(view.width * ratio), height:Math.round(view.height * ratio)});
    const context = buffer.getContext("2d");
    if (!options.transparent) {
      context.fillStyle = "#fff";
      context.fillRect(0, 0, buffer.width, buffer.height);
    }
    sheet.classList.add("is-loading");
    await drawOn(buffer, view, ratio, options.crop === "custom" ? activeLayers() : [...activeLayers(), LABELS]);
    if (run !== previewRun) return;
    canvas.width = buffer.width;
    canvas.height = buffer.height;
    canvas.getContext("2d").drawImage(buffer, 0, 0);
    sheet.classList.toggle("is-transparent", options.transparent);
    sheet.classList.remove("is-loading");
  }
  function refresh(delay = 60) {
    syncForm();
    placeFrame();
    clearTimeout(previewTimer);
    previewTimer = setTimeout(() => drawPreview().catch(error => { status.textContent = error.message; }), delay);
  }

  dialog.addEventListener("input", event => {
    if (event.target.name !== "print-scale") return;
    options.scale = SCALES[event.target.value];
    refresh(120);
  });
  dialog.addEventListener("change", event => {
    const input = event.target;
    if (input.name === "print-scale") return;
    status.textContent = "";
    status.classList.remove("is-error");
    if (input.closest(".map-print-layers")) {
      if (input.checked) options.layers.add(input.value); else options.layers.delete(input.value);
      refresh();
      return;
    }
    const key = input.name.replace("print-", "");
    if (key === "separate") options.separate = Boolean(input.value);
    else if (key === "scaleAuto") options.scale = input.checked ? 0 : SCALES[$('[name="print-scale"]').value];
    else if (input.type === "checkbox") options[key] = input.checked;
    else if (key === "dpi") options[key] = Number(input.value);
    else options[key] = input.value;
    // Průhlednost umí jen jeden společný obrázek PNG.
    if (key === "transparent" && options.transparent) Object.assign(options, {format:"png", separate:false});
    else if (options.transparent && (options.format !== "png" || options.separate)) {
      options.transparent = false;
      refresh();
    }
    if (key === "separate" || key === "dpi") syncForm(); else refresh();
  });

  /* Vlastní výřez: kreslení, posun a změna velikosti přímo v náhledu. */
  const previewPoint = event => {
    const rect = sheet.getBoundingClientRect();
    return {
      x:previewView.x + (event.clientX - rect.left) / rect.width * previewView.w,
      y:previewView.y + (event.clientY - rect.top) / rect.height * previewView.h,
    };
  };
  function boxFrom(anchor, point) {
    let w = Math.abs(point.x - anchor.x);
    let h = Math.abs(point.y - anchor.y);
    if (options.orientation !== "crop") {
      const content = pageContent({w, h});
      const ratio = content.w / content.h;
      w = Math.max(w, h * ratio);
      h = w / ratio;
    }
    return {x:point.x < anchor.x ? anchor.x - w : anchor.x, y:point.y < anchor.y ? anchor.y - h : anchor.y, w, h};
  }
  const currentFrame = () => {
    const {x, y, w, h} = viewFor(cropBox());
    return {x, y, w, h};
  };
  function moveFrame(box) {
    options.custom = box;
    placeFrame();
    syncForm();
  }
  sheet.addEventListener("pointerdown", event => {
    if (options.crop !== "custom" || !previewView || event.button) return;
    event.preventDefault();
    frame.focus({preventScroll:true});
    const start = previewPoint(event);
    const before = currentFrame();
    const corner = !options.scale && event.target.dataset?.corner;
    const isMove = options.scale || (!corner && event.target === frame);
    const anchor = corner ? {
      x:corner.includes("w") ? before.x + before.w : before.x,
      y:corner.includes("n") ? before.y + before.h : before.y,
    } : start;
    const move = next => {
      const point = previewPoint(next);
      if (isMove) {
        moveFrame({...before, x:before.x + point.x - start.x, y:before.y + point.y - start.y});
        return;
      }
      const box = boxFrom(anchor, point);
      if (box.w > previewView.w * .02 && box.h > previewView.h * .02) moveFrame(box);
    };
    const stop = () => {
      sheet.removeEventListener("pointermove", move);
      sheet.removeEventListener("pointerup", stop);
      sheet.removeEventListener("pointercancel", stop);
    };
    sheet.setPointerCapture(event.pointerId);
    sheet.addEventListener("pointermove", move);
    sheet.addEventListener("pointerup", stop);
    sheet.addEventListener("pointercancel", stop);
  });
  frame.addEventListener("keydown", event => {
    const box = currentFrame();
    const step = box.w * .03;
    const shift = {ArrowLeft:[-step, 0], ArrowRight:[step, 0], ArrowUp:[0, -step], ArrowDown:[0, step]}[event.key];
    const change = {"+":.03, "-":-.03}[event.key];
    if (!shift && !change) return;
    event.preventDefault();
    moveFrame(shift ? {...box, x:box.x + shift[0], y:box.y + shift[1]} : grow(box, change));
  });

  const askHostToEnlarge = enlarged => {
    if (window.parent !== window) {
      window.parent.postMessage({source:"nearby-analysis-map", type:"enlarge", enlarged}, "*");
    }
  };
  function open() {
    if (dialog.open) return;
    if (!host) {
      sourceMenuElement?.classList.remove("is-open");
      sourceMenuButton?.setAttribute("aria-expanded", "false");
      mapLegendElement?.classList.remove("is-open");
      mapLegendButton?.setAttribute("aria-expanded", "false");
    }
    screenBox = currentMapBox();
    options.layers = new Set(LAYERS.filter(layer => layer.isOn()).map(layer => layer.id));
    status.textContent = "";
    // Do malého okna mapy se tisk nevejde, aplikace ho na tu dobu zvětší.
    const isSmall = window.innerWidth < 900 || window.innerHeight < 560;
    if (isSmall) askHostToEnlarge(enlargedByPrint = true);
    dialog.showModal();
    refresh(isSmall ? 260 : 0);
  }
  dialog.addEventListener("close", () => {
    previewRun++;
    if (enlargedByPrint) askHostToEnlarge(enlargedByPrint = false);
  });
  $(".map-print-close").addEventListener("click", () => dialog.close());
  new ResizeObserver(() => { if (dialog.open) refresh(120); }).observe($(".map-print-preview"));
  saveButton.addEventListener("click", async () => {
    if (isSaving) return;
    isSaving = true;
    saveButton.disabled = true;
    status.classList.remove("is-error");
    try {
      const result = await exportMap(text => { status.textContent = text; });
      download(result);
      const size = (result.blob.size / 1e6).toLocaleString("cs-CZ", {maximumFractionDigits:1});
      status.textContent = `Uloženo: ${result.name} (${size} MB).`
        + (result.missing ? ` Nenačetlo se ${result.missing} čtverců podkladu, zkuste to znovu.` : "");
    } catch (error) {
      status.classList.add("is-error");
      status.textContent = error.message || "Mapu se nepodařilo uložit.";
    } finally {
      isSaving = false;
      saveButton.disabled = false;
    }
  });

  window.MapPrint = {open, options, exportMap, refresh};
  if (host) return;
  const button = document.createElement("button");
  button.id = "map-print-open";
  button.className = "map-icon-button";
  button.type = "button";
  button.title = "Tisk mapy";
  button.setAttribute("aria-label", "Tisk mapy");
  button.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M7 8V4h10v4M7 17H5a1 1 0 0 1-1-1v-6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v6a1 1 0 0 1-1 1h-2"/><path d="M7 14h10v6H7z"/></svg>';
  button.addEventListener("click", open);
  sourceControl.getContainer().prepend(button);
})();
