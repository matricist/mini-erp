"""The made-up group of realistic.py the way companies would really send it: tagged trial balances with split accounts, their own
headings and tag values, amounts typed as text, outside shareholders, interests sold during the year and managed items.

Writes two workbooks for the engine, one with mistakes and one corrected, and a list of the mistakes with what must be said about each.

Usage: python3 tests/fixtures/messy.py folder     (needs openpyxl and numpy)
"""
import json
import os
import random
import sys

import openpyxl
from openpyxl.styles import Font, PatternFill

import gir_expected as expected
import realistic as r

M, B = 10 ** 6, 10 ** 9
TAGS = {  # the meaning in realistic.py: the tag of the interface
    "no_adjustment": "N00", "dividend_included": "N00", "dividend_excluded": "I02", "equity_gain": "I03", "revaluation": "I04", "asymmetric_fx": "I06", "policy_disallowed": "I07", "prior_error": "I08",
    "policy_change": "I09", "pension": "I10", "debt_release": "I11", "stock_compensation": "I12", "fair_value": "I15", "intragroup_financing": "I17", "capital_distribution": "I20", "covered_tax": "N00",
    "tax_on_excluded_income": "T02", "tax_of_payer": "T03", "tax_in_expenses": "T04", "tax_uncertain": "T05", "tax_late": "T06", "tax_uncertain_paid": "T07", "tax_refund_in_income": "T08",
    "credit_qualified_in_tax": "T09", "credit_other_in_income": "T10", "tax_in_equity": "T17", "deferred": "D00", "deferred_loss": "D10", "deferred_excluded_income": "D01", "deferred_disallowed": "D02",
    "deferred_unclaimed": "D03", "deferred_valuation": "D04", "deferred_rate_change": "D05", "deferred_credit": "D06", "deferred_disallowed_paid": "D08", "deferred_recapture_paid": "D09", "reorganisation": "I05",
    "arms_length": "I13", "policyholder_tax": "I19", "of_establishment": "P01", "tax_flow_through_benefit": "T11", "tax_prior_year": "T12", "tax_of_establishment": "T21", "tax_transparent": "T22",
    "tax_cfc": "T23", "tax_hybrid": "T24", "tax_to_main_entity": "T28", "payroll_local": "W01", "payroll_abroad": "N00",
}
# ---- What the companies call things. One value may stand for several tags; a tag without a name of its own is used as it is.
OWN_TAGS = {"W01": "급여-현지", "I12 W01": "주식보상/현지급여", "I10 W01": "퇴직급여(현지)", "D00": "이연-일시적차이", "D10": "이연-결손금", "I07": "벌과금", "T03": "배당원천세", "T05": "불확실세액", "P01 W01": "지점급여", "P01": "지점귀속"}
OWN_HEADINGS = {"company": "법인코드", "year": "회계연도", "account": "계정과목", "counterparty": "관계사", "tag": "P2구분", "opening": "기초잔액", "closing": "기말잔액", "tag_amount": "조정대상금액", "tag_rate": "적용세율", "account_name": "계정명"}
CODE = {"H": "1000", "E": "2100", "P": "2200", "V": "VN01", "W": "VN02", "S": "SG01", "F": "PH01", "C": "CN01", "U": "US01", "D": "DE01", "M": "HU01", "I": "IN01", "N": "IN02", "Y": "KY01", "J": "PH90", "A": "2900", "B": "2100-MNL", "X": "9000"}
PARTNER = {k: f"IC-{v}" for k, v in CODE.items()}                             # the trial balances name partners by another number
TIN = {"H": "110-81-00001", "E": "110-81-00002", "P": "110-81-00003", "V": "0300000004", "W": "0300000005", "S": "202500006K", "F": "000-000-007-000", "C": "91310000MA0000008X", "U": "00-0000009", "D": "DE000000010",
       "M": "00000011-2-41", "I": "AAAAA0012A", "N": "AAAAA0013B", "Y": None, "J": "000-000-015-000", "A": "110-81-00016", "B": "000-000-017-001", "X": "110-82-00018"}
# account of realistic.py: the accounts the companies split it into
SPLIT = {
    "wages": ["급여", "상여금", "제수당"], "opex": ["지급수수료", "복리후생비", "여비교통비", "세금과공과", "소모품비"], "sales": ["제품매출", "상품매출", "매출에누리"], "cogs": ["재료비", "제조경비"], "tax": ["법인세비용", "지방소득세비용"],
    "cash": ["보통예금", "외화예금", "현금성자산"], "ppe": ["건물", "기계장치", "공구기구비품"], "accdep": ["건물 감가상각누계액", "기계장치 감가상각누계액"], "dtax": ["이연법인세비용(자산)", "이연법인세비용(부채)"], "ar": ["외상매출금", "미수금"], "dep": ["감가상각비-건물", "감가상각비-기계"],
}
# ---- What the trial balance does not say. Interests: the last day of the year, unless dates are given.
HOLDINGS = [
    ("H", "E", 100), ("H", "P", 70), ("X", "P", 5), ("OUTSIDE", "P", 25), ("E", "V", 100), ("P", "W", 100), ("H", "S", 100), ("S", "F", 90), ("OUTSIDE", "F", 10), ("E", "C", 100), ("H", "U", 60), ("E", "U", 40), ("H", "D", 100), ("D", "M", 100), ("H", "I", 100),
    ("P", "N", 40), ("P", "N", 2, None, "2025-06-30"), ("H", "Y", 60), ("H", "J", 50), ("OUTSIDE", "J", 50), ("H", "A", 30), ("E", "B", 100),
]
ENTRIES = [  # item, company, country, year, value
    ("C01", None, "CN", None, 500 * M), ("C06", "E", None, None, 120 * M), ("C07", "E", None, None, 90 * M),
    *[(f"M{11 + i}", None, "US", None, x * M) for i, x in enumerate((25, 25, 40, 10, 130, 5, 12, 115, 4))], ("M13", None, "KR", None, "1,000,000,000"), ("M20", None, "KR", 2024, "yes"),
    ("M51", None, "VN", None, "VAS"), ("M56", None, "VN", None, "VND"), ("M55", None, "VN", None, "no"), ("M61", None, "DE", None, 400 * M),
    ("M71", "V", None, None, "Vietnamese Accounting Standards"), ("M72", "I", None, None, "yes"), ("M01", None, "US", None, 700 * M), ("M02", None, "US", None, 60 * M), ("M03", None, "US", None, 90 * M), ("M04", None, "US", None, 670 * M),
]
SETTINGS = [
    ("group_name", "모의그룹"), ("year", 2025), ("currency", "KRW"), ("eur_rate", "1,500"), ("upe_tax_rate", 24), ("accounting_standard", "K-IFRS"), ("doc_type_indic", "OECD11"), ("sending_entity", "1108100001"), ("transmitting_country", "KR"),
    ("receiving_country", "KR"), ("contact", "Tax team & Co. <GIR>"), ("warning", "Made-up data"), ("message_ref_id", "KR2025KR-MOCK-0001"), ("timestamp", "2026-06-30T09:00:00"), ("doc_ref_prefix", "KR2025-MOCK"), ("additional_info", "가상의 자료입니다."),
]
ELECTIONS = [("3.2.2", "KR", 2025), ("3.2.5", "SG", 2025), ("tcsh", "DE", 2025), ("tcsh", "CN", 2025), ("3.2.1c", "US", 2024, "U")]


def more():
    """What the entries, the settings and the sale of an interest above change in the separate calculation of gir_expected.py."""
    value = {(i, k or j): v for i, k, j, _, v in ENTRIES}
    overall = lambda j, *at: "/".join((j, "Overall", *at))
    s = dict(SETTINGS)
    message = {"SendingEntityIN": s["sending_entity"], "TransmittingCountry": "KR", "ReceivingCountry": "KR", "MessageType": "GIR", "Warning": s["warning"], "Contact": s["contact"], "MessageRefId": s["message_ref_id"], "MessageTypeIndic": "GIR101",
               "ReportingPeriod": "2025-12-31", "Timestamp": s["timestamp"]}
    passed = {
        "DocSpec/type, no DocRefId twice, no reference to an earlier message": [["OECD11"], True, True],
        **{overall("US", "Adjustments", "GIR2509", "+", x): value[f"M{11 + i}", "US"] for i, x in enumerate(expected.RECAPTURE)}, overall("KR", "Adjustments", "GIR2501", "-", "RecaptureDeferred", "DTLRFY"): 1e9,
        overall("KR", "Transition", "Year"): "2024-01-01", overall("VN", "QDMTT", "FAS"): "VAS", overall("VN", "QDMTT", "Currency"): "VND", overall("VN", "QDMTT", "DeMinAvailable"): "false",
        "VN/CE/V/OtherFAS": value["M71", "V"], "IN/CE/I/Elections/Art3.2.1": "true", "US/Election/Art3.2.1.c": ["true", "2024-01-01", *[str(value[f"M0{i}", "US"]) for i in (1, 2, 3, 4)]],
    }
    return {
        "tins": TIN, "group": s["group_name"], "filing": {"AdditionalInfo": s["additional_info"]}, "message": message, "passed": passed, "negative": {"CN": value["C01", "CN"]}, "carrying": {"E": (value["C06", "E"], value["C07", "E"])}, "cash": {"DE": value["M61", "DE"]},
        # A foundation outside the rules holds 5% of P, and E 40% of U. The interest of H in each company stays the same.
        "owners": {"P": [("GIR801", "T-H", .7), ("GIR805", "NOTIN", .05), ("GIR806", "NOTIN", .25)], "U": [("GIR801", "T-H", .6), ("GIR802", "T-E", .4)]},
        # P held 42% of N until 30 June and 40% from 1 July. The group had 29.4% then: a Minority-Owned Constituent Entity before and after.
        "changes": [("N", "2025-07-01", ["GIR701", "GIR709"], [("GIR802", "T-P", .42), ("GIR806", "NOTIN", .58)])],
    }


def number(chart, account, part=0):
    """The same number means something else in another chart."""
    n, i = len(r.ACCOUNTS), list(r.ACCOUNTS).index(account)
    return str(10_000_000 + i * 1000 + part * 10) if chart == "K" else f"00{100_000 + ((i * 7) % n) * 100 + part * 10}" if chart == "G" else str(40_000 + ((i * 11 + 5) % n) * 10 + part)


def typed(v, how):
    """An amount as people type it."""
    v = round(v)
    return v if how > 2 else f"{v:,}" if how else f"{abs(v):,}-" if v < 0 else f"{v:,}"


def build():
    rng = random.Random(7)
    c, _ = r.build()
    tables = {"Settings": [["field", "value"], *map(list, SETTINGS)]}
    chart = {g[0]: g[4] for g in r.GROUP}
    balances, plain, used = [], {}, set()
    for g in r.GROUP:
        k = g[0]
        sums = {}

        def add(l, opening):
            tag = l.get("tag")
            code = " ".join(TAGS[t] for t in tag.split("+")) if tag else None
            key = (l["account"], l["partner"], code, l.get("rate"), l.get("base") is not None)
            s = sums.setdefault(key, [0, 0, 0])
            s[0] += l["amount"] if opening else 0
            s[1] += l["amount"]
            s[2] += l.get("base") or 0
        for l in c[k].opening:
            add(l, True)
        for d in c[k].docs:
            for l in d["lines"]:
                add(l, False)
        for (account, partner, code, rate, sized), (opening, closing, base) in sums.items():
            names = SPLIT.get(account, [r.ACCOUNTS[account][0]])
            if sized or len(names) == 1:
                parts = [(0, opening, closing)]
            else:
                # Untagged amounts and wages have a reversal among their parts. An adjustment keeps its sign, or additions and reductions would change.
                free = code in (None, "W01", "N00")
                weight = [rng.uniform(.2, .6) for _ in names]
                if free and len(names) > 2:
                    weight[-1] = -.05
                rest_o, rest_c, parts = opening, closing, []
                for i, w in enumerate(weight[:-1] if True else weight):
                    w = weight[i + 1] / sum(weight)
                    o, x = round(opening * w), round(closing * w)
                    parts.append((i + 1, o, x))
                    rest_o, rest_c = rest_o - o, rest_c - x
                parts.insert(0, (0, rest_o, rest_c))
            for i, o, x in parts:
                if not o and not x:
                    continue
                n = number(chart[k], account, i)
                used.add((chart[k], account, i))
                plain[k, n] = plain.get((k, n), 0) + x
                # Now and then an ERP exports an account by cost centre, in rows of their own.
                pieces = [(o, x)] if sized or rng.random() > .2 or abs(x) < 1000 else [(round(o * .3), round(x * .3)), (o - round(o * .3), x - round(x * .3))]
                for a, b in pieces:
                    own = OWN_TAGS.get(code, code)
                    if code and code not in OWN_TAGS and " " in code and rng.random() < .5:
                        own = ", ".join(reversed(code.split()))                # in another order, with a comma
                    how = rng.randrange(8)
                    balances.append({"company": CODE[k], "year": r.YEAR, "account": n, "account_name": names[i], "counterparty": PARTNER.get(partner), "tag": own, "opening": typed(a, how) if a else None,
                                     "closing": typed(b, how), "tag_amount": typed(base, how) if sized else None, "tag_rate": rate, "k": k, "code": code, "base_account": account})
    tables["balances"] = balances
    tables["Trial balance"] = [["company", "year", "account", "closing"], *[[CODE[k], r.YEAR, n.lstrip("0"), v] for (k, n), v in plain.items()]]
    tables["Account mapping"] = [["chart", "account", "account_name", "target", "default_tag"],
                                 *[[ch, int(number(ch, a, i)), SPLIT.get(a, [r.ACCOUNTS[a][0]])[i], r.ACCOUNTS[a][1], "A01" if a == "ppe_reval" else None] for ch, a, i in sorted(used)]]
    tables["Control"] = [["company", "company_id", "company_name", "country", "currency", "chart", "controller", "consolidation", "kind", "employees", "tin", "tin_type", "excluded_type"]]
    for code, name, country, currency, ch, controller, _, _, kind, people in r.GROUP:
        tables["Control"].append([CODE[code], PARTNER[code], name, country, currency, ch, CODE.get(controller), "EQUITY" if kind == "EQUITY" else None, "PE" if code == "B" else None if kind == "EQUITY" else kind or None, people, TIN[code], None, "GIR1003" if code == "X" else None])
    tables["Ownership"] = [["holder", "company", "ratio", "start_date", "end_date"], *[[CODE.get(h[0], h[0]), CODE[h[1]], h[2], *(list(h[3:]) + [None] * 2)[:2]] for h in HOLDINGS]]
    tables["Exchange rates"] = [["year", "currency", "average", "closing"], *[[r.YEAR, j, *v] for j, v in r.RATES.items() if j != "KRW"]]
    tables["Jurisdictions"] = [["country", "iir", "qualified_iir", "qualified_utpr", "qdmtt"], *[[j, *["yes" if w in t.split() else "no" for w in ("iir", "qiir", "qutpr", "qdmtt")]] for j, t in r.LAW.items()]]
    tables["Elections"] = [["election", "country", "company", "election_year", "revocation_year"], *[[e, j, CODE[k[0]] if k else None, y, None] for e, j, y, *k in ELECTIONS]]
    tables["Brought forward and managed"] = [["item", "company", "country", "year", "counterparty", "value"], *[[i, CODE.get(k), j, y, None, v] for i, k, j, y, v in ENTRIES]]
    tables["Names"] = [["sheet", "key", "own_name"], *[["Tagged trial balance", k, v] for k, v in OWN_HEADINGS.items()], *[["tag", k, v] for k, v in OWN_TAGS.items()]]
    return tables


def spoil(t):
    """Mistakes a company could make, and words that must be said about each: (what was done, where it must show, words)"""
    rows, done = t["balances"], []

    def one(k, test):
        return next(x for x in rows if x["k"] == k and test(x))

    def note(what, where, *words):
        done.append({"what": what, "where": where, "words": list(words)})
    # A trial balance that cannot be read as a whole
    x = one("S", lambda x: x["base_account"] == "opex")
    x["account"] = "00999999"
    note("SG01: 매핑표에 없는 계정", "held", "SG01", "999999")
    x = one("F", lambda x: x["counterparty"])
    x["counterparty"] = "IC-7777"
    note("PH01: 그룹에 없는 관계사 번호", "held", "PH01", "IC-7777")
    rows.remove(one("C", lambda x: x["base_account"] == "cogs"))
    note("CN01: 매출원가 한 줄 누락", "held", "CN01", "differ by")
    x = one("U", lambda x: x["base_account"] == "opex" and not x["tag"])
    x["closing"] = "12.345.678,90"
    note("US01: 읽을 수 없는 숫자 12.345.678,90", "held", "US01", "not a number")
    one("D", lambda x: x["base_account"] == "wages")["year"] = 2024
    note("DE01: 다른 연도(2024)의 줄", "held", "DE01", "2024")
    # Amounts whose tag does not fit
    x = one("E", lambda x: x["code"] == "I07")
    x["tag"] = "I07 I15"
    note("2100: 함께 쓸 수 없는 태그 I07과 I15", "open", "2100", "I07", "I15")
    one("E", lambda x: x["code"] == "I10 W01")["tag_amount"] = None
    note("2100: 퇴직급여의 태그 금액 누락", "open", "2100", "I10")
    x = one("E", lambda x: x["code"] == "I12 W01")
    x["tag_amount"] = -abs(int(str(x["tag_amount"]).replace(",", "").rstrip("-")))
    note("2100: 주식보상 태그 금액의 부호가 반대", "open", "2100", "I12")
    one("P", lambda x: x["code"] == "T05")["tag"] = "불확실세엑"
    note("2200: 연결되지 않은 태그 값(오타)", "open", "2200", "불확실세엑")
    one("P", lambda x: x["base_account"] == "opex" and not x["tag"])["tag"] = "T05"
    note("2200: 판관비 계정에 법인세 태그 T05", "open", "2200", "T05")
    one("V", lambda x: x["code"] == "D00")["tag_rate"] = .1
    note("VN01: 세율 10%를 0.1로 입력", "open", "VN01", "rate")
    one("M", lambda x: x["code"] == "D00")["tag"] = None
    note("HU01: 이연법인세에 태그 없음", "open", "HU01", "No tag")
    one("H", lambda x: x["code"] == "I02")["tag"] = None
    note("1000: 외부 배당에 태그 없음", "open", "1000", "No tag")
    one("W", lambda x: x["code"] == "W01")["tag"] = None
    note("VN02: 급여에 태그 없음", "open", "VN02", "No tag")
    # Balanced, but not what the ledger says
    a, b = one("I", lambda x: x["base_account"] == "cogs"), one("I", lambda x: x["base_account"] == "opex")
    a["closing"], b["closing"] = b["closing"], a["closing"]
    note("IN01: 두 계정의 금액이 서로 바뀜 (차대변은 맞음)", "differences", "모의인디아")
    # The other sheets
    own = t["Ownership"]
    next(x for x in own if x[0] == "OUTSIDE" and x[1] == "2200")[2] = 40
    note("지분구조: 2200의 지분 합계가 115%", "faults", "모의화학", "115")
    next(x for x in t["Control"] if x[0] == "KY01")[3] = "CYM"
    note("지배구조: 국가 코드가 세 글자(CYM)", "faults", "CYM")
    t["Exchange rates"] = [x for x in t["Exchange rates"] if x[1] != "INR"]
    note("환율: INR 누락", "faults", "INR")
    t["Elections"].append(["3.2.9", "KR", None, 2025, None])
    note("선택: 없는 선택 규정 3.2.9", "faults", "3.2.9")
    t["Brought forward and managed"].append(["M99", None, "KR", None, None, 1])
    note("관리항목: 없는 코드 M99", "faults", "M99")
    t["Brought forward and managed"].append(["M71", "FR01", None, None, None, "IFRS"])
    note("관리항목: 없는 회사 FR01", "faults", "FR01")
    return done


def write(t, path):
    wb = openpyxl.Workbook()
    wb.remove(wb.active)
    heads = ["account_name", "company", "year", "account", "tag", "counterparty", "tag_rate", "opening", "closing", "tag_amount"]      # another order than that of the engine
    rows = [["코스트센터", *[OWN_HEADINGS[h] for h in heads], "비고"]]
    for i, x in enumerate(t["balances"]):
        rows.append([f"CC{i % 9 + 1}00", *[x[h] for h in heads], "ERP 추출" if i % 50 == 0 else None])
        if i % 400 == 399:
            rows.append([])                                                   # an empty row in between
    for name in ("Settings", "Tagged trial balance", "Trial balance", "Control", "Ownership", "Jurisdictions", "Exchange rates", "Account mapping", "Brought forward and managed", "Elections", "Names"):
        ws = wb.create_sheet(name)
        for row in rows if name == "Tagged trial balance" else t[name]:
            ws.append(row)
        for x in ws[1]:
            x.font, x.fill = Font(bold=True), PatternFill("solid", fgColor="DDE6F0")
        ws.freeze_panes = "A2"
        for col in ws.iter_cols(min_row=1, max_row=min(ws.max_row, 60)):
            ws.column_dimensions[col[0].column_letter].width = min(40, max(10, *(len(str(x.value or "")) * 1.6 for x in col)))
    wb.save(path)


if __name__ == "__main__":
    out = sys.argv[1]
    os.makedirs(out, exist_ok=True)
    clean = build()
    write(clean, os.path.join(out, "input-corrected.xlsx"))
    dirty = build()
    mistakes = spoil(dirty)
    write(dirty, os.path.join(out, "input-with-mistakes.xlsx"))
    with open(os.path.join(out, "mistakes.json"), "w") as fh:
        json.dump(mistakes, fh, ensure_ascii=False, indent=1)
    print(len(clean["balances"]), "rows,", len({x["account"] for x in clean["balances"]}), "accounts,", len(mistakes), "mistakes")
