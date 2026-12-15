/**
 * Režimy pro různé uživatele. Režim jen skrývá části, které daná profese nepotřebuje,
 * a nabízí vlastní návod. Výpočet, vstupy ani výběr k realizaci nemění.
 */
(() => {
  "use strict";

  /* Části, které lze skrýt. Název a vysvětlení se vypisují v přehledu skrytých věcí. */
  const TOPICS = {
    sources: ["Zdroje metodik", "seznam předpisů a podkladů v záhlaví"],
    uur: ["Metodika ÚÚR", "vybavení podle velikosti sídla"],
    recommended: ["Doporučení MMR", "standardy dostupnosti"],
    review: ["Nadstandard", "položky nad rámec metodik a vlastní položky"],
    reserve: ["Rezervy", "navýšení kapacity pro budoucnost"],
    infrastructure: ["Infrastruktura", "voda, kanalizace, elektřina, teplo a silnice"],
    brno: ["Brněnské předpisy", "parkování, kola a stromy podle nařízení města"],
    demography: ["Věkové složení", "podíly dětí, dospělých a seniorů"],
    roads: ["Komunikace", "délka a šířka ulic"],
    housing: ["Byty a zástavba", "počty bytů, podlahové plochy, podlažnost"],
    derived: ["Odvozené ukazatele", "hustoty a součty dopočítané ze vstupů"],
    capacity: ["Podíly okolní kapacity", "nastavení, kolik z okolí smí projekt čerpat"],
    doctors: ["Průměr lékařů", "srovnání počtu lékařů s průměrem"],
    calculations: ["Výpočty na kartách", "vzorce, dosazené hodnoty a pravidla"],
    metadata: ["Podrobnosti projektu", "název, autor, verze a poznámky"],
    importlist: ["Import seznamu", "načtení vybavenosti ze souboru"],
    ranking: ["Pořadí realizace", "řazení staveb podle priorit"],
    costs: ["Ceny a náklady", "investice, sazby a cenové podklady"]
  };

  const MAP = "#nearby-analysis-window";
  const NEW_PEOPLE = '[data-input-group="Nový development – Obyvatelé"]';
  const CURRENT_AREA = '[data-input-group="Současné území – Území a plochy"]';
  const HOUSING = '[data-input-group="Nový development – Byty a zástavba"]';
  const UUR_INPUTS = '[data-input-group="Kategorizace sídel dle ÚÚR"]';
  const NEW_CAPACITY = '[data-input-group="Nový development – Započtení okolní kapacity"]';
  const heading = (column) => `.${column}-column .requirement-column-heading`;
  const CALCULATION = ".requirement-card .calculation-section > summary";

  const step = (title, target, text, note = "") => ({ title, target, text, note });

  const MODES = {
    basic: {
      label: "Základní", audience: "celá aplikace",
      text: "Všechny metodiky, výpočty, ceny i nástroje.",
      icon: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6"/>',
      hide: [], guide: null
    },
    simple: {
      label: "Zjednodušený", audience: "veřejnost, první seznámení",
      text: "Pár vstupů, výsledek a cena. Bez vzorců a odborných nastavení.",
      icon: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3 19.5c.5-3.6 2.8-5.5 6-5.5s5.5 1.9 6 5.5"/><path d="M15.5 5.7a3.1 3.1 0 0 1 0 5.8M17.6 14.6c2 .8 3.1 2.5 3.4 4.9"/>',
      summary: "Vyberete území, zadáte počet nových obyvatel a hned vidíte, co bude chybět a kolik to bude stát.",
      shows: ["5 vstupů místo desítek", "povinné a doporučené položky", "celková cena"],
      standard: "recommended", hide: ["sources", "uur", "review", "reserve", "infrastructure", "brno", "demography", "roads", "housing", "derived", "capacity", "doctors", "calculations", "metadata", "importlist", "ranking"],
      fields: ["OBEC", "O_sidlo", "S_uzemi", "O_celk", "S_zastav"],
      guide: [
        step("Co aplikace zjistí", ".intro-copy", "Když v území přibudou lidé, budou potřebovat školku, lékaře nebo hřiště. Aplikace spočítá, co chybí a kolik by to přibližně stálo.", "Ceny jsou odhad pro plánování, ne rozpočet."),
        step("Vyberte území", MAP, "Na mapě najdete svoji obec nebo čtvrť. Tlačítkem Propíš do aplikace přenesete, co v ní už stojí. Na začátku jsou nahrané brněnské Kamechy, můžete si vše zkusit na nich.", "Před přepsáním se aplikace u každé hodnoty zeptá."),
        step("Pro koho se počítá", ".capacity-settings", "Současné území: stačí dnešní vybavenost lidem, kteří tu žijí? Nový development: co přibude potřeba pro nové obyvatele?"),
        step("Kolik lidí přibude", NEW_PEOPLE, "Zadejte počet nových obyvatel. Víc k prvnímu výsledku nepotřebujete."),
        step("Podívejte se na výsledek", "#project-overview", "Tady vidíte, kolik z potřeby už pokrývá okolí, co chybí nejvíc a kolik to stojí."),
        step("Vyberte, co se má postavit", "#category-list", "Klepnutím na barevný symbol položku vyberete. Cena nahoře se hned změní. Tlačítko nad seznamem vybere všechno najednou.")
      ]
    },
    planner: {
      label: "Urbanista", audience: "architekt, projektant územního plánu",
      text: "Počty budov, kapacity, rozměry a docházka pro návrh. Bez peněz.",
      icon: '<circle cx="12" cy="3.7" r="1.5"/><path d="M11.2 5 5.3 18.2M12.8 5l5.9 13.2"/><path d="M3.3 12.3 12 20.8l8.7-8.5-2-2L12 16.9l-6.7-6.6Z"/>',
      summary: "Ukazuje, kolik budov navrhnout, pro kolik lidí, jak velké mají být a kolik pozemků zaberou. Ceny tu nejsou nikde.",
      shows: ["počty a kapacity", "plochy budov a pozemků", "docházka a dojezd", "MMR i ÚÚR"],
      standard: "recommended", hide: ["costs", "metadata", "importlist", "ranking", "reserve"],
      hiddenFields: ["k_odkup_obec", "m_marze_soc"],
      guide: [
        step("Hranice území", MAP, "Nakreslete řešené území. Mapa změří docházku po skutečných cestách od každého domu a ukáže, které domy jsou mimo dosah školky, zastávky nebo hřiště.", "Mapu i s vrstvami uložíte ikonou tiskárny."),
        step("Typ území podle MMR", '[data-input-code="TYP_UZEMI"]', "Typ A až D určuje doporučené docházkové vzdálenosti a standardy. Řídí se velikostí obce. V odůvodněných případech ho projektant smí zařadit jinak.", "S kategorií centra podle ÚÚR nesouvisí."),
        step("Kategorie centra podle ÚÚR", UUR_INPUTS, "Centrum A až G říká, jaké vybavení má sídlo mít a odkud smí čerpat. Uvnitř najdete schéma Kdo odkud čerpá a mapu center."),
        step("Okolní kapacita", NEW_CAPACITY, "Nastavte, jaký díl dnešních zařízení smí využít noví obyvatelé. Můžete převzít volnou kapacitu podle průměru Brna nebo ČR."),
        step("Plochy a hustota", '[data-input-group="Nový development – Odvozené ukazatele"]', "Hrubá a čistá hustota, obyvatelé po záměru a plocha komunikací se dopočítají z vašich údajů."),
        step("Doporučení MMR", heading("recommended"), "Počty a plochy podle Standardů dostupnosti. Na kartě je rozepsaný výpočet i stránka metodiky."),
        step("Doporučení ÚÚR", heading("uur"), "Co má mít projekt, městská část a město podle své úrovně. Splněné je jen to, co je doložené v datech."),
        step("Co chybí nejvíc", "#project-overview", "Nahoře je součet zastavěné plochy a pozemků vybraných staveb. Přepněte cíl na MMR nebo ÚÚR, klepnutím na chybějící položku se otevře její karta.", "Ceny tento režim neukazuje.")
      ]
    },
    authority: {
      label: "Stavební úřad", audience: "posouzení záměru, závazná stanoviska",
      text: "Zákonné povinnosti i metodiky MMR a ÚÚR, s výpočtem a zdrojem.",
      icon: '<path d="M9.2 10.7c0-1.7-1-2.5-1-4.1a3.8 3.8 0 0 1 7.6 0c0 1.6-1 2.4-1 4.1h3a1.7 1.7 0 0 1 1.7 1.7v3.3h-15v-3.3a1.7 1.7 0 0 1 1.7-1.7Z"/><path d="M4.5 19.7h15"/>',
      summary: "Povinnosti ze zákonů a vyhlášek jsou minimum, samy potřebu území nepokryjí. Proto vedle nich vidíte i doporučení MMR a ÚÚR. Každá karta má výpočet a odkaz na zdroj.",
      shows: ["povinné ze zákona", "doporučení MMR a ÚÚR", "brněnské předpisy", "výpočet a citace"],
      standard: "recommended", hide: ["review", "reserve", "demography", "metadata", "importlist", "ranking"],
      hiddenFields: ["k_odkup_obec", "m_marze_soc"],
      guide: [
        step("Povinné ze zákona", heading("legal"), "Povinnosti ze zákonů a vyhlášek jsou minimum, které musí záměr splnit vždy.", "Výstup je podklad pro posouzení, nenahrazuje závazné stanovisko."),
        step("Údaje ze záměru", HOUSING, "Z dokumentace opište počty bytů, rodinných domů a jejich plochy. Z nich se počítá hlavně parkování."),
        step("Noví obyvatelé", NEW_PEOPLE, "Počet obyvatel záměru ovlivní školy, lékaře a požární ochranu."),
        step("Brněnské předpisy", heading("brno"), "Parkování aut a kol a stromy podle nařízení města Brna. Mimo Brno tuto část nepoužívejte."),
        step("Doporučení MMR", heading("recommended"), "Samotný zákon potřebu území nepokryje. Standardy MMR říkají, kolik míst a jak daleko má vybavenost být.", "Nejsou závazné, dají se ale použít jako odborný podklad odůvodnění."),
        step("Doporučení ÚÚR", heading("uur"), "Co má mít projekt, městská část a město podle své úrovně v osídlení."),
        step("Infrastruktura", heading("infrastructure"), "Orientační potřeba vody, kanalizace, elektřiny a tepla. Skutečnou kapacitu sítí musí potvrdit jejich správce."),
        step("Ověřte výpočet", CALCULATION, "Na každé kartě je vzorec, dosazené hodnoty a odkaz na předpis. Porovnejte je se záměrem."),
        step("Zdroje předpisů", ".source-lines", "Ve skupině Zdroje zákonných podkladů jsou úplná znění, ze kterých aplikace vychází."),
        step("Uložte podklad", "#excel-export", "Excel obsahuje vstupy, výsledky i poznámky. Hodí se do spisu a jde znovu načíst.")
      ]
    },
    developer: {
      label: "Developer", audience: "investor, stavebník",
      text: "Co projekt musí zajistit, co po něm může město chtít a kolik to stojí.",
      icon: '<path fill="currentColor" stroke="none" d="M12 9.7c-1.1-1.6-2.7-2.3-4.3-2-2.4.4-2.9 2.9-4.3 3.7-.7.4-1.5.3-2.4-.2.5 3.3 3 5.6 6.1 5.6 2.3 0 4.2-1.2 4.9-3.1.7 1.9 2.6 3.1 4.9 3.1 3.1 0 5.6-2.3 6.1-5.6-.9.5-1.7.6-2.4.2-1.4-.8-1.9-3.3-4.3-3.7-1.6-.3-3.2.4-4.3 2Z"/>',
      summary: "Odděluje zákonné minimum od toho, o čem se vyjednává, a u obojího ukazuje cenu.",
      shows: ["zákonné minimum", "doporučení k jednání", "cena a pořadí staveb"],
      standard: "legal", hide: ["uur", "demography", "metadata", "importlist", "doctors"],
      hiddenFields: ["O_spad", "PREKRYTI", "ROAD_LENGTH_CURRENT_M", "ROAD_WIDTH_CURRENT_M"],
      guide: [
        step("Popište projekt", HOUSING, "Zadejte byty, podlahovou plochu a podlažnost. Co nevíte, nechte prázdné, aplikace to odhadne z ostatních údajů."),
        step("Kolik lidí přibude", NEW_PEOPLE, "Na počtu obyvatel stojí skoro celý výpočet. Porovnejte ho s počtem bytů."),
        step("Co už v okolí je", MAP, "Vyberte lokalitu a přeneste dnešní vybavenost. Co pokryje okolí, projekt stavět nemusí."),
        step("Kolik z okolí se započte", NEW_CAPACITY, "Výchozích 50 % je pracovní předpoklad. Pro jednání s městem je lepší podložit ho průměrem nebo skutečným údajem."),
        step("Zákonné minimum", heading("legal"), "Tohle je povinné vždy. Začněte tady."),
        step("O čem se vyjednává", heading("recommended"), "Doporučení MMR nejsou povinná, města se o ně ale opírají při jednání o plánovací smlouvě."),
        step("Cena", "#project-overview", "Přepínejte cíl mezi Zákonným a MMR. Rozdíl ukáže, o jakou částku se jedná."),
        step("Pořadí staveb", "#continue-to-ranking", "Vybrané položky seřadíte podle ceny, naléhavosti a toho, kdo je platí.")
      ]
    },
    municipality: {
      label: "Samospráva", audience: "obec, městská část",
      text: "Co území chybí, kolik to stojí a co chtít po stavebníkovi.",
      icon: '<path d="M3 20.5h18M5 20.5v-9.7h14v9.7M3.5 10.8 12 6l8.5 4.8M12 6V2.8h3.2v1.9H12M8.7 20.5v-6.2M12 20.5v-6.2M15.3 20.5v-6.2"/>',
      summary: "Porovná dnešní stav s potřebou lidí, spočítá cenu a pomůže seřadit stavby podle priorit obce.",
      shows: ["co chybí dnes a po výstavbě", "cena a největší nedostatky", "pořadí staveb"],
      standard: "recommended", hide: ["demography", "roads", "housing", "derived", "calculations", "metadata", "importlist"],
      guide: [
        step("Stačí vybavenost dnes?", ".capacity-settings", "Zvolte Současné území. Uvidíte, co chybí lidem, kteří tu žijí, ještě před novou výstavbou."),
        step("Vaše území", MAP, "Vyberte obec nebo čtvrť a přeneste do aplikace, co v ní stojí. Výsledek ověřte podle místní znalosti.", "Data z registrů nemusí znát úplně nová nebo zavřená zařízení."),
        step("Co přinese projekt", NEW_PEOPLE, "Přepněte na Nový development a zadejte počet nových obyvatel od stavebníka."),
        step("Kolik volného místa opravdu je", NEW_CAPACITY, "Pokud víte, že je školka plná, nastavte u ní 0 %. Ostatní položky můžou zůstat podle průměru."),
        step("Povinné a doporučené", heading("recommended"), "Povinné položky můžete vyžadovat ze zákona. Doporučení MMR a ÚÚR jsou opora pro územní plán a plánovací smlouvu."),
        step("Cena a co chybí", "#project-overview", "Přehled spočítá cenu vybraných staveb a seřadí největší nedostatky."),
        step("Pořadí realizace", "#continue-to-ranking", "Když nejde postavit všechno, seřaďte stavby podle priorit obce. Váhy si nastavíte sami.")
      ]
    },
    analyst: {
      label: "Analytik", audience: "kontrola dat a výpočtů",
      text: "Všechna data, předpoklady a vzorce. Bez nástrojů pro výběr staveb.",
      icon: '<rect x="5" y="3" width="14" height="18" rx="2.2"/><rect x="8" y="6" width="8" height="3.2" rx=".6"/><path stroke-width="2.2" d="M8.7 12.8h.01M12 12.8h.01M15.3 12.8h.01M8.7 16.8h.01M12 16.8h.01M15.3 16.8h.01"/>',
      summary: "Každé číslo dohledáte až ke zdroji. Předpoklady můžete změnit a hned porovnat, co udělají s výsledkem.",
      shows: ["zdroje a stáří dat", "vzorce s dosazenými hodnotami", "porovnání standardů"],
      standard: "recommended", hide: ["ranking"],
      guide: [
        step("Odkud jsou data", ".source-lines", "Zdroje jsou rozdělené na metodiky, zákony, analytické podklady a data. U čísel v aplikaci je vždy uvedený původ."),
        step("Mapová data", MAP, "Seznam vpravo ukazuje počet nalezených míst i jejich kapacitu. Export seznamu uloží i názvy a adresy, ze kterých se číslo skládá.", "U částí kapacit je místo registru označený odhad."),
        step("Předpoklady o okolí", NEW_CAPACITY, "Každý podíl má uvedenou naplněnost, rok a odkaz. Vlastní číslo zadejte, jen když máte lepší zdroj."),
        step("Věkové složení", '[data-input-group="Nový development – Předpokládaná demografická křivka"]', "Z křivky vychází potřeba škol a sociálních služeb. Porovnejte ji se současnou strukturou ČR a s projekcí na rok 2050."),
        step("Dvě různé klasifikace", CURRENT_AREA, "Typ A až D podle MMR vychází z velikosti obce. Centrum A až G podle ÚÚR vychází z velikosti a vybavení sídla. Písmena nejsou zaměnitelná."),
        step("Vzorce", CALCULATION, "Na kartě je celý výpočet s dosazenými hodnotami. Světlá pole jsou předpoklady, které jde změnit."),
        step("Porovnání standardů", "#project-overview", "Tabulka pod grafem má přesné hodnoty za každou skupinu."),
        step("Export", "#excel-export", "Excel obsahuje vstupy, limity, zdroje i výsledky. Citlivost ověříte tak, že uložíte víc variant.")
      ]
    }
  };

  const KEY = "territory-user-mode";
  const isMode = (key) => Object.hasOwn(MODES, key);
  let current = "basic";
  try {
    const saved = localStorage.getItem(KEY);
    if (isMode(saved)) current = saved;
  } catch { /* Bez úložiště platí Základní režim. */ }

  window.UserModes = {
    MODES, TOPICS,
    get key() { return current; },
    get mode() { return MODES[current]; },
    set(key) {
      if (!isMode(key)) return false;
      current = key;
      try { localStorage.setItem(KEY, key); } catch { /* Volba vydrží do zavření stránky. */ }
      return true;
    },
    isHidden: (topic, key = current) => MODES[key].hide.includes(topic),
    isFieldHidden(code, key = current) {
      const { fields, hiddenFields = [] } = MODES[key];
      return hiddenFields.includes(code) || Boolean(fields) && !fields.includes(code);
    }
  };
})();
