# Prototyp místní inventury vybavenosti

Samostatný, bezplatný prototyp místní inventury vybavenosti propojený s hlavní aplikací. Mapový katalog obsahuje **65 prostorově vyhledávaných položek**, včetně uživatelsky doplněné veterinární ordinace a obecného recyklačního centra/sběrného dvora; zahrnuje i rezervní scénáře a technickou infrastrukturu, takže nejde o 65 různých fyzických druhů budov. Excelový výpis navíc zachovává neprostorovou položku `VYB_07B`, proto má o jeden řádek více. Zachována je také duplicitní položka „Zubní lékařství (skupina 1)“ pod technickou infrastrukturou; je označena k revizi, ne k automatickému sčítání. Seznam pro Excel je v [equipment_catalog.csv](./equipment_catalog.csv), kanonická data mapy v [equipment_catalog.json](./equipment_catalog.json).

## Reálný report pro export.gpx

Do live reportu [export-report-live.json](./export-report-live.json) se načetl soubor `../export.gpx`, validní obrys o rozloze přibližně 362 948 m². Dnešní živý dotaz přes Overpass API použil buffer 1 km:

Vizuální overlay je dostupný v [export-map.html](./export-map.html); vytvoří se příkazem `python render_map.py`.

- nalezeno 382 OSM kandidátů,
- 322 kandidátů zůstalo neklasifikovaných,
- 7 typů vybavenosti dostalo konkrétní kandidátní počet,
- samotné OSM POI ani geometrie kapacitu nedokládají; školské a sociální kapacity se proto doplňují pouze z konkrétních registrů a zdrojů popsaných níže.

## Aktuální stav

- GPX parser ověřuje obrys, souřadnice, uzavření a samoprotínání.
- Bez `--fetch` pouze připraví dotaz a nic neposílá přes internet.
- S `--fetch` se souřadnice obrysu odešlou veřejné službě OpenStreetMap Overpass. Výchozí pěti-kilometrový buffer je jen široké vyhledávací okno: po odpovědi se kandidáti místně odfiltrují podle vzdálenosti od polygonu. Není to pěší ani dojezdový standard.
- Jednoznačně označené OSM tagy se vykazují jen jako kandidáti; obecné tagy (např. `healthcare=doctor`) zůstávají v samostatném počtu neklasifikovaných objektů a nepřiřadí se automaticky k odbornosti.
- OSM-only vyhledávání neodhaduje kapacitu ani volnou rezervu. OSM počet bodů, název nebo půdorysná geometrie sama o sobě nedokládá počet pacientů, míst, zákazníků ani aktuální vytížení.
- Soubor `export.gpx` je v kořenové složce aplikace a jeho reálný obrys byl ověřen i vizualizován.
- Live report byl propojen s exportem NRPZS ke dni 1. 11. 2026. Z 382 OSM kandidátů mělo 244 alespoň jednu blízkou vazbu; celkem jde o 541 vazeb k 28 unikátním místům. Potvrzují existenci a profil poskytované péče, nikoli volnou kapacitu.
- Zdravotnická pracoviště se na mapě zobrazují samostatnou značkou `N` na GPS souřadnicích z NRPZS. Vazba do 150 m pouze propojuje registr s OSM objektem pro kontrolu; souřadnice sousední zastávky, parkoviště nebo budovy se za polohu ordinace nevydávají. Pracoviště na stejné GPS pozici sdílejí značku a popup vypíše všechny poskytovatele.

## Mapové zobrazení a přiřazování OSM

- Populační vrstva vykresluje hustotu obyvatel měkkým barevným gradientem od průhledné přes oranžovou a modrou po růžovou; barva každého bodu vychází z hustoty ve fixní geografické buňce o ploše odpovídající 12 px při referenčním přiblížení 16. Výpočtová buňka se nemění se zoomem, takže se nemění ani intenzita stejného místa; změny zoomu upravují pouze velikost bodů a rozmazání. Radiální část plynule zvyšuje průhlednost a buňky se rozmazávají Gaussian filtrem. Interní normalizační rozsah vykreslení je 75× větší než zobrazovaný rozsah; legenda proto nadále používá obyv./km² a její maximum zůstává pevně 4 000 obyv./km² při všech úrovních přiblížení. Nad gradientem je název „Hustota obyvatel · Data.Brno“ s tlačítkem nastavení vedle něj; samotné miniokno je bez ohraničení a stínu. Koeficient násobí základ 4 000 obyv./km²; posuvník má rozsah 0–1 a textové pole bez šipek dovoluje zadat i hodnotu mimo tento rozsah. Při přiblížení 16 se rozmazání/velikost bodů nastaví na 100 % / 64 px, při prvním přiblížení na 100 % / 128 px; při oddálení zůstává maximum legendy 4 000 obyv./km², rozmazání je 70 % a 57 % a velikost bodů 32 px a 16 px. Vykreslení hustoty se skládá ze čtyř shodných průchodů pro výraznější vzhled. Anonymizované odhady jsou zahrnuty v územních souhrnech, ale z gradientu adresních bodů jsou vynechány: jejich poloha je známa pouze v buňce 250 × 250 m a jejich vykreslení jako bodů by vytvářelo zdánlivě přesné skvrny v oblastech bez doložené adresy. Výchozí průhlednost hustoty je 50 %; zeleně a typologie zůstávají na 24 % a 23 %. Vykreslení respektuje sjednocení kladných i odečítání vylučovacích hranic.
- Zdroj typologie Data.Brno je ve výchozím stavu zapnutý, vlastní mapová vrstva je skrytá. Hodnota A–D v přehledu je pouze heuristický převod převládající typologie: centrum → A, širší centrum a sídliště → B, vilová zástavba → C, příměstská zástavba → D. Nejde o oficiální klasifikaci ani automatickou změnu vstupu aplikace.
- OSM pravidla jsou u hřišť uvedena v `equipment_catalog.json` a používají je jak místní skener, tak živé mapové hledání. Hřiště s věkovým rozsahem se přiřadí právě jedné věkové skupině; neoznačené hřiště je pouze orientačně přiřazeno do VYB_03C. `leisure=pitch`, `leisure=tennis_court` a tenisové sportovní areály se přiřazují do VYB_03C. Supermarket používá přesnou značku `shop=supermarket`. Všechna tato přiřazení zůstávají neověřenými OSM kandidáty.
- Pokud je u školy nebo sociální služby nalezena evidovaná kapacita, mapa ji zobrazí jako kapacitu; aktuální obsazenost zdroje neuvádějí. Při ruční změně počtu se zdrojový údaj skryje; smazání úpravy obnoví původně nalezený počet.
- Parkovací vrstva ve výchozím snapshotu obsahuje 149 OSM objektů. 18 osobních a 68 cyklomíst je převzato z přímého tagu `capacity=*`; 1 417 osobních míst je pouze geometrický scénář z povrchových polygonů při 25 m²/stání a není oficiální kapacitou. 92 parkovacích objektů zůstává neznámých, zejména příčně podél ulice bez počtu nebo použitelných rozměrů. Živý výpočet navíc odhaduje rezidentská stání z ploch KAM podlaží označených jako garáž: plocha nad 100 m² se dělí 30 m²/stání a menší plocha 20 m²/stání. Veřejné garáže a parkovací domy se vykazují jako krátkodobé parkování a P+R jako dlouhodobé; odhad z KAM se při překryvu s OSM nedvojí.
- Školní polohy a maximální registrované kapacity se párují z Data.Brno, ISV/`Skoly.csv` a `SkolyAMista.csv` pro navazující obce. Doplňuje je snapshot `registries/jakouskolu_jihomoravsky.csv` z JakouŠkolu.cz pro celý Jihomoravský kraj: jeho „Počet dětí/žáků“ je aktuální zápis, nikoli maximální kapacita, proto se v mapě zobrazuje odděleně a nepřepisuje registrované maximum. Školní data se párují přednostně podle RÚIAN, potom adresy, názvu a metadatovým aliasům. Zahrnuty jsou typy A00 MŠ, B00 ZŠ, C00 SŠ/učiliště, D00 konzervatoře, E00 VOŠ a F10 ZUŠ. ZUŠ z ISV pro Brno-město a Brno-venkov jsou přidány i do `SkolyAMista.csv`; názvy ZUŠ se párují i přes zkratku `ZUŠ`. Pokud má jedno školské zařízení více poboček, celková kapacita se rozdělí rovnoměrně podle počtu míst a každá pobočka se eviduje samostatně. Chybějící maximum se doplňuje pouze z ověřeného kapacitního zdroje nebo průměrem nejvýše tří nejbližších zařízení stejného typu, včetně zařízení mimo vybranou hranici. Neurčená kapacita ZŠ se dělí poměrem 5/9 na 1. stupeň a 4/9 na 2. stupeň; výslovný rozsah ročníků má přednost.
- `registries/omi_osp_social_service_capacities.csv` obsahuje 259 OMI OSP lokalit plus dvě doplněné služby mimo OMI (Chovánek a Klokánek). Aktuální export propojuje 242 záznamy s kapacitními údaji MPSV RPSS a zachovává původní jednotky; 246 řádků má doloženou mapovou kapacitu a u ostatních je výslovně `Kapacita nezjištěna`. Záznamy s klienty, kontakty nebo intervencemi se nepřevádějí na lůžka. Pokud MPSV publikuje kapacitu společně pro více OMI lokalit, export ji rovnoměrně rozdělí a označí jako odhad rozdělení. Kapacita Azylového domu pro mladistvé a mladé dospělé 35 lůžek je rozdělena na uživatelem potvrzených 17,5 + 17,5. Kapacita Domova pro mne, Ligy vozíčkářů, Kociánky, nocleháren Masná a Dům sociální prevence je přiřazena podle potvrzených lokalit a kapacit. Krizové centrum pro děti a dospívající má 12 lůžek podle oficiálního webu; Chovánek – dětské centrum rodinného typu má 20 dětí podle oficiálního webu a je zařazen do Ostatních zařízení ambulantní sociální péče; Klokánek má 16 dětí podle oficiálního webu. U ostatních služeb bez evidované kapacity se žádná hodnota automaticky nevymýšlí.
- Snapshoty lze obnovit z veřejných zdrojů příkazem `python refresh_capacity_sources.py` (jen školy: `--schools-only`; jen sociální služby: `--social-only`). Zdroj „Počet dětí/žáků“ z JakouŠkolu.cz je vykázán jako aktuální zapsaný počet; databázové záznamy MPSV jsou v CSV rozlišené podle typu a jednotky kapacity.
- Mapa obsahuje dynamický pravý výpis všech 65 položek s filtrem a součty nalezených položek u každé skupiny i za celý výpis. Tematická skupina se již pod názvem položky nezobrazuje. Hledání položky a polohy je oddělené; hledání polohy je mezi demografickými a nalezenými daty, tlačítko obnovení je vedle propisu do aplikace. Při zahájení hledání nové lokality se okamžitě spustí pulzující animace OSM 300 % větší a zůstane uprostřed mapy; její intenzita reaguje na objem stažených dat. V režimu vytyčení hranice se kurzor mění na černou tečku. Polohy městských MŠ a ZŠ se doplňují z Data.Brno a jejich názvy se cross-referenceují s OSM body, stejně jako sociální služby. Celková kapacita ZŠ se rozděluje podle výše uvedených pravidel pro stupeň; nejednoznačný tag `school=secondary` bez rozlišujícího názvu nebo úrovně se nezařadí. Veterinární ordinace se vyhledávají přes OSM tagy `amenity=veterinary` a `healthcare=veterinary`; nalezený bod potvrzuje pouze možnou existenci zařízení, nikoli jeho provoz ani kapacitu.
- Pravý výpis nejprve zobrazí skládací sekci **Technická data** se zastavěnou a odhadnutou podlahovou plochou, plochou určenou k bydlení a obývanou podlažní plochou, průměrem a mediánem pater, pokrytím přímým průzkumem podlaží, zelení, komunikacemi, přípojkami a délkami sítí. KAM průzkum budov počítá podíly využití z polí `np*_rel`: popup uvádí „Objekt k bydlení X %“ jako první řádek a další způsoby využití pod ním. Chybějící využití, výška nebo počet podlaží se odhaduje z nejvýše tří nejbližších budov a označí jako odhad. Sběrná hnízda mají počet kusů, retenční nádrž zadávaný objem v m³ a vodovod, kanalizace i kabely se nezobrazují jako fiktivní položky s nulovým počtem. Všechny běžné skupiny vybavenosti jsou pod skládací sekcí **Nalezená vybavenost**.
- Prostorové dotazy na ArcGIS mají časový limit 45 sekund na stránku. Při chybě nebo vypršení limitu se načítání ukončí a ve zdrojovém stavu se zobrazí chyba; barevné pulzování je aktivní pouze u právě načítané vrstvy.
- Mapa zachovává původní ovládání: hledání jiného místa, obnovu kandidátů, úpravu a přidávání hranic, změnu šířky panelu, vycentrování aktivního území, export seznamu a propis do hlavní aplikace. Vrstva **Body vybavenosti** samostatně skrývá a zobrazuje nalezené a registrované body; při izolaci tématické skupiny se ostatní body a zdravotnická pracoviště vypnou. Při kreslení hranice se každý kliknutý vrchol ihned ukáže plnou tečkou. OSM kandidáti se obnovují při načtení, ručním požadavku nebo změně hranice, nikoli při pouhém posunu a přiblížení mapy.
- Živé Overpass dotazy pro body i silnice se při rozsáhlejších územích rozdělují do nejvýše 8 × 8 dlaždic na hranici a načítají se s omezeným souběhem; opakované prvky z překryvů dlaždic se deduplikují. Odpověď se přijme jen se seznamem prvků a platnou ISO časovou značkou OSM nejvýše 7 dní starou; neplatná nebo zastaralá odpověď přejde na další instanci. Při částečném selhání se výsledek označí jako částečný. Uložené silnice se prostorově oříznou na aktuální kladné i záporné hranice a nikdy se nevydávají za živě načtenou vrstvu. Používá se veřejná instance VK Maps s náhradními instancemi Overpass.
- Sběrná místa `amenity=waste_disposal` se přiřazují ke stanovišti sběru odpadu, běžná `amenity=recycling` ke stanovišti tříděného odpadu a podzemní hnízda se rozlišují podle `location=underground` nebo `underground=yes`. Obecná položka **Recyklační centrum, sběrný dvůr** se přiřazuje ke všem odpovídajícím OSM tagům a počítá se v kusech; není vázaná na konkrétní obec. Při změně hranice se počty přepočítají jen pro prvky uvnitř nového obrysu.
- Mapa používá světlý šedý OpenStreetMap podklad, skupinové barvy a tvary hlavní aplikace, P/T značky pro parkování a techniku, černé tvary pro nepřiřazené OSM kandidáty a samostatné značky `N` pro zdravotnická pracoviště z NRPZS. Pokud Data.Brno pro dané území nemá budovy nebo zeleň, použije se základní OSM fallback; stav zdroje se označí jako úspěšný jen tehdy, když fallback skutečně dodá odpovídající prvky. Při selhání se ve zdrojích zobrazí důvod včetně chyby záložní služby.
- HTML report vystavuje `window.inventoryAppBridge` s hranicí, nalezenými prvky, katalogem, populačními a školskými souhrny a exportem JSON. Seznam ukazuje nalezený počet a plnou doloženou nebo odhadnutou kapacitu; neznámou kapacitu neodvozuje z obecného počtu kandidátů. Tlačítko **Propíš do aplikace** předává plnou hodnotu v poli `capacity`. Podíl započtený do rezervy určuje výhradně parametr **Maximální % vyčerpání kapacity rezerv ve spádové oblasti** v hlavní aplikaci.
- Export [inventory-estimates.csv](./inventory-estimates.csv) obsahuje katalogové položky včetně neprostorové `VYB_07B`, OSM kandidátní počet, doloženou kapacitu, metodiku a stav zdroje; nepočítá ani neexportuje rezervu na jednu položku.
- Kapacitní import rozlišuje doloženou kapacitu, odhad a samotný počet kandidátů. Mapa nepřevádí kapacitu na volnou rezervu ani neodečítá obsazenost; podíl započtený v hlavním modelu řídí jeho vlastní limit. OSM-only počet bodů se jako kapacita nepoužívá, s výjimkou explicitních počtů objektů v jednotce `ks`.

## Místní data OpenStreetMap

Mapa čte prvky OpenStreetMap ze složky `osm-data/`, ne z veřejných serverů. Data pokrývají Brno-město a Brno-venkov a jejich datum je vidět v nabídce zdrojů. Mimo tyto okresy se mapa ptá veřejných serverů, které mohou být přetížené.

Obnova dat:

1. Nainstalujte knihovnu `pip install osmium`.
2. Spusťte `python -X utf8 build_osm_local_data.py`. Skript si stáhne výřez Jihomoravského kraje (asi 110 MB); už stažený soubor předáte parametrem `--pbf`.
3. Spusťte `python -X utf8 render_map.py`.

`export-map.html` je vygenerovaný soubor. Upravujte `export-map-template.html` a vložené skripty, potom znovu spusťte `render_map.py`.

## Místní databáze budov

Složka `building-data/` obsahuje asi 300 000 budov okresů Brno-město a Brno-venkov. Základem je RÚIAN. Chybějící podlaží doplní průzkum KAM, OpenStreetMap, rozdíl výškových modelů ČÚZK a nakonec odhad podle podobných domů. U každé hodnoty je uložený její původ. Počty obyvatel vycházejí ze sčítání ČSÚ.

Obnova dat: `python -X utf8 build_building_database.py --cache <složka>` a potom `python -X utf8 render_map.py`.

Při zveřejnění mapy uveďte zdroje: ČÚZK (CC BY 4.0), ČSÚ, KAM Brno / Data.Brno a přispěvatelé OpenStreetMap (ODbL).

## Data o sídlech a hledání vyššího centra

`cost-map-data.js` je podklad cenové mapy: obyvatelé, cesty, obrysy a polohy zařízení v poli 25 m a rozpoznané plochy územního plánu Brna. Vytvoří ho `build_cost_map_data.py --cache <složka>` ze stejných mezisouborů jako `build_settlement_data.py`; plochy plánu čte `build_zoning_data.py` z dlaždic KAM Brno.

`map-ui.css` je společný vzhled ovládání map pro analýzu území i cenovou mapu. Po jeho změně spusťte `render_map.py`.

`settlement-data.js` obsahuje obce okresů Brno-město a Brno-venkov a městské části Brna: počet obyvatel, nalezené vybavení a dojezdy. Vytvoří ho `build_settlement_data.py --cache <složka>`. Obory škol, odborné knihovny, haly a stadiony, hlavní pobočky a zóny obchodu k tomu dohledá `survey_places.py`; prahy odhadů jsou konstanty na jeho začátku.

Sportoviště se skládají z městského přehledu sportovišť (Data.Brno) a z OpenStreetMap, záznamy téhož místa se slučují:

- Krytá hala je hala pro míčové sporty. Haly na jeden jiný sport, zábavní provozy a výstaviště se nepočítají. Sokolovny a orlovny se uvádějí jen v poznámce, protože bývají menší.
- Atletický stadion musí mít v OpenStreetMap dráhu s oválem aspoň asi 330 m.
- Stadiony podle počtu míst jsou z Wikidat. Rozestavěné jsou jen v poznámce, dokud se neotevřou.

Jak se najde vyšší centrum:

1. Sídlo dostane kategorii. Centra A až D jsou v seznamu MMR, ostatní obce se řadí podle počtu obyvatel a nalezeného vybavení nejvýše do E. Městské části Brna se řadí stejně, ale bez horní meze.
2. Spočítají se dojezdy do všech center v okolí. Hromadná doprava vychází z jízdního řádu IDS JMK, ve školní den mezi 6. a 9. hodinou. Auto počítá OSRM nad OpenStreetMap.
3. Když spojení v jízdním řádu chybí, použije se dvojnásobek jízdy autem, jak to dovoluje metodika.
4. Vybere se nejbližší centrum vyšší kategorie podle jízdy autem a ověří se limit: 15 minut pro G, 20 pro F a 30 pro E až A. Hledání pokračuje od nalezeného centra výš až po kategorii A.

Do spádového okolí patří sídla nižší kategorie v limitu, pro která je dané centrum nejbližší ze všech center stejné nebo vyšší kategorie.

Kontrola: v připravených datech trvá hromadná doprava v polovině případů nejméně 2,28krát déle než auto. To odpovídá dvojnásobku, se kterým počítá metodika. Druhým routovacím nástrojem se časy autem neověřovaly.

U škol a sociálních služeb se ukládá i kapacita z rejstříků. Rejstřík škol ji uvádí jen u jednoho z míst výuky, proto se bere nejvyšší hodnota školy a dělí se počtem jejích budov.

Testy jsou v `tests/test_uur_settlement.py`.

## Lékaři a dojezdy

- `doctor-network.js` – smluvní úvazky ze Zprávy o síti VZP. Vytvoří ho `build_doctor_network.py --cache <složka>`.
- `access-data.js` – dojezd z každého sídla k nejbližšímu zařízení každého druhu. Vytvoří ho `build_access_data.py --cache <složka>`, stejná složka jako u sídel.

Výpočty jsou v `../area-checks.js`, testy v `tests/test_area_checks.py`.

## Tisk mapy

`map-print.js` nekopíruje obrazovku, ale vykreslí mapu znovu z týchž dat ve zvoleném rozlišení. Vrstvy jsou v poli `LAYERS`; nová vrstva mapy se do tisku dostane, až když se tam přidá. Znak si bere z nabídky mapových vrstev (`MENU_LAYERS`), nebo z `OWN_ICONS`. Kreslí se přes `CanvasPainter` (obrázky a spojené PDF) nebo `PdfPainter` (PDF s vypínatelnými vrstvami). Knihovna na PDF není potřeba. Podklad se stahuje z dlaždic OpenStreetMap, nejvýš 240 na jeden tisk.

## Body komerční vybavenosti

`commercial-points.js` kreslí obchody, restaurace, ubytování, služby a banky. V Brně a Modřicích z průzkumu Kanceláře architekta města Brna (`brno-retail.js`, vytvoří ho `build_retail_data.py`), jinde z místních dlaždic OpenStreetMap. Vrstva se ukazuje od přiblížení 16, vždy ale aspoň o stupeň blíž, než na jaký se vycentruje celé území. Do aplikace se předávají jen počty podle druhu.

## Pravidla zařazení

- Ordinace počítá registr NRPZS. Mapa OSM je nahrazuje jen v území, kde registr nemá žádný záznam.
- Druh školy určuje rejstřík. Záznam bez polohy smí patřit jen objektu ve své obci, protože názvy ulic se opakují.
- Šířka ulice je změřená jen tam, kde ji OSM uvádí. Jinde platí střední změřená šířka stejného druhu ulice. Vjezdy a uličky parkovišť se mezi ulice nepočítají.
- Vyhledávání místa dává přednost okresům Brno-město a Brno-venkov.

## Výchozí území v hlavní aplikaci

`node build_default_area.js` uloží analýzu Kamechů do `default-area.js`. Hlavní aplikace ji nahraje, když uživatel nemá vlastní projekt. Spusťte znovu po změně mapy nebo dat.

Typ území A–D podle MMR mapa neurčuje. Dopočítá ho hlavní aplikace podle velikosti obce.

## Přenos do hlavní aplikace

Tlačítko **Propíš do aplikace** pošle řádky vybavenosti (`rows`), údaje o území (`territory`: obyvatelé, rozloha, typ, tvar) a datum OSM dat. Předávají se plné kapacity, limit započtení uplatní až hlavní aplikace. U domovů pro seniory jsou připojené skupiny lůžek (`bedGroups`), u ambulantních specialistů počty podle oborů (`professions`). Převody kontroluje `tests/test_app_transfer.py`, pro který je potřeba Node.js.

## Spuštění

Vyžaduje Python 3.10+ a používá pouze standardní knihovnu:

```powershell
python scan.py "C:\cesta\k\obrysu.gpx" --out "C:\cesta\k\report.json"
```

Tím se GPX zkontroluje lokálně a připraví dotaz; žádný síťový požadavek se neprovede. Po kontrole náhledu dotazu lze explicitně vyhledat kandidáty:

```powershell
python scan.py "C:\cesta\k\obrysu.gpx" --fetch --out "C:\cesta\k\report.json"
```

Přepínač `--fetch` předává souřadnice hranice zvolenému serveru Overpass. OSM výsledek je pouze kandidátní inventura: před započtením zařízení se musí zkontrolovat duplicitní bod a budova, aktuálnost i odpovídající oficiální registr. Pro syntetické ověření spusťte:

```powershell
python -m unittest discover -s tests -v
```

Výchozí buffer je 5 000 m; lze jej změnit parametrem `--search-buffer-m`. Jde pouze o předvýběr dat, ne o jednotnou dostupnost pro všechny služby. Konkrétní docházku, dojezd a spád je třeba následně vyhodnotit podle pravidel příslušného zařízení.

Po úpravě JSON katalogu lze znovu vytvořit jeho Excelově čitelný CSV přehled:

```powershell
python export_catalog_csv.py
```

## Prostorová analýza budov, zeleně a komunikací

Samostatný GIS prototyp načítá Data Brno a OpenStreetMap bez externích Python knihoven:

```powershell
python spatial_scan.py "..\export.gpx" --out spatial-report.json
python render_spatial_map.py spatial-report.json --out spatial-map.html
```

První příkaz:

- načte polygonové vrstvy `Výška budov`, `Průzkum budov v Brně` a `plochy_zelene` přes ArcGIS FeatureServer,
- propojí průzkum podlaží s RÚIAN budovami přes `kod_ruian` / `kod_budovy`,
- načte osy vozovek přes Overpass,
- ořízne plochy a délky komunikací hranicí GPX,
- vypočítá zastavěnou plochu, odhad podlahové plochy a zelenou plochu,
- pro každou budovu najde nejbližší úsek komunikace a vytvoří přípojku,
- pro elektřinu, plyn, vodu, splaškovou a dešťovou kanalizaci i internet vytvoří scénář společné délky hlavní trasy a přípojek.

Druhý příkaz vytvoří samostatnou Leaflet mapu s vrstvami hranice, budov, zeleně, komunikací a přípojek. Kliknutím na prvek se zobrazí hodnota, metoda a zdrojové ID.

Interaktivní mapa `export-map.html` zobrazuje hustotu z přesné vrstvy [Data.Brno ODAE_T_ROB](https://data.brno.cz/datasets/1a80454f0cf5431183054a62d0244501/explore). Zdroj uvádí 23 495 záznamů a platnost k 31. 12. 2025; součet `count_vek` je 404 296 osob. Neagregované adresní body se při výpočtu vybírají podle skutečné polohy a pro zobrazení se seskupují podle zoomu. Hodnoty pod 3 jsou v samotném zdroji anonymizované do buněk 250 × 250 m; zůstávají zahrnuty v územních souhrnech a jejich výběr na hranici je plošným odhadem, ale nejsou vykresleny jako adresní body. Interní normalizační rozsah vykreslení je 75× větší než rozsah uváděný legendou; koeficient 1 stále odpovídá pevnému maximu legendy 4 000 obyv./km² bez ohledu na zoom a jednotka zůstává obyv./km². Ovládání je v miniokně tlačítka nastavení vedle názvu nad gradientem jako posuvník Koeficient 0–1 (násobí základ 4 000 obyv./km²) s textovým polem bez omezení rozsahu. Při prvním přiblížení je velikost bodů 128 px; výchozí zoom má 64 px. Při prvním oddálení zůstává maximum legendy 4 000 obyv./km² a rozmazání je 70 %. Výchozí průhlednost vrstvy je 50 %. Vrstvu gradientu tvoří čtyři shodné vykreslovací průchody. Vrstva [Městská zástavba](https://services6.arcgis.com/fUWVlHWZNxUvTUh8/arcgis/rest/services/M%C4%9Bstsk%C3%A1_z%C3%A1stavba/FeatureServer/0) přidává typologii šesti kategorií. Neagregované záznamy se přiřazují podle adresního bodu. Položka datasetu uvádí stav 2025, zatímco metadata vrstvy uvádějí 2024; rozdíl je v mapě zachován.

Aktuální pilot `export.gpx` má přibližně 362 948 m². Obnovený výstup 11. 12. 2026:

- 352 stavebních polygonových částí představuje 102 unikátních budov; zastavěná plocha je 67 710 m²,
- odhad podlahové plochy je 331 487,8 m², plošně vážený průměr 4,9 podlaží a medián 5; přímý údaj o podlažích má 98,9 % polygonových částí budov,
- 1 018 evidovaných zelených polygonů, plocha 89 189,5 m²,
- 130 OSM komunikací, délka uvnitř hranice 8 491,6 m,
- 102 přípojek pro 102 fyzických budov, celková délka 948,9 m.

Výsledky jsou návrhové GIS odhady:

- `vyska_zmer` se používá jen při fyzikálně smysluplné hodnotě; jinak se použije `vyska_komp` nebo `vyska_odha`.
- Počet nadzemních podlaží se přednostně bere přímo z atributu `npodl` v průzkumu budov z let 2018–2020. U nepokrytých objektů se použije výslovně označený odhad z výšky dělením 3,2 m.
- Průměr a medián podlaží jsou vážené plochou footprintů, aby rozdělení budovy na více částí nezvyšovalo její vliv.
- Šířka komunikace z OSM tagu `width` je měřená hodnota; bez tagu se použije interval podle typu komunikace.
- Všechny typy sítí používají stejné plánovací osy. Nejde o skutečné trasování distribuční sítě ani o návrh technického řešení.
- Překryvy polygonů nejsou rozpuštěny a součty se proto nesmí vydávat za čisté jedinečné plochy bez další GIS kontroly.
- Vrstva silnic Data Brno je z roku 2015 a není použita jako aktuální podklad.

## Prověřené datové vrstvy Data.Brno

- **Podlaží budov:** [Průzkum budov v Brně (2018–2020)](https://gis.brno.cz/ags1/rest/services/Hosted/KAM_pruzkum_budov_OD_WGS_Projekt/FeatureServer/0) obsahuje přímé `npodl`; v načtené vrstvě bylo 127 601 záznamů s vyplněnou hodnotou. Je vhodnější pro počet pater než přepočet výšky.
- **Počet obyvatel:** [ODAE_T_ROB](https://gis.brno.cz/ags1/rest/services/ODAE/ODAE_T_ROB/FeatureServer/0) obsahuje adresní body s `count_vek` a `agregace`; položka Data.Brno uvádí stav k 31. 12. 2025. Celkový součet vrstvy je 404 296. Záznamy s agregací `ano` zahrnují 36 218 osob v 1 346 anonymizovaných buňkách; zbývajících 22 149 neagregovaných záznamů má součet 368 078. Neagregované body se ve výpočtu zachovávají v původní poloze a skládají do 50 × 50 m gridu pro zobrazení. Počty pod 3 zůstávají anonymizované do zdrojových buněk 250 × 250 m; zůstávají zahrnuty do plošného odhadu populace v hranici, ale v gradientu adresních bodů se nezobrazují jako přesné body. Metadata vrstvy současně uvádějí rok 2024, takže přesný referenční rok je třeba potvrdit u správce dat.
- **Sociální služby:** [Sociální služby Data.Brno](https://data.brno.cz/datasets/59fd0ba6656043ae9f8fd581e691599e/explore) obsahují 259 bodových záznamů, rozlišených podle druhu služby; město uvádí aktualizaci minimálně jednou ročně a licenci CC BY. Mapa seskupuje záznamy podle kódu adresy do 155 lokalit (u čtyř záznamů bez kódu adresy používá název a polohu), aby se více služeb v jednom místě nezapočítávalo jako opakované zařízení. V 13 záznamech byly v popisu nalezeny hodnoty lůžek; součet evidovaných kapacit domovů pro seniory a domovů se zvláštním režimem je 1 906 lůžek. Jde o jmenovitou kapacitu uvedenou v textovém poli, nikoli o aktuální volná lůžka; obsazenost zdroj neposkytuje.
- **Zdravotnická zařízení a lůžka:** [Mapa přístupnosti – Budovy](https://services6.arcgis.com/fUWVlHWZNxUvTUh8/arcgis/rest/services/mapa_pristupnosti_budovy/FeatureServer/0) zahrnuje 85 záznamů zdravotnických pracovišť s číslem zařízení a podrobnými údaji o přístupnosti, ale neobsahuje pole s počtem lůžek; metadata uvádějí aktualizaci jednou za tři roky. Vyhledání v katalogu Data.Brno nenašlo samostatnou vrstvu s kapacitou nemocničních lůžek. Proto z ní žádná nemocniční kapacita ani volná lůžka odvozena nejsou.
- **Školy a školky:** [MŠ Data.Brno](https://services6.arcgis.com/fUWVlHWZNxUvTUh8/arcgis/rest/services/skolky/FeatureServer/0) (135 bodů) a [ZŠ Data.Brno](https://services6.arcgis.com/fUWVlHWZNxUvTUh8/arcgis/rest/services/skoly/FeatureServer/0) (64 bodů) doplňují chybějící polohy. Kapacity dodává uživatelský `Skoly.csv` v kořeni projektu, omezený na Brno a typy A00/B00; párování využívá RÚIAN, adresu a název. Pokud se přímá kapacita nenajde, mapa použije průměr nejvýše tří nejbližších známých kapacit stejného typu a hodnotu jasně označí jako odhad. U ZŠ není dostupná kapacita rozdělená mezi stupně, a proto se stejná hodnota může zobrazit u obou.
- **Typ zástavby:** [Městská zástavba](https://services6.arcgis.com/fUWVlHWZNxUvTUh8/arcgis/rest/services/M%C4%9Bstsk%C3%A1_z%C3%A1stavba/FeatureServer/0) je polygonová vrstva se šesti hodnotami `charakter`: historické centrum, vnitřní centrum, širší centrum, vilové čtvrtě, sídliště a příměstská zástavba. Mapa zachovává původní typy a přidává orientační rozdělení obyvatel podle polohy adresních bodů. Anonymizovaná data se odvozují pouze z jejich původních 250m buněk.
- **Retenční nádrže:** [Nádrže Data.Brno](https://services6.arcgis.com/fUWVlHWZNxUvTUh8/arcgis/rest/services/Nadrze/FeatureServer/0) obsahují 131 bodových záznamů s objemem, účelem, rokem a adresou. Jde o městskou dotační evidenci, nikoli úplný registr všech retenčních nádrží; mapa zobrazuje jen záznamy uvnitř vybrané hranice.
- **BrnoCare:** [aplikace BrnoCare](https://data.brno.cz/apps/a4eaeceea1f44f49ad36eac41dbdcbc2/explore) vznikla v soutěži BSEC 2026 a její katalog uvádí tři studentské autory. Frontend načítá data z vlastního Supabase; v dostupném popisu není dohledatelná garantovaná metodika, úplnost ani aktualizace registru. Je užitečná k orientaci v ordinacích, ale není vhodnější než NRPZS pro ověřené pracoviště a odbornost a neposkytuje ověřenou kapacitu či volná místa. NRPZS proto zůstává primárním zdrojem poskytovatelů a oborů.
- **Alternativní BUG grid:** [BUG – obyvatelstvo](https://services6.arcgis.com/fUWVlHWZNxUvTUh8/arcgis/rest/services/BUG/FeatureServer/0) používá buňky 250 × 250 m a atribut `SUMOBOB`. Je prostorově jemný, ale jeho rok je nutné ověřit; související BUG analýzy uvádějí sčítání 2011.
- **Obecní populace:** [Hustota zalidnění 2010–2024](https://services6.arcgis.com/fUWVlHWZNxUvTUh8/arcgis/rest/services/Hustota_zalidnění_2010_2024/FeatureServer/7) obsahuje 184 obcí BMO. Je použitelná pro obecní srovnání, ne pro přesné součty libovolných malých území uvnitř Brna.
- **Parkování:** [rezidentní zóny](https://services6.arcgis.com/fUWVlHWZNxUvTUh8/arcgis/rest/services/parkovaci_oblasti/FeatureServer/0) (84 polygonů) a [návštěvnické zóny](https://services6.arcgis.com/fUWVlHWZNxUvTUh8/arcgis/rest/services/parkovaci_navstevnicke_zony/FeatureServer/0) (73 polygonů) popisují regulaci, nikoli počet stání. [Živá obsazenost parkovišť](https://services6.arcgis.com/fUWVlHWZNxUvTUh8/arcgis/rest/services/carparks_live1/FeatureServer/0) poskytuje kapacitu a volná místa jen pro 8 lokalit.
- **Další kandidáti:** [pracovní místa v gridu 2018](https://gis.brno.cz/ags1/rest/services/Hosted/KAM_Pocet_pracovnich_mist_grid/FeatureServer/0) (7 757 polygonů s `pocet_pm`), [ZŠ spádovost](https://services6.arcgis.com/fUWVlHWZNxUvTUh8/arcgis/rest/services/zakladni_skoly_spadovost/FeatureServer/0) (bodová vrstva škol, nikoli hranice obvodů), [MČ dle škol](https://services6.arcgis.com/fUWVlHWZNxUvTUh8/arcgis/rest/services/MC_dle_skol/FeatureServer/0) (29 polygonů městských částí, nikoli jednotlivé školské spádové obvody) a [zastávky MHD](https://services6.arcgis.com/fUWVlHWZNxUvTUh8/arcgis/rest/services/stops/FeatureServer/0). Pracovní místa jsou z roku 2018; při použití je třeba zachovat jejich období. Z ověřených polygonů zatím nelze spolehlivě odvodit počet obyvatel ve spádové oblasti konkrétní školy.

- **Přímé katalogové zdroje škol:** [Sídla mateřských škol](https://data.brno.cz/datasets/df593d71d0a344838732bec65a7d84a4_0/explore) a [sídla základních škol](https://data.brno.cz/datasets/fa7d13f5ad064ddc8c714a825c4e32c5_0/explore) jsou zdroje požadované pro doplnění poloh. Jejich ArcGIS služby mají `serviceItemId` odpovídající ID katalogových položek a jsou načítány do mapy; katalogy zahrnují školy zřizované městem, nikoli nutně všechny školy v Brně.

## Jak vznikne věrohodný odhad kapacity a rezervy

Nezaměňovat tyto údaje:

1. **Existence** – OSM bod nebo registr potvrzuje, že se v místě může nacházet zařízení.
2. **Kapacita** – registr, provozovatel nebo ověřený údaj zařízení stanoví počet míst, lůžek, ordinací, sedadel či jinou odpovídající jednotku.
3. **Využití** – aktuální obsazenost, počet pacientů/žáků/uživatelů nebo doložený provozní výkon je samostatný údaj a z mapového podkladu se neodvozuje.
4. **Rezerva započtená v hlavní aplikaci** – vychází z plné předané kapacity a samostatného limitu hlavní aplikace; mapa ji sama nekrátí podle obsazenosti ani procentem.

**Model této aplikace:** mapa předává doloženou nebo metodicky odhadnutou plnou hodnotu v poli `capacity`. Hlavní aplikace následně určuje započtený podíl parametrem **Maximální % vyčerpání kapacity rezerv ve spádové oblasti**.

Celostátní průměr sám o sobě neříká kapacitu konkrétního zařízení. Srovnávací odhady se proto počítají jen podle stejného druhu zařízení, jednotky a relevantní cílové skupiny; uvádí se zdroj, metoda a pokrytí dat. Nepřenášet průměr jednoho oboru na jiný.

Příklady vhodného postupu:

- **Školy a školská zařízení:** mapa u prostorově spárovaných škol zobrazuje přímou kapacitu z `Skoly.csv`/`SkolyAMista.csv` nebo ověřený internetový údaj; jinak ji odhaduje z nejvýše tří nejbližších známých kapacit stejného typu. U neurčeného stupně ZŠ se kapacita rozdělí v poměru 5/9 a 4/9, pokud zdroj výslovně neuvádí ročníky.
- **Zdravotnictví:** NRPZS/NZIP pomáhá určit poskytovatele, obor a pracoviště, nikoli kapacitu nebo počet pacientů. Bez srovnatelného údaje ÚZIS/pojišťovny nebo potvrzení poskytovatele zůstane kapacita neznámá; samotnou plochu ordinace nelze převést na počet registrovaných pacientů bez kalibrovaného a citovaného vztahu.
- **Sociální služby:** Data.Brno poskytuje lokalitu a druh služby a u části pobytových zařízení také slovně popsaný počet lůžek. Chybějící údaje se doplňují doloženým internetovým údajem nebo odhadem nejvýše tří nejbližších zařízení stejného typu, včetně zařízení mimo vybranou hranici. Nízkoprahové, denní a ostatní ambulantní služby se vykazují jako počet objektů (`ks`).
- **Parky, hřiště a veřejná prostranství:** spočítat ověřenou geometrii a porovnat ji s relevantním standardem a obyvatelstvem.
- **Kultura, maloobchod, úřady a pošta:** využít doloženou plochu, počet sedadel, zaměstnanců či skutečný počet obsloužených návštěv; odhad z půdorysu připustit až po lokální kalibraci.
- **Parkování, doprava a technické sítě:** potřebná jsou stání, jízdní řády a vozidlové kapacity, objemy, průtoky či vyjádření správců. Samotné body OSM kapacitu těchto sítí neurčí.

Každý budoucí benchmark má mít evidenci: `typ zařízení`, `jednotka`, `hodnota`, `statistika`, `rok`, `územní úroveň`, `jmenovatel`, `zdroj`, `datum stažení`, `metodika`, `pokrytí` a `nejistota`. Dokud položka tuto evidenci nemá, automatizace má vrátit `null` a vysvětlení.

## Doporučené pořadí dalších kroků

1. Dodat skutečný GPX a ověřit, že jeho body tvoří zamýšlený obrys (ne trasu nebo více oddělených polygonů).
2. Zkontrolovat OSM kandidáty na vzorku území, zejména duplicitní uzly/budovy a chybějící obory.
3. Pro každou skupinu vybrat a stáhnout oficiální registr/statistiku; u každého zdroje ověřit licenci, aktualizaci, identifikátory a zda obsahuje skutečnou kapacitu i využití.
4. Nejdřív kalibrovat několik dobře podložených kategorií. Zbytek ponechat jako „není dostupný údaj“, nikoli extrapolovat zdravotnický poměr na školu, park nebo obchod.
5. Teprve po odsouhlasení zdrojů a výpočtů přidat lokální rozhraní pro nahrání GPX.

Google Maps/Mapy.cz a další komerční mapy mohou být ručním zdrojem ověření, ale jejich stránky se nebudou automaticky scrapovat. Mohlo by to porušovat podmínky, přinést poplatky nebo neprůhledné výsledky. Případná AI může později navrhnout klasifikaci nejasného záznamu, ale musí vrátit citované podklady a nesmí sama vymýšlet kapacitu.

## Zdroje a jejich role

- [OpenStreetMap – Overpass API](https://wiki.openstreetmap.org/wiki/Overpass_API) a [Overpass QL](https://wiki.openstreetmap.org/wiki/Overpass_API/Overpass_QL): prostorové vyhledání objektů a tagů. OSM je komunitní mapa, nikoli registr kapacit; zachovat atribuci a respektovat dostupnost veřejného endpointu.
- [NRPZS – ÚZIS ČR](https://nrpzs.uzis.cz/): registr poskytovatelů zdravotních služeb; jeho popis uvádí profily a rozsah péče, nikoli kapacitu pracoviště.
- [NZIP – mapa místní dostupnosti zdravotní péče](https://www.nzip.cz/vyhledavaci-mapy): orientace a kontrola typů zdravotnických pracovišť.
- [ISV – rejstřík škol a školských zařízení](https://isv.gov.cz/rssz/) a [JakouŠkolu.cz – Jihomoravský kraj](https://jakouskolu.cz/schools/jihomoravsky-kraj): ISV dodává maximální registrované kapacity; JakouŠkolu.cz poskytuje aktuální počty zapsaných dětí a žáků, ne maximální kapacitu.
- [RÚIAN / ČÚZK](https://cuzk.gov.cz/ruian/RUIAN.aspx) a [Veřejný dálkový přístup](https://vdp.cuzk.cz/): adresy a územní identifikace; nejde o zdroj provozní kapacity.
- [MPSV – Registr poskytovatelů sociálních služeb](https://data.mpsv.cz/od/soubory/rpss/rpss.json) a [OMI OSP Data.Brno](https://data.brno.cz/datasets/59fd0ba6656043ae9f8fd581e691599e/explore): MPSV dodává evidované kapacity v jednotkách lůžka, klienti, kontakty nebo intervence; OMI OSP dodává aktuální brněnské lokality a vazby na ID služby. Mapové kapacity se používají jen v jednotkách odpovídajících danému druhu služby.
