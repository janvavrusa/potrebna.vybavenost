/* Odkud smí sídlo čerpat vybavenost podle metodiky Centra osídlení.
 *
 * Řada A–G ukazuje pravidlo, mapka skutečná sídla: obrysy podle RÚIAN, dojezd podle
 * jízdních řádů IDS JMK. Data připravuje build_settlement_data.py.
 */
(() => {
  "use strict";

  const SVG = "http://www.w3.org/2000/svg";
  const STRENGTH = { G: 14, F: 24, E: 34, D: 44, C: 54, B: 68, A: 84 };
  const EQUIPMENT = { G: "základní", F: "nižší", E: "nižší", D: "střední", C: "střední", B: "vyšší", A: "vyšší" };
  let scope = "unit";

  function draw(name, attributes = {}, parent = null, text = null) {
    const node = document.createElementNS(SVG, name);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
    if (text !== null) node.textContent = text;
    parent?.append(node);
    return node;
  }

  function html(name, className, text) {
    const node = document.createElement(name);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  const number = (value) => value.toLocaleString("cs-CZ");
  const shorten = (name) => name.replace(/^Brno-/, "");
  const letterOf = (category) => category?.[0] || null;

  /** Věta k vybrané kategorii: co má mít vlastní a co smí mít odjinud. */
  function describe(letter) {
    const { LEVELS, TIME_LIMITS } = window.UurSettlement;
    if (!letter) {
      return `Sídlo bez kategorie nemusí mít vlastní nic. Základní vybavenost má dostat z centra G do ${TIME_LIMITS.G} minut, nižší z F do ${TIME_LIMITS.F} a z E do ${TIME_LIMITS.E} minut, ostatní do 30 minut hromadnou dopravou.`;
    }
    const own = [...new Set(LEVELS.slice(0, LEVELS.indexOf(letter) + 1).map((level) => EQUIPMENT[level]))];
    const higher = LEVELS.slice(LEVELS.indexOf(letter) + 1).filter((level) => EQUIPMENT[level] !== EQUIPMENT[letter]);
    const groups = [...new Set(higher.map((level) => EQUIPMENT[level]))].map((label) => {
      const levels = higher.filter((level) => EQUIPMENT[level] === label);
      const limits = [...new Set(levels.map((level) => TIME_LIMITS[level]))];
      return `${label} z centra ${levels.join(" nebo ")} do ${limits.join(" a ")} minut`;
    });
    return `Centrum ${letter} má mít vlastní vybavenost ${own.join(", ")}.${groups.length
      ? ` Odjinud smí čerpat ${groups.join(", ")} hromadnou dopravou.` : " Nic nečerpá odjinud, samo slouží celému okolí."}`;
  }

  /** Sedm kategorií v řadě; oblouky vedou z center, ze kterých se smí čerpat. */
  function createLadder(category) {
    const { LEVELS, TIME_LIMITS } = window.UurSettlement;
    const box = html("div", "uur-ladder");
    const caption = html("p", "uur-note");
    caption.setAttribute("aria-live", "polite");
    const show = (letter) => {
      const svg = draw("svg", { viewBox: "0 0 372 106", role: "group", "aria-label": "Kategorie sídel od G do A" });
      const x = (index) => 28 + index * 52;
      const own = LEVELS.indexOf(letter);
      const steps = LEVELS.map((level, index) => ({ level, index }))
        .filter(({ level, index }) => index > own && (!letter || EQUIPMENT[level] !== EQUIPMENT[letter]));
      for (const { level, index } of steps) {
        const from = letter ? x(own) : 2;
        const height = 18 + (index - own) * 7;
        draw("path", { class: "uur-ladder-arc", d: `M${x(index)} 62C${x(index)} ${62 - height * 1.35} ${from} ${62 - height * 1.35} ${from} 60` }, svg);
        draw("text", { x: x(index), y: 100, class: "uur-ladder-limit" }, svg, `${TIME_LIMITS[level]} min`);
      }
      LEVELS.forEach((level, index) => {
        const isOwn = index <= own || letter && EQUIPMENT[level] === EQUIPMENT[letter] && index < own;
        const group = draw("g", { class: `uur-ladder-step${level === letter ? " is-active" : ""}${isOwn ? " is-own" : ""}`,
          tabindex: 0, role: "button", "aria-pressed": String(level === letter),
          "aria-label": `Ukázat pravidlo pro centrum ${level}` }, svg);
        draw("circle", { cx: x(index), cy: 72, r: 13 }, group);
        draw("text", { x: x(index), y: 76.5 }, group, level);
        const choose = () => { show(level); box.querySelectorAll(".uur-ladder-step")[index].focus({ preventScroll: true }); };
        group.addEventListener("click", choose);
        group.addEventListener("keydown", (event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          choose();
        });
      });
      caption.textContent = describe(letter);
      box.replaceChildren(svg, caption);
    };
    show(letterOf(category));
    return box;
  }

  /** Sídla, do kterých lidé ze zvoleného místa jezdí, a sídla, která jezdí do něj. */
  function getLinks(settlements, unit, category) {
    const higher = unit === settlements.brno ? [] : settlements.higherCenters(unit, category)
      .map((center) => ({ name: center.name, category: center.category, point: center.point,
        minutes: center.minutes, isNear: center.withinLimit }))
      .filter((center, index, list) => center.point
        && list.findIndex((other) => other.name === center.name) === index);
    const lower = (settlements.catchment(unit, category).units || []).map((entry) => ({ name: entry.unit.name,
      category: entry.unit.category, point: entry.unit.point, people: entry.unit.people, minutes: entry.minutes }));
    return { higher, lower };
  }

  function createMap(settlements, unit, category) {
    const units = settlements.data.units.filter((other) => other.outline);
    const home = unit === settlements.brno
      ? settlements.data.centers.find((center) => center.code === unit.code).point : unit.point;
    const isHome = (other) => other === unit || unit === settlements.brno && other.isPart;
    const { higher, lower } = getLinks(settlements, unit, category);
    const box = html("div", "uur-reach-map");
    const caption = html("p", "uur-note");
    caption.setAttribute("aria-live", "polite");
    const switcher = html("div", "uur-map-switch");
    const summary = () => scope === "all"
      ? "Každá čára vede ze sídla do nejbližšího centra vyšší kategorie. Přerušovaná znamená, že cesta trvá déle, než metodika dovoluje."
      : [higher.length ? `${shorten(unit.name)} čerpá vyšší vybavenost z: ${higher.map((center) =>
        `${center.name} (${letterOf(center.category)}, ${number(center.minutes)} min)`).join(", ")}.`
        : `${shorten(unit.name)} žádné vyšší centrum nepotřebuje.`,
      unit.isPart ? "Brno jako celek má kategorii A, městská část je jeho součástí." : "",
      lower.length ? `Z ${shorten(unit.name)} čerpá ${number(lower.length)} sídel nižší kategorie.`
        : "Žádné okolní sídlo k němu nespáduje."].filter(Boolean).join(" ");

    const render = () => {
      const focus = scope === "all" ? units.filter((other) => other.inside).map((other) => other.point)
        : [home, ...higher.filter(({ point }) => Math.hypot(point[0] - home[0], (point[1] - home[1]) * .65) < .45)
          .map(({ point }) => point), ...lower.map(({ point }) => point),
        ...units.filter(isHome).flatMap((other) => other.outline.flatMap((ring) =>
          ring.filter((value, index) => index % 2 === 0).map((lat, index) => [lat / 1e4, ring[index * 2 + 1] / 1e4])))];
      const middle = focus.reduce((sum, point) => sum + point[0], 0) / focus.length;
      const squeeze = Math.cos(middle * Math.PI / 180);
      const span = (values) => [Math.min(...values), Math.max(...values)];
      const [south, north] = span(focus.map((point) => point[0]));
      const [west, east] = span(focus.map((point) => point[1]));
      const width = 420;
      const height = scope === "all" ? 460 : 300;
      const scale = Math.min((width - 60) / Math.max(.06, (east - west) * squeeze), (height - 50) / Math.max(.06, north - south));
      const place = ([lat, lon]) => [width / 2 + (lon - (west + east) / 2) * squeeze * scale,
        height / 2 - (lat - (south + north) / 2) * scale];
      const svg = draw("svg", { viewBox: `0 0 ${width} ${height}`, role: "img", "aria-label": summary() });
      const areas = draw("g", { class: "uur-map-areas" }, svg);
      const lines = draw("g", { class: "uur-map-lines" }, svg);
      const marks = draw("g", { class: "uur-map-marks" }, svg);
      // Vybrané sídlo se kreslí poslední, aby mu sousedé nepřekryli obrys.
      for (const other of [...units].sort((first, second) => isHome(first) - isHome(second))) {
        const letter = letterOf(other === unit ? category : other.category);
        const path = draw("path", { class: isHome(other) ? "is-home" : "",
          style: `--strength:${STRENGTH[letter] || 4}%`, d: other.outline.map((ring) => {
            const points = [];
            for (let index = 0; index < ring.length; index += 2) {
              points.push(place([ring[index] / 1e4, ring[index + 1] / 1e4]).map((value) => value.toFixed(1)).join(" "));
            }
            return `M${points.join("L")}Z`;
          }).join("") }, areas);
        const center = settlements.higherCenters(other, other.category)[0];
        const label = `${other.name}, ${letter ? `centrum ${letter}` : "není centrem"}, ${number(other.people)} obyvatel.${center
          ? ` Nejbližší vyšší centrum: ${center.name} (${letterOf(center.category)}), ${number(center.minutes)} minut.` : ""}`;
        draw("title", {}, path, label);
        path.addEventListener("click", () => { caption.textContent = label; });
      }
      const connect = (from, to, className) => {
        const [x0, y0] = place(from);
        const [x1, y1] = place(to);
        const bend = scope === "all" ? 0 : .12;
        draw("path", { class: className, d: `M${x0.toFixed(1)} ${y0.toFixed(1)}Q${((x0 + x1) / 2 + (y1 - y0) * bend).toFixed(1)} ${
          ((y0 + y1) / 2 - (x1 - x0) * bend).toFixed(1)} ${x1.toFixed(1)} ${y1.toFixed(1)}` }, lines);
      };
      const taken = [];
      const mark = (point, category, name, className = "") => {
        const [x, y] = place(point);
        const group = draw("g", { class: className }, marks);
        const isSmall = scope === "all" && !className;
        draw("circle", { cx: x, cy: y, r: !category ? 3.5 : isSmall ? 6 : 8 }, group);
        if (category) draw("text", { x, y: y + 3.4 }, group, letterOf(category));
        if (!name) return;
        const half = name.length * 2.7 + 2;
        const at = Math.min(Math.max(x, half + 4), width - half - 4);
        // Popisek, který by se překryl s jiným, zkusí druhou stranu a jinak se vynechá.
        const row = [y + 18, y - 12].find((top) => top > 8 && top < height - 3
          && !taken.some(([left, right, other]) => at - half < right && at + half > left && Math.abs(top - other) < 11));
        if (row === undefined) return;
        taken.push([at - half, at + half, row]);
        draw("text", { x: at, y: row, class: "uur-map-name" }, group, name);
      };
      if (scope === "all") {
        for (const other of units) {
          const links = getLinks(settlements, other, other.category).higher;
          if (links[0]) connect(other.point, links[0].point, links[0].isNear ? "" : "is-far");
        }
        units.filter((other) => other.category && !other.isPart).sort((first, second) => second.people - first.people)
          .forEach((other) => mark(other.point, other.category, other.people >= 5000 ? other.name : ""));
        mark(settlements.data.centers.find((center) => center.code === settlements.brno.code).point, "A", "Brno", "is-home");
      } else {
        lower.forEach((entry) => connect(entry.point, home, "is-lower"));
        higher.forEach((center) => connect(home, center.point, center.isNear ? "" : "is-far"));
        mark(home, category, shorten(unit.name), "is-home");
        higher.forEach((center) => mark(center.point, center.category, center.name));
        [...lower].sort((first, second) => second.people - first.people)
          .forEach((entry) => mark(entry.point, entry.category, shorten(entry.name), "is-lower"));
        marks.append(marks.firstChild);
      }
      switcher.replaceChildren(...[["unit", shorten(unit.name)], ["all", "Všechna sídla"]].map(([value, label]) => {
        const button = html("button", `capacity-mode-button${scope === value ? " is-active" : ""}`, label);
        button.type = "button";
        button.setAttribute("aria-pressed", String(scope === value));
        button.addEventListener("click", () => { scope = value; render(); });
        return button;
      }));
      caption.textContent = summary();
      const legend = html("div", "uur-map-legend");
      const key = (className, text) => {
        const entry = html("span");
        entry.append(html("i", className), text);
        legend.append(entry);
      };
      key("is-line", "odkud se čerpá");
      key("is-line is-far", "dál, než je limit");
      if (scope === "unit") key("is-line is-lower", "kdo čerpá odsud");
      key("is-ramp", "čím sytější, tím vyšší kategorie");
      box.replaceChildren(switcher, svg, legend, caption);
    };
    render();
    return box;
  }

  function create(settlements, unit, category) {
    const box = html("div", "uur-reach");
    const rule = html("div", "uur-reach-rule");
    rule.append(createLadder(category),
      html("p", "uur-note", "Klepnutím na písmeno se ukáže pravidlo pro jinou kategorii. Místo minut hromadnou dopravou smí metodika použít dvojnásobek jízdy autem."));
    box.append(rule, createMap(settlements, unit, category));
    return box;
  }

  window.UurReachMap = { create };
})();
