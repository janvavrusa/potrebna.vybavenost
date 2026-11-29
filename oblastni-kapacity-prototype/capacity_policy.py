"""Statistical per-facility capacity conversions for the map inventory."""


def reserve_conversion(item: dict) -> tuple[float | None, str]:
    ref = item.get("ref")
    category = item.get("category")

    if ref == "VYB_16":
        return 1, (
            "1 nalezená lékárna = 1 lékárenský ekvivalent."
        )
    if ref == "VYB_01":
        return 10, "ISV/ČSÚ – statistický odhad 10 volných míst na jednu mateřskou školu."
    if category == "ŠKOLSTVÍ A VÝCHOVA":
        return 25, "ISV/ČSÚ – statistický scénář 25 míst na nalezený objekt."
    if category == "VEŘEJNÁ PROSTRANSTVÍ, ZELEŇ A SPORT":
        return 100, "ČSÚ/MMR – statistický scénář 100 m² ekvivalentu na objekt."
    if category == "SOCIÁLNÍ SLUŽBY A DOSTUPNÉ BYDLENÍ":
        return 10, "ČSÚ/MPSV – statistický scénář 10 míst na nalezený objekt."
    if category == "ZDRAVOTNICTVÍ A LÉKÁRENSKÁ PÉČE":
        return 50, "ÚZIS/NRPZS – statistický scénář 50 míst na nalezený objekt."
    if category == "KULTURA, SPRÁVA A MALOOBCHOD":
        return 20, "ČSÚ – statistický scénář 20 míst na nalezený objekt."
    if category == "DOPRAVA, PARKOVÁNÍ A BEZPEČNOST":
        return 5, "ČSÚ/MMR – statistický scénář 5 míst na nalezený objekt."
    if category == "TECHNICKÁ INFRASTRUKTURA A VODNÍ HOSPODÁŘSTVÍ":
        return 2, "ČSÚ/správce sítě – statistický scénář 2 jednotky."
    if category == "PARKOVÁNÍ" and ref == "VYB_15A_1":
        return None, "ČSÚ/RTS – rezidentský scénář 15 % z celkové kapacity parkování."
    if category == "PARKOVÁNÍ":
        return None, "Rezervní parkovací typ bez samostatného příplatku; nezapočítávat dvakrát."
    return 10, "Prototypový statistický scénář 10 jednotek na nalezený objekt; nutná kalibrace."
