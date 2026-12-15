/* Vysvětlení projektu: skupiny a uzly, kterými procházejí data od zdrojů až po výstup.
 *
 * Skupina se po kliknutí rozbalí na části. Spoje vedou mezi viditelnými uzly, u zavřené
 * skupiny se sečtou do jedné čáry. Pohledy zvýrazní jen to, co daná část aplikace používá.
 */
(() => {
  "use strict";

  const SVG = "http://www.w3.org/2000/svg";
  /* Uzel: [klíč, název, vysvětlení, místo v aplikaci]. */
  const GROUPS = [
    { key: "data", name: "Zdroje dat", text: "Veřejné registry a mapy. Část je uložená přímo v aplikaci, část se stahuje při analýze.", nodes: [
      ["osm", "OpenStreetMap", "Mapa světa, kterou doplňují dobrovolníci. Dává cesty, zeleň, budovy a většinu zařízení, která nemají vlastní registr."],
      ["ruian", "ČÚZK a RÚIAN", "Státní registr adres a staveb. Dává obrysy domů, počty bytů a podlaží a hranice obcí a městských částí."],
      ["brno", "Data.Brno a KAM", "Otevřená data města: obyvatelé na adresách, průzkum budov, průzkum obchodů a služeb 2025, parkování a seznam sportovišť. Platí pro Brno, obchody i pro Modřice."],
      ["schools", "Rejstřík škol", "Ministerstvo školství uvádí všechny školky a školy s povolenou kapacitou a obory."],
      ["health", "Registry zdravotnictví", "NRPZS dává ordinace a nemocnice, zpráva o síti VZP počet úvazků lékařů ve státě, kraji a okrese."],
      ["social", "Registr sociálních služeb", "Domovy, stacionáře a pečovatelské služby i s počtem lůžek nebo klientů."],
      ["transit", "Jízdní řády a silnice", "Jízdní řády IDS JMK dávají dojezd hromadnou dopravou, silniční síť OpenStreetMap dojezd autem."],
      ["people", "Český statistický úřad", "Počet obyvatel obcí a předpověď, jak se bude měnit podíl dětí a seniorů."]
    ] },
    { key: "map", name: "Analýza území", text: "Mapa najde, co v nakresleném území stojí, kolik lidí tam žije a kam dojdou.", show: "#nearby-analysis-window", nodes: [
      ["area", "Hranice území", "Nakreslíte ji v mapě. Všechno se hledá jen uvnitř, hranice se nikdy sama nezvětšuje.", "#nearby-analysis-window"],
      ["homes", "Domy a obyvatelé", "Každý dům dostane počet bytů, podlaží a obyvatel. Kde údaj chybí, odhadne se podle výšky a podobných domů a je označený jako odhad.", "#nearby-analysis-window"],
      ["found", "Nalezená vybavenost", "Body z registrů a mapy se přiřadí k položkám aplikace. Stejné zařízení ze dvou zdrojů se spojí do jednoho.", "#nearby-analysis-window"],
      ["capacity", "Kapacity zařízení", "Místa ve školách, lůžka, ordinace nebo plochy. Přednost má registr, jinak jde o označený odhad.", "#nearby-analysis-window"],
      ["walk", "Docházka", "Měří se po skutečných cestách od každého domu. Ukáže, které domy mají školku nebo zastávku dost blízko.", "#nearby-analysis-window"],
      ["shops", "Obchody a služby", "Provozovny v území podle druhu. Používá je komerční část metodiky ÚÚR.", "#nearby-analysis-window"],
      ["transfer", "Přenos do aplikace", "Tlačítko Propíš ji otevře průvodce. Každou hodnotu před přepsáním schválíte.", "#nearby-analysis-window"]
    ] },
    { key: "input", name: "Vstupy projektu", text: "Co o projektu zadáte nebo převezmete z mapy.", show: "#project-input-grid", nodes: [
      ["place", "Místo projektu", "Obec nebo městská část. Určuje kategorii sídla, spád a průměry, se kterými se porovnává.", "#project-input-grid"],
      ["residents", "Obyvatelé", "Současní, noví a lidé z okolních sídel, kteří sem jezdí. Okolní se počítají samy, ruční číslo má přednost.", "#project-input-grid"],
      ["flats", "Byty a plochy", "Počty a velikosti bytů, zastavitelná plocha, zeleň a komunikace nové zástavby.", "#project-input-grid"],
      ["mode", "Způsob výpočtu", "Pro koho se počítá (současné území, nebo nový development), kolik z okolí se smí započítat a jak přísně se bere metodika ÚÚR.", ".capacity-settings"],
      ["category", "Kategorie centra", "Centrum A až G podle metodiky ÚÚR. Určuje, jaké vybavení se žádá a odkud smí sídlo čerpat.", '[data-input-group="Kategorizace sídel dle ÚÚR"]'],
      ["curve", "Demografická křivka", "Podíly dětí, dospělých a seniorů, ze kterých vychází potřeba škol a sociálních služeb.", "#project-input-grid"]
    ] },
    { key: "standard", name: "Standardy", text: "Pravidla, podle kterých se potřeba počítá. Každé má v aplikaci vlastní seznam.", show: "#requirement-columns", nodes: [
      ["legal", "Zákonné minimum", "Co ukládají zákony a vyhlášky, třeba parkování podle vyhlášky č. 146/2024 Sb. nebo požární ochrana.", "#legal-list"],
      ["mmr", "Metodika MMR", "Doporučené počty na obyvatele a docházkové vzdálenosti podle velikosti obce (typ A až D). Není povinná.", "#recommended-list"],
      ["uur", "Metodika ÚÚR", "Centra osídlení A až G. Říká, jaké vybavení má mít sídlo dané velikosti a pro které okolí slouží. Posuzuje se podle seznamu, nebo přísněji podle kapacit.", "#uur-list"],
      ["commercial", "Komerční vybavení", "Obchody, restaurace, služby a ubytování z metodiky ÚÚR. Splněné je jen to, co najde analýza území.", "#uur-commercial-list"],
      ["extra", "Nadstandard", "Položky navíc a ty, které si přidáte sami. K nim patří i rezervy.", "#review-list"],
      ["bsp", "Brněnské předpisy", "Parkování aut a kol a stromy podle brněnské vyhlášky.", "#brno-list"],
      ["network", "Infrastruktura", "Voda, kanalizace, elektřina, teplo a odpady. Přepočítává se podle vybraných staveb.", "#infrastructure-list"]
    ] },
    { key: "check", name: "Posouzení", text: "Potřeba se porovná s tím, co v okolí už je.", show: "#requirement-columns", nodes: [
      ["need", "Potřeba", "Obyvatelé × koeficient standardu. Výpočet je rozepsaný na každé kartě."],
      ["nearby", "Započtení okolí", "Ze zjištěné kapacity se odečte jen nastavený podíl a jen od zařízení, kam se dá včas dojít.", '[data-input-group="Nový development – Započtení okolní kapacity"]'],
      ["sites", "Počet míst", "Nejmenší počet zařízení, při kterém má každý dům dané zařízení v docházce."],
      ["rest", "Co zbývá", "Potřeba minus započtené okolí. Tohle má projekt postavit."]
    ] },
    { key: "price", name: "Ceny", text: "Orientační cena toho, co zbývá postavit.", nodes: [
      ["size", "Plochy a objemy", "Z kapacity se spočítá užitná plocha a obestavěný prostor. Hodnoty jde na kartě změnit."],
      ["rts", "Cenové ukazatele RTS", "Cena za m³ podle druhu stavby a konstrukce, rok 2026."],
      ["cost", "Cena položky", "Objem × cena za m³ a k tomu 8 % na vedlejší náklady. Je to odhad, ne rozpočet."]
    ] },
    { key: "output", name: "Výstupy", text: "Co z toho dostanete.", nodes: [
      ["cards", "Karty vybavenosti", "Jedna karta na položku: množství, cena, výpočet, zdroje a ověření.", "#requirement-columns"],
      ["choice", "Výběr k realizaci", "Zaškrtnete, co se má stavět. Z výběru se počítá celková cena.", "#category-list"],
      ["overview", "Přehled plnění", "Kolik ze zvoleného standardu je splněno a co nejvíc chybí.", "#project-overview"],
      ["ranking", "Pořadí realizace", "Samostatná část, která vybrané stavby seřadí podle priority.", "#continue-to-ranking"],
      ["excel", "Export do Excelu", "Uloží celý projekt včetně úprav. Soubor jde znovu načíst.", "#excel-export"],
      ["print", "Tisk mapy", "Mapa jako PDF nebo obrázek, i po vrstvách a s měřítkem.", "#nearby-analysis-window"]
    ] }
  ];

  const EDGES = [
    ["osm", "found"], ["osm", "walk"], ["osm", "shops"], ["osm", "homes"], ["ruian", "homes"], ["ruian", "area"],
    ["brno", "homes"], ["brno", "shops"], ["brno", "found"], ["schools", "capacity"], ["health", "capacity"],
    ["social", "capacity"], ["transit", "place"], ["people", "curve"], ["people", "residents"], ["health", "need"],
    ["schools", "uur"], ["social", "uur"], ["brno", "uur"],
    ["area", "homes"], ["area", "found"], ["area", "shops"], ["found", "capacity"], ["homes", "walk"], ["found", "walk"],
    ["homes", "transfer"], ["capacity", "transfer"], ["walk", "transfer"], ["shops", "transfer"],
    ["transfer", "residents"], ["transfer", "nearby"], ["transfer", "sites"], ["transfer", "commercial"],
    ["place", "uur"], ["place", "residents"], ["residents", "legal"], ["residents", "mmr"], ["residents", "uur"],
    ["residents", "extra"], ["flats", "legal"], ["flats", "bsp"], ["flats", "network"], ["curve", "mmr"], ["mode", "nearby"], ["mode", "uur"],
    ["legal", "need"], ["mmr", "need"], ["mmr", "sites"], ["uur", "need"], ["commercial", "need"], ["extra", "need"], ["bsp", "need"],
    ["network", "size"], ["need", "rest"], ["nearby", "rest"], ["sites", "rest"], ["rest", "size"], ["size", "cost"], ["rts", "cost"],
    ["rest", "cards"], ["cost", "cards"], ["cards", "choice"], ["choice", "overview"], ["choice", "ranking"], ["choice", "excel"], ["choice", "network"],
    ["cost", "overview"], ["area", "print"], ["found", "print"]
  ];

  const VIEWS = [
    { key: "all", name: "Celý projekt", text: "Data jdou zleva doprava: ze zdrojů přes analýzu a vstupy ke standardům, potom se porovnají s okolím, ocení a ukážou ve výstupech. Klikněte na skupinu a otevře se." },
    { key: "analysis", name: "Analýza území", nodes: ["osm", "ruian", "brno", "schools", "health", "social", "area", "homes", "found", "capacity", "walk", "shops", "transfer", "residents", "nearby", "sites", "commercial", "print"],
      steps: ["V mapě nakreslíte hranici území.", "Aplikace najde domy, obyvatele, zařízení a jejich kapacity.", "Změří docházku po skutečných cestách.", "Tlačítkem Propíš ji výsledky zkontrolujete a přenesete.", "Zjištěné kapacity sníží to, co má projekt postavit."] },
    { key: "legal", name: "Zákonné minimum", nodes: ["residents", "flats", "legal", "bsp", "need", "nearby", "mode", "rest", "size", "rts", "cost", "cards", "choice", "overview"],
      steps: ["Ze vstupů se vezmou obyvatelé a byty.", "Zákon nebo vyhláška určí, kolik je povinné.", "Odečte se okolí, kde to předpis dovolí.", "Zbytek se ocení a ukáže na kartě."] },
    { key: "mmr", name: "Hodnocení podle MMR", nodes: ["people", "curve", "residents", "mode", "mmr", "need", "walk", "transfer", "capacity", "nearby", "sites", "rest", "size", "rts", "cost", "cards", "overview"],
      steps: ["Obyvatelé se rozdělí podle věku.", "Doporučené koeficienty dají potřebu, třeba počet míst ve školce.", "Docházková vzdálenost určí, kolik míst je potřeba, aby zařízení měl blízko každý dům.", "Odečte se okolí a zbytek se ocení."] },
    { key: "uur", name: "Hodnocení podle ÚÚR", nodes: ["transit", "schools", "social", "brno", "place", "residents", "mode", "uur", "shops", "transfer", "commercial", "need", "rest", "size", "rts", "cost", "cards", "overview"],
      steps: ["Sídlo dostane kategorii A až G podle obyvatel a vybavení.", "Katalog metodiky řekne, co má mít.", "Aplikace ověří, jestli to v sídle je. V přísnějším režimu i to, jestli kapacita stačí jemu a spádovému okolí.", "Projekt doplní jen svůj díl, vyšší vybavenost stačí mít v dojezdu."] },
    { key: "price", name: "Ceny", nodes: ["rest", "network", "size", "rts", "cost", "choice", "cards", "overview", "ranking", "excel"],
      steps: ["Co zbývá, se převede na plochu a objem.", "Objem se vynásobí cenou RTS pro daný druh stavby.", "Do celkové ceny jdou jen položky vybrané k realizaci."] }
  ];

  const groupOf = new Map(GROUPS.flatMap((group) => group.nodes.map(([key]) => [key, group.key])));
  const nodeOf = new Map(GROUPS.flatMap((group) => group.nodes.map((node) => [node[0], node])));
  const opened = new Set();
  let view = VIEWS[0];
  let selected = null;
  let scale = 1;
  let dialog = null;
  let parts = null;

  function html(name, className, text) {
    const node = document.createElement(name);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function button(className, text, onClick) {
    const node = html("button", className, text);
    node.type = "button";
    node.addEventListener("click", onClick);
    return node;
  }

  function getActive() {
    if (selected) {
      const group = GROUPS.find(({ key }) => key === selected);
      const keys = group ? group.nodes.map(([key]) => key) : [selected];
      const near = new Set(keys);
      EDGES.forEach(([from, to]) => {
        if (keys.includes(from)) near.add(to);
        if (keys.includes(to)) near.add(from);
      });
      return near;
    }
    return view.nodes ? new Set(view.nodes) : null;
  }

  const NODE_GAP = 7;
  const COLUMN = 136;
  const COLUMN_GAP = 32;
  const PAD = 7;
  const anchors = new Map(); // skupina → levý horní roh, kam ji uživatel přesunul
  const placed = new Map(); // uzel → poloha vůči rohu skupiny, když ho uživatel přesunul
  const expanded = new Set();
  let layout = [];
  let dragged = false;

  const isNarrow = () => matchMedia("(max-width: 760px)").matches;

  /** Vysvětlení, odkud uzel bere, kam předává a kde je v aplikaci. */
  function createFacts(keys, target) {
    const listNames = (list) => [...new Set(list)].map((key) => nodeOf.get(key)[1]).join(", ");
    const sources = EDGES.filter(([from, to]) => keys.includes(to) && !keys.includes(from)).map(([from]) => from);
    const targets = EDGES.filter(([from, to]) => keys.includes(from) && !keys.includes(to)).map(([, to]) => to);
    const parts = [];
    const facts = html("dl");
    if (sources.length) facts.append(html("dt", "", "Bere z"), html("dd", "", listNames(sources)));
    if (targets.length) facts.append(html("dt", "", "Předává do"), html("dd", "", listNames(targets)));
    if (facts.childElementCount) parts.push(facts);
    if (target) parts.push(button("map-panel-show", "Ukázat v aplikaci", () => showInApp(target)));
    return parts;
  }

  function createNode(group, [key, name, text, target], active) {
    const isOpen = expanded.has(key);
    const node = html("div", `map-node${isOpen ? " is-open" : ""}${selected === key ? " is-selected" : ""}${active && !active.has(key) ? " is-dim" : ""}`);
    node.dataset.node = key;
    node.dataset.hue = group.key;
    const head = button("map-node-head", name, () => {
      if (dragged) return;
      if (isOpen) {
        expanded.delete(key);
        if (selected === key) selected = null;
      } else {
        expanded.add(key);
        selected = key;
      }
      render();
      dialog.querySelector(`[data-node="${key}"] .map-node-head`)?.focus({ preventScroll: true });
    });
    head.setAttribute("aria-expanded", String(isOpen));
    head.addEventListener("pointerdown", (event) => startDrag(event, "node", key));
    node.append(head);
    if (isOpen) {
      const details = html("div", "map-node-details");
      details.append(html("p", "", text), ...createFacts([key], target));
      node.append(details);
    }
    return node;
  }

  function renderStage() {
    const active = getActive();
    parts.stage.querySelectorAll(".map-group, .map-node").forEach((element) => element.remove());
    layout = GROUPS.map((group) => {
      const isOpen = opened.has(group.key);
      const frame = html("section", `map-group${isOpen ? " is-open" : ""}${selected === group.key ? " is-selected" : ""}${
        active && !group.nodes.some(([key]) => active.has(key)) ? " is-dim" : ""}`);
      frame.dataset.group = group.key;
      frame.dataset.hue = group.key;
      const head = button("map-group-head", undefined, () => {
        if (dragged) return;
        if (isOpen) opened.delete(group.key); else opened.add(group.key);
        selected = group.key;
        render();
        dialog.querySelector(`[data-group="${group.key}"] .map-group-head`)?.focus({ preventScroll: true });
      });
      head.setAttribute("aria-expanded", String(isOpen));
      head.addEventListener("pointerdown", (event) => startDrag(event, "group", group.key));
      head.append(html("strong", "", group.name), html("span", "section-expand-mark"), html("small", "", isOpen
        ? "" : group.nodes.map(([, name]) => name).slice(0, 3).join(", ") + (group.nodes.length > 3 ? ` a ${group.nodes.length - 3} další` : "")));
      frame.append(head);
      parts.stage.append(frame);
      const nodes = isOpen ? group.nodes.map((item) => {
        const element = createNode(group, item, active);
        parts.stage.append(element);
        return { key: item[0], element };
      }) : [];
      return { group, frame, head, nodes };
    });
    placeStage();
  }

  /**
   * Rozmístí skupiny a uzly. Dokud uživatel nic nepřesunul, stojí skupiny ve sloupcích a uzly
   * pod sebou. Rámeček skupiny vždy obepne všechny její uzly, ať jsou kdekoli.
   */
  function placeStage() {
    const narrow = isNarrow();
    for (const item of layout) {
      item.headHeight = item.head.offsetHeight;
      let y = item.headHeight;
      item.auto = item.nodes.map(({ element }) => {
        const at = { x: PAD, y };
        y += element.offsetHeight + NODE_GAP;
        return at;
      });
      item.height = item.nodes.length ? y + 1 : item.headHeight;
    }
    const tallest = Math.max(...layout.map(({ height }) => height));
    let next = 14;
    let right = 0;
    let bottom = 0;
    for (const item of layout) {
      const fallback = narrow ? { x: 14, y: next } : { x: next, y: 20 + (tallest - item.height) / 2 };
      const anchor = anchors.get(item.group.key) || fallback;
      item.anchor = anchor;
      let box = { left: anchor.x, top: anchor.y, right: anchor.x + COLUMN, bottom: anchor.y + item.headHeight };
      if (item.nodes.length) {
        box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
        item.nodes.forEach(({ key, element }, index) => {
          const at = placed.get(key) || item.auto[index];
          const [x, y] = [anchor.x + at.x, anchor.y + at.y];
          element.style.left = `${x}px`;
          element.style.top = `${y}px`;
          box.left = Math.min(box.left, x - PAD);
          box.top = Math.min(box.top, y - item.headHeight);
          box.right = Math.max(box.right, x + element.offsetWidth + PAD);
          box.bottom = Math.max(box.bottom, y + element.offsetHeight + PAD + 1);
        });
        box.right = Math.max(box.right, box.left + COLUMN);
      }
      Object.assign(item.frame.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.right - box.left}px`, height: `${box.bottom - box.top}px` });
      if (narrow) next = Math.max(next, box.bottom + 16);
      else if (!anchors.has(item.group.key)) next = Math.max(next, box.right + COLUMN_GAP);
      else next = Math.max(next, anchor.x + COLUMN + COLUMN_GAP);
      right = Math.max(right, box.right);
      bottom = Math.max(bottom, box.bottom);
    }
    parts.stage.style.width = `${right + 14}px`;
    parts.stage.style.height = `${bottom + 20}px`;
  }

  /** Uzel nebo celou skupinu jde přesunout tažením jako v uzlovém editoru; krátké klepnutí je otevře. */
  function startDrag(event, kind, key) {
    if (event.button) return;
    const element = event.currentTarget;
    const groupKey = kind === "node" ? groupOf.get(key) : key;
    const start = { x: event.clientX, y: event.clientY };
    let base = null;
    dragged = false;
    // Ukazatel se chytí hned, jinak by rychlý pohyb z malého tlačítka utekl.
    try {
      element.setPointerCapture(event.pointerId);
    } catch {}
    const move = (moveEvent) => {
      const dx = (moveEvent.clientX - start.x) / scale;
      const dy = (moveEvent.clientY - start.y) / scale;
      if (!base) {
        if (Math.hypot(dx, dy) < 4 / scale) return;
        // Při prvním pohybu se zapamatuje dosavadní rozmístění skupiny, aby nic neposkočilo.
        const item = layout.find(({ group }) => group.key === groupKey);
        anchors.set(groupKey, { ...item.anchor });
        item.nodes.forEach(({ key: own }, index) => placed.set(own, { ...(placed.get(own) || item.auto[index]) }));
        base = kind === "node" ? { ...placed.get(key) } : { ...item.anchor };
        dragged = true;
        parts.canvas.classList.add("is-dragging");
      }
      const anchor = anchors.get(groupKey);
      if (kind === "node") placed.set(key, { x: Math.max(PAD - anchor.x + 4, base.x + dx), y: Math.max(40 - anchor.y, base.y + dy) });
      else anchors.set(groupKey, { x: Math.max(4, base.x + dx), y: Math.max(4, base.y + dy) });
      placeStage();
      applyScale(scale);
      drawEdges();
    };
    const stop = () => {
      element.removeEventListener("pointermove", move);
      element.removeEventListener("pointerup", stop);
      element.removeEventListener("pointercancel", stop);
      parts.canvas.classList.remove("is-dragging");
      setTimeout(() => { dragged = false; }, 0);
    };
    element.addEventListener("pointermove", move);
    element.addEventListener("pointerup", stop);
    element.addEventListener("pointercancel", stop);
  }

  /** Místo uzlu v kreslicí ploše; u zavřené skupiny zastupuje uzel celá skupina. */
  function boxOf(key) {
    const element = parts.stage.querySelector(`[data-node="${key}"]`)
      || parts.stage.querySelector(`[data-group="${groupOf.get(key)}"]`);
    const stage = parts.stage.getBoundingClientRect();
    const rect = element.getBoundingClientRect();
    return { id: element.dataset.node || element.dataset.group, left: (rect.left - stage.left) / scale,
      right: (rect.right - stage.left) / scale, top: (rect.top - stage.top) / scale,
      bottom: (rect.bottom - stage.top) / scale };
  }

  function drawEdges() {
    const active = getActive();
    const isVertical = isNarrow() && !anchors.size;
    parts.svg.setAttribute("width", parts.stage.offsetWidth);
    parts.svg.setAttribute("height", parts.stage.offsetHeight);
    const lines = new Map();
    for (const [from, to] of EDGES) {
      const start = boxOf(from);
      const end = boxOf(to);
      if (start.id === end.id) continue;
      const isActive = active ? active.has(from) && active.has(to)
        && (!selected || [from, to].some((key) => key === selected || groupOf.get(key) === selected)) : null;
      const id = `${start.id}>${end.id}`;
      const known = lines.get(id);
      lines.set(id, { start, end, count: (known?.count || 0) + 1, isActive: known?.isActive || isActive });
    }
    parts.svg.querySelectorAll(".map-edge").forEach((edge) => edge.remove());
    const ordered = [...lines.values()].sort((first, second) => Number(first.isActive) - Number(second.isActive));
    for (const { start, end, count, isActive } of ordered) {
      const path = document.createElementNS(SVG, "path");
      const middle = (box) => (box.top + box.bottom) / 2;
      let shape;
      if (isVertical) {
        const x = Math.max(start.right, end.right);
        const bend = 14 + Math.min(34, Math.abs(middle(end) - middle(start)) / 12);
        shape = `M${start.right} ${middle(start)}C${x + bend} ${middle(start)} ${x + bend} ${middle(end)} ${end.right + 5} ${middle(end)}`;
      } else if (end.left > start.right) {
        const bend = Math.max(26, (end.left - start.right) * .45);
        shape = `M${start.right} ${middle(start)}C${start.right + bend} ${middle(start)} ${end.left - bend} ${middle(end)} ${end.left - 5} ${middle(end)}`;
      } else {
        // Spoj uvnitř skupiny nebo zpátky doleva se vyklene vpravo od uzlů.
        const x = Math.max(start.right, end.right) + 22;
        shape = `M${start.right} ${middle(start)}C${x} ${middle(start)} ${x} ${middle(end)} ${end.right + 5} ${middle(end)}`;
      }
      path.setAttribute("d", shape);
      path.setAttribute("class", `map-edge${isActive ? " is-active" : isActive === false ? " is-dim" : ""}`);
      path.setAttribute("marker-end", `url(#map-arrow${isActive ? "-active" : ""})`);
      path.style.strokeWidth = String(Math.min(3.4, 1.1 + count * .22));
      parts.svg.append(path);
    }
  }

  function renderPanel() {
    // Uzel má vysvětlení přímo v sobě; panel ukazuje skupinu nebo zvolený pohled.
    const group = GROUPS.find(({ key }) => key === selected);
    const panel = [];
    if (group) {
      panel.push(html("span", "map-panel-kind", "Skupina"), html("h3", "", group.name), html("p", "", group.text),
        ...createFacts(group.nodes.map(([key]) => key), group.show));
    } else {
      panel.push(html("span", "map-panel-kind", "Pohled"), html("h3", "", view.name));
      if (view.text) panel.push(html("p", "", view.text));
      if (view.steps) {
        const steps = html("ol");
        steps.append(...view.steps.map((step) => html("li", "", step)));
        panel.push(steps);
      }
    }
    parts.panel.replaceChildren(...panel);
  }

  function showInApp(selector) {
    dialog.close();
    const target = document.querySelector(selector);
    if (!target) return;
    const list = target.closest("[hidden]");
    if (list?.id.endsWith("-list")) {
      const name = list.id.replace(/-list$/, "").replace(/-(\w)/g, (match, letter) => letter.toUpperCase());
      document.querySelector(`[data-collapse-list="${name}"]`)?.click();
    }
    if (target instanceof HTMLDetailsElement) target.open = true;
    const visible = target.getClientRects().length ? target : target.closest("section") || document.body;
    visible.scrollIntoView({ block: "start", behavior: "smooth" });
  }

  function applyScale(next) {
    scale = Math.min(1.6, Math.max(.35, next));
    parts.stage.style.transform = `scale(${scale})`;
    parts.holder.style.width = `${parts.stage.offsetWidth * scale}px`;
    parts.holder.style.height = `${parts.stage.offsetHeight * scale}px`;
    parts.zoom.textContent = `${Math.round(scale * 100)} %`;
  }

  function fit() {
    const isVertical = isNarrow();
    const widest = (parts.canvas.clientWidth - 4) / parts.stage.offsetWidth;
    const tallest = (parts.canvas.clientHeight - 4) / parts.stage.offsetHeight;
    applyScale(isVertical ? 1 : Math.min(1.15, Math.max(.62, Math.min(widest, tallest))));
  }

  function render(shouldFit = false) {
    for (const item of parts.views.children) {
      const isActive = item.dataset.view === view.key;
      item.classList.toggle("is-active", isActive);
      item.setAttribute("aria-pressed", String(isActive));
    }
    parts.expand.textContent = opened.size === GROUPS.length ? "Sbalit všechno" : "Rozbalit všechno";
    renderStage();
    if (shouldFit) fit(); else applyScale(scale);
    drawEdges();
    renderPanel();
  }

  function setView(key) {
    view = VIEWS.find((item) => item.key === key) || VIEWS[0];
    selected = null;
    opened.clear();
    if (view.nodes) view.nodes.forEach((node) => opened.add(groupOf.get(node)));
    render(true);
  }

  /** Tažením se kreslicí plocha posouvá, kolečkem s Ctrl přibližuje. */
  function enablePanning(canvas) {
    let start = null;
    canvas.addEventListener("pointerdown", (event) => {
      if (event.pointerType !== "mouse" || event.button || event.target.closest("button, .map-node")) return;
      start = { x: event.clientX + canvas.scrollLeft, y: event.clientY + canvas.scrollTop };
      canvas.setPointerCapture(event.pointerId);
      canvas.classList.add("is-moving");
    });
    canvas.addEventListener("pointermove", (event) => {
      if (start) canvas.scrollTo(start.x - event.clientX, start.y - event.clientY);
    });
    for (const type of ["pointerup", "pointercancel"]) {
      canvas.addEventListener(type, () => { start = null; canvas.classList.remove("is-moving"); });
    }
    canvas.addEventListener("wheel", (event) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      applyScale(scale * (event.deltaY < 0 ? 1.1 : 1 / 1.1));
    }, { passive: false });
  }

  function build() {
    dialog = html("dialog", "project-map-dialog");
    dialog.setAttribute("aria-labelledby", "project-map-title");
    const header = html("header", "map-header");
    const title = html("h2", "", "Jak projekt funguje");
    title.id = "project-map-title";
    const views = html("div", "map-views");
    views.setAttribute("role", "group");
    views.setAttribute("aria-label", "Co ukázat");
    for (const item of VIEWS) {
      const chip = button("capacity-mode-button", item.name, () => setView(item.key));
      chip.dataset.view = item.key;
      views.append(chip);
    }
    const tools = html("div", "map-tools");
    const expand = button("map-expand", "", () => {
      if (opened.size === GROUPS.length) opened.clear();
      else GROUPS.forEach(({ key }) => opened.add(key));
      render(true);
    });
    const zoom = html("span", "map-zoom");
    const smaller = button("map-round", "−", () => applyScale(scale / 1.2));
    const larger = button("map-round", "+", () => applyScale(scale * 1.2));
    const close = button("map-round", "×", () => dialog.close());
    smaller.setAttribute("aria-label", "Oddálit");
    larger.setAttribute("aria-label", "Přiblížit");
    close.setAttribute("aria-label", "Zavřít vysvětlení projektu");
    const reset = button("map-expand", "Původní rozložení", () => {
      anchors.clear();
      placed.clear();
      render(true);
    });
    reset.title = "Vrátit skupiny a uzly na původní místa";
    tools.append(reset, expand, smaller, zoom, larger, close);
    header.append(title, tools, views);
    const canvas = html("div", "map-canvas");
    const holder = html("div", "map-holder");
    const stage = html("div", "map-stage");
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("class", "map-edges");
    svg.setAttribute("aria-hidden", "true");
    svg.innerHTML = ["", "-active"].map((suffix) =>
      `<defs><marker id="map-arrow${suffix}" viewBox="0 0 8 8" refX="6" refY="4" markerWidth="7" markerHeight="7" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0L8 4L0 8Z"/></marker></defs>`).join("");
    stage.append(svg);
    holder.append(stage);
    canvas.append(holder);
    const panel = html("aside", "map-panel");
    panel.setAttribute("aria-live", "polite");
    const body = html("div", "map-body");
    body.append(canvas, panel);
    dialog.append(header, body);
    document.body.append(dialog);
    parts = { views, expand, zoom, canvas, holder, stage, svg, panel };
    enablePanning(canvas);
    new ResizeObserver(() => { if (dialog.open) render(true); }).observe(canvas);
  }

  function open(key = "all") {
    if (!dialog) build();
    if (!dialog.open) dialog.showModal();
    setView(key);
  }

  document.querySelector("#open-project-map")?.addEventListener("click", () => open());
  window.ProjectMap = { open };
})();
