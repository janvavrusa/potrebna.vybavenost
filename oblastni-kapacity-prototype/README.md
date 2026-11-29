# Prototyp místní inventury vybavenosti

Samostatný, bezplatný a zatím pouze příkazový prototyp. Nemění hlavní aplikaci. Jeho inventář je snímek všech **64 karet** zobrazených v jejím katalogu dne 28. 11. 2026; zahrnuje i rezervní scénáře, technickou infrastrukturu a uživatelské položky, takže nejde o 64 různých fyzických druhů budov. V katalogu je také zachována duplicitní položka „Zubní lékařství (skupina 1)“ pod technickou infrastrukturou; označil jsem ji k revizi, ne k automatickému sčítání. Seznam pro Excel je v [equipment_catalog.csv](./equipment_catalog.csv), jeho kanonická data pro prototyp v [equipment_catalog.json](./equipment_catalog.json).

## Reálný report pro export.gpx

Do live reportu [export-report-live.json](./export-report-live.json) se načetl soubor `../export.gpx`, validní obrys o rozloze přibližně 362 948 m². Dnešní živý dotaz přes Overpass API použil buffer 1 km:

Vizuální overlay je dostupný v [export-map.html](./export-map.html); vytvoří se příkazem `python render_map.py`.

- nalezeno 382 OSM kandidátů,
- 322 kandidátů zůstalo neklasifikovaných,
- 7 typů vybavenosti dostalo konkrétní kandidátní počet,
- kapacita i volná kapacita jsou `null`, protože OSM POI ani geometrie nepodloží skutečný provozní počet míst.

## Aktuální stav

- GPX parser ověřuje obrys, souřadnice, uzavření a samoprotínání.
- Bez `--fetch` pouze připraví dotaz a nic neposílá přes internet.
- S `--fetch` se souřadnice obrysu odešlou veřejné službě OpenStreetMap Overpass. Výchozí pěti-kilometrový buffer je jen široké vyhledávací okno: po odpovědi se kandidáti místně odfiltrují podle vzdálenosti od polygonu. Není to pěší ani dojezdový standard.
- Jednoznačně označené OSM tagy se vykazují jen jako kandidáti; obecné tagy (např. `healthcare=doctor`) zůstávají v samostatném počtu neklasifikovaných objektů a nepřiřadí se automaticky k odbornosti.
- Neodhaduje zatím kapacitu ani volnou rezervu. OSM počet bodů, název nebo půdorysnou geometrii samo o sobě nedokládá počet pacientů, míst, zákazníků ani aktuální vytížení.
- Soubor `export.gpx` je v kořenové složce aplikace a jeho reálný obrys byl ověřen i vizualizován.
- Live report byl propojen s exportem NRPZS ke dni 1. 11. 2026. Z 382 OSM kandidátů mělo 244 alespoň jednu blízkou vazbu; celkem jde o 541 vazeb k 28 unikátním místům. Potvrzují existenci a profil poskytované péče, nikoli volnou kapacitu.
- Zdravotnická pracoviště se na mapě zobrazují samostatnou značkou `N` na GPS souřadnicích z NRPZS. Vazba do 150 m pouze propojuje registr s OSM objektem pro kontrolu; souřadnice sousední zastávky, parkoviště nebo budovy se za polohu ordinace nevydávají. Pracoviště na stejné GPS pozici sdílejí značku a popup vypíše všechny poskytovatele.
- Parkovací vrstva obsahuje 149 OSM objektů. 18 osobních a 68 cyklomíst je převzato z přímého tagu `capacity=*`; 1417 osobních míst je pouze geometrický scénář z povrchových polygonů při 25 m²/stání a není oficiální kapacitou. 92 parkovacích objektů zůstává neznámých, zejména příčně podél ulice bez počtu nebo použitelných rozměrů.
- Školní registr ISV byl stažen jako export míst výkonu činnosti ke dni 28. 11. 2026. Export obsahuje pole `Kapacita`, typ zařízení a kód RÚIAN. Vazby se vytvářejí jen přes RÚIAN nebo přesnou adresu. Jídelny a výdejny nejsou započítány do kapacity škol. Volná kapacita zůstává neznámá bez počtu skutečně využitých míst.
- Mapa obsahuje dynamický pravý výpis všech 64 položek s hledáním a filtrem kategorií. Vedle položky je přepočtená dostupná OSM/registr scénářová kapacita a rezervní sloupec; nezjištěné hodnoty se zobrazují jako `neznamá`, nikoli jako nula.
- Mapa používá světlý šedý OpenStreetMap podklad, skupinové barvy a tvary hlavní aplikace, P/T značky pro parkování a techniku, černé tvary pro nepřiřazené OSM kandidáty a samostatné značky `N` pro zdravotnická pracoviště z NRPZS.
- HTML report vystavuje `window.inventoryAppBridge` s hranicí, nalezenými prvky, katalogem a exportem JSON. Pozdější integrace může přes něj pushovat ověřené kapacity do hlavní aplikace; vlastní body a úpravu hranice lze přidat jako samostatnou vrstvu bez změny inventáře.
- Export [inventory-estimates.csv](./inventory-estimates.csv) obsahuje všech 64 položek, OSM kandidátní počet, odhadnutou kapacitu, metodiku a rezervu. Rezerva je u všech položek prázdná, dokud není ověřené využití či obsazenost.
- Kapacitní odhad využívá nejvyšší jistotu: nejprve oficiální registr a explicitní OSM jednotky (`capacity`, `seats`, `beds`, `places`, `rooms`), poté pouze geometrický scénář, například u povrchového parkování. Celostátní průměr se nepoužívá jako míra volné kapacity. Volná rezerva je definována jako ověřená kapacita minus ověřené využití/obsazenost a zůstává neznámá, dokud takový údaj není dostupný.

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

## Jak vznikne věrohodný odhad kapacity a rezervy

Nezaměňovat tyto údaje:

1. **Existence** – OSM bod nebo registr potvrzuje, že se v místě může nacházet zařízení.
2. **Jmenovitá kapacita** – registr, provozovatel nebo ověřený údaj zařízení stanoví počet míst, lůžek, ordinací, sedadel či jinou odpovídající jednotku.
3. **Využití** – aktuální obsazenost, počet pacientů/žáků/uživatelů nebo doložený provozní výkon.
4. **Volná kapacita** – lze ji vypočítat jen při srovnatelné jednotce a období: doložená kapacita minus doložené využití. Není-li využití známé, výsledek je **neznámý**, nikoli nula ani počet míst odvozený z počtu bodů.

Celostátní průměr sám o sobě neříká, kolik je volných míst v konkrétním okolí. Jakmile budou ověřené datové sady, benchmarky se mají počítat samostatně podle typu zařízení, velikostní třídy, období a správného jmenovatele. Uvádět medián a interval (např. kvartily), datum, zdroj, definici kapacity a pokrytí dat; nepřenášet průměr jednoho oboru na jiný. Výsledkem může být pouze **scénářový odhad** s nejistotou, dokud není místní využití ověřeno.

Příklady vhodného postupu:

- **Školy a školská zařízení:** ověřit pracoviště v aktuálním rejstříku, zapsanou kapacitu a skutečný počet žáků ve stejném školním roce. Zapsané maximum bez aktuálního počtu žáků není volná kapacita.
- **Zdravotnictví:** NRPZS/NZIP pomáhá určit poskytovatele, obor a pracoviště. Veřejná mapa ani tři nalezené ordinace ale nedokládají počet pacientů ani volná místa. Bez srovnatelného údaje ÚZIS/pojišťovny nebo potvrzení poskytovatele zůstane volná kapacita neznámá; samotnou plochu ordinace nelze převést na počet registrovaných pacientů bez kalibrovaného a citovaného vztahu.
- **Sociální služby:** ověřit druh služby, cílovou skupinu, registrovanou kapacitu a obsazenost k témuž datu. Není-li obsazenost veřejná, uvést jen registrovanou kapacitu, ne rezervu.
- **Parky, hřiště a veřejná prostranství:** spočítat ověřenou geometrii a porovnat s relevantním standardem a obyvatelstvem. Plocha není „volná kapacita“ bez definice provozního ukazatele.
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
- [NRPZS – ÚZIS ČR](https://nrpzs.uzis.cz/): registr poskytovatelů zdravotních služeb; jeho popis uvádí profily a rozsah péče, neznamená automaticky dostupnost vytížení či volné kapacity.
- [NZIP – mapa místní dostupnosti zdravotní péče](https://www.nzip.cz/vyhledavaci-mapy): orientace a kontrola typů zdravotnických pracovišť.
- [ISV – rejstřík škol a školských zařízení](https://isv.gov.cz/rssz/): ověřit současné datové výstupy a konkrétní pole kapacit před automatickým propojením.
- [RÚIAN / ČÚZK](https://cuzk.gov.cz/ruian/RUIAN.aspx) a [Veřejný dálkový přístup](https://vdp.cuzk.cz/): adresy a územní identifikace; nejde o zdroj provozní kapacity.
- MPSV, ČSÚ, správci sítí, obce a provozovatelé: do prototypu se připojí až po ověření aktuálních otevřených dat, licencí, jednotek a pokrytí. Zatím z nich nejsou převzata žádná čísla.
