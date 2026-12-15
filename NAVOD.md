# Návod k používání aplikace Vybavenost území

## Interaktivní průvodce

V horní liště klikněte na **Spustit návod**. Jednotlivá okénka vás provedou načtením sešitu, vyplněním a kontrolou vstupů, výběrem vybavenosti, úpravou výpočtu, ověřením okolní kapacity, mapovou analýzou a dalším krokem vážení. Můžete během čtení pracovat i se zvýrazněnou částí aplikace. Tlačítky **Zpět** a **Další** postupujete ručně; poslední krok lze dokončit tlačítkem **Dokončit** nebo kdykoli zavřít **Ukončit návod**. Fungují také šipky vlevo/vpravo a klávesa Escape. Zvýrazněná oblast se při postupu posune do zobrazení a potřebné výpočetní části se dočasně rozbalí; po ukončení se vrátí jejich původní stav rozbalení.

## Režimy aplikace

Tlačítkem **Režim** v horní liště zvolíte, kolik toho aplikace ukáže. Každý režim má vlastní krátký návod.

- **Základní**: úplně všechno.
- **Zjednodušený**: pár vstupů, výsledek a cena. Pro první seznámení a pro veřejnost.
- **Urbanista**: počty budov, kapacity, plochy, pozemky a docházka pro návrh. Ceny v tomto režimu nejsou nikde.
- **Stavební úřad**: povinnosti ze zákona i doporučení MMR a ÚÚR, s výpočtem a zdrojem. Samotné zákonné minimum potřebu území nepokryje.
- **Developer**: co projekt musí zajistit, co se po něm může chtít a kolik to stojí.
- **Samospráva**: co území chybí a co chtít po stavebníkovi.
- **Analytik**: všechna data, předpoklady a výpočty.

Režim jen skrývá části obrazovky. Zadané hodnoty, výpočet ani výběr k realizaci nemění. Nad parametry projektu je popis zvoleného režimu a po rozbalení seznam všeho, co skrývá.

## Cenová mapa

Tlačítko **Cenová mapa** v horní liště otevře mapu Brna a okresu Brno-venkov. Aplikace na každé místo postaví stejný projekt, zjistí, co mu nabídne okolí, a ukáže, kolik procent plánu je splněno a kolik by stálo doplnit zbytek. Počítá se jen na vašem počítači, první mapa trvá asi 20 sekund.

**Co mapa počítá.** Přebírá to, co máte v aplikaci vybrané k realizaci:

- vyberete-li jen školy podle MMR, uvidíte mapu splnění škol,
- vyberete-li celé Povinné ze zákona, uvidíte, jak si území vede v zákonných povinnostech,
- když není vybrané nic, vezme se celý cíl nastavený v Přehledu projektu (zákon, MMR, nadstandard nebo ÚÚR).

Ceny, normy a počet obyvatel bere mapa také z aplikace. Je-li v aplikaci zvolené **Současné území**, nových obyvatel je 0 a mapa ukazuje pohled **Dnešní obyvatelé**: kolik procent plánu mají lidé, kteří tu už bydlí, v okolí domova. Ceny se v tom případě nepočítají, protože se nic nového nestaví; jiný počet obyvatel jde zadat v okénku Výběr. Po změně výběru stačí mapu znovu otevřít. Položky, které se staví vždy s projektem (například parkování), jsou jen v částce, do procent splnění se nepočítají.

Vpravo dole je pět tlačítek. Každé otevře okénko, druhým klepnutím ho zavřete:

- **Výběr**: co mapa počítá, kolik přibude obyvatel a pravidlo, podle kterého se každá položka posuzuje. Políčka **Ukázat jen část** jen filtrují hotový výpočet, třeba školství a zdravotnictví dohromady. Přepnou se hned a výběr v aplikaci nezmění.
- **Grafy**: kolik dnešních obyvatel má kolik procent plánu a pořadí skupin a položek od nejlepší po nejhorší. Klepnutím na sloupec uvidíte, kde tito lidé bydlí, druhým se mapa vrátí.
- **Uložit**: uložené mapy si pamatují výsledek, území i barvy. Zapnete-li **Sjednotit styl**, otevřou se v barvách, které máte nastavené vy. Otevřete tu i soubor mapy z jiného počítače.
- **Export**: mapa jako PDF, PNG nebo JPG (i s průhledným pozadím, grafem a pořadím), graf obyvatel, tabulka území a soubor mapy,
- **Nastavení vykreslování** (ozubené kolečko): barvy, jejich rozsah a detail, popsané níže.

**Dynamický vyhledávač území** vpravo nahoře otevřete a sbalíte tlačítkem + a −. Otevřený sahá až dolů a otevřená okénka se odsunou doleva vedle něj. Vyhledáte v něm obec, část Brna nebo adresu, zvolíte Brno-město, Brno a okolní obce nebo Brno-venkov a uvidíte pořadí území od nejlepšího po nejhorší. Klepnutím v pořadí se mapa na území vycentruje a izoluje ho, druhým klepnutím se vrátí. V zaměřeném území se barvy roztáhnou mezi jeho nejlepší a nejhorší místo, aby byly vidět rozdíly. Skutečné hodnoty jsou v číslech pod barevným pruhem vlevo dole.

V **Nastavení vykreslování** najdete:

- **barvy**: body na pruhu posouváte tažením, tlačítko **+** přidá bod vedle vybraného, **−** vybraný odebere. Klepnutím na políčko s barvou otevřete výběr, druhým klepnutím nebo klepnutím vedle ho zavřete,
- **přizpůsobit barvy**: začátek a konec barev se napasuje na nejlepší a nejhorší místo ve **viditelné mapě**, v **označené oblasti** (kam jste klepli nebo co jste vyhledali) nebo ve **zvoleném území** z vyhledávače. Vaše barvy zůstanou, změní se čísla pod nimi. **Automaticky** vrátí původní chování,
- **co mapa ukazuje**: splnění plánu, chybějící vybavení v Kč, částku na obyvatele, normalizovanou mapu, kterou vysvětluje otazník, nebo dnešní obyvatele,
- **vzhled**: rozmazání, počet odstínů a okolí zástavby,
- **detail**: velikost jednoho pole od 25 do 200 metrů.

Barevné měřítko vlevo dole jde vždy od menšího čísla vlevo k většímu vpravo.

Ikona vrstev vlevo zapíná **územní plán Brna** (přepínač Návrh nového ÚP / Dosavadní ÚP volí jen, který plán Brna se kreslí), hranice, názvy a podklad. Podkladu nastavíte krytí, sytost, inverzi a zabarvení. Výsledek jde omezit na plochy pro bydlení nebo jen na plochy pro novou výstavbu. Kliknutím do mapy otevřete bublinu s tím, co na místě chybí a kolik to stojí.

**Vlastní vrstvy.** V nabídce vrstev přidáte jako vrstvu mapu, která je právě vidět, nebo kteroukoli uloženou mapu (u uložené mapy to umí i tlačítko s vrstvami na její kartě). Každá vrstva má vlastní kolečko s krytím, barvami a tlačítky Uložit jako mapu a Odebrat vrstvu. Jsou-li vrstvy aspoň dvě, objeví se **Spojit vrstvy**: zvolíte první vrstvu, operaci a druhou vrstvu. Počítá se s polohou na barevné škále (0 = nejlepší místo, 100 = nejhorší). Zesvětlit vezme lepší z obou, takže tmavé zůstane jen tam, kde nefunguje ani jedna metodika; Ztmavit vezme horší, takže světlé zůstane jen tam, kde fungují obě. Konjunkce ukáže místa špatná v obou, disjunkce místa špatná aspoň v jedné, Odečíst kde je první horší než druhá. Výsledek je nová vrstva, kterou lze uložit a dál spojovat.

Co mapa neumí: územní plán je v otevřených datech jen pro Brno a jen jako obrázek, ze kterého se plochy rozpoznávají podle barvy. Jde o návrh nového plánu, závazné znění ověřte na úřadě. Ostatní obce se proto ukazují celé. Částka nezahrnuje ceny pozemků a sítí. U části zařízení metodika vzdálenost nestanoví a aplikace používá odhad, v seznamu položek je to napsané. Je to odhad pro porovnání míst, ne rozpočet.

## Vzorová místa

Tlačítko **Vzorová místa** v horní liště otevře pět skutečných míst s hotovou analýzou:

- **Kamechy**: sídliště, kterému přibude 2 500 lidí. Vše chybějící je už vybrané k realizaci.
- **Brno-střed**: centrum velkého města, dnešní stav.
- **Šlapanice**: menší město před výstavbou pro 1 200 lidí.
- **Rozdrojovice**: vesnice u Brna, dnešní stav.
- **Modřice**: ukázka, kde výsledek nesedí a proč.

Nad parametry se objeví lišta s body, kterých si máte všimnout. Kliknutím na bod otevřete výpočet položky. Mapa se přesune na vybrané místo a analýzu spustí znovu, k tomu je potřeba internet. Ukázku můžete volně měnit. Vaše práce zůstane odložená v tomto prohlížeči, vrátí ji tlačítko **Vrátit můj projekt**; úpravy ukázky se tím zahodí, pokud je předtím neuložíte přes **Export Excel**.

Stejná místa jsou i jako Excel projekty ve složce `vzorova-mista`. Otevřete je tlačítkem **Import**.

## 1. Otevření a načtení dat

Otevřete `index.html` v aktuálním prohlížeči. Aplikace se pokusí načíst výchozí pracovní sešit umístěný vedle stránky. Když v prohlížeči ještě nemáte vlastní projekt, nahraje se i hotová analýza sídliště Kamechy v Brně. Prázdný projekt založíte tlačítkem **Nový projekt**. Pokud sešit nenačte nebo chcete použít jiný, klikněte na **Import** a vyberte soubor `.xlsx`, `.xls` nebo `.xlsm`; soubor lze také přetáhnout na oblast Importu.

Po načtení zkontrolujte název sešitu a stav v horní liště. Pod úvodem je pruh se jménem souboru, časem poslední změny a počty položek, pravidel a vstupů. **Podrobnosti** ho rozbalí: kdy soubor vznikl, kdy jste na něm pracovali, kolik času a kolik hlášení chyb odešlo. Scénář se ukládá jen v tomto prohlížeči. Při chybě načtení vyberte sešit ručně.

## 2. Zadání projektu

Hlavní parametry jsou rozdělené do dvou částí vedle sebe: **Současné území** popisuje, co už stojí a kdo tu žije, **Nový development** popisuje, co se má postavit. Obě mají stejné skupiny ve stejném pořadí. Otazníček vedle názvu vysvětluje, co parametr znamená. Prázdné nebo volitelné hodnoty nevyplňujte odhadem, pokud je nemáte k dispozici.

- **Zastavěná plocha** jsou půdorysy dnešních budov. **Zastavitelná plocha** jsou pozemky, kde se teprve bude stavět. Nejde o stejný údaj a ve výpočtu se nezaměňují. Když zastavitelnou plochu nezadáte, aplikace ji odhadne z podlahové plochy, počtu podlaží a zastavění pozemku; odhad vidíte v prázdném poli.
- Zastavěnou plochu a délku i průměrnou šířku současných komunikací dopočítá mapa a nabídne je při přenosu. Potřebu vybavenosti nemění, slouží pro porovnání s návrhem.
- **Předpokládaná demografická křivka** určuje věkové složení nových obyvatel. Posunutí jednoho bodu zachová součet 100 % i poměr ostatních skupin. Pro jesle (0–3 roky) se počítá skupina 0–2 a třetina skupiny 3–5, pro věk 15–24 skupina 15–18 a šest let ze skupiny 19–64. Referenční křivky jsou celostátní údaje ČSÚ: věková struktura k 31. 12. 2025 a projekce na rok 2050.
- **Odvozené ukazatele** jsou dole v obou částech a dopočítávají se samy.
- **Započtení okolní kapacity** má každá část vlastní, viz kapitola 5.
- **Typ území (MMR)** má písmena A až D a řídí se velikostí obce: A od 10 000 obyvatel, B rozvojová obec do 10 000 obyvatel, C menší město nebo obec od 2 000 obyvatel, D ostatní. Aplikace ho navrhne podle zadané obce. **Kategorie centra (ÚÚR)** má písmena A až G a popisuje význam sídla pro okolí. Jsou to dvě různé klasifikace a stejné písmeno v nich neznamená totéž.
- Parametry, které patří jen k jednomu výpočtu, najdete přímo na jeho kartě v části **Ověřený stav v okolí a uživatelský návrh**: podíl bytových domů a dostupné bydlení 1b u zákonného rezidentního parkování, počet stání na byt a dům u doporučeného parkování, lůžka na jeden byt u domova pro seniory.

Současný počet obyvatel řešeného území, přírůstek projektu a obyvatelé spádových sídel mají v modelech odlišné role; aplikace je sčítá pouze tam, kde to příslušný výpočet vyžaduje. Obec či městskou část a typ území vyplňte podle skutečného místa záměru. Po změně vstupů se výsledky přepočítají. Přepínač denního/nočního režimu v horní liště se použije také v mapové analýze a vloženém vážicím okně; volba se ukládá v tomto prohlížeči.

**Obyvatelé okolních sídel** nemusíte zadávat. Prázdné pole se dopočítá podle polohy projektu: sečtou se obyvatelé sídel nižší kategorie, pro která je sídlo projektu nejbližším centrem, a projektu připadne podíl podle jeho velikosti. Vlastní číslo má vždy přednost. Data jsou připravená pro okresy Brno-město a Brno-venkov.

Vstupy sbalíte šipkou vpravo nahoře.

### Plán plnění a jeho cena

Pod vstupy je souhrn projektu: celková cena všeho vybraného k realizaci, podíl splněných potřeb, část krytá okolím a částka, která ještě chybí.

- **Cíl podle standardu** určuje, s čím se výběr porovnává. **Zákonné** obsahuje jen povinnosti, **MMR** k nim přidává doporučení, **Nadstandard** položky nad rámec a **Uživatelský** vlastní položky a rezervy. Každý další standard přebírá předchozí. **ÚÚR** je samostatný seznam podle kategorie centra osídlení; množství nestanoví, proto se bere ze stejné položky v aplikaci.
- Graf ukazuje po tematických skupinách potřebné a zajištěné náklady, nebo plnění v procentech. Modrá část je to, co kryje okolí. Kliknutím na sloupec otevřete skupinu ve výstupu.
- **Největší nedostatky** řadí položky podle chybějící částky. **Všechny** ukáže vše, co v území chybí; vybrané k realizaci mají zelený okraj. **Zbývá vybrat** nechá jen to, co ještě vybrané není. Kliknutím se otevře příslušná karta; s cílem ÚÚR přímo v seznamu metodiky ÚÚR.
- Přesná čísla jsou v části **Přehled v tabulce**.

Přehled sbalíte šipkou v jeho záhlaví.

### Metodika ÚÚR

Část **Doporučené podle ÚÚR** vychází z publikace *Centra osídlení České republiky* (MMR a ÚÚR, 2. vydání 2024). Sídla dělí podle počtu obyvatel na kategorie A až G a kapitola 5 říká, co má které centrum mít.

Aplikace kontroluje tři úrovně:

1. **Projekt** dostane kategorii podle počtu nových obyvatel. Tato vybavenost má být v docházce nebo dojezdu od projektu.
2. **Městská část nebo obec** se posuzuje celá i se spádovým okolím. Školám a sociálním službám se porovná kapacita z rejstříků s potřebou všech, kdo sem spádují, a projekt doplní nejvýš svůj díl.
3. U částí Brna se stejně zkontroluje **celé město** na doporučení A a B. U obcí mimo Brno je to jen informace s dojezdem do Brna.

Položky jsou stejné karty jako jinde, s množstvím, cenou a výběrem k realizaci. Splněné jsou zelené. Zařízení, která v aplikaci vlastní výpočet nemají (nemocnice, bazén, muzeum, stadion), mají cenu jen při posouzení podle kapacit.

Nastavení metodiky je ve vstupech ve skupině **Kategorizace sídel dle ÚÚR**. Ze seznamu se do ní dostanete odkazem **Změnit kategorii ve vstupech**. Nahoře jsou dva přepínače:

- **Přísnost metodiky ÚÚR.** *Podle seznamu* kontroluje to, co metodika opravdu říká: zařízení v sídle je, nebo není. *Podle kapacit a s cenou* je přísnější doplněk aplikace. Porovná velikost zařízení se všemi, komu slouží, a projektu spočítá jeho díl i s cenou.
- **Území pro metodiku ÚÚR** je jen u částí Brna. *Městská část* hledá místně. *Celé Brno* je doslovný výklad, protože metodika hodnotí sídla, a tím je celá obec.

Kapacity se berou z oficiálních registrů a patří k celému vybranému území, ne k jednomu domu. U domovů pro seniory registr vede lůžka, aplikace je převádí na byty (v základu 1,5 lůžka na byt) a ukazuje obojí. Byty v domech s pečovatelskou službou žádný registr nevede, proto v součtu chybí.

Pod nimi je kategorie sídla a část **Kdo odkud čerpá**. Ukazuje, která kategorie smí využít vybavenost které jiné a do kolika minut. Mapa vedle totéž ukáže na skutečných sídlech.

Vybavenost sídla se hledá na celém jeho území uvnitř hranice z RÚIAN. Kde se hledalo, ukazuje na kartě část **Doložení**. Shrnutí za celé sídlo je sbalené nad seznamem pod **Vyhodnocení**.

Kliknutí na **název** karty vás přenese ke zdrojové položce s celým výpočtem. Když ji zavřete, vrátíte se zpátky. Kliknutí jinam na kartu ji rozbalí na místě.

**Kategorie sídla** se určí automaticky: sídlo musí mít dost obyvatel a aspoň polovinu zařízení své úrovně. Pokles počtu obyvatel o nejvýš 10 % pod hranici nevadí, pokud má sídlo tři čtvrtiny zařízení. Oba podíly jsou pravidlo aplikace, metodika přesné číslo neuvádí. Přepínačem můžete zvolit jinou kategorii; závazně ji u center E až G určuje kraj.

Seznam **Položky MMR, které ÚÚR pro tento projekt nežádá** ukazuje, kde se obě metodiky rozcházejí.

**Doporučené komerční vybavení** (obchody, restaurace, ubytování, služby, banky) má při posouzení podle kapacit odhad velikosti i ceny, při posouzení podle seznamu cenu nulovou. Splněné je až to, co najde analýza území v mapě, proto ji nejdřív spusťte a přeneste tlačítkem Propíš do aplikace. Když vyberete celý sloupec ÚÚR, vybere se i komerční vybavení.

Dvě položky jsou odhad, protože je žádná databáze nevede:

- **Zóna obchodu a služeb** je aspoň 10 provozoven do 50 metrů od sebe nebo v jednom objektu, z toho nejméně 4 obchody.
- **Hlavní pobočka** je u banky nebo pojišťovny s nejméně třemi pobočkami ta nejblíž centru Brna. K tomu se počítají firmy, které mají v Brně sídlo.

### Docházka, dojezd a lékaři

- **Počet míst v docházce** je nejmenší počet, při kterém má každý obytný dům zařízení v dosahu. Po přenosu z mapy se počítá se skutečnými domy, cestami a zařízeními, která už stojí. Bez mapy se domy rozloží rovnoměrně po zadané ploše.
- **Dojezd** ukazuje nejbližší skutečné zařízení, čas autem a hromadnou dopravou a limit. Měří se z nejhustěji obydleného místa sídla. U jednotek požární ochrany se počítá s průměrnou rychlostí 50 km/h a časem na výjezd.
- **Lékaři** se porovnávají s průměrnou sítí VZP. Na kartě zvolíte průměr státu, kraje nebo okresu. Doplnit se má to menší: kolik chybí celému území do průměru, nebo průměr na nové obyvatele.
- **Stanoviště odpadu** musí pojmout nádoby pro lidi, kteří k němu chodí, nejméně čtyři. Z počtu nádob vychází plocha a cena.

## 3. Hledání a filtrování vybavenosti

- V levém panelu procházejte tematické skupiny; šipkou skupinu rozbalíte nebo sbalíte.
- Do vyhledávacího pole napište název, kód nebo zdroj.
- Kliknutím na název skupiny omezíte výstup na její položky. Kliknutím znovu filtr zrušíte. Ve výstupu se přitom otevřou části, které skupinu obsahují, a ostatní se zavřou. Bez výběru jsou všechny části sbalené.
- Kliknutím na název konkrétní položky zobrazíte její související výstupy; dalším kliknutím se vrátíte k širšímu výběru.
- Přepínač **Skrýt nerealizované** ponechá ve výsledcích i levém katalogu jen položky označené k realizaci. V levém seznamu se skryjí také tematické skupiny, ve kterých nezůstala žádná vybraná položka. Přepínač nemění výběr ani obsah scénáře; vypnutím se seznamy znovu zobrazí celé.

Výstup je rozdělen na zákonné/povinné položky, doporučení MMR, technickou infrastrukturu, rezervy, další kontroly a samostatné propočty Brněnské vyhlášky. Zařazení ve výstupu samo o sobě neznamená, že je nutné položku postavit.

## 4. Výběr realizací a čtení výsledků

Vedle nadpisu **Metoda plnění** je tlačítko **Vybrat vše**. Když je něco vybrané, změní se na **Zrušit výběr**. **Export Excel** ve stejném řádku stáhne rozpočet, viz část 7.

Barevné tlačítko u karty nebo políčko v katalogu označuje, zda má být položka zahrnuta do záměru. Výběr je uživatelský scénář; nerozhoduje o právní povinnosti. Pokud se stejná položka zobrazuje v zákonné i doporučené části, výběr každého standardu je nezávislý: kapacita ani cena druhé varianty se automaticky nevybere. Když vyberete celou skupinu nebo část výstupu a potom změníte hlavní parametry, výběr se sám upraví: nové položky se přidají a ty, které už nejsou potřeba, se odeberou. Položka, kterou jste odebrali ručně, se zpátky nepřidá. Výběr hromadně pro skupinu nebo část výstupu používejte jen po kontrole, co obsahuje. Tlačítko nad katalogem označí všechny položky, jen když žádná označená není; jinak nejdřív zruší celý výběr.

Kliknutím na kartu ji rozbalte. V souhrnu uvidíte modelovanou potřebu a případné orientační náklady. Uvnitř karty:

1. přečtěte stručný popis a výsledky;
2. otevřete **Výpočet / jak jsme k výsledku došli**;
3. zkontrolujte použité vstupy, mezikroky, jednotky a zdroje;
4. podle potřeby upravte dostupné předpoklady.

U škol, polikliniky a některých dalších položek jsou dostupné zvláštní výměrové nebo cenové odhady. Karty **Brněnské předpisy** obsahují samostatné propočty parkování motorových vozidel, jízdních kol a prostor pro růst stromů. Tyto odhady vycházejí z editovatelných vstupů a nenahrazují ověření konkrétní stavby, účinného znění předpisu ani rozpočtu.

U stavebních odhadů se podle dostupných vstupů zobrazí zastavěná plocha, počet podlaží, zpevněná plocha a zbytková nezpevněná plocha. U obecných a cílených modelů je počet podlaží editovatelný návrhový vstup. U škol se nejvyšší modelová zastavěná plocha odvozuje z podílu areálu podle UUR C.4; odhad počtu celých podlaží je zaokrouhlení nahoru z celkové podlahové plochy dělené tímto limitem. U staveb zařazených do skupiny RTS lze změnit konstrukční charakteristiku JKSO; příslušná sazba v Kč/m³ OP a výsledná cena se přepočítají. Výpočet zobrazí kód i název skupiny; cenové analogy jsou označeny. Zbytková plocha je pouze možná plocha zeleně, ne ověřená výměra výsadby. Pro nové komunikace zadejte v projektových vstupech jejich součet délek a průměrnou zpevněnou šířku; plocha se vypočte jako délka × šířka a připočte se ke zpevněným plochám. Nezadávejte znovu komunikace, které už jsou zahrnuté v jiné ploše. Tento vstup počítá plochu, nikoli cenu silnice.

### Vlastní položky

Tlačítkem **Upravit položky** u části **Nadstandard a vlastní položky** přidáte, změníte nebo odeberete uživatelské scénáře. U každého zadáte název, množství, jednotku a cenu.

## 5. Mapová analýza a ověření okolní kapacity

V horní části aplikace je **Analýza území** s panelem **Výsledky analýzy**. Panel je při otevření sbalený; rozbalte jej ovládacím tlačítkem. Jeho šířku lze upravit tažením za okraj. Tlačítky **Zvětšit** a následně **Zmenšit** otevřete mapu ve větším plovoucím okně; při jeho otevření se pozadí aplikace rozostří. Mapová analýza přebírá denní/noční režim hlavní aplikace. Otevřený panel Výsledky analýzy odsune okénka Tisk, Legenda a Zdroje doleva.

V nabídce vrstev je část **Vlastní vrstvy**: tlačítkem **Přidat z uložených map** vložíte do analýzy kteroukoli mapu uloženou v Cenové mapě. Kolečko u vrstvy nastaví krytí, zobrazí ji celou nebo ji odebere. Mapy uložené starší verzí aplikace je třeba v Cenové mapě otevřít a uložit znovu.

Postup analýzy:

1. Do pole pro místo zadejte obec, adresu nebo lokalitu, kterou chcete prověřit.
2. Zkontrolujte aktivní zájmové plochy. Tužkou otevřete **Úpravu území analýzy**; hranici lze nakreslit, přidat další plochu nebo odebrat kteroukoliv z nich včetně původní. Tužka editor znovu zavře; rozpracované kreslení se při zavření zruší.
3. Stiskněte **Obnovit**. Vyhledávač načte kandidátní vybavenosti pro aktuální místo a všechny aktivní plochy; obnova zahrnuje také lékaře z registru. Ovladače **+** a **−** mění přiblížení a zaměřovač vycentruje mapu na aktivní plochu.
4. Prohlédněte výsledky na mapě i v seznamu. Poloha z OpenStreetMap nebo registru je jen kandidátní záznam: sama nedokazuje, že zařízení funguje, má volnou kapacitu nebo je dostupné vhodnou pěší trasou.
5. **Propíš do aplikace** spustí v hlavní aplikaci průvodce přenosem. Nejdřív nabídne údaje o území (počet obyvatel, rozlohu, typ, tvar, zastavěnou plochu a komunikace), potom nalezenou vybavenost po skupinách:
   - **Přijmout** zapíše hodnoty v aktuálním kroku. Číslo můžete předtím upravit nebo položku odškrtnout.
   - **Ponechat původní** krok přeskočí a nic nezmění.
   - **Přijmout vše zbývající** zapíše zbytek najednou. Hodnoty, které jste zadali ručně, nechá beze změny.
   - **Vrátit vše zpět** v posledním kroku obnoví stav před přenosem.

   Počet obyvatel, typ a tvar území jsou odhady z mapových dat, před přijetím je zkontrolujte.

   Vedle jsou tlačítka **Znovu načíst data** a **Export seznamu** (Excel s nalezenou vybaveností).

**Tisk mapy** je ikona tiskárny vpravo dole, nad legendou a zdroji. Uloží mapu jako PDF, PNG nebo JPG:

- výřez: celé území, pohled jako na mapě, nebo vlastní rámeček tažením v náhledu,
- stránka A4 až A1, rozlišení 96, 150 nebo 300 dpi,
- měřítko posuvníkem, nebo automaticky podle výřezu. Pevné měřítko platí při tisku na 100 %,
- vrstvy spojené, nebo zachované. V PDF je pak můžete vypínat a plochy zůstanou vektorové. U obrázků vznikne ZIP s průhledným PNG pro každou vrstvu,
- **Průhledné pozadí (PNG)**: obrázek bez mapového podkladu, vhodný do prezentace nebo jiné mapy,
- co vytisknout: jednotlivé vrstvy zapnete a vypnete klepnutím na jejich políčko.

Vrstva **Body Komerční vybavenosti** ukazuje obchody, restaurace, ubytování, služby a banky. V Brně a Modřicích vychází z městského průzkumu maloobchodu 2025, jinde z OpenStreetMap. Při pohledu na celé území jsou body schované, ukážou se po přiblížení. Zapnete ji ve vrstvách mapy pod Body vybavenosti.

V kartě otevřete část **Ověřený stav v okolí a uživatelský návrh** (název se může u konkrétního typu lišit):

- automatické hledání okolních zařízení je pouze pomůcka; nalezený záznam ověřte u poskytovatele nebo z důvěryhodného zdroje;
- po přenosu mapy zkontrolujte souhrn automatické analýzy: počet nalezených objektů, jejich případný převod na kapacitu a skutečně započtené množství jsou uvedeny odděleně;
- započtený automatický odhad se odečítá od potřebné kapacity podle převodu dané položky. Pokud převod, jednotka nebo potřebná data chybí, aplikace uvede důvod a hodnotu bez podkladu neodečte;
- zadejte volnou kapacitu ve správné jednotce a podle možnosti doplňte zdroj a datum;
- prázdné pole znamená neověřeno, nikoli nulovou kapacitu;
- tlačítko **Splňuje kapacitu v okolí** je ruční potvrzení uživatele a liší se od automatického nálezu; obě cesty mohou označit položku jako kapacitně pokrytou;
- uživatelský návrh a jeho důvod lze zadat samostatně.

Po započtení dostatečné kapacity se položka označí zeleně a zbývající potřeba se přepočítá. U zdravotnických položek a dostupnosti může být potřeba ověřit vzdálenost nebo čas dojezdu podle skutečné trasy. Internetové výsledky samy o sobě nepotvrzují pěší dostupnost ani provozní kapacitu.

### Kolik okolní kapacity se započte

Nad hlavními parametry zvolte, pro koho se potřeba počítá:

- **Nový development**: potřeba nových obyvatel záměru. Z okolní kapacity se započte nejvýše 50 %.
- **Současné území**: potřeba lidí, kteří v území už žijí. Započte se až 100 %.

Obě procenta jsou pracovní předpoklady. Skupinu **Započtení okolní kapacity** najdete v Současném území i v Novém developmentu a každá platí jen pro svou část. Nahoře je společný podíl, pod ním po tématech jednotlivé položky, které můžete nastavit jinak. Použije se ta část, pro kterou se potřeba právě počítá. Karta vždy ukazuje potřebu, zjištěnou kapacitu, započtenou část a zbytek k zajištění.

U Nového developmentu můžete podíly doplnit podle skutečné naplněnosti přepínačem **Odkud vzít podíly**:

- **Vlastní**: společná hodnota a čísla, která sami změníte.
- **Průměr ČR** a **Průměr Brna**: započte se jen to, co bývá volné. Když jsou základní školy průměrně plné z 84 %, započte se 16 %.

U každé položky je zdroj, rok a území. Kde číslo za Brno není, použije se Jihomoravský kraj nebo celá ČR. Údaje jsou pro školy, domovy pro seniory, azylové domy, služby pro lidi s postižením a divadla, v Brně také pro sportovní haly a P+R. Ostatním položkám zůstává společná hodnota, statistika pro ně není. U škol je kapacita nejvyšší povolený počet z rejstříku, skutečně volných míst bývá méně. Průměry platí jen pro nový development. Když průměr ručně upravíte, stanou se z čísel vlastní hodnoty.

U domova pro seniory se zjištěná lůžka převádějí na byty podle uvedené velikosti pokojů. Když ji zdroj neuvádí, použije se hodnota **Lůžka na jeden byt** z karty domova pro seniory, výchozí je 1,5.

## 6. Seřazení prioritní realizace

Po výběru realizací otevřete tlačítkem **Seřazení prioritní realizace** vážicí aplikaci přímo v okně. Vybrané položky a vypočtené ceny se předají automaticky; Excel se nestahuje ani ručně nenačítá. Odhad preferencí vychází z analogických dat aplikace Buduj město! a je označen jako modelový odhad, nikoli jako výsledek nového dotazníku.

1. V levém seznamu zkontrolujte zaškrtnuté položky. Zaškrtnutí určuje, které položky vstupují do pořadí; nezaškrtnuté se neřadí. **Vybrat vše** a **Odebrat vše** mění zařazení hromadně. Přepínač **Zobrazit všechny položky** pouze zobrazí i zařazené položky, které nemají podíl právě zvoleného subjektu financování.
2. Dvakrát klikněte na název položky nebo použijte tlačítko se šipkou **Upravit položku**, chcete-li zkontrolovat či změnit cenu, naléhavost, pořadí preference, podíly financování a případné vlastní hodnoty. Uložte změny v editačním dialogu.
3. V panelu vah zapínejte jen parametry, které mají ovlivnit pořadí. Přepínač parametr vypne (váha 0); zapnutou váhu nastavte posuvníkem v rozsahu 1–10 po 0,1. Změny pořadí se průběžně přepočítávají.
4. Ve skupině **Podíl financování** nastavte, jaký podíl mají nést město, developeři, stát, EU, kraj nebo soukromí investoři. Hodnota 5 je neutrální, 1 odpovídá preferenci minimálního podílu a 10 maximálního podílu daného subjektu; samostatná váha **Celková váha nevyrovnané finanční zátěže** určuje, jak silně se tyto preference započtou.
5. Vlastní kritérium přidejte tlačítkem **Vlastní slider**. Zvolte, zda má pořadí zvýhodňovat nižší hodnotu, vyšší hodnotu nebo cílový podíl, a doplňte hodnoty položek. Vlastní kritérium lze později upravit nebo odebrat.
6. Výsledné pořadí čtěte od nejnižšího skóre: nižší skóre znamená vyšší pořadí. Preference respondentů zadávejte jako pořadí, kde nižší číslo znamená vyšší preferenci; naléhavost se zadává od 0 (nejvyšší) do 5 (nejnižší). Otevřete také zobrazený vzorec skóre a ověřte, které zapnuté váhy výsledek ovlivňují. Rozdělení financování a pokrytí podílu developera kontribucemi jsou zobrazeny u každé položky.

Výchozí váhy, financování a preference jsou pouze návrhové hodnoty. Před rozhodnutím upravte položkové údaje i váhy podle konkrétního projektu a podložených priorit. Zavřením vážicího okna se jeho změny zahodí; pokračujte tlačítkem **Pokračovat ve vážení**, nebo potvrďte **Opustit a zahodit změny**.

## 7. Ukládání a export

Změny se průběžně ukládají do místního scénáře tohoto prohlížeče; nejsou automaticky odesílány na server. Pro přenos práce použijte **Export Excel**. Exportovaný sešit uchovejte jako pracovní kopii a při dalším použití jej znovu načtěte.

**Export Excel** v části **Metoda plnění** je něco jiného: stáhne rozpočet. Obsahuje jen položky vybrané k realizaci ve standardu, který je zvolený v části **Plán plnění a jeho cena** (přepínač **Cíl podle standardu**): rekapitulaci, rozpočet, výměry, dva listy **Největších nedostatků** (které už jsou vybrané a které zbývá vybrat) a použité vstupy. Množství, plochy, obestavěný prostor i ceny jsou živé vzorce, takže si je můžete v Excelu upravit. Soubor nejde nahrát zpět do aplikace, k tomu slouží export projektu v záhlaví.

**Import seznamu vybavenosti** nahraje analýzu okolí ze souboru. Soubor `seznam-vybavenosti-osm.xlsx` stáhnete v mapě tlačítkem **Export seznamu**, které je v panelu Výsledky analýzy. Načítá se list Data pro aplikaci, takže čísla přepsaná v tabulce se nepřenesou. Otazník vedle tlačítka postup připomene.

Tlačítko **Obnovit hodnoty ze sešitu** odstraní místní změny scénáře a vrátí vstupy i předpoklady k hodnotám výchozího sešitu. Před použitím exportujte práci, kterou chcete zachovat.

## 8. Nahlášení chyby nebo návrhu

U každé položky je tlačítko **Nahlásit chybu u této položky**. Kliknutí otevře formulář a předvyplní místo v aplikaci, které lze upravit. Nahlásit lze také obecný problém přes tlačítko v horní liště. Krátká systémová upozornění se zobrazují jako dočasné zprávy vlevo dole; při opakovaných hlášeních se skládají nad sebe a po chvíli zmizí.

Do formuláře napište:

- co jste očekávali a co se stalo;
- kroky, kterými lze problém zopakovat;
- případně správnou hodnotu, zdroj nebo návrh změny.

Po odeslání formuláře klikněte na **Stáhnout report .txt**. Až se zahájí stahování, zpřístupní se **Otevřít připravený e-mail**; e-mailový klient se otevře až tímto samostatným krokem, aby se stahování reportu nepřerušilo. Soubor přiložte ručně a e-mail odešlete sami; aplikace nic neposílá automaticky. Pokud se e-mailový klient neotevře, vytvořený soubor přiložte k nové zprávě ručně. Zkontrolujte obsah reportu před odesláním, protože může obsahovat zadané poznámky, hodnoty a název sešitu.

## 9. Interpretace a omezení

Počty ordinací, lékáren, hřišť a stanovišť odpadu vycházejí z docházky: aplikace hledá nejmenší počet míst, aby měl každý obytný dům zařízení na dosah. U celých obcí s rozptýlenou zástavbou proto vychází víc míst, než kolik by lidé uživili. Aplikace také počítá jen s obyvateli, lidi dojíždějící za prací a nákupy nezná. Obojí je vidět na vzorovém místě Modřice.

Modelové potřeby, vzdálenosti, kapacity, výměry a ceny jsou pracovní výpočty a mohou záviset na vstupních předpokladech. U sociálních služeb jsou demografické koeficienty návrhové scénáře, nikoli statistické údaje nebo normativy. U Brněnské vyhlášky ověřte její účinné znění, přechodná ustanovení, územní/regulační plán i konkrétní projekt. Odhadované sazby neurčují cenu stavby.

Před rozhodnutím o projektu ověřte použitelná pravidla a podklady u příslušných institucí, správců sítí, poskytovatelů a projektantů.
