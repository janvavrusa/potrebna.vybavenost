# Interní ovládací mapa aplikace

Tento soubor doplňuje Graphify výstup o vlastní popisy chování aplikace. Nejde o uživatelský návod ani o postup přidání položky; popisy jsou určeny pro přesné další úpravy.

## Primární zdroje

Tyto soubory jsou povinné primární zdroje pro relevantní tvrzení. Při další úpravě a odpovědi se na ně odkazuj konkrétně:

1. **MMR**: `TB050MMR01-Standardy-dostupnosti-verejne-infrastruktury-aktualizace-2020-03.pdf`
   - TAČR/MMR, Standardy dostupnosti veřejné infrastruktury, prosinec 2016, revize březen 2020.
   - Primární zdroj pro typy území, pěší a VHD dostupnost, populační prahy, tabulky standardů a odůvodnění metodiky.
2. **RTS speciální stavby**: Cenové ukazatele 2026 (https://cenovasoustava.cz/dok/ceny/thu_2026.html)
   - Cenové ukazatele ve stavebnictví pro rok 2026.
   - Primární zdroj pro orientační ceny, JKSO skupiny, konstrukční charakteristiky a cenové ukazatele objektů.
3. **UUR**: `Principy a pravidla územního plánování UUR.pdf`
   - Kapitola C.4 Občanské vybavení, aktualizace 2019–2020, zveřejněno 18. 12. 2020.
   - Primární zdroj pro principy územního plánování, funkční složky, organizaci občanské vybavenosti a její prostorové uplatnění.

Zdrojová priorita je:

- u dostupnostního/metodického tvrzení: nejprve **MMR/TB050**, poté konkrétní vyhláška nebo zákon;
- u cenového stavebního tvrzení: nejprve **RTS Speciální stavby**, poté uvedený modelový proxy či upravitelný odhad;
- u principu územního plánování: nejprve **Principy a pravidla UUR**, poté platná územní dokumentace konkrétního území;
- u zákonné povinnosti: vždy současně citovat platné ustanovení zákona nebo vyhlášky v oficiálním znění, nejde-li o metodický nebo cenový podklad.

`app.js` obsahuje `PRIMARY_SOURCE_REGISTRY` se jmény souborů, rolí a titulky. Při úpravě položky se tento registr použije jako kontrolní seznam primárních zdrojů. Při citaci vždy uveď přesný soubor, tabulku/kapitolu a stranu či ustanovení.

## Zdroje a načtení

- `index.html` definuje hlavní vstupy, rozložení katalogu, panely výsledků, exporty, tématické filtry, nahlášení chyby a noční režim.
- `app.js` je hlavní aplikační vrstva: načtení a validace Excelu, stav scénáře, odvozené vstupy, výpočty položek, renderování karet, realizace, exporty a nahlášení chyby.
- `styles.css` definuje denní/noční vzhled, stavové barvy, průhlednost, rozvržení panelů a vzhled karet.
- `Seznam Vybavenosti_pracovni_katalog_pravidel.xlsx` je zdroj položek a pravidel. Základní listy jsou `Model_Vybavenosti`, `Pravidla_a_vzorce`, `Slovnik_vstupu`, `Vstupy_a_KPI` a `Konstanty_a_Ciselniky`.
- `readWorkbook()` načte položky, pravidla a vstupy. `MODEL_HEADERS`, `RULE_HEADERS` a `INPUT_HEADERS` musí odpovídat záhlavím sešitu.
- Současné zobrazení musí být konzistentní s otevřeným sešitem i uloženým scénářem.

## Stav projektu

- Primární vstupy ukládá `state.primaryValues`; sekundární a položkově upravitelné předpoklady jsou v `state.secondaryValues` a `state.itemEstimateValues`.
- Další stav je rozdělený: `capacityEdits`, `overrides`, `reviewChecks`, `socialServiceChecks`, `standardComparisons`, `healthChecks`, `parkingShares`, `realizationSelections`, `brnoInputs`.
- `derivedValues()` odvozuje populaci nového území, obyvatel obce, spád, rozlohy, bytové jednotky, HPP, zastavění, hustotu a další projekční ukazatele.
- `O_celk` je přírůstek/počet obyvatel záměru, `O_sidlo` je současná populace obce, `O_spad` je spádová populace (prázdná se počítá z `uur-settlement.js` podle polohy projektu), `O_prah` je součet současné a spádové populace použitý tam, kde výpočet explicitně používá prah.
- `TYP_UZEMI` je typ A-D podle MMR (velikost obce, `getMmrTerritoryType`), nezaměňovat s kategorií centra A-G podle ÚÚR; typ ovlivňuje dostupnost, sociální služby, školy, dopravu a některé doporučené prahy.
- `state.capacityLimits` má podíly zvlášť pro `growth` a `analysis`; funkce kolem nich berou `mode`.
- `state.realizationFollows` drží hromadně vybrané skupiny, `followRealizationGroups()` je po změně parametrů doplní nebo zmenší.
- `CostMap` (`cost-map.js`) je okno cenové mapy: `compute` výpočet, `buildValues` a `applyScope` hodnoty v polích a po územích, `createPrintLayers` vrstvy pro `map-print.js`. `CostMapPlan` (`cost-map-plan.js`) převezme výběr z aplikace (`read`, `collect`, `createGroups`), `CostMapCore` (`cost-map-core.js`) počítá dostupnost ve vláknech, `CostMapView` (`cost-map-view.js`) kreslí.
- `SamplePlaces` (`sample-places-ui.js`) otevírá vzorová místa z `sample-places.js`, odkládá a vrací vlastní projekt; mapě posílá zprávy `show-territory` a `restore-territory`.
- `needsDefaultArea()` rozhoduje, jestli se po otevření nahraje výchozí analýza (`default-area.js`): projekt nesmí mít vlastní import ani jiné místo.
- Parkování u staveb: `PARKING_PURPOSES` je tabulka č. 1 z vyhlášky č. 146/2024 Sb., `getSpecialParkingFacility()` počítá jednu stavbu, `applyParkingOverlap()` brání dvojímu započtení v krátkodobých a dlouhodobých stáních.
- Režim uživatele (`user-modes.js`) je jen v prohlížeči (`territory-user-mode`), do projektu se neukládá a výpočet nemění.
- `saveScenario()` a `readScenario()` ukládají celý scénář do `localStorage` pod klíčem souboru. `getProjectScenarioData()` ukládá hodnoty vstupů, realizace, rozbalení, filtr, téma, kapacity, uživatelské návrhy a položkové předpoklady.
- Export Excel přidává list `Projekt aplikace` se vstupy a fragmentovaným JSON scénáře. Import tento scénář obnoví přes `applyProjectScenarioData()`.

## Výstupy a klasifikace

Hlavní výstupy jsou:

- **Povinné ze zákona**: položky s právním nebo povinným prvkem.
- **Doporučené podle MMR**: nezávazná doporučení a prahy metodiky MMR.
- **Infrastruktura**: samostatné síťové položky a jejich rezervy.
- **Rezervy**: zvláštní navýšení kapacity; rezerva parkování je alternativou k zvolené základní variantě.
- **Nadstandard a vlastní položky**: alternativy, uživatelské položky a položky bez zákonné či metodické kvóty.
- **Brněnské předpisy**: zvláštní parkovací a stromová kontrola podle Brněnské metodiky.

Vyhodnocení neznamená automatickou realizaci. `getRealizationPlan()` počítá přímý výběr; položka může být viditelná, ale současně šedá a stále volitelná jako uživatelská realizace.

## Vlastnosti položky

Každá karta používá společné vrstvy:

1. Název a stručný popis v `getItemBriefRule()`.
2. Náhled modelované jednotky a orientační investice.
3. `Hlavní výsledky návrhového výpočtu`.
4. `Výpočet / jak jsme k výsledku došli`.
5. Editovatelné předpoklady položky.
6. Ověření okolní kapacity nebo dostupnosti.
7. Pravidla, výpočty a zdroje.
8. Tlačítko nahlášení chyby.

`renderItemCard()` je společný renderer. `getProjectPlanningEstimate()` a specializované helpery vracejí typ, jednotky, mezivýsledky, kapacitu, plochy a cenu.

## Kapacita a stavy

- Prázdná či neověřená okolní kapacita není nula.
- **Splňuje kapacitu v okolí** je uživatelský potvrzovací stav. Při potvrzení se položka odečte z přímé realizace a je světle šedá.
- Stav se ukládá v `state.capacityEdits[item.key].satisfiesNearbyCapacity`.
- Výsledek kapacity 0 je samostatný stav „potřeba vyšla na nulu“ a nesmí se zaměňovat s potvrzením okolní kapacity.
- Dva šedé výsledky musí být vizuálně rozlišitelné a oba musí být průhledné.
- Šedý stav mimo práh MMR nebo interní metodiky znamená, že se prah nedodržel nebo se na typ území nevztahuje; modelová potřeba zůstává viditelná a uživatel ji může zvolit.
- Při exportu realizací se položky s nulou či šedým stavem předloží zvláštním potvrzením; uživatel může export potvrdit, vynechat nebo zrušit.

## Kategorie a modely

- SŠ a ZUŠ: oddělit `studentDemand` (modelová poptávka z přírůstku obyvatel) od `localPresenceRecommended` (doporučení MMR podle typu území a populace). Modelová poptávka se stále zobrazuje mimo práh, ale karta je šedá.
- Sociální služby: demografický koeficient se násobí celkovým prahovým počtem obyvatel; koeficient není dělený 1000. Všechny relevantní parametry se editují přímo ve výpočtu.
- Zdravotnictví: kapacita okolí a vzdálenost/dojezd se oddělují od modelové personální potřeby.
- Ambulantní specialisté VYB_09B_1 a VYB_09B_2: MMR nestanovuje počet ambulancí ani jednu společnou populační kvótu. Výstup nesmí násobit seznam oborů jedním pracovním poměrem nebo zobrazovat falešný počet; aplikace počítá jednotlivé editovatelné proxy a výsledek označuje jako pracovní proxy k místnímu ověření.
- Při práci se specialisty je nově povinné počítat každou odbornost zvlášť pomocí vlastního editovatelného poměru „obyvatel na jednu ambulanci“; MMR/TB050 ani UUR zde nestanovují společnou kvótu.
- ZZS: výjezdová základna je zákonná položka podle § 5 zákona č. 374/2011 Sb.; limit dojezdu je 20 minut, pokud se neuplatní výjimky.
- Policie: interní metodické doporučení není MMR ani zákonný standard. A/B: 10 minut, C: 15 minut, D: neměřeno. Typ D je šedý, ale položka se musí dát zvolit.
- HZS: zásahový dojezd podle typu území, oddělený od pěší dostupnosti JSDH.
- JSDH dobrovolných hasičů: skutečná pěší cesta do 1 000 m, bez nároků na dojezdový interval nebo kategorii JPO.
- Rezidentské parkování: základní zákonná varianta, alternativní doporučení a rezerva se vzájemně nesčítají podle stejné báze; rezerva požaduje zvolenou základní variantu.
- Technická infrastruktura: vodovod, kanalizace, elektřina a dešťová voda mají vlastní odhady trasy, průtoku/příkonu, bodů a cen.

## Filtry, katalog a realizace

- Levý katalog lze filtrovat skupinou i textovým vyhledáváním.
- Opakovaný kliknutí na skupinu nebo položku ruší příslušný filtr.
- Výsledkový panel má zákonné, doporučené, infrastrukturní, rezervní, alternativní a Brněnské položky.
- Přepínač `Skrýt nerealizované` zobrazuje pouze přímo vybrané položky.
- Barevný tvar označuje skupinu; plné zvýraznění znamená výběr k realizaci.
- Výběr infrastruktury nesmí být nahrazován automaticky; základní a rezerva se řeší výslovně.
- Stav realizace se propisuje do katalogu, karty, přehledu, exportu i potvrzovacího dialogu.

## Výpočet a editace

- Parametry výpočtu mají stejnou logiku a názvy ve formuláři i mezikrocích.
- Změna vstupu musí aktualizovat kartu, popis, `item-results`, výpočet, cenu a případný stav nuly/neaktivní.
- Nulový výsledek nesmí znamenat automatické odstranění modelové poptávky; má být oddělen od potvrzené okolní kapacity.
- Ceny a velikosti jsou editovatelné modelové předpoklady, pokud zdrojový sešit nebo RTS neposkytuje věrohodný normativ.
- Výpočet nesmí prezentovat pracovní odhad jako právní povinnost ani cenu jako potvrzený rozpočet.

## Audit parametrů

- Každý parametr ve formuláři má stručný popis zdroje nebo způsobu odhadu. Metodický vstup je uveden jako MMR/TB050, UUR nebo konkrétní ustanovení; cenový vstup jako RTS 2026, JKSO nebo označený pracovní proxy.
- Školské zpevnění a zastavění jsou ověřené přímo z UUR C.4, s. 55–56: mateřská škola 20 % zpevnění a 20–30 % zastavění; základní/střední škola 45–50 % zpevnění a 10–15 % zastavění.
- Základní škola a mateřská škola mají pramenované výměrové a kapacitní hodnoty přímo z UUR C.4, s. 53 a MMR/TB050. U UUR jsou školské výměry orientační; ZUŠ/SŠ pokračují jen jako projektový proxy, pokud dokument neudává přímou kapacitní kvótu.
- Hodnota bez přímého normativu nesmí být prezentována jako „ze sešitu“. Uvede se pracovní odhad, výpočet nebo zdrojový soubor, ze kterého vychází.
- Potřeba lékařů = menší z (chybí celému území do průměru VZP; průměr × noví obyvatelé). Výpočet `getDoctorPlan` v `app.js`, data `doctor-network.js`, dojezdy `access-data.js`, společné funkce `area-checks.js`.
- Průměrná naplněnost vybavenosti (ČR, Brno) je v `capacity-averages.js`; volný podíl z ní bere `getReserveLimit`, když je zvolený `capacityProfile`.
- Počet míst v docházce počítá `solveCoverage`: nejmenší počet, který obslouží každý obytný objekt.
- V doporučení se populační prah posuzuje ze současných obyvatel řešeného území plus přírůstku záměru. Přírůstek se nesčítá s celým spádovým územím při personálním přepočtu ordinací.

## Export a nahlášení chyby

- `Export Excel` vytváří přenosný soubor se zdrojovým sešitem i listem projektu.
- `BudgetExport` (`budget-export.js`) stáhne rozpočet: Rekapitulace, Rozpočet, Výměry, Vstupy se živými vzorci.
- `readInventoryFile()` čte seznam z mapy (`exportInventoryXlsx`) z listu `Data pro aplikaci`; starší `.json` bere také. `applyAutomaticItems()` už používají jen vzorová místa.
- `Seřazení prioritní realizace` předá oceněné položky přímo do místní kopie vážicí aplikace bez Excelu.
- Technická infrastruktura se běžně do exportu realizací nezahrnuje; explicitně vybrané infrastruktura-rezervy se mohou zachovat podle pravidel exportu.
- Tlačítko nahlášení chyby funguje u položky i obecně. Report agreguje místo, poznámky, vstupy a související hodnoty, stáhne `.txt` a připraví ručně otevřený e-mail.
- Tmavý režim se ukládá do scénáře a nesmí měnit logiku výpočtu, jen vizuální stav.
