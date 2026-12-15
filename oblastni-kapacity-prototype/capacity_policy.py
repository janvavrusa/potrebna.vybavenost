"""Statistical per-facility capacity conversions for the map inventory."""


def reserve_conversion(item: dict) -> tuple[float | None, str]:
    ref = item.get("ref")
    category = item.get("category")

    if ref == "VYB_16":
        return 1, "1 nalezená lékárna = 1 ks."
    if ref == "VYB_01":
        return 10, "ISV/ČSÚ – statistický odhad 10 míst na jednu mateřskou školu."
    if category == "ŠKOLSTVÍ A VÝCHOVA":
        return 25, "ISV/ČSÚ – statistický scénář 25 míst na nalezený objekt."
    if category == "VEŘEJNÁ PROSTRANSTVÍ, ZELEŇ A SPORT":
        return 100, "ČSÚ/MMR – statistický scénář 100 m² ekvivalentu na objekt."
    if category in {"SOCIÁLNÍ SLUŽBY", "SOCIÁLNÍ SLUŽBY A DOSTUPNÉ BYDLENÍ"}:
        if ref in {
            "VYB_06A",
            "SOCIAL_LOW_THRESHOLD_DAY_CENTER",
            "SOCIAL_AMBULATORY_SOCIAL_CARE",
        }:
            return 1, "Počet evidovaných zařízení; jednotkou je objekt (ks), nikoli místa."
        return None, (
            "Kapacitu převzít pouze z registru nebo odhadnout podle nejvýše tří "
            "nejbližších zařízení stejného druhu a jednotky; bez srovnatelných "
            "údajů zůstává nezjištěná."
        )
    if category == "ZDRAVOTNICTVÍ A LÉKÁRENSKÁ PÉČE":
        return 50, "ÚZIS/NRPZS – statistický scénář 50 míst na nalezený objekt."
    if category == "KULTURA, SPRÁVA A MALOOBCHOD":
        if ref in {"VYB_10B_1", "VYB_10B_3"}:
            return 100, "ČSÚ – pracovní scénář 100 sedadel na kulturní objekt."
        if ref == "VYB_10B_2":
            return 20, "ČSÚ – pracovní scénář 20 míst ve veřejné knihovně."
        if ref in {"VYB_13A", "VYB_13B"}:
            return 100, "ČSÚ – pracovní scénář 100 m² maloobchodní plochy na objekt."
        if ref == "VYB_10A":
            return 100, "ČSÚ – pracovní scénář 100 m² klubovny."
        return 20, "ČSÚ – pracovní scénář 20 ks na objekt."
    if category == "DOPRAVA, PARKOVÁNÍ A BEZPEČNOST":
        return 5, "ČSÚ/MMR – statistický scénář 5 míst na nalezený objekt."
    if category == "TECHNICKÁ INFRASTRUKTURA A VODNÍ HOSPODÁŘSTVÍ":
        return 2, "ČSÚ/správce sítě – statistický scénář 2 jednotky."
    if category == "PARKOVÁNÍ" and ref == "VYB_15A_1":
        return None, "ČSÚ/RTS – rezidentský scénář 15 % z celkové kapacity parkování."
    if category == "PARKOVÁNÍ":
        return None, "Rezervní parkovací typ bez samostatného příplatku; nezapočítávat dvakrát."
    return 10, "Prototypový statistický scénář 10 jednotek na nalezený objekt; nutná kalibrace."
