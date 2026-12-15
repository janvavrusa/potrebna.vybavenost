/* Průměrná naplněnost veřejné vybavenosti v Česku a v Brně.
 *
 * used = kolik lidí (nebo aut) zařízení využívá, places = kolik míst nabízejí.
 * Když zdroj zveřejňuje rovnou podíl, je v poli share. Volná kapacita je zbytek do 100 %.
 * Položka bez údaje tu chybí záměrně: aplikace u ní nechá společnou hodnotu.
 */
(() => {
  "use strict";

  const REGISTER = "kapacita podle Rejstříku škol MŠMT, listopad 2026";
  const SOCIAL_CZ = "https://csu.gov.cz/docs/107508/c1753226-5164-8b10-265a-fc41062dc7f8/19002925k5.pdf?version=1.0";
  const SOCIAL_JMK = "https://csu.gov.cz/jhm/zarizeni-socialnich-sluzeb-v-jihomoravskem-kraji-v-roce-2024";
  const SCHOOLS_CZ = "https://csu.gov.cz/materske-zakladni-a-stredni-skoly";
  const SCHOOLS_BRNO = "https://jakouskolu.cz/";

  const elementaryCz = { used: 1002916, places: 1362202, year: "2025/26", name: "ČSÚ",
    url: SCHOOLS_CZ, note: `Žáci základních škol podle ČSÚ, ${REGISTER}.` };
  const elementaryBrno = { used: 36813, places: 44022, year: "2025/26", name: "JakouŠkolu.cz",
    url: SCHOOLS_BRNO, note: `Žáci 101 brněnských základních škol, ${REGISTER}.` };

  const AREAS = {
    cz: {
      label: "Průměr ČR", place: "ČR",
      items: {
        VYB_01: { used: 347798, places: 431633, year: "2025/26", name: "ČSÚ", url: SCHOOLS_CZ,
          note: `Děti v mateřských školách podle ČSÚ, ${REGISTER}.` },
        VYB_02A: elementaryCz,
        VYB_02B: elementaryCz,
        VYB_02C_1: { used: 514881, places: 706765, year: "2025/26", name: "ČSÚ", url: SCHOOLS_CZ,
          note: `Žáci středních škol podle ČSÚ, ${REGISTER}.` },
        VYB_02C_2: { used: 264119, places: 297178, year: "2024/25", name: "ČSÚ",
          url: "https://csu.gov.cz/hkk/temer-sest-tisic-prvnacku-a-rostouci-zajem-o-zus-v-kralovehradeckem-kraji",
          note: `Žáci základních uměleckých škol podle ČSÚ, ${REGISTER}.` },
        VYB_06B: { used: 33708, places: 35374, year: "2024", name: "ČSÚ", url: SOCIAL_CZ,
          note: "Klienti a lůžka domovů pro seniory ke konci roku." },
        SOCIAL_CRISIS_SERVICES: { used: 5417, places: 7126, year: "2024", name: "ČSÚ", url: SOCIAL_CZ,
          note: "Klienti a lůžka azylových domů ke konci roku." },
        SOCIAL_DISABILITY_SERVICES: { used: 10852 + 4287, places: 11295 + 4618, year: "2024", name: "ČSÚ", url: SOCIAL_CZ,
          note: "Domovy pro osoby se zdravotním postižením a chráněné bydlení dohromady, ke konci roku." },
        VYB_10B_3: { share: 0.741, year: "2023", name: "NIPOS", url: "https://www.statistikakultury.cz/wp-content/uploads/2024/11/Divadla23.pdf",
          note: "Návštěvnost z nabídnutých míst, ročenka Divadla 2023, tabulka 3.9." }
      }
    },
    brno: {
      label: "Průměr Brna", place: "Brno",
      items: {
        VYB_01: { used: 11659, places: 14392, year: "2025/26", name: "JakouŠkolu.cz", url: SCHOOLS_BRNO,
          note: `Děti ve 169 brněnských mateřských školách, ${REGISTER}.` },
        VYB_02A: elementaryBrno,
        VYB_02B: elementaryBrno,
        VYB_02C_1: { used: 29175, places: 39669, year: "2025/26", name: "JakouŠkolu.cz", url: SCHOOLS_BRNO,
          note: `Žáci 59 brněnských středních škol, ${REGISTER}.` },
        VYB_05B: { share: 0.9, year: null, name: "iSport",
          url: "https://isport.blesk.cz/clanek/ostatni/480682/vaclav-trojan-velka-arena-nestaci-deti-potrebuji-sportovat-za-rohem.html",
          note: "Podle údajů města jsou brněnské haly obsazené z více než 90 % využitelných hodin. Údaj je převzatý z článku, původní podklad se nepodařilo dohledat." },
        VYB_06B: { used: 2358, places: 2427, year: "2024", name: "ČSÚ", url: SOCIAL_JMK, place: "Jihomoravský kraj",
          note: "Domovy pro seniory v Jihomoravském kraji. Číslo jen za Brno ČSÚ neuvádí." },
        SOCIAL_CRISIS_SERVICES: { used: 569, places: 680, year: "2024", name: "ČSÚ", url: SOCIAL_JMK, place: "Jihomoravský kraj",
          note: "Azylové domy v Jihomoravském kraji. Číslo jen za Brno ČSÚ neuvádí." },
        SOCIAL_DISABILITY_SERVICES: { used: 1054 + 432, places: 1077 + 449, year: "2024", name: "ČSÚ", url: SOCIAL_JMK, place: "Jihomoravský kraj",
          note: "Domovy pro osoby se zdravotním postižením a chráněné bydlení v Jihomoravském kraji. Číslo jen za Brno ČSÚ neuvádí." },
        VYB_10B_3: { share: 0.8, year: "2024", name: "Národní divadlo Brno",
          url: "https://operaplus.cz/narodni-divadlo-brno-oslavilo-historicky-nejuspesnejsi-rok/",
          note: "Obsazenost sálů Národního divadla Brno, téměř 80 %. Ostatní brněnské scény číslo nezveřejnily." },
        VYB_15B_1: { used: 177 * 0.3 + 224 * 0.09, places: 177 + 224, year: "2019–2022", name: "Vymětal 2024",
          url: "https://dk.upce.cz/server/api/core/bitstreams/d0096f28-183f-49eb-9245-ab9591f15b3a/content",
          note: "Data města Brna: parkoviště Ústřední hřbitov asi 30 % ze 177 míst, Líšeň asi 9 % z 224 míst. Období zahrnuje pandemii." }
      }
    }
  };

  /** Průměr pro položku. Když chybí za Brno, poslouží celostátní; place říká, odkud je. */
  function find(area, id) {
    const own = AREAS[area]?.items[id];
    const source = own || (area === "brno" ? AREAS.cz.items[id] : null);
    if (!source) return null;
    const occupancy = source.share ?? source.used / source.places;
    return { ...source, place: source.place || (own ? AREAS[area].place : AREAS.cz.place),
      occupancy, free: Math.round((1 - occupancy) * 100) / 100 };
  }

  window.CapacityAverages = { AREAS, find };
})();
