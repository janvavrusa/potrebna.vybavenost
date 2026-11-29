# Návod k používání aplikace Vybavenost území

## Interaktivní průvodce

V horní liště klikněte na **Spustit návod**. Jednotlivá okénka vás provedou načtením sešitu, vyplněním a kontrolou vstupů, výběrem vybavenosti, úpravou výpočtu, ověřením okolní kapacity, mapovou analýzou a dalším krokem vážení. Můžete během čtení pracovat i se zvýrazněnou částí aplikace. Tlačítky **Zpět** a **Další** postupujete ručně; poslední krok lze dokončit tlačítkem **Dokončit** nebo kdykoli zavřít **Ukončit návod**. Fungují také šipky vlevo/vpravo a klávesa Escape. Zvýrazněná oblast se při postupu posune do zobrazení a potřebné výpočetní části se dočasně rozbalí; po ukončení se vrátí jejich původní stav rozbalení.

## 1. Otevření a načtení dat

Otevřete `index.html` v aktuálním prohlížeči. Aplikace se pokusí načíst výchozí pracovní sešit umístěný vedle stránky. Pokud sešit nenačte nebo chcete použít jiný, klikněte na **Import** a vyberte soubor `.xlsx`, `.xls` nebo `.xlsm`; soubor lze také přetáhnout na oblast Importu.

Po načtení zkontrolujte název sešitu a stav v horní liště. Počty položek, pravidel a definic vstupů jsou také v panelu **Metadata**; panel rozbalíte odkazem **otevřít metadata** a sbalíte odkazem **zavřít metadata**. Ve sbaleném stavu zůstává vidět stručný souhrn a informace, že scénář se ukládá jen v tomto prohlížeči. Při chybě načtení vyberte sešit ručně.

## 2. Zadání projektu

V horní části upravte projektové vstupy. Jsou rozdělené do skupin, které lze rozbalit a sbalit. Prázdné nebo volitelné hodnoty nevyplňujte odhadem, pokud je nemáte k dispozici. V části **Odvozené ukazatele** najdete automaticky dopočtené hodnoty a případné volitelné přepisy.

Současný počet obyvatel řešeného území, přírůstek projektu a obyvatelé spádových sídel mají v modelech odlišné role; aplikace je sčítá pouze tam, kde to příslušný výpočet vyžaduje. Obec či městskou část a typ území vyplňte podle skutečného místa záměru. Po změně vstupů se výsledky přepočítají. Přepínač denního/nočního režimu v horní liště se použije také v mapové analýze a vloženém vážicím okně; volba se ukládá v tomto prohlížeči.

## 3. Hledání a filtrování vybavenosti

- V levém panelu procházejte tematické skupiny; šipkou skupinu rozbalíte nebo sbalíte.
- Do vyhledávacího pole napište název, kód nebo zdroj.
- Kliknutím na název skupiny omezíte výstup na její položky. Kliknutím znovu filtr zrušíte.
- Kliknutím na název konkrétní položky zobrazíte její související výstupy; dalším kliknutím se vrátíte k širšímu výběru.
- Přepínač **Skrýt nerealizované** ponechá ve výsledcích i levém katalogu jen položky označené k realizaci. V levém seznamu se skryjí také tematické skupiny, ve kterých nezůstala žádná vybraná položka. Přepínač nemění výběr ani obsah scénáře; vypnutím se seznamy znovu zobrazí celé.

Výstup je rozdělen na zákonné/povinné položky, doporučení MMR, technickou infrastrukturu, rezervy, další kontroly a samostatné propočty Brněnské vyhlášky. Zařazení ve výstupu samo o sobě neznamená, že je nutné položku postavit.

## 4. Výběr realizací a čtení výsledků

Barevné tlačítko u karty nebo políčko v katalogu označuje, zda má být položka zahrnuta do záměru. Výběr je uživatelský scénář; nerozhoduje o právní povinnosti. Pokud se stejná položka zobrazuje v zákonné i doporučené části, výběr každého standardu je nezávislý: kapacita ani cena druhé varianty se automaticky nevybere. Výběr hromadně pro skupinu nebo část výstupu používejte jen po kontrole, co obsahuje.

Kliknutím na kartu ji rozbalte. V souhrnu uvidíte modelovanou potřebu a případné orientační náklady. Uvnitř karty:

1. přečtěte stručný popis a výsledky;
2. otevřete **Výpočet / jak jsme k výsledku došli**;
3. zkontrolujte použité vstupy, mezikroky, jednotky a zdroje;
4. podle potřeby upravte dostupné předpoklady.

U škol, polikliniky a některých dalších položek jsou dostupné zvláštní výměrové nebo cenové odhady. Karty **Brněnská vyhláška** obsahují samostatné propočty parkování motorových vozidel, jízdních kol a prostor pro růst stromů. Tyto odhady vycházejí z editovatelných vstupů a nenahrazují ověření konkrétní stavby, účinného znění předpisu ani rozpočtu.

## 5. Mapová analýza a ověření okolní kapacity

V horní části aplikace je **Analýza vybavenosti v okolí** s panelem **Dynamický vyhledávač vybaveností**. Panel je při otevření sbalený; rozbalte jej ovládacím tlačítkem. Jeho šířku lze upravit tažením za okraj. Tlačítky **Zvětšit** a následně **Zmenšit** otevřete mapu ve větším plovoucím okně; při jeho otevření se pozadí aplikace rozostří. Mapová analýza přebírá denní/noční režim hlavní aplikace.

Postup analýzy:

1. Do pole pro místo zadejte obec, adresu nebo lokalitu, kterou chcete prověřit.
2. Zkontrolujte aktivní zájmové plochy. Tužkou otevřete **Úpravu území analýzy**; hranici lze nakreslit, přidat další plochu nebo odebrat kteroukoliv z nich včetně původní. Tužka editor znovu zavře; rozpracované kreslení se při zavření zruší.
3. Stiskněte **Obnovit**. Vyhledávač načte kandidátní vybavenosti pro aktuální místo a všechny aktivní plochy; obnova zahrnuje také lékaře z registru. Ovladače **+** a **−** mění přiblížení a zaměřovač vycentruje mapu na aktivní plochu.
4. Prohlédněte výsledky na mapě i v seznamu. Poloha z OpenStreetMap nebo registru je jen kandidátní záznam: sama nedokazuje, že zařízení funguje, má volnou kapacitu nebo je dostupné vhodnou pěší trasou.
5. **Propíš do aplikace** předá nálezy a pouze dostupné převody do příslušných karet. V kartě zkontrolujte automatickou analýzu i její jednotku; nepřítomnost výsledku ani neprovedený převod se nepovažují za nulovou kapacitu.

V kartě otevřete část **Ověřený stav v okolí a uživatelský návrh** (název se může u konkrétního typu lišit):

- automatické hledání okolních zařízení je pouze pomůcka; nalezený záznam ověřte u poskytovatele nebo z důvěryhodného zdroje;
- po přenosu mapy zkontrolujte souhrn automatické analýzy: počet nalezených objektů, jejich případný převod na kapacitu a skutečně započtené množství jsou uvedeny odděleně;
- započtený automatický odhad se odečítá od potřebné kapacity podle převodu dané položky. Pokud převod, jednotka nebo potřebná data chybí, aplikace uvede důvod a hodnotu bez podkladu neodečte;
- zadejte volnou kapacitu ve správné jednotce a podle možnosti doplňte zdroj a datum;
- prázdné pole znamená neověřeno, nikoli nulovou kapacitu;
- tlačítko **Splňuje kapacitu v okolí** je ruční potvrzení uživatele a liší se od automatického nálezu; obě cesty mohou označit položku jako kapacitně pokrytou;
- uživatelský návrh a jeho důvod lze zadat samostatně.

Po započtení dostatečné kapacity se položka označí zeleně a zbývající potřeba se přepočítá. U zdravotnických položek a dostupnosti může být potřeba ověřit vzdálenost nebo čas dojezdu podle skutečné trasy. Internetové výsledky samy o sobě nepotvrzují pěší dostupnost ani provozní kapacitu.

## 6. Váhování položek v Buduj město!

Po výběru realizací otevřete tlačítkem **Pokračovat do Buduj město!** vážicí aplikaci přímo v okně. Vybrané položky a vypočtené ceny se předají automaticky; Excel se nestahuje ani ručně nenačítá. Odhad preferencí vychází z analogických dat aplikace Buduj město! a je označen jako modelový odhad, nikoli jako výsledek nového dotazníku.

1. V levém seznamu zkontrolujte zaškrtnuté položky. Zaškrtnutí určuje, které položky vstupují do pořadí; nezaškrtnuté se neřadí. **Vybrat vše** a **Odebrat vše** mění zařazení hromadně. Přepínač **Zobrazit všechny položky** pouze zobrazí i zařazené položky, které nemají podíl právě zvoleného subjektu financování.
2. Dvakrát klikněte na název položky nebo použijte tlačítko se šipkou **Upravit položku**, chcete-li zkontrolovat či změnit cenu, naléhavost, pořadí preference, podíly financování a případné vlastní hodnoty. Uložte změny v editačním dialogu.
3. V panelu vah zapínejte jen parametry, které mají ovlivnit pořadí. Přepínač parametr vypne (váha 0); zapnutou váhu nastavte posuvníkem v rozsahu 1–10 po 0,1. Změny pořadí se průběžně přepočítávají.
4. Ve skupině **Podíl financování** nastavte, jaký podíl mají nést město, developeři, stát, EU, kraj nebo soukromí investoři. Hodnota 5 je neutrální, 1 odpovídá preferenci minimálního podílu a 10 maximálního podílu daného subjektu; samostatná váha **Celková váha nevyrovnané finanční zátěže** určuje, jak silně se tyto preference započtou.
5. Vlastní kritérium přidejte tlačítkem **Vlastní slider**. Zvolte, zda má pořadí zvýhodňovat nižší hodnotu, vyšší hodnotu nebo cílový podíl, a doplňte hodnoty položek. Vlastní kritérium lze později upravit nebo odebrat.
6. Výsledné pořadí čtěte od nejnižšího skóre: nižší skóre znamená vyšší pořadí. Preference respondentů zadávejte jako pořadí, kde nižší číslo znamená vyšší preferenci; naléhavost se zadává od 0 (nejvyšší) do 5 (nejnižší). Otevřete také zobrazený vzorec skóre a ověřte, které zapnuté váhy výsledek ovlivňují. Rozdělení financování a pokrytí podílu developera kontribucemi jsou zobrazeny u každé položky.

Výchozí váhy, financování a preference jsou pouze návrhové hodnoty. Před rozhodnutím upravte položkové údaje i váhy podle konkrétního projektu a podložených priorit. Zavřením vážicího okna se jeho změny zahodí; pokračujte tlačítkem **Pokračovat ve vážení**, nebo potvrďte **Opustit a zahodit změny**.

## 7. Ukládání a export

Změny se průběžně ukládají do místního scénáře tohoto prohlížeče; nejsou automaticky odesílány na server. Pro přenos práce použijte **Export Excel**. Exportovaný sešit uchovejte jako pracovní kopii a při dalším použití jej znovu načtěte.

Tlačítko **Doplnit automaticky položky** otevře výběr zákonného/povinného nebo doporučeného standardu a doplní podle něj položky k realizaci. Dialog nezobrazuje kapacity; před potvrzením výběru zkontrolujte zvolený standard.

Tlačítko **Obnovit hodnoty ze sešitu** odstraní místní změny scénáře a vrátí vstupy i předpoklady k hodnotám výchozího sešitu. Před použitím exportujte práci, kterou chcete zachovat.

## 8. Nahlášení chyby nebo návrhu

U každé položky je tlačítko **Nahlásit chybu u této položky**. Kliknutí otevře formulář a předvyplní místo v aplikaci, které lze upravit. Nahlásit lze také obecný problém přes tlačítko v horní liště. Krátká systémová upozornění se zobrazují jako dočasné zprávy vlevo dole; při opakovaných hlášeních se skládají nad sebe a po chvíli zmizí.

Do formuláře napište:

- co jste očekávali a co se stalo;
- kroky, kterými lze problém zopakovat;
- případně správnou hodnotu, zdroj nebo návrh změny.

Po odeslání formuláře klikněte na **Stáhnout report .txt**. Až se zahájí stahování, zpřístupní se **Otevřít připravený e-mail**; e-mailový klient se otevře až tímto samostatným krokem, aby se stahování reportu nepřerušilo. Soubor přiložte ručně a e-mail odešlete sami; aplikace nic neposílá automaticky. Pokud se e-mailový klient neotevře, vytvořený soubor přiložte k nové zprávě ručně. Zkontrolujte obsah reportu před odesláním, protože může obsahovat zadané poznámky, hodnoty a název sešitu.

## 9. Interpretace a omezení

Modelové potřeby, vzdálenosti, kapacity, výměry a ceny jsou pracovní výpočty a mohou záviset na vstupních předpokladech. U sociálních služeb jsou demografické koeficienty návrhové scénáře, nikoli statistické údaje nebo normativy. U Brněnské vyhlášky ověřte její účinné znění, přechodná ustanovení, územní/regulační plán i konkrétní projekt. Odhadované sazby neurčují cenu stavby.

Před rozhodnutím o projektu ověřte použitelná pravidla a podklady u příslušných institucí, správců sítí, poskytovatelů a projektantů.
