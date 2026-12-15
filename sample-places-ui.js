/*
 * Vzorová místa: pět hotových ukázek z dat oblastni-kapacity-prototype/sample-places.js
 * (Kamechy jsou v default-area.js). Vlastní projekt se před otevřením ukázky odloží
 * do úložiště prohlížeče a tlačítkem „Vrátit můj projekt“ se vrátí.
 */
(() => {
  const BACKUP_PREFIX = "territory-sample-backup:";
  const isCovered = (entry) => entry.nearby >= 1;
  const percent = (entry) => `${formatNumber(Math.min(99, Math.round(entry.nearby * 100)))} %`;

  // Text bodu se skládá z aktuálního výsledku, číslo tak nikdy nezestárne.
  const PLACES = [
    {
      key: "estate", mode: "growth", residents: 2500, isPlanned: true,
      kind: "Sídliště, kterému přibude 2 500 lidí",
      text: "Co nové výstavbě poskytne okolí a co si musí přinést sama. Vše chybějící je už vybrané, uvidíte i plán a jeho rozsah.",
      points: [
        ["VYB_01", (entry) => isCovered(entry)
          ? "Nové děti pojmou školky v okolí, další není potřeba." : `Ve školkách chybí místa: ${entry.quantity}.`],
        ["VYB_02A", (entry) => isCovered(entry)
          ? "Na prvním stupni je místa dost." : `Na prvním stupni chybí místa: ${entry.quantity}. Uvnitř hranice žádná základní škola není.`],
        ["VYB_03B", (entry) => isCovered(entry)
          ? "Hřišť pro mladší školáky je dost." : `Hřiště pro mladší školáky pokrývají ${percent(entry)} potřeby, chybí jen ${entry.quantity}.`]
      ]
    },
    {
      key: "center", mode: "analysis",
      kind: "Centrum velkého města, dnešní stav",
      text: "Hustě vybavené území: školy stačí, parkovacích míst je málo.",
      points: [
        ["VYB_02A", (entry) => isCovered(entry)
          ? "Školy mají místa dost pro všechny místní děti." : `Na prvním stupni chybí místa: ${entry.quantity}.`],
        ["VYB_15A_1_RECOMMENDED", (entry) => isCovered(entry)
          ? "Parkovacích míst je pro obyvatele dost." : `Obyvatelům chybí ${entry.quantity}.`],
        ["VYB_03A", (entry) => isCovered(entry)
          ? "Hřišť pro nejmenší je dost." : `Hřiště pro nejmenší pokrývají jen ${percent(entry)} potřeby.`]
      ]
    },
    {
      key: "town", mode: "growth", residents: 1200,
      kind: "Menší město před novou čtvrtí",
      text: "Přibude 1 200 lidí. Školy to zvládnou, školky ne.",
      points: [
        ["VYB_02B", (entry) => isCovered(entry)
          ? "Druhý stupeň nové děti pojme." : `Na druhém stupni chybí místa: ${entry.quantity}.`],
        ["VYB_01", (entry) => isCovered(entry)
          ? "Ve školkách je místa dost." : `Ve školkách chybí místa: ${entry.quantity}. Okolí pokryje ${percent(entry)} potřeby.`],
        ["VYB_15B_1", (entry) => isCovered(entry)
          ? "Parkoviště P + R stačí." : `U zastávek chybí parkoviště P + R: ${entry.quantity}.`]
      ]
    },
    {
      key: "village", mode: "analysis",
      kind: "Vesnice u Brna, dnešní stav",
      text: "Co má i malá obec doma a kvůli čemu se z ní musí dojíždět.",
      points: [
        ["VYB_01", (entry) => isCovered(entry)
          ? "Školka obci stačí." : `Ve školce chybí místa: ${entry.quantity}.`],
        ["VYB_17", (entry) => isCovered(entry)
          ? "Praktický lékař je v dosahu." : `Praktický lékař chybí: ${entry.quantity}.`],
        ["VYB_02B", (entry) => isCovered(entry)
          ? "Druhý stupeň je v dosahu." : `Pro ${entry.quantity} není v obci škola. Vlastní by se pro tak málo dětí nestavěla, číslo ukazuje, kolik jich musí dojíždět.`]
      ]
    },
    {
      key: "limits", mode: "analysis", isLimit: true,
      kind: "Kde aplikace chybuje",
      text: "Město s velkými obchodními centry. Tady výsledek neberte doslova.",
      points: [
        ["VYB_17", (entry) => isCovered(entry) ? "Ordinací je dost."
          : `Aplikace tu žádá ${entry.quantity} navíc, i když úvazků lékařů je už dnes dost. Chce totiž ordinaci v docházce od každého domu.`],
        ["VYB_16", (entry) => isCovered(entry) ? "Lékáren je dost."
          : `Ze stejného důvodu žádá i ${entry.quantity} navíc. Jestli by se v tak malém městě uživily, neposuzuje.`],
        ["VYB_03A", (entry) => isCovered(entry) ? "Hřišť je dost."
          : `Pro nejmenší žádá ${entry.quantity} navíc, jedno do 200 metrů od každého domu. Platí to i mezi rodinnými domy se zahradou.`],
        ["", () => {
          const shops = numericOrNull(state.commercial?.counts?.shop);
          return `${shops ? `V území je ${formatNumber(shops)} obchodů, ale počítají` : "Počítají"} se jen obyvatelé. Zákazníky a lidi, kteří sem jezdí za prací, výpočet nezná.`;
        }]
      ]
    }
  ];

  const getArea = (place) => place.key === "estate" ? window.DEFAULT_AREA : window.SAMPLE_PLACES?.[place.key];
  const getBackupKey = () => `${BACKUP_PREFIX}${state.fileKey}`;

  function postToMap(message) {
    document.querySelector("#nearby-analysis-frame")?.contentWindow
      ?.postMessage({ source: "nearby-analysis-host", ...message }, "*");
  }

  function showOnMap(place) {
    const area = getArea(place);
    postToMap({ type: "show-territory", points: area.boundary, label: area.name });
  }

  // Po otevření aplikace ukazuje mapa výchozí území. Rozpracovanou ukázku jí proto jednou předáme.
  let isMapReady = false;
  let isMapSynced = false;
  function syncMap() {
    if (isMapSynced || !isMapReady || !state.items.length) return;
    isMapSynced = true;
    const place = PLACES.find(({ key }) => key === state.samplePlace);
    if (place) showOnMap(place);
  }
  window.addEventListener("message", (event) => {
    if (event.source !== document.querySelector("#nearby-analysis-frame")?.contentWindow
      || event.data?.source !== "nearby-analysis-map" || event.data.type !== "ready") return;
    isMapReady = true;
    syncMap();
  });

  /** Obrys skutečné hranice území. */
  function createOutline(boundary) {
    const lats = boundary.map(([lat]) => lat);
    const lngs = boundary.map(([, lng]) => lng);
    const stretch = Math.cos(Math.min(...lats) * Math.PI / 180);
    const width = (Math.max(...lngs) - Math.min(...lngs)) * stretch;
    const height = Math.max(...lats) - Math.min(...lats);
    const scale = 40 / Math.max(width, height);
    const path = boundary.map(([lat, lng]) => [
      24 + ((lng - Math.min(...lngs)) * stretch - width / 2) * scale,
      24 + (Math.max(...lats) - lat - height / 2) * scale
    ].map((value) => value.toFixed(1)).join(" ")).join("L");
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 48 48");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("class", "sample-place-outline");
    svg.innerHTML = `<path d="M${path}Z"/>`;
    return svg;
  }

  function renderAll() {
    renderProjectInputs();
    renderCategories();
    renderRequirements();
    saveScenario();
    updateScenarioStatus();
  }

  function openPlace(place) {
    if (!state.samplePlace) {
      try {
        localStorage.setItem(getBackupKey(), JSON.stringify(getProjectScenarioData()));
      } catch {
        showNotice("Ukázku nejde otevřít, protože se vaši práci nepodařilo odložit. Nejdřív projekt uložte tlačítkem Exportovat projekt.", true);
        return;
      }
    }
    const area = getArea(place);
    applyProjectScenarioData({
      ...getProjectViewState(), schemaVersion: 27, demandMode: place.mode,
      projectMetadata: state.projectMetadata, selectedCategory: "", selectedItemKey: "", search: ""
    });
    state.primaryValues = { ...state.defaults.primary };
    state.secondaryValues = { ...state.defaults.secondary };
    state.demographicForecastShares = {};
    if (place.residents) state.primaryValues.O_celk = place.residents;
    elements.search.value = "";
    state.samplePlace = place.key;
    isMapSynced = isMapReady;
    applyAreaAnalysis(area);
    renderAll();
    if (place.isPlanned) applyAutomaticItems("recommended");
    showOnMap(place);
    showNotice(`Otevřená ukázka: ${area.name}.`);
    document.querySelector("#sample-place-note").scrollIntoView({ behavior: "smooth", block: "center" });
  }

  function restoreProject() {
    const saved = localStorage.getItem(getBackupKey());
    if (!saved) {
      showNotice("Odložený projekt v tomto prohlížeči není. Otevřete ho ze staženého Excelu.", true);
      return;
    }
    const data = JSON.parse(saved);
    state.primaryValues = { ...state.defaults.primary };
    state.secondaryValues = { ...state.defaults.secondary };
    applyProjectScenarioData(data);
    renderAll();
    localStorage.removeItem(getBackupKey());
    postToMap({ type: "restore-territory" });
    showNotice("Váš projekt je zpátky.");
  }

  function createButton(label, action) {
    const button = createElement("button", "text-button", label);
    button.type = "button";
    button.addEventListener("click", action);
    return button;
  }

  function renderNote() {
    syncMap();
    const note = document.querySelector("#sample-place-note");
    const place = PLACES.find(({ key }) => key === state.samplePlace);
    const area = place && getArea(place);
    // Po přepsání obce už nejde o ukázku.
    note.hidden = !area || state.primaryValues.OBEC !== area.territory.place;
    if (note.hidden) return;
    const { total, entries } = getProjectOverview();
    const badge = createElement("span", "user-mode-badge");
    badge.append(createOutline(area.boundary));
    const copy = createElement("div", "user-mode-copy");
    copy.append(createElement("strong", "user-mode-name", `Ukázka: ${area.name}`),
      createElement("p", "", `${place.text} Splněno ${formatNumber(total.done)} z ${formatNumber(total.count)} potřeb, okolí kryje ${formatNumber(Math.round(total.nearby * 100))} %.`));
    const list = createElement("ul", "sample-place-points");
    for (const [id, describe] of place.points) {
      const entry = entries.find(({ item }) => item?.id === id);
      if (id && !entry) continue;
      const row = createElement("li");
      if (entry) {
        const link = createElement("button", "sample-place-link", describe(entry));
        link.type = "button";
        link.title = `Ukázat výpočet: ${entry.name}`;
        link.addEventListener("click", () => showInRequirements(entry.item.key, entry.category));
        row.append(link);
      } else row.append(describe());
      list.append(row);
    }
    copy.append(createElement("strong", "sample-place-watch",
      place.isLimit ? "Kde výsledek nesedí" : "Čeho si všimnout"), list);
    const actions = createElement("div", "user-mode-actions");
    actions.append(createButton("Jiné místo", openDialog), createButton("Ukázat na mapě", () => {
      showOnMap(place);
      document.querySelector("#nearby-analysis-frame").scrollIntoView({ behavior: "smooth", block: "center" });
    }));
    if (localStorage.getItem(getBackupKey())) actions.append(createButton("Vrátit můj projekt", restoreProject));
    note.replaceChildren(badge, copy, actions);
    note.classList.toggle("is-limit", place.isLimit === true);
  }

  const dialog = document.querySelector("#sample-places-dialog");

  function openDialog() {
    if (!state.workbook || !state.items.length) {
      showNotice("Počkejte, až se načte zdrojový Excel projektu.", true);
      return;
    }
    dialog.querySelector(".sample-place-options").replaceChildren(...PLACES.filter(getArea).map((place) => {
      const area = getArea(place);
      const card = createElement("button", "user-mode-option sample-place-option");
      card.type = "button";
      card.classList.toggle("is-limit", place.isLimit === true);
      if (place.key === state.samplePlace) card.setAttribute("aria-current", "true");
      const badge = createElement("span", "user-mode-badge");
      badge.append(createOutline(area.boundary));
      const copy = createElement("span", "user-mode-option-copy");
      copy.append(createElement("strong", "", `${area.name} · ${formatNumber(area.territory.residents)} obyvatel`),
        createElement("em", "", place.kind), createElement("small", "", place.text));
      card.append(badge, copy);
      card.addEventListener("click", () => {
        dialog.close();
        openPlace(place);
      });
      return card;
    }));
    dialog.showModal();
  }

  window.SamplePlaces = { PLACES, openPlace, restoreProject, renderNote };
  document.querySelector("#open-sample-places").addEventListener("click", openDialog);
  for (const button of dialog.querySelectorAll("[data-close-sample-places]")) {
    button.addEventListener("click", () => dialog.close());
  }
  if (state.items.length) renderNote();
})();
