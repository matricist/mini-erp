"""The values of the GloBE Information Return of the made-up group, worked out without mini-erp.

Facts come from realistic.py (what happened in each company). The amounts follow the Model Rules, and where each one is
reported follows the OECD user guide to the schema. Who owns what is worked out by hand in the constants below, not by the
Taxing Rights Model, so the shares of the charging rules are checked as well.

flat(facts) gives {key: value}. A key names the place in the return by what it is about (jurisdiction, subgroup, company),
not by its position in the file. compare.py reads a return into the same keys.
"""
import realistic as r

# ---- Worked out by hand from the ownership chart of realistic.py
UNITS = {  # (jurisdiction, kind of subgroup, TIN of its top): members
    ("KR", "", ""): "HEP", ("VN", "", ""): "VW", ("SG", "", ""): "S", ("PH", "", ""): "FB", ("PH", "JV", "T-J"): "J", ("CN", "", ""): "C", ("US", "", ""): "U",
    ("DE", "", ""): "D", ("HU", "", ""): "M", ("IN", "", ""): "I", ("IN", "SMOCE", "T-N"): "N", ("KY", "IE", "NOTIN"): "Y",
}
SHARED = {"Y": .6}                                   # 7.4: a fund of which the group holds 60%
# Parent Entities that pay, and their interest in each company below them. H is the UPE; P is held 30% by others and so applies the rule itself (2.1.4).
IIR = {"H": {"V": 1, "W": .7, "S": 1, "F": .9, "B": 1, "J": .5, "C": 1, "U": 1, "D": 1, "M": 1, "I": 1, "N": .28, "Y": .6}, "P": {"W": 1, "N": .4}}
THROUGH_P = {"W": .7, "N": .28}                      # 2.3: what H holds through P is offset
OWNERS = {  # type, TIN, share; the last day of the year
    "E": [("GIR801", "T-H", 1)], "P": [("GIR801", "T-H", .7), ("GIR806", "NOTIN", .3)], "V": [("GIR802", "T-E", 1)], "W": [("GIR802", "T-P", 1)], "S": [("GIR801", "T-H", 1)],
    "F": [("GIR802", "T-S", .9), ("GIR806", "NOTIN", .1)], "C": [("GIR802", "T-E", 1)], "U": [("GIR801", "T-H", 1)], "D": [("GIR801", "T-H", 1)], "M": [("GIR802", "T-D", 1)], "I": [("GIR801", "T-H", 1)],
    "N": [("GIR802", "T-P", .4), ("GIR806", "NOTIN", .6)], "Y": [("GIR801", "T-H", .6), ("GIR806", "NOTIN", .4)], "J": [("GIR801", "T-H", .5), ("GIR806", "NOTIN", .5)], "B": [("GIR802", "T-E", 1)],
}
STATUS = {"H": ["GIR301"], "E": ["GIR301", "GIR306"], "B": ["GIR301", "GIR305"], "N": ["GIR301", "GIR309"], "Y": ["GIR301", "GIR310"], "J": ["GIR313"]}
# 1.3.2.1.11-13: E, S and D are Intermediate Parent Entities below a UPE that applies the rule. P applies it itself.
QIIR = {"E": "GIR902", "S": "GIR902", "D": "GIR902", "P": "GIR901"}
RULES = {"KR": ["GIR201", "GIR203"], "SG": ["GIR201", "GIR204"], "VN": ["GIR201", "GIR204"], "DE": ["GIR201", "GIR203", "GIR204"], "HU": ["GIR201", "GIR204"]}
IMPLEMENTING = ["DE", "HU", "KR", "SG", "VN"]
TAXED_BY = {"KR": ["DE", "KR"], "VN": ["KR", "VN"], "SG": ["KR", "SG"], "PH": ["KR"], "CN": ["KR"], "US": ["KR"], "DE": ["DE", "KR"], "HU": ["HU", "KR"], "IN": ["KR"], "KY": ["KR"]}
KIND = {"JV": 5, "SMOCE": 3, "IE": 4}
EUR = 1500                                          # won for one euro
BASIS = {"establishment": "GIR2301", "transparent": "GIR2302", "cfc": "GIR2303", "hybrid": "GIR2304", "payer": "GIR2305", "to_main": "GIR2308"}
TAX_BASIS = {("E", "B"): "establishment", ("U", "H"): "transparent", ("H", "F"): "cfc", ("H", "I"): "hybrid", ("E", "V"): "payer", ("S", "F"): "payer", ("B", "E"): "to_main"}
OVERALL = lambda item: "GIR27%02d" % (int(item[5:]) + (item != "GIR2401"))        # the list of the group has the loss asset in second place
RECAPTURE = ["RecaptureDeferred/DTLRFYMinus5", "RecaptureDeferred/RecapDTLRFYMinus5", "RecaptureDeferred/DTLRFY", *[f"{y}FiscalYear/{x}" for y in ("Reporting", "Prior") for x in ("AmountPreTransition", "AmountOutBalance", "AmountUnjustified")]]
pos = lambda x: max(x, 0.)
# The net tax expense is one amount for a company, and a fine taken back within the year is on the same row of a trial balance as the fines.
NET = lambda s: {i: [pos(sum(v)), min(sum(v), 0.)] if i in ("GIR2001", "GIR2007") else v for i, v in s.items()}


def flat(c, more=None):
    """more: what messy.py adds to the facts of realistic.py"""
    out, more = {}, more or {}

    def put(value, *key):
        key = "/".join(str(k) for k in key)
        assert key not in out, key
        out[key] = value

    won = {g[0]: r.RATES[g[3]][0] for g in r.GROUP}
    country, name = {g[0]: g[2] for g in r.GROUP}, {g[0]: g[1] for g in r.GROUP}
    base, sides = r.pillar_two(c, None), {k: {} for k in r.CODES}
    for k, (booked, carrying) in more.get("carrying", {}).items():             # 4.4, 9.1: deferred tax by the GloBE carrying value takes the place of that in the accounts
        base[k]["deferred"] += carrying - booked
        base[k]["covered"] += carrying - booked
    # ---- additions and reductions apart
    for k in r.CODES:
        for f in c[k].facts:
            alone = {x: r.Company(x) for x in r.CODES}
            alone[k].facts = [f]
            for x, b in r.pillar_two(alone, None).items():
                for item, v in b["items"].items():
                    sides[x].setdefault(item, [0., 0.])[v < 0] += v
    shifted = dict.fromkeys(r.CODES, 0.)                                    # 3.4: income in the books of the main entity
    for k in r.CODES:
        for f in c[k].facts:
            if f["kind"] == "of_establishment":
                shifted[k] -= f["amount"] * won[k]
                shifted[f["to"]] += f["amount"] * won[k]
    current, expense, recast = {}, {}, {}
    for k in r.CODES:
        booked = lambda *names: sum(l["amount"] for d in c[k].docs for l in d["lines"] if l["account"] in names) * won[k]
        current[k], expense[k] = booked("tax"), booked("dtax")
        recast[k] = [0., 0.]
        for f in c[k].facts:
            if f["kind"] == "deferred" and f["origin"] in ("temporary", "loss"):
                v = f["amount"] * won[k]
                to = v * (min(1, 15 / f["rate"]) if f["origin"] == "temporary" else 15 / f["rate"])
                recast[k][f["rate"] < 15] += to - v

    # ---- 1.1, 1.2
    for key, v in {"ResCountryCode": "KR", "Name": name["H"], "TIN": "T-H", "Role": "GIR401", "CFSofUPE": "GIR501", "FAS": "K-IFRS", "Currency": "KRW", "Start": "2025-01-01", "End": "2025-12-31", "NameMNE": more.get("group", "Mock Group"), **more.get("filing", {})}.items():
        put(v, "FilingInfo", key)
    put(IMPLEMENTING, "GeneralSection", "RecJurCode")

    # ---- 1.3 corporate structure
    members = [k for k in r.CODES if k not in "AX"]                        # an associate below 50% and an excluded entity are no Constituent Entities
    for k in members:
        at = ("CE", k)
        put(name[k], *at, "Name")
        put(country[k], *at, "ResCountryCode")
        put(RULES.get(country[k], ["GIR205"]), *at, "Rules")
        put(STATUS.get(k, ["GIR301"]), *at, "GlobeStatus")
        if k == "H":
            continue
        for kind, tin, part in {**OWNERS, **more.get("owners", {})}[k]:
            put(part, *at, "Ownership", kind, tin)
        if k in QIIR:
            put(QIIR[k], *at, "QIIR", "POPE-IPE")
            if QIIR[k] == "GIR902":
                put("true", *at, "QIIR", "Art2.1.3")
                put("T-H", *at, "QIIR", "TIN")
        put("false", *at, "QUTPR", "Art9.3")
        if country[k] == "KR":                                             # H applies no rule to its own country, so it is said how much is covered
            put(0, *at, "QUTPR", "AggOwnership")
            put("false", *at, "QUTPR", "UPEOwnership")
    put([name["X"], "GIR1003", "false"], "ExcludedEntity")
    put("false", "GeneralSection", "UnreportChangeCorpStr")
    for k, date, status, owners in more.get("changes", []):
        put(status, "CE", k, "OwnershipChange", date, "PreGlobeStatus")
        for kind, tin, part in owners:
            put(part, "CE", k, "OwnershipChange", date, "Ownership", kind, tin)
    for key, v in more.get("message", {}).items():
        put(v, "MessageSpec", key)

    # ---- the units
    safe = {("DE", "", "")}                                                # the test is worked out below and must agree
    due, low, undertaxed, tax_by_unit = {}, {}, {}, {}
    for unit, ks in UNITS.items():
        j, kind, top = unit
        u, part = f"{j}{'-' + kind if kind else ''}", {k: SHARED.get(k, 1) for k in ks}
        if kind:
            put([top, f"GIR110{KIND[kind]}"], "Summary", u, "Subgroup")
            put([top, f"GIR160{KIND[kind]}"], u, "SubGroup")
        put(IMPLEMENTING, "Summary", u, "RecJurCode")
        put(TAXED_BY[j], "Summary", u, "JurWithTaxingRights")
        if unit in safe:
            k, = ks
            flows = lambda *names: sum(l["amount"] for d in c[k].docs for l in d["lines"] if l["account"] in names) * won[k]
            profit, tax = base[k]["fanil"] + flows("tax", "dtax"), flows("tax", "dtax")
            assert tax >= .16 * profit > 0
            put("GIR1204", "Summary", u, "SafeHarbour")
            put("GIR1314", "Summary", u, "ETRRange")
            put("GIR1401", "Summary", u, "QDMTTut")
            put("GIR1501", "Summary", u, "GLoBETut")
            put(profit, u, "TransitionalCbCRSafeHarbour", "Profit")
            put(tax, u, "TransitionalCbCRSafeHarbour", "IncomeTax")
            continue
        for k in ks:
            b, at = base[k], (u, "CE", k)
            transferred = {}
            for f in c[k].facts:
                if f["kind"] == "of_establishment":
                    transferred[f["to"]] = transferred.get(f["to"], 0) - f["amount"] * won[k]
            for x in r.CODES:
                for f in c[x].facts:
                    if f["kind"] == "of_establishment" and f["to"] == k:
                        transferred[x] = transferred.get(x, 0) + f["amount"] * won[x]
            put(b["fanil"], *at, "AdjustedFANIL", "FANIL")
            put(b["fanil"] + sum(transferred.values()), *at, "AdjustedFANIL", "Total")
            for x, v in transferred.items():
                put([pos(v), pos(-v)], *at, "MainEntityPEandFTE", "GIR1701", f"T-{x}", country[x])
            # 3.2.4.1.c: adjustments under 3.2.3 and 3.2.7 between companies of different countries, with the other company
            for f in c[k].facts:
                if f["kind"] == "arms_length":
                    v, x = (f["should_be"] - f["amount"]) * won[k], {"E": "U", "U": "E"}[k]
                    put([pos(v), pos(-v)], *at, "CrossBorderAdjustments", "GIR1801", f"T-{x}", country[x])
                if f["kind"] == "intragroup_financing":
                    v = f["amount"] * won[k]
                    put([pos(v), pos(-v)], *at, "CrossBorderAdjustments", "GIR1802", "T-H", "KR")
            put(b["income"], *at, "NetGlobeIncome", "Total")
            moved = {}
            for x in r.CODES:
                for f in c[x].facts:
                    if f["kind"] == "tax" and f.get("to"):
                        v = f.get("part", f["amount"]) * won[x]
                        way = BASIS[TAX_BASIS[x, f["to"]]]
                        if x == k:
                            moved[way, f["to"]] = moved.get((way, f["to"]), 0) - v
                        if f["to"] == k:
                            moved[way, x] = moved.get((way, x), 0) + v
            put(current[k], *at, "AdjustedIncomeTax", "IncomeTax")
            put(current[k] + sum(moved.values()), *at, "AdjustedIncomeTax", "Total")
            for (way, x), v in moved.items():
                put(abs(v), *at, "CrossAllocation", way, f"T-{x}", country[x], "Additions" if v > 0 else "Reductions")
            # "For Investment Entities, the Total element indicates the Adjusted Covered Taxes as determined under Article 7.4.3"
            put((b["covered"] - b["moved"]) * part[k] + b["moved"], *at, "AdjustedCoveredTax", "Total")
            put(b["deferred"], *at, "DeferTaxAdjustAmt", "Total")
            put(expense[k], *at, "DeferTaxAdjustAmt", "DeferTaxExpense")
            both = NET(sides[k])
            if b["deferred"]:
                both["GIR2416"] = [pos(b["deferred"]), min(b["deferred"], 0)]
            for item, (up, down) in both.items():
                for sign, v in (("+", up), ("-", down)):
                    if round(v):
                        put(v, *at, "Adjustments", item, sign)

        # ---- the jurisdiction
        total = lambda f: sum(f(k) for k in ks)
        income = total(lambda k: base[k]["income"] * part[k])
        tax = total(lambda k: (base[k]["covered"] - base[k]["moved"]) * part[k] + base[k]["moved"])
        sbie = total(lambda k: base[k]["sbie"] * part[k])
        balance = more.get("negative", {}).get(j, 0) if not kind else 0      # 4.1.5: excess negative tax expense of earlier years lowers the taxes, but not below zero
        used = min(balance, pos(tax)) if income > 0 else 0
        tax -= used
        rate = pos(.15 - pos(tax) / income) if income > 0 else 0
        excess = pos(income - sbie) if income > 0 else 0
        extra = pos(.15 * income - tax) if income <= 0 and tax < 0 else 0
        amount = rate * excess + extra
        own = "GIR204" in RULES.get(j, [])
        at = (u, "Overall")
        put(total(lambda k: base[k]["fanil"]), *at, "FANIL")
        put(total(lambda k: base[k]["fanil"] + shifted[k]), *at, "AdjustedFANIL")
        put(income, *at, "NetGlobeIncome", "Total")
        put(total(lambda k: current[k] + expense[k]), *at, "IncomeTaxExpense")
        if income > 0:
            put(pos(tax) / income, *at, "ETRRate")
        put(rate, *at, "TopUpTaxPercentage")
        put(tax, *at, "AdjustedCoveredTax", "Total")
        put(total(lambda k: (current[k] + base[k]["moved"]) * part[k] + base[k]["moved"] * (1 - part[k])), *at, "AdjustedCoveredTax", "AggregrateCurrentTax")
        sums = {}
        for k in ks:
            for item, s in NET(sides[k]).items():
                for x, v in enumerate(s):
                    sums.setdefault(item, [0., 0.])[x] += v
            for x, v in enumerate((pos(base[k]["deferred"]), min(base[k]["deferred"], 0))):
                sums.setdefault("GIR2416", [0., 0.])[x] += v
        for item, s in sums.items():
            for sign, v in zip("+-", s):
                if round(v):
                    put(v, *at, "Adjustments", OVERALL(item) if item[3:5] == "24" else item, sign)
                    for x in RECAPTURE if item[3:5] == "25" else ():       # 4.4.4: the schema asks for the balances with every adjustment; nothing was claimed
                        put(0, *at, "Adjustments", item, sign, x)
        aside = total(lambda k: sum(v for i, v in base[k]["items"].items() if "GIR2500" < i < "GIR2600"))
        booked = total(lambda k: expense[k])
        if booked or aside:
            put(total(lambda k: base[k]["deferred"]), *at, "DeferTaxAdjustAmt", "Total")
            put(booked, *at, "DeferTaxAdjustAmt", "DefTaxAmt")
            out_, in_ = (sum(more.get("carrying", {}).get(k, (0, 0))[x] for k in ks) for x in (0, 1))
            booked += in_ - out_
            put(out_, *at, "DeferTaxAdjustAmt", "DiffCarryValue")
            put(in_, *at, "DeferTaxAdjustAmt", "GLoBEValue")
            put(booked, *at, "DeferTaxAdjustAmt", "BefRecastAdjust")
            put(aside, *at, "DeferTaxAdjustAmt", "TotalAdjust")
            put(booked + aside, *at, "DeferTaxAdjustAmt", "PreRecast")
            for x, which in enumerate(("Higher", "Lower")):
                v = total(lambda k: recast[k][x])
                if round(v):
                    put(v, *at, "DeferTaxAdjustAmt", which)
        if sbie:
            put(sbie, *at, "SubstanceExclusion", "Total")
            put(total(lambda k: base[k]["payroll"] * part[k]), *at, "SubstanceExclusion", "PayrollCost")
            put(.096, *at, "SubstanceExclusion", "PayrollMarkUp")
            put(total(lambda k: base[k]["tangible"] * part[k]), *at, "SubstanceExclusion", "TangibleAssetValue")
            put(.076, *at, "SubstanceExclusion", "TangibleAssetMarkup")
        put(excess, *at, "ExcessProfits")
        if extra:
            for key, v in {"AdjustedCoveredTax": tax, "GlobeLoss": income, "ExpectedAdjustedCoveredTax": .15 * income, "AdditionalTopUpTax": extra}.items():
                put(v, *at, "Art4.1.5", key)
        if own and amount:
            put(amount, *at, "QDMTT", "Amount")
        put(0 if own else amount, *at, "TopUpTax")
        for key, v in {"PriorYearBalance": balance, "GeneratedInRFY": 0, "UtilizedInRFY": used, "Remaining": balance - used}.items():
            put(v, *at, "ExcessNegTaxExpense", key)
        if used:
            put(-used, *at, "Adjustments", "GIR2720", "-")

        # ---- 1.4 summary
        if income > 0:                                                      # not completed for a loss
            put("GIR13%02d" % (min(int(pos(tax) / income / .025), 12) + 1), "Summary", u, "ETRRange")
        put([str(sbie == 0).lower(), str(bool(sbie and rate and not excess)).lower()], "Summary", u, "SBIE")
        band = lambda v: 1 if not round(v) else 2 + sum(v / EUR / 1e6 >= x for x in (1, 5, 25, 50, 75, 100, 250))
        put("GIR140%d" % band(amount if own else 0), "Summary", u, "QDMTTut")
        put("GIR150%d" % band(0 if own else amount), "Summary", u, "GLoBETut")

        # ---- 5.2.4: to the companies with income, or under 5.4.3 to those whose taxes fall short
        weight = {k: pos(base[k]["income"] * part[k]) if income > 0 else pos(.15 * base[k]["income"] - base[k]["covered"]) for k in ks}
        if amount and not own:
            low.setdefault(j, []).extend(ks)
            for k in ks:
                due[k] = amount * weight[k] / sum(weight.values())

    # ---- 3.4 allocation
    for j in sorted({k[0] for k in UNITS}):
        put(sorted({"KR", *TAXED_BY[j]}), "Section", j, "RecJurCode")
        put(TAXED_BY[j], "Section", j, "JurWithTaxingRights")
        if j not in low:
            continue
        put(sum(due[k] for k in low[j]), "LowTax", j, "TopUpTaxAmount")
        for k in low[j]:
            if not due[k]:
                continue
            at = ("LowTax", j, k)
            gained = due[k] / .15 if base[k]["income"] < 0 else base[k]["income"]    # 5.4.3: for the allocation, a company with tax under 4.1.5 has this income in place of its loss
            put(gained, *at, "NetGlobeIncome")
            put(due[k], *at, "TopUpTax")
            for parent in "HP":
                if j == "KR" or k not in IIR[parent]:
                    continue                                               # the rule does not reach the country of the parent (2.1.6)
                part, share = IIR[parent][k], 1 / SHARED[k] if k in SHARED else 1    # the tax of the fund is already that of the group's part
                offset = THROUGH_P.get(k, 0) * due[k] if parent == "H" else 0
                put("KR", *at, f"T-{parent}", "ResCountryCode")
                put(part * share, *at, f"T-{parent}", "InclusionRatio")       # Commentary to 7.4.5, paragraph 86: 1.0 for the group's only owner of a fund
                if k not in SHARED:
                    put((1 - part) * gained, *at, f"T-{parent}", "OtherOwnershipAllocation")
                put(part * share * due[k], *at, f"T-{parent}", "TopUpTaxShare")
                put(offset, *at, f"T-{parent}", "IIROffSet")
                put(part * share * due[k] - offset, *at, f"T-{parent}", "TopUpTax")
        if j == "KR":                                                      # no parent charges it: all of it is left for the UTPR
            for key in ("TotalUTPRTopUpTax", "Article2.5.1TopUpTax"):
                put(sum(due[k] for k in low[j]), "LowTax", j, "UTPR", key)
    # ---- 2.6.1: half by employees, half by tangible assets
    left, staff = sum(due[k] for k in "HEP"), {g[0]: g[9] for g in r.GROUP}
    keys = {"KR": "HEP", "DE": "D"}
    people = {j: sum(staff[k] for k in ks) for j, ks in keys.items()}
    # 10.1: "as recorded in the financial statements", so with the revaluations that 5.3.4 leaves out
    def revalued(k):
        opening = sum(l["amount"] for l in c[k].opening if l["account"] == "ppe_reval")
        return opening + sum(l["amount"] for d in c[k].docs for l in d["lines"] if l["account"] == "ppe_reval") / 2
    assets = {j: sum(base[k]["tangible"] + revalued(k) * won[k] for k in ks) for j, ks in keys.items()}
    put(["DE", "KR"], "UTPR", "RecJurCode")
    for j in keys:
        part = .5 * people[j] / sum(people.values()) + .5 * assets[j] / sum(assets.values())
        for key, v in {"UTPRTopUpTaxCarryForward": 0, "Employees": people[j], "TangibleAssetValue": assets[j], "UTPRPercentage": part, "UTPRTopUpTaxAttributed": part * left, "AddCashTaxExpense": more.get("cash", {}).get(j, part * left), "UTPRTopUpTaxCarriedForward": part * left - more.get("cash", {}).get(j, part * left)}.items():
            put(v, "UTPR", j, key)
    for election, j in (("Art3.2.2", "KR"), ("Art3.2.5", "SG")):
        put(["true", "2025-01-01"], j, "Election", election)
    # ---- values that are only passed on: key of the return: value
    for key, v in more.get("passed", {}).items():
        out.pop(key, None)
        put(v, key)
    return out
