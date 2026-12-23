"""Reads a GloBE Information Return into the keys of gir_expected.py and compares every value.

Usage: python3 tests/fixtures/gir_compare.py return.xml [report.csv] [--messy]     (--messy: the return of messy.py)
"""
import csv
import re
import sys
import xml.etree.ElementTree as ET

import gir_expected as expected
import messy
import realistic as r

SHARES = ("OwnershipPercentage", "InclusionRatio", "ETRRate", "TopUpTaxPercentage", "MarkUp", "Markup", "UTPRPercentage", "/Ownership/", "AggOwnership")
tag = lambda e: e.tag.split("}")[1]
kids = lambda e, *names: [x for x in e if tag(x) in names]


def first(e, path):
    for step in path.split("/"):
        e = next((x for x in (e if e is not None else []) if tag(x) == step), None)
    return e


text = lambda e, path: None if first(e, path) is None else first(e, path).text
KIND = {"3": "SMOCE", "4": "IE", "5": "JV"}


def read(root, tins=None):
    """{key: value} and what the reader did not use, as {path: number}. tins: the numbers of the companies, which become T-code"""
    out, seen = {}, set()
    country, code = {f"T-{g[0]}": g[2] for g in r.GROUP}, {v: f"T-{k}" for k, v in (tins or {}).items() if v}
    for x in root.iter():                                                     # every number names the country that gave it, and one that is missing says so
        if tag(x) in ("TIN", "OtherTIN"):
            x.text = code.get(x.text, x.text)
            want = {"unknown": "true", "TypeOfTIN": "GIR3004"} if x.text == "NOTIN" else {"issuedBy": country[x.text], "TypeOfTIN": "GIR3001"}
            if x.attrib != want:
                out[f"TIN attributes/{x.text}"] = str(x.attrib)

    def leaf(e):
        for x in e.iter():
            seen.add(x)
        return e.text

    def put(value, *key):
        key = "/".join(str(k) for k in key)
        assert key not in out, f"twice in the return: {key}"
        out[key] = value

    def leaves(e, *at, skip=()):
        for x in e:
            if len(x) == 0 and tag(x) not in skip:
                put(leaf(x), *at, tag(x))

    def many(e, name):
        return sorted(leaf(x) for x in kids(e, name))

    def adjustments(e, name, *at):
        for a in kids(e, name):
            item = leaf(first(a, "AdjustmentItem"))
            for x in kids(a, "Amount"):
                put(leaf(x), *at, "Adjustments", item, "-" if x.text.startswith("-") else "+")

    body = first(root, "GLOBEBody")
    by_tin = {**{f"T-{k}": k for k in r.CODES}, "NOTIN": "Y"}                 # only the fund may be without a number
    by_name = {g[1]: g[0] for g in r.GROUP}
    leaves(first(root, "MessageSpec"), "MessageSpec")
    specs = [x for x in root.iter() if tag(x) == "DocSpec"]
    ids = [leaf(first(x, "DocRefId")) for x in specs]
    put([sorted({leaf(first(x, "DocTypeIndic")) for x in specs}), len(ids) == len(set(ids)), all(len(x) == 2 for x in specs)], "DocSpec", "type, no DocRefId twice, no reference to an earlier message")
    put(leaf(first(body, "GeneralSection/CorporateStructure/UnreportChangeCorpStr")), "GeneralSection", "UnreportChangeCorpStr")
    for block in (first(body, "FilingInfo/FilingCE"), first(body, "FilingInfo/AccountingInfo"), first(body, "FilingInfo/Period"), first(body, "FilingInfo")):
        leaves(block, "FilingInfo")
    general = first(body, "GeneralSection")
    put(many(general, "RecJurCode"), "GeneralSection", "RecJurCode")
    structure = first(general, "CorporateStructure")
    for ce in [first(structure, "UPE/OtherUPE"), *kids(structure, "CE")]:
        i = first(ce, "ID")
        at = ("CE", by_name[text(i, "Name")])
        assert leaf(first(i, "TIN")) in (f"T-{at[1]}", "NOTIN")
        put(leaf(first(i, "Name")), *at, "Name")
        put(leaf(first(i, "ResCountryCode")), *at, "ResCountryCode")
        put(many(i, "Rules"), *at, "Rules")
        put(many(i, "GlobeStatus"), *at, "GlobeStatus")
        for o in kids(ce, "Ownership"):
            put(leaf(first(o, "OwnershipPercentage")), *at, "Ownership", leaf(first(o, "OwnershipType")), leaf(first(o, "TIN")))
        for x in kids(ce, "OwnershipChange"):
            on = (*at, "OwnershipChange", leaf(first(x, "ChangeDate")))
            put(many(x, "PreGlobeStatus"), *on, "PreGlobeStatus")
            for o in kids(x, "PreOwnership"):
                put(leaf(first(o, "PreOwnershipPercentage")), *on, "Ownership", leaf(first(o, "OwnershipType")), leaf(first(o, "TIN")))
        if first(ce, "QIIR") is not None:
            q = first(ce, "QIIR")
            leaves(q, *at, "QIIR")
            for x in kids(q, "Exception"):
                put(leaf(first(x, "ExceptionRule")[0]), *at, "QIIR", tag(first(x, "ExceptionRule")[0]))
                put(leaf(first(x, "TIN")), *at, "QIIR", "TIN")
        if first(ce, "QUTPR") is not None:
            leaves(first(ce, "QUTPR"), *at, "QUTPR")
    for x in kids(structure, "ExcludedEntity"):
        put([leaf(first(x, k)) for k in ("Name", "Type", "Change")], "ExcludedEntity")

    def subgroup(e):
        return "" if e is None else "-" + KIND[text(e, "TypeofSubGroup")[-1]]

    def pair(e):
        return [leaf(first(e, "TIN")), leaf(first(e, "TypeofSubGroup"))]

    for s in kids(body, "Summary"):
        g = first(s, "Jurisdiction/Subgroup")
        u = leaf(first(s, "Jurisdiction/JurisdictionName")) + subgroup(g)
        at = ("Summary", u)
        if g is not None:
            put(pair(g), *at, "Subgroup")
        put(many(s, "RecJurCode"), *at, "RecJurCode")
        put(sorted(leaf(first(x, "JurisdictionName")) for x in kids(s, "JurWithTaxingRights")), *at, "JurWithTaxingRights")
        leaves(s, *at, skip=("RecJurCode",))
        if first(s, "SBIE") is not None:
            put([leaf(first(s, "SBIE/NotApplicable")), leaf(first(s, "SBIE/NoTut"))], *at, "SBIE")
    for s in kids(body, "JurisdictionSection"):
        j = leaf(first(s, "Jurisdiction"))
        put(many(s, "RecJurCode"), "Section", j, "RecJurCode")
        put(sorted(leaf(first(x, "JurisdictionName")) for x in kids(s, "JurWithTaxingRights")), "Section", j, "JurWithTaxingRights")
        for x in kids(s, "JurWithTaxingRights"):                          # the same subgroups as in the summary
            for g in kids(x, "Subgroup"):
                assert pair(g) in [v for k, v in out.items() if k.startswith(f"Summary/{j}") and k.endswith("Subgroup")]
        for etr in kids(first(s, "GLoBETax"), "ETR"):
            u = j + subgroup(first(etr, "SubGroup"))
            if first(etr, "SubGroup") is not None:
                put(pair(first(etr, "SubGroup")), u, "SubGroup")
            for x in (first(etr, "Election") if first(etr, "Election") is not None else []):
                put([leaf(v) for v in x] if len(x) else leaf(x), u, "Election", tag(x))
            harbour = first(etr, "ETRStatus/ETRException/TransitionalCbCRSafeHarbour")
            if harbour is not None:
                leaves(harbour, u, "TransitionalCbCRSafeHarbour")
            done = first(etr, "ETRStatus/ETRComputation")
            for ce in kids(done, "CEComputation") if done is not None else []:
                at = (u, "CE", by_tin[leaf(first(ce, "TIN"))])
                for part in ("AdjustedFANIL", "NetGlobeIncome", "AdjustedIncomeTax", "AdjustedCoveredTax"):
                    leaves(first(ce, part), *at, part)
                for a in kids(first(ce, "AdjustedFANIL"), "Adjustment"):
                    for x in kids(a, "MainEntityPEandFTE", "CrossBorderAdjustments"):
                        put([leaf(first(x, "Additions")), leaf(first(x, "Reductions"))], *at, tag(x), leaf(first(x, "Basis")), leaf(first(x, "OtherTIN")), leaf(first(x, "ResCountryCode")))
                for x in kids(first(ce, "AdjustedIncomeTax"), "CrossAllocation"):
                    leaves(x, *at, "CrossAllocation", leaf(first(x, "Basis")), leaf(first(x, "OtherTIN")), leaf(first(x, "ResCountryCode")), skip=("Basis", "OtherTIN", "ResCountryCode"))
                for x in kids(ce, "OtherFAS"):
                    put(leaf(x), *at, "OtherFAS")
                leaves(first(ce, "Elections") if first(ce, "Elections") is not None else [], *at, "Elections")
                covered = first(ce, "AdjustedCoveredTax")
                adjustments(first(ce, "NetGlobeIncome"), "Adjustments", *at)
                adjustments(covered, "Adjustments", *at)
                leaves(first(covered, "DeferTaxAdjustAmt"), *at, "DeferTaxAdjustAmt")
                adjustments(first(covered, "DeferTaxAdjustAmt"), "Adjustment", *at)
            if done is None:
                continue
            o, at = first(done, "OverallComputation"), (u, "Overall")
            leaves(o, *at)
            for part in ("NetGlobeIncome", "AdjustedCoveredTax", "SubstanceExclusion", "ExcessNegTaxExpense", "QDMTT"):
                if first(o, part) is not None:
                    leaves(first(o, part), *at, part)
            if first(o, "AdditionalTopUpTax/Art4.1.5") is not None:
                leaves(first(o, "AdditionalTopUpTax/Art4.1.5"), *at, "Art4.1.5")
            adjustments(first(o, "NetGlobeIncome"), "Adjustments", *at)
            adjustments(first(o, "AdjustedCoveredTax"), "Adjustments", *at)
            deferred = first(o, "AdjustedCoveredTax/DeferTaxAdjustAmt")
            if deferred is not None:
                leaves(deferred, *at, "DeferTaxAdjustAmt")
                if first(deferred, "Recast") is not None:
                    leaves(first(deferred, "Recast"), *at, "DeferTaxAdjustAmt")
                adjustments(deferred, "Adjustments", *at)
                for a in kids(deferred, "Adjustments"):
                    for x in a.iter():
                        if tag(x) in ("RecaptureDeferred", "ReportingFiscalYear", "PriorFiscalYear"):
                            leaves(x, *at, "Adjustments", text(a, "AdjustmentItem"), "-" if text(a, "Amount").startswith("-") else "+", tag(x))
                if first(deferred, "Transition") is not None:
                    leaves(first(deferred, "Transition"), *at, "Transition")
        for lt in kids(s, "LowTaxJurisdiction"):
            leaves(lt, "LowTax", j)
            for x in kids(lt, "LTCE"):
                at = ("LowTax", j, by_tin[leaf(first(x, "TIN"))])
                leaves(first(x, "IIR"), *at)
                for p in kids(first(x, "IIR"), "ParentEntity"):
                    leaves(p, *at, leaf(first(p, "TIN")), skip=("TIN",))
            if first(lt, "UTPR/UTPRCalculation") is not None:
                leaves(first(lt, "UTPR/UTPRCalculation"), "LowTax", j, "UTPR")
    for a in kids(body, "UTPRAttribution"):
        put(many(a, "RecJurCode"), "UTPR", "RecJurCode")
        for x in kids(a, "Attribution"):
            leaves(x, "UTPR", leaf(first(x, "ResCountryCode")), skip=("ResCountryCode",))
    unread, total = {}, 0

    def walk(e, path):
        nonlocal total
        if len(e) == 0:
            total += 1
            if e not in seen:
                unread["/".join(path)] = unread.get("/".join(path), 0) + 1
        for x in e:
            walk(x, [*path, tag(x)])
    walk(root, [])
    return out, unread, total


def same(key, got, want):
    if isinstance(want, list):
        return isinstance(got, list) and len(got) == len(want) and all(same(key, a, b) for a, b in zip(got, want))
    if isinstance(want, str) or isinstance(got, list):
        return got == want
    limit = .00006 if (any(s in key for s in SHARES) or "OwnershipChange" in key) else 2 + abs(want) * 1e-8     # shares have four decimals; the books round to whole units
    return abs(float(got) - want) <= limit


def compare(path, book, more=None):
    want = expected.flat(book, more)
    got, unread, total = read(ET.parse(path).getroot(), (more or {}).get("tins"))
    rows = []
    for key in sorted({*want, *got}):
        state = "not in the return" if key not in got else "not worked out" if key not in want else "same" if same(key, got[key], want[key]) else "DIFFERENT"
        rows.append((state, key, got.get(key), want.get(key)))
    return rows, unread, total


if __name__ == "__main__":
    c, _ = r.build()
    args = [x for x in sys.argv[1:] if x != "--messy"]
    rows, unread, total = compare(args[0], c, messy.more() if len(args) < len(sys.argv) - 1 else None)
    count = {}
    for x in rows:
        count[x[0]] = count.get(x[0], 0) + 1
    print(total, "values in the return;", count)
    for x in rows:
        if x[0] != "same":
            print(*x, sep=" | ")
    print("not read:", unread)
    if len(args) > 1:
        with open(args[1], "w", newline="", encoding="utf-8-sig") as fh:
            csv.writer(fh).writerows([("result", "field", "return", "separate calculation"), *rows])
