"""A made-up multinational whose books use every Pillar Two tag, and the result worked out without mini-erp.

The ledger and the expected figures both come from the same list of facts (what happened in each company), but by two
separate routes: `Company` books the facts as journal lines with a tag, and `expected` applies the Model Rules to the
facts themselves. It never looks at a tag, nor at any code of this repository. Ownership and the shares of the charging
rules come from the Taxing Rights Model of github.com/matricist/oecd-pillar2-dx-model.

Some amounts fall under two rules at once; their facts state the outcome of the rules, and the tags name both.

Every name, amount and rate is invented, and which country has which rule is an assumption of the test.

Usage: python3 tests/fixtures/realistic.py ../oecd-pillar2-dx-model     (needs numpy)
"""
import contextlib
import io
import json
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
YEAR = 2025
GROUP_CURRENCY = "KRW"
RATES = {"KRW": (1, 1), "USD": (1420, 1440), "VND": (.055, .0548), "SGD": (1085, 1115), "PHP": (24.8, 24.5), "CNY": (197, 206), "EUR": (1605, 1690), "HUF": (4.0, 4.3), "INR": (16.3, 16.1)}
LAW = {"KR": "iir qiir qutpr", "SG": "iir qiir qdmtt", "VN": "iir qiir qdmtt", "DE": "iir qiir qutpr qdmtt", "HU": "iir qiir qdmtt", "PH": "", "CN": "", "US": "", "IN": "", "KY": ""}
ELECTIONS = [["3.2.2", "KR"], ["3.2.5", "SG"], ["tcsh", "DE"], ["tcsh", "CN"]]

# code, name, country, currency, chart, controller, holder, share, kind, employees
GROUP = [
    ("H", "모의홀딩스", "KR", "KRW", "K", None, None, 0, "UPE", 80),
    ("E", "모의전자", "KR", "KRW", "K", "H", "H", 1, "", 2400),
    ("P", "모의화학", "KR", "KRW", "K", "H", "H", .7, "", 900),
    ("V", "모의비나", "VN", "VND", "G", "E", "E", 1, "", 5200),
    ("W", "모의화학비나", "VN", "VND", "G", "P", "P", 1, "", 700),
    ("S", "모의아시아", "SG", "SGD", "G", "H", "H", 1, "", 60),
    ("F", "모의필리핀", "PH", "PHP", "G", "S", "S", .9, "", 1500),
    ("C", "모의차이나", "CN", "CNY", "G", "E", "E", 1, "", 1100),
    ("U", "모의아메리카", "US", "USD", "A", "H", "H", 1, "", 300),
    ("D", "모의도이칠란트", "DE", "EUR", "A", "H", "H", 1, "", 400),
    ("M", "모의헝가리", "HU", "HUF", "A", "D", "D", 1, "", 650),
    ("I", "모의인디아", "IN", "INR", "G", "H", "H", 1, "", 350),
    ("N", "모의케미칼인디아", "IN", "INR", "G", "P", "P", .4, "", 500),   # held 28% by the UPE: minority-owned
    ("Y", "모의펀드", "KY", "USD", "A", "H", "H", .6, "INVESTMENT", 0),
    ("J", "모의합작필리핀", "PH", "PHP", "G", None, "H", .5, "EQUITY", 420),
    ("A", "모의관계기업", "KR", "KRW", "K", None, "H", .3, "EQUITY", 100),
    ("B", "모의전자 마닐라지점", "PH", "PHP", "G", "E", "E", 1, "", 45),      # a permanent establishment, partly in the books of E
    ("X", "모의재단", "KR", "KRW", "K", "H", None, 0, "EXCLUDED", 10),
]
CODES = [g[0] for g in GROUP]
OUT_OF_DEFERRED = {"excluded_income": "GIR2501", "disallowed": "GIR2502", "unclaimed": "GIR2503", "valuation": "GIR2504", "rate_change": "GIR2505", "credit": "GIR2506", "disallowed_paid": "GIR2508", "recapture_paid": "GIR2509"}

# account: name, account of mini-erp, category (asset, liability, equity, revenue, expense)
ACCOUNTS = {
    "cash": ("보통예금", "1010", "a"), "ar": ("외상매출금", "1100", "a"), "ar_ic": ("관계회사 채권", "1100", "a"), "stock": ("재고자산", "1200", "a"),
    "subs": ("종속·관계기업투자", "1300", "a"), "shares": ("지분증권", "1300", "a"), "ppe": ("유형자산", "1400", "a"), "accdep": ("감가상각누계액", "1400", "a"),
    "ppe_reval": ("유형자산 재평가액", "1400", "a"), "dta": ("이연법인세", "1600", "a"), "ap": ("외상매입금", "2010", "l"), "ap_ic": ("관계회사 채무", "2010", "l"),
    "accrued": ("미지급비용", "2010", "l"), "loan": ("차입금", "2100", "l"), "taxdue": ("미지급법인세", "2200", "l"), "capital": ("자본금", "3010", "q"), "re": ("이익잉여금", "3020", "q"),
    "div": ("배당금", "3030", "q"), "oci": ("기타포괄손익누계액", "3050", "q"), "option": ("주식선택권", "3060", "q"), "sales": ("매출", "4010", "r"), "sales_ic": ("관계회사 매출", "4010", "r"),
    "div_in": ("배당금수익", "4020", "r"), "other_in": ("잡이익", "4040", "r"), "fin_gain": ("금융자산손익", "4050", "r"), "asset_gain": ("자산처분손익", "4060", "r"), "fx": ("외환손익", "4070", "r"),
    "cogs": ("매출원가", "5010", "e"), "wages": ("급여", "5110", "e"), "pension": ("퇴직급여", "5110", "e"), "option_cost": ("주식보상비용", "5110", "e"), "dep": ("감가상각비", "5120", "e"),
    "opex": ("판매비와관리비", "5130", "e"), "fines": ("벌과금", "5130", "e"), "interest": ("이자비용", "5210", "e"), "tax": ("당기법인세비용", "5910", "e"), "dtax": ("이연법인세비용", "5920", "e"),
    "p2tax": ("필라2 법인세비용", "5930", "e"), "p2due": ("필라2 법인세부채", "2210", "l"),
}


class Company:
    """Books what happens in a company and keeps the facts apart from the bookings. Debit positive."""

    def __init__(self, code):
        self.code, self.docs, self.facts, self.opening = code, [], [], []

    def doc(self, date, text, *lines):
        """line: account, amount, then optionally tag, base, rate, partner"""
        full = [dict(zip(("account", "amount", "tag", "base", "rate", "partner"), list(l) + [None] * (6 - len(l)))) for l in lines]
        for l in full:
            l["amount"] = round(l["amount"])
        gap = -sum(l["amount"] for l in full[1:])
        assert abs(gap - full[0]["amount"]) <= 2, (self.code, text, full)
        full[0]["amount"] = gap                                 # a rounding difference goes to the first line
        self.docs.append({"date": f"{YEAR}-{date}", "text": text, "lines": [l for l in full if l["amount"]]})
        return full

    def fact(self, kind, amount=0, **more):
        self.facts.append({"kind": kind, "amount": amount, **more})


def build():
    c = {code: Company(code) for code in CODES}
    rate = {g[0]: RATES[g[3]][0] for g in GROUP}
    month = lambda m, d=28: f"{m:02d}-{d:02d}"
    share = [.07, .07, .08, .08, .08, .09, .08, .07, .09, .09, .09, .11]    # the year is not flat

    def trade(code, sales, cogs, wages, dep, opex, away=0):
        """Twelve months of ordinary business with third parties. away: wages of staff working in another country."""
        x = c[code]
        for m, s in enumerate(share, 1):
            q = lambda v: round(v * s)
            x.doc(month(m, 10), f"{m}월 매입", ("stock", q(cogs)), ("ap", -q(cogs)))
            x.doc(month(m, 20), f"{m}월 매출", ("ar", q(sales)), ("sales", -q(sales)))
            x.doc(month(m, 20), f"{m}월 매출원가", ("cogs", q(cogs)), ("stock", -q(cogs)))
            x.doc(month(m, 25), f"{m}월 급여", ("cash", -q(wages) - q(away)), ("wages", q(wages), "payroll_local"), *([("wages", q(away), "payroll_abroad")] if away else []))
            x.fact("wages", q(wages))
            x.doc(month(m, 26), f"{m}월 대금 수금", ("cash", q(sales) * .9), ("ar", -q(sales) * .9))
            x.doc(month(m, 27), f"{m}월 대금 지급", ("ap", q(cogs) * .92), ("cash", -q(cogs) * .92))
            x.doc(month(m, 28), f"{m}월 감가상각", ("dep", q(dep)), ("accdep", -q(dep)))
            # An accrual at the end of the month, taken back when the invoice comes.
            x.doc(month(m, 28), f"{m}월 비용 예정액", ("opex", q(opex) * .3), ("accrued", -q(opex) * .3))
            x.doc(month(m, 28), f"{m}월 비용 예정액 취소", ("accrued", q(opex) * .3), ("opex", -q(opex) * .3))
            x.doc(month(m, 28), f"{m}월 판매비와관리비", ("opex", q(opex)), ("cash", -q(opex)))

    def supply(seller, buyer, won, margin):
        """Goods sold within the group each quarter, all of them sold on by the buyer in the same year."""
        for m in (3, 6, 9, 12):
            a, b = round(won / 4 / rate[seller]), round(won / 4 / rate[buyer])
            c[seller].doc(month(m, 15), f"{buyer} 납품", ("ar_ic", a, None, None, None, buyer), ("sales_ic", -a, None, None, None, buyer))
            c[seller].doc(month(m, 15), f"{buyer} 납품 원가", ("cogs", a * (1 - margin)), ("cash", -a * (1 - margin)))
            c[buyer].doc(month(m, 16), f"{seller} 매입", ("cogs", b), ("ap_ic", -b, None, None, None, seller))
            if m != 12:
                c[seller].doc(month(m, 28), f"{buyer} 수금", ("cash", a), ("ar_ic", -a, None, None, None, buyer))
                c[buyer].doc(month(m, 28), f"{seller} 지급", ("ap_ic", b, None, None, None, seller), ("cash", -b))

    def service(seller, buyer, won):
        a, b = round(won / rate[seller]), round(won / rate[buyer])
        c[seller].doc("12-20", f"{buyer} 경영지원 용역", ("ar_ic", a, None, None, None, buyer), ("other_in", -a, None, None, None, buyer))
        c[buyer].doc("12-20", f"{seller} 경영지원 용역", ("opex", b, None, None, None, seller), ("ap_ic", -b, None, None, None, seller))

    def dividend(payer, holder, amount, withheld=0):
        """amount in the currency of the payer; the holder receives its share."""
        part = next(g[7] for g in GROUP if g[0] == payer)
        got, tax = round(amount * part * rate[payer] / rate[holder]), round(amount * part * rate[payer] / rate[holder] * withheld)
        c[payer].doc("04-10", "결산배당", ("div", amount, None), ("cash", -amount))
        c[holder].doc("04-12", f"{payer} 배당", ("cash", got - tax), ("div_in", -got, None, None, None, payer), *([("tax", tax, "tax_of_payer", None, None, payer)] if tax else []))
        c[holder].fact("dividend", got, excluded=got, payer=payer)
        if tax:
            c[holder].fact("tax", tax, to=payer)

    def tax(code, amount):
        for m, part in ((3, .2), (6, .25), (9, .25), (12, .3)):
            a = round(amount * part)
            c[code].doc(month(m), f"{m}월 법인세", ("tax", a, "covered_tax"), ("taxdue", -a))
            c[code].fact("tax", a)
        c[code].doc("08-31", "법인세 중간예납", ("taxdue", amount * .4), ("cash", -amount * .4))

    def deferred(code, amount, rate_, kind="temporary", date="12-31", text="이연법인세"):
        """amount: the expense, negative for income."""
        tags = {"temporary": "deferred", "loss": "deferred_loss", "excluded_income": "deferred_excluded_income", "disallowed": "deferred_disallowed", "unclaimed": "deferred_unclaimed",
                "valuation": "deferred_valuation", "rate_change": "deferred_rate_change", "credit": "deferred_credit",
                "disallowed_paid": "deferred_disallowed_paid", "recapture_paid": "deferred_recapture_paid"}
        c[code].doc(date, text, ("dtax", amount, tags[kind], None, rate_ if kind in ("temporary", "loss") else None), ("dta", -amount))
        c[code].fact("deferred", round(amount), rate=rate_, origin=kind)

    M, B = 10 ** 6, 10 ** 9
    #      code  sales      cogs       wages     dep      opex      wages abroad
    trade("H", 12 * B, 0, 6 * B, 1 * B, 3 * B)
    trade("E", 1_160 * B, 610 * B, 95 * B, 40 * B, 70 * B, 4 * B)
    trade("P", 420 * B, 300 * B, 38 * B, 25 * B, 22 * B)
    trade("V", 1_900 * B, 1_300 * B, 620 * B, 240 * B, 180 * B)
    trade("W", 2_100 * B, 1_250 * B, 150 * B, 120 * B, 90 * B)
    trade("S", 131 * M, 62 * M, 7 * M, .9 * M, 5 * M, .6 * M)
    trade("F", 3_900 * M, 2_450 * M, 520 * M, 210 * M, 180 * M)
    trade("C", 820 * M, 560 * M, 78 * M, 31 * M, 44 * M)
    trade("U", 206 * M, 88 * M, 21 * M, 3 * M, 12 * M)
    trade("D", 178 * M, 104 * M, 26 * M, 4 * M, 9 * M)
    trade("M", 21 * B, 13 * B, 2.6 * B, .8 * B, 1.1 * B)
    trade("I", 900 * M, 820 * M, 210 * M, 60 * M, 150 * M)
    trade("N", 3_200 * M, 2_100 * M, 260 * M, 130 * M, 140 * M)
    trade("J", 5_600 * M, 3_600 * M, 410 * M, 260 * M, 210 * M)
    trade("A", 80 * B, 61 * B, 7 * B, 3 * B, 4 * B)
    trade("X", 1 * B, 0, .4 * B, .1 * B, .3 * B)
    supply("V", "E", 120 * B, .22)
    supply("E", "U", 90 * B, .18)
    supply("F", "S", 40 * B, .25)
    supply("C", "E", 60 * B, .15)
    supply("M", "D", 25 * B, .2)
    service("H", "E", 9 * B)
    service("H", "V", 4 * B)
    service("H", "D", 2 * B)

    # ---- dividends within the group and from associates
    dividend("E", "H", 30 * B)
    dividend("P", "H", 10 * B)
    dividend("V", "E", 200 * B, .05)
    dividend("F", "S", 400 * M, .15)
    dividend("J", "H", 300 * M, 0)
    dividend("A", "H", 2 * B, 0)

    # ---- taxes: low in VN, PH, HU, KY and CN, and low in KR because of credits
    for code, amount in (("H", 1.1 * B), ("E", 9.5 * B), ("P", 3.9 * B), ("V", 12 * B), ("W", 24 * B), ("S", 1.6 * M), ("F", 38 * M), ("C", 10 * M), ("U", 2.4 * M),
                         ("D", 5.4 * M), ("M", 310 * M), ("N", 42 * M), ("J", 62 * M), ("A", 1 * B)):
        tax(code, round(amount))

    # ---- shares outside the group
    h, e, p, s, u, d, f_, y = (c[k] for k in "HEPSUDFY")
    h.doc("04-30", "상장주식 배당 (1년 이상 보유)", ("cash", 1_800 * M), ("div_in", -1_800 * M, "dividend_excluded"))
    h.fact("dividend", 1_800 * M, excluded=1_800 * M)
    h.doc("05-15", "상장주식 배당 (일부는 최근 취득)", ("cash", 900 * M), ("div_in", -900 * M, "dividend_excluded", -600 * M))
    h.fact("dividend", 900 * M, excluded=600 * M)
    s.doc("06-10", "단기 보유 주식 배당", ("cash", .5 * M), ("div_in", -.5 * M, "dividend_included"))
    s.fact("dividend", .5 * M, excluded=0)
    h.doc("04-30", "제외배당에 붙은 세금", ("tax", 90 * M, "tax_on_excluded_income"), ("cash", -90 * M))
    h.fact("tax", 90 * M, reason="excluded_income")
    h.doc("12-31", "15% 보유 주식 평가이익", ("shares", 2_500 * M), ("fin_gain", -2_500 * M, "equity_gain"))
    h.fact("equity_gain", 2_500 * M)
    p.doc("11-05", "12% 보유 주식 처분손실", ("cash", 3_000 * M), ("fin_gain", 700 * M, "equity_gain"), ("shares", -3_700 * M))
    p.fact("equity_gain", -700 * M)
    p.doc("12-31", "3% 보유 주식 평가손실", ("fin_gain", 420 * M, "no_adjustment"), ("shares", -420 * M))

    # ---- revaluation in OCI and its deferred tax, one up and one down
    e.doc("12-31", "토지 재평가 증가", ("ppe_reval", 9_000 * M), ("oci", -9_000 * M, "revaluation"))
    e.doc("12-31", "토지 재평가 이연법인세", ("oci", 2_079 * M, "tax_in_equity", None, 23.1), ("dta", -2_079 * M))
    e.fact("revaluation", 9_000 * M, tax=2_079 * M, rate=23.1)
    p.doc("12-31", "토지 재평가 감소", ("oci", 1_200 * M, "revaluation"), ("ppe_reval", -1_200 * M))
    p.doc("12-31", "토지 재평가 이연법인세", ("dta", 277 * M), ("oci", -277 * M, "tax_in_equity", None, 23.1))
    p.fact("revaluation", -1_200 * M, tax=-277 * M, rate=23.1)
    u.doc("12-31", "현금흐름위험회피 평가", ("shares", .4 * M), ("oci", -.4 * M, "no_adjustment"))

    # ---- income items
    f_.doc("12-31", "외환손실 (세무상 기능통화 USD)", ("fx", 21 * M, "asymmetric_fx", 8 * M), ("ap", -21 * M))
    f_.fact("asymmetric_fx", -21 * M, tax_currency=-8 * M)
    s.doc("12-31", "외환이익 (세무상 기능통화 USD)", ("ar", .8 * M), ("fx", -.8 * M, "asymmetric_fx", .1 * M))
    s.fact("asymmetric_fx", .8 * M, tax_currency=-.1 * M)
    for x, amount in ((h, 400 * M), (e, 2_200 * M), (u, .5 * M)):
        x.doc("08-20", "과징금", ("fines", amount, "policy_disallowed"), ("cash", -amount))
        x.fact("disallowed", amount)
    e.doc("09-20", "과징금 일부 취소", ("cash", 300 * M), ("fines", -300 * M, "policy_disallowed"))
    e.fact("disallowed", -300 * M)
    e.doc("03-31", "전기 매출 누락 수정", ("ar", 850 * M), ("re", -850 * M, "prior_error"))
    e.fact("prior_error", 850 * M)
    p.doc("01-31", "재고평가 방법 변경", ("re", 640 * M, "policy_change"), ("stock", -640 * M))
    p.fact("policy_change", -640 * M)
    e.doc("12-31", "퇴직연금 비용", ("pension", 7_400 * M, "pension+payroll_local", 5_900 * M), ("accrued", -7_400 * M))
    e.fact("pension", 7_400 * M, paid=5_900 * M)
    u.doc("12-31", "연금 비용", ("pension", 1.1 * M, "pension+payroll_local", 1.6 * M), ("cash", -1.1 * M))
    u.fact("pension", 1.1 * M, paid=1.6 * M)
    n = c["I"]
    n.doc("10-15", "도산절차 채무면제이익", ("loan", 60 * M), ("other_in", -60 * M, "debt_release"))
    n.fact("debt_release", 60 * M)
    e.doc("12-31", "주식보상 (3.2.2 선택한 나라)", ("option_cost", 1_500 * M, "stock_compensation+payroll_local", 2_600 * M), ("option", -1_500 * M))
    e.fact("stock_compensation", 1_500 * M, deducted=2_600 * M)
    u.doc("12-31", "주식보상 (선택하지 않은 나라)", ("option_cost", .9 * M, "stock_compensation+payroll_local", .2 * M), ("option", -.9 * M))
    u.fact("stock_compensation", .9 * M, deducted=.2 * M)
    s.doc("12-31", "투자부동산 평가이익 (3.2.5 선택한 나라)", ("ppe", 1.4 * M), ("asset_gain", -1.4 * M, "fair_value"))
    s.fact("fair_value", 1.4 * M, realised=0)
    s.doc("11-20", "평가하던 자산 처분", ("cash", 2.2 * M), ("asset_gain", -.3 * M, "fair_value", -.9 * M), ("ppe", -1.9 * M))
    s.fact("fair_value", .3 * M, realised=.9 * M)
    e.doc("12-31", "손상차손 (선택하지 않은 나라)", ("asset_gain", 1_100 * M, "fair_value"), ("ppe", -1_100 * M))
    e.fact("fair_value", -1_100 * M, realised=0)
    # Loan from the parent: the low-taxed borrower deducts the interest, the lender is not taxed on it.
    won = 3 * B
    c["F"].doc("12-31", "H 차입금 이자", ("interest", won / rate["F"], "intragroup_financing", None, None, "H"), ("ap_ic", -won / rate["F"], None, None, None, "H"))
    c["F"].fact("intragroup_financing", round(won / rate["F"]))
    h.doc("12-31", "F 대여금 이자", ("ar_ic", won, None, None, None, "F"), ("other_in", -won, None, None, None, "F"))
    p.doc("12-15", "규제자본 분배금", ("div", 500 * M, "capital_distribution"), ("cash", -500 * M))
    p.fact("capital_distribution", 500 * M)
    for x, amount in ((h, 2_600 * M), (p, 1_900 * M), (d, .7 * M)):
        x.doc("12-31", "차입금 이자", ("interest", amount), ("cash", -amount))

    # ---- taxes that are not a plain expense
    u.doc("12-31", "주세 (판관비 처리)", ("opex", .35 * M, "tax_in_expenses"), ("cash", -.35 * M))
    u.fact("tax", .35 * M, booked="expenses")
    p.doc("12-31", "불확실한 세무처리 법인세", ("tax", 800 * M, "tax_uncertain"), ("taxdue", -800 * M))
    p.fact("tax", 800 * M, reason="uncertain")
    e.doc("12-31", "3년 뒤에 낼 법인세", ("tax", 450 * M, "tax_late"), ("taxdue", -450 * M))
    e.fact("tax", 450 * M, reason="late")
    e.doc("07-10", "불확실한 세무처리 세금 납부", ("taxdue", 380 * M, "tax_uncertain_paid"), ("cash", -380 * M))
    e.fact("uncertain_paid", 380 * M)
    c["C"].doc("05-31", "전기 법인세 환급", ("cash", 1.2 * M), ("other_in", -1.2 * M, "tax_refund_in_income"))
    c["C"].fact("tax", -1.2 * M, booked="income")
    u.doc("12-31", "양도 가능한 세액공제", ("taxdue", 1.7 * M), ("tax", -1.7 * M, "credit_qualified_in_tax"))
    u.fact("credit", 1.7 * M, qualified=True, booked="tax")
    c["M"].doc("12-31", "환급되지 않는 세액공제", ("taxdue", 45 * M), ("other_in", -45 * M, "credit_other_in_income"))
    c["M"].fact("credit", 45 * M, qualified=False, booked="income")

    # ---- deferred tax
    deferred("E", 3_100 * M, 23.1)
    deferred("E", -900 * M, 23.1, date="06-30", text="이연법인세 소멸")
    deferred("M", 28 * M, 9)
    deferred("V", -2_000 * M, 10)
    deferred("U", .6 * M, 25)
    # A loss year whose deferred tax asset is larger than the GloBE Loss supports (Article 4.1.5)
    deferred("I", -120 * M, 25, "loss", text="결손금 이연법인세자산")
    deferred("P", 210 * M, 23.1, "excluded_income")
    deferred("P", 330 * M, 23.1, "disallowed")
    deferred("D", .2 * M, 30, "unclaimed")
    deferred("H", -260 * M, 23.1, "valuation")
    deferred("E", 540 * M, 23.1, "rate_change")
    deferred("E", -700 * M, 23.1, "credit")
    deferred("P", -150 * M, 23.1, "disallowed_paid")
    deferred("U", -.25 * M, 25, "recapture_paid")

    # ---- a permanent establishment: some of its business is in the books of its main entity, some in its own
    b = c["B"]
    for m in (6, 12):
        e.doc(month(m, 18), "마닐라지점 매출", ("cash", 3_000 * M), ("sales", -3_000 * M, "of_establishment", None, None, "B"))
        e.doc(month(m, 19), "마닐라지점 비용", ("cash", -1_500 * M), ("opex", 900 * M, "of_establishment", None, None, "B"), ("wages", 600 * M, "of_establishment+payroll_local", None, None, "B"))
        e.fact("of_establishment", 1_500 * M, to="B", wages=600 * M)
    e.doc("12-31", "마닐라지점 소득에 대한 본점 세금", ("tax", 200 * M, "tax_of_establishment", None, None, "B"), ("taxdue", -200 * M))
    e.fact("tax", 200 * M, to="B")
    b.doc("12-30", "현지 용역 매출", ("cash", 30 * M), ("sales", -30 * M))
    b.doc("12-30", "현지 급여", ("wages", 12 * M, "payroll_local"), ("cash", -12 * M))
    b.fact("wages", 12 * M)
    b.doc("12-31", "본점으로 보내는 세금", ("tax", 2 * M, "tax_to_main_entity", None, None, "E"), ("taxdue", -2 * M))
    b.fact("tax", 2 * M, to="E")

    # ---- taxes on the income of another company
    h.doc("12-31", "F에 대한 피지배외국법인 과세 (일부만 이전)", ("tax", 160 * M, "tax_cfc", 120 * M, None, "F"), ("taxdue", -160 * M))
    h.fact("tax", 160 * M, to="F", part=120 * M)
    h.doc("12-31", "혼성기업 I 소득에 대한 세금", ("tax", 35 * M, "tax_hybrid", None, None, "I"), ("taxdue", -35 * M))
    h.fact("tax", 35 * M, to="I")
    u.doc("12-31", "투과기업이 낸 투자자 몫의 세금", ("tax", .12 * M, "tax_transparent", None, None, "H"), ("taxdue", -.12 * M))
    u.fact("tax", .12 * M, to="H")

    # ---- the rest
    s.doc("09-30", "적격 조직재편 처분이익 (일부 비적격)", ("cash", 3 * M), ("asset_gain", -.9 * M, "reorganisation", -.2 * M), ("ppe", -2.1 * M))
    s.fact("reorganisation", .9 * M, stays=.2 * M)
    e.doc("12-31", "U 상표권 사용료 (정상가격보다 낮음)", ("ar_ic", 1_420 * M, None, None, None, "U"), ("other_in", -1_420 * M, "arms_length", -2_130 * M, None, "U"))
    e.fact("arms_length", 1_420 * M, should_be=2_130 * M)
    u.doc("12-31", "E 상표권 사용료 (정상가격보다 낮음)", ("opex", 1 * M, "arms_length", 1.5 * M, None, "E"), ("ap_ic", -1 * M, None, None, None, "E"))
    u.fact("arms_length", -1 * M, should_be=-1.5 * M)
    u.doc("12-31", "보험계약자에게 청구한 세금", ("cash", .3 * M), ("other_in", -.3 * M, "policyholder_tax"))
    u.fact("policyholder_tax", .3 * M)
    u.doc("12-31", "적격투과 세제혜택", ("taxdue", .4 * M), ("tax", -.4 * M, "tax_flow_through_benefit"))
    u.fact("tax", -.4 * M, reason="flow_through_benefit")
    e.doc("09-15", "전전기 법인세 환급 (그 해를 다시 계산)", ("cash", 260 * M), ("tax", -260 * M, "tax_prior_year"))
    e.fact("tax", -260 * M, reason="prior_year")
    y.doc("12-31", "운용수익", ("cash", 9 * M), ("fin_gain", -9 * M, "no_adjustment"))
    y.doc("12-31", "운용보수", ("opex", 1 * M), ("cash", -1 * M))
    tax("Y", round(.5 * M))

    # ---- one amount under two rules. The facts say what the rules make of it; the tags only name both rules.
    e.doc("12-31", "해외 파견 직원 주식보상", ("option_cost", 300 * M, "stock_compensation+payroll_abroad", 100 * M), ("option", -300 * M))
    e.fact("stock_compensation", 300 * M, deducted=100 * M, abroad=True)
    s.doc("12-31", "20% 보유 지분 평가이익 (3.2.5 선택한 나라)", ("shares", .6 * M), ("fin_gain", -.6 * M, "equity_gain+fair_value"))
    s.fact("equity_gain", .6 * M)
    s.doc("10-30", "조직재편으로 넘긴 20% 보유 지분", ("cash", 1.5 * M), ("fin_gain", -.5 * M, "equity_gain+reorganisation", -.1 * M), ("shares", -1 * M))
    s.fact("equity_gain", .5 * M)
    e.doc("07-31", "마닐라지점 과징금", ("fines", 40 * M, "of_establishment+policy_disallowed", None, None, "B"), ("cash", -40 * M))
    e.fact("of_establishment", -40 * M, to="B")
    e.fact("disallowed", 40 * M, at="B")
    e.doc("12-31", "마닐라지점 직원 주식보상 (지점 나라는 3.2.2를 선택하지 않음)", ("option_cost", 50 * M, "of_establishment+stock_compensation+payroll_local", 20 * M, None, "B"), ("option", -50 * M))
    e.fact("of_establishment", -50 * M, to="B", wages=50 * M)
    e.doc("12-31", "마닐라지점 퇴직연금", ("pension", 70 * M, "of_establishment+pension+payroll_local", 90 * M, None, "B"), ("cash", -70 * M))
    e.fact("of_establishment", -70 * M, to="B", wages=70 * M)
    e.fact("pension", 70 * M, paid=90 * M, at="B")
    e.doc("04-30", "V 배당에 대한 추가 원천세 (일부만 이전)", ("tax", 90 * M, "tax_of_payer+tax_on_excluded_income", 60 * M, None, "V"), ("cash", -90 * M))
    e.fact("tax", 90 * M, to="V", part=60 * M, rest_excluded=True)
    e.doc("12-31", "마닐라지점의 제외소득에 대한 본점 세금", ("tax", 25 * M, "tax_of_establishment+tax_on_excluded_income", None, None, "B"), ("taxdue", -25 * M))
    e.fact("tax", 25 * M, to="B", excluded_there=True)
    e.doc("12-31", "V 배당 원천세 중 불확실한 금액", ("tax", 45 * M, "tax_of_payer+tax_uncertain", None, None, "V"), ("taxdue", -45 * M))
    e.fact("tax", 45 * M, reason="uncertain")
    p.doc("12-31", "불확실하고 3년 뒤에나 낼 법인세", ("tax", 110 * M, "tax_uncertain+tax_late"), ("taxdue", -110 * M))
    p.fact("tax", 110 * M, reason="uncertain")
    h.doc("12-31", "제외배당에 붙은 세금 (3년 뒤 납부)", ("tax", 15 * M, "tax_on_excluded_income+tax_late"), ("taxdue", -15 * M))
    h.fact("tax", 15 * M, reason="excluded_income")
    for code, amount, rate_, kind, both in (("H", 60 * M, 23.1, "valuation", "deferred+deferred_valuation"), ("I", -10 * M, 10, "loss", "deferred+deferred_loss"), ("P", 35 * M, None, "excluded_income", "deferred_excluded_income+deferred_rate_change")):
        c[code].doc("12-31", "두 규정에 걸친 이연법인세", ("dtax", amount, both, None, rate_), ("dta", -amount))
        c[code].fact("deferred", amount, rate=rate_, origin=kind)

    # ---- balances within the group are fixed in won, so a foreign company remeasures its side at the closing rate
    for g in GROUP:
        if g[3] == GROUP_CURRENCY:
            continue
        x, due = c[g[0]], {}
        for l in [l for d_ in x.docs for l in d_["lines"] if l["account"] in ("ar_ic", "ap_ic")]:
            due[l["account"], l["partner"]] = due.get((l["account"], l["partner"]), 0) + l["amount"]
        for (account, partner), v in due.items():
            change = round(v * RATES[g[3]][0] / RATES[g[3]][1]) - v
            if change:
                x.doc("12-31", "관계회사 채권·채무 외화평가", ("fx", -change), (account, change, None, None, None, partner))

    # ---- opening balances: investments at the share in the capital, so that no goodwill arises
    capital = {"H": 600 * B, "E": 400 * B, "P": 200 * B, "V": 2_400 * B, "W": 1_500 * B, "S": 40 * M, "F": 1_600 * M, "C": 380 * M, "U": 30 * M, "D": 45 * M, "M": 6 * B, "I": 500 * M, "N": 1_200 * M, "Y": 90 * M, "J": 2_000 * M, "B": 40 * M, "A": 30 * B, "X": 5 * B}
    assets = {"H": 60 * B, "E": 310 * B, "P": 190 * B, "V": 1_500 * B, "W": 1_100 * B, "S": 9 * M, "F": 1_300 * M, "C": 260 * M, "U": 22 * M, "D": 38 * M, "M": 5 * B, "I": 420 * M, "N": 900 * M, "Y": 0, "J": 1_900 * M, "B": 25 * M, "A": 20 * B, "X": 2 * B}
    for code in CODES:
        lines = [("ppe", assets[code] * 1.4), ("accdep", -assets[code] * .4), ("capital", -capital[code]), ("re", -capital[code] * .25), ("stock", capital[code] * .1), ("loan", -capital[code] * .15)]
        if code == "E":
            lines.append(("ppe_reval", 6 * B))
            lines.append(("oci", -6 * B))
        if code in "HP":
            lines.append(("shares", 20 * B))
        for g in GROUP:
            if g[6] == code:
                lines.append(("subs", round(capital[g[0]] * g[7] * rate[g[0]] / rate[code]), g[0]))
        lines = [(a, round(v), *(r or [None])) for a, v, *r in lines if round(v)]
        lines.append(("cash", -sum(l[1] for l in lines), None))
        c[code].opening = [{"account": a, "amount": v, "partner": q} for a, v, q in lines]
    return c, capital


# ================================================================ The result, from the facts
def pillar_two(c, scope):
    """GloBE Income, Adjusted Covered Taxes and the substance-based exclusion of each company, in won. Articles are those of the Model Rules."""
    elected = {tuple(x) for x in ELECTIONS}
    out = {}
    country = {g[0]: g[2] for g in GROUP}
    won = {g[0]: RATES[g[3]][0] for g in GROUP}
    items = {code: {} for code in CODES}

    def put(code, item, amount, of=None):
        items[code][item] = items[code].get(item, 0) + amount * won[of or code]

    moved, income_moved = dict.fromkeys(CODES, 0.), dict.fromkeys(CODES, 0.)
    current, deferred, wages = dict.fromkeys(CODES, 0.), dict.fromkeys(CODES, 0.), dict.fromkeys(CODES, 0.)
    for code in CODES:
        for f in c[code].facts:
            k, a = f["kind"], f["amount"]
            if k == "wages":
                wages[code] += a * won[code]
            elif k == "dividend":                                 # 3.2.1(b)
                put(code, "GIR2002", -f["excluded"])
            elif k == "equity_gain":                              # 3.2.1(c)
                put(code, "GIR2003", -a)
            elif k == "revaluation":                              # 3.2.1(d), with its tax under 4.1.1(c) at no more than 15%
                put(code, "GIR2004", a)
                put(code, "GIR2417", f["tax"] * min(1, 15 / f["rate"]))
            elif k == "asymmetric_fx":                            # 3.2.1(f): the gain in the tax functional currency counts
                put(code, "GIR2006", f["tax_currency"] - a)
            elif k == "disallowed":                               # 3.2.1(g)
                put(f.get("at", code), "GIR2007", a, code)
            elif k == "prior_error":                              # 3.2.1(h): income that belonged to an earlier year in scope
                put(code, "GIR2008", a)
            elif k == "policy_change":
                put(code, "GIR2009", a)
            elif k == "pension":                                  # 3.2.1(i): what was paid in, not what was accrued
                put(f.get("at", code), "GIR2010", a - f["paid"], code)
                if "at" not in f:                                 # a branch's are among the wages moved with its income
                    wages[code] += a * won[code]
            elif k == "debt_release":
                put(code, "GIR2011", -a)
            elif k == "stock_compensation":                       # 3.2.2
                if not f.get("abroad"):                           # 5.3.3: work done in the country of the company
                    wages[code] += a * won[code]
                if ("3.2.2", country[code]) in elected:
                    put(code, "GIR2012", a - f["deducted"])
            elif k == "fair_value":                               # 3.2.5
                if ("3.2.5", country[code]) in elected:
                    put(code, "GIR2015", f["realised"] - a)
            elif k == "reorganisation":                           # 3.2.1(e), 6.3.2, 6.3.3
                put(code, "GIR2005", f["stays"] - a)
            elif k == "arms_length":                              # 3.2.3
                put(code, "GIR2013", f["should_be"] - a)
            elif k == "policyholder_tax":                         # 3.2.9
                put(code, "GIR2019", -a)
            elif k == "of_establishment":                         # 3.4: income in the books of the main entity
                income_moved[code] -= a * won[code]
                income_moved[f["to"]] += a * won[code]
                wages[f["to"]] += f.get("wages", 0) * won[code]
            elif k == "intragroup_financing":                     # 3.2.7
                put(code, "GIR2017", a)
            elif k == "capital_distribution":                     # 3.2.10: treated as an expense of the issuer
                put(code, "GIR2020", -a)
            elif k == "tax":                                      # 3.2.1(a) and 4.1
                put(code, "GIR2001", a)
                if f.get("booked") == "expenses":
                    put(code, "GIR2401", a)                       # 4.1.2(a)
                elif f.get("booked") == "income":
                    put(code, "GIR2407", a)                       # 4.1.3(c): a refund lowers the taxes
                else:
                    current[code] += a * won[code]
                reason = f.get("reason")
                if reason:                                        # 4.1.3(a), (d), (e), 3.2.1(c), 4.6.1
                    put(code, {"excluded_income": "GIR2405", "uncertain": "GIR2408", "late": "GIR2409", "flow_through_benefit": "GIR2404", "prior_year": "GIR2410"}[reason], -a)
                if f.get("to"):                                   # 4.3.2 and 4.3.4: tax on the income of another company
                    moved[code] -= f.get("part", a) * won[code]
                    moved[f["to"]] += f.get("part", a) * won[code]
                    if f.get("rest_excluded"):                    # 4.1.3(a): what stays is still tax on an excluded dividend
                        put(code, "GIR2405", f["part"] - a)
                    if f.get("excluded_there"):                   # 4.1.3(a) at the company that takes the tax over
                        put(f["to"], "GIR2405", -a, code)
            elif k == "uncertain_paid":                           # 4.1.2(c)
                put(code, "GIR2402", a)
            elif k == "credit":                                   # 3.2.4, 4.1.2(d), 4.1.3(b)
                if f["booked"] == "tax":
                    put(code, "GIR2001", -a)
                    current[code] -= a * won[code]
                    if f["qualified"]:
                        put(code, "GIR2014", a)
                        put(code, "GIR2403", a)
                elif not f["qualified"]:
                    put(code, "GIR2014", -a)
                    put(code, "GIR2406", -a)
            elif k == "deferred":                                 # 4.4.1 to 4.4.3
                put(code, "GIR2001", a)
                if f["origin"] == "temporary":
                    deferred[code] += a * min(1, 15 / f["rate"]) * won[code]
                elif f["origin"] == "loss":
                    deferred[code] += a * 15 / f["rate"] * won[code]
                else:                                             # 4.4.1(a) to (e), 4.4.2(a) and (b): left out, whatever the rate
                    put(code, OUT_OF_DEFERRED[f["origin"]], -a)
            else:
                raise ValueError(k)
    for code in CODES:
        # Financial Accounting Net Income: every revenue and expense account.
        fanil = -sum(l["amount"] for d in c[code].docs for l in d["lines"] if ACCOUNTS[l["account"]][2] in "re") * won[code]
        def average(*accounts):                                   # 5.3.5: the average of the opening and the closing value
            start = sum(l["amount"] for l in c[code].opening if l["account"] in accounts)
            change = sum(l["amount"] for d in c[code].docs for l in d["lines"] if l["account"] in accounts)
            return (start + start + change) / 2 * won[code]
        tangible = average("ppe", "accdep")                       # 5.3.4: a revaluation does not count for the exclusion
        recorded = average("ppe", "accdep", "ppe_reval")          # 10.1, Net Book Value: as recorded, for the UTPR
        i = items[code]
        out[code] = {
            "fanil": fanil, "income": fanil + income_moved[code] + sum(v for k, v in i.items() if k < "GIR2100"),
            "covered": current[code] + moved[code] + deferred[code] + sum(v for k, v in i.items() if "GIR2400" < k < "GIR2500"),
            "deferred": deferred[code], "moved": moved[code], "payroll": wages[code], "tangible": tangible, "recorded": recorded, "sbie": .096 * wages[code] + .076 * tangible, "items": i,
        }
    return out


def taxing_rights(root):
    """The Taxing Rights Model, unchanged, on this group."""
    path = os.path.join(root, "Taxing-Rights-Model", "verify.py")
    source = open(path).read()
    scope = {"__name__": "verify", "__file__": path}
    argv, sys.argv = sys.argv, [path]
    exec(compile(source[:source.index("CASES = []")], path, "exec"), scope)
    sys.argv = argv
    flag = {"UPE": "upe", "EQUITY": "eqt", "INVESTMENT": "ie", "EXCLUDED": "ee", "": ""}
    return scope["group"](
        {g[0]: (g[2], flag[g[8]]) for g in GROUP}, [(g[6], g[0], g[7]) for g in GROUP if g[6]], [(g[5], g[0]) for g in GROUP if g[5]],
        {j: t.replace("qiir", "q") for j, t in LAW.items()})


def top_up(R, base, c):
    """Articles 5.1 to 5.4, 7.4 and 8.2, then the IIR and the UTPR with the shares of the model."""
    n, at, country = len(CODES), {k: i for i, k in enumerate(CODES)}, {g[0]: g[2] for g in GROUP}
    in_scope = R.ce | R.jvmember
    pos = lambda x: max(x, 0.)
    # ---- Transitional CbCR Safe Harbour: simplified ETR of 16%, routine profits, or de minimis (EUR 10m and 1m)
    won = {g[0]: RATES[g[3]][0] for g in GROUP}
    safe, tests = set(), {}
    for j in [x[1] for x in ELECTIONS if x[0] == "tcsh"]:
        members = [k for k in CODES if country[k] == j and R.ce[at[k]] and not R.ie[at[k]]]
        pbt = tax = revenue = sbie = 0
        for k in members:
            of = lambda *names: sum(l["amount"] for d in c[k].docs for l in d["lines"] if l["account"] in names) * won[k]
            within = sum(f["amount"] for f in c[k].facts if f["kind"] == "dividend" and f.get("payer") and R.ce[at[f["payer"]]]) * won[k]
            pbt += base[k]["fanil"] + of("tax", "dtax") - within
            tax += of("tax", "dtax") - sum(f["amount"] for f in c[k].facts if f["kind"] == "tax" and f.get("reason") in ("uncertain", "excluded_income")) * won[k]
            revenue += -sum(l["amount"] for d in c[k].docs for l in d["lines"] if ACCOUNTS[l["account"]][2] == "r") * won[k] - within
            sbie += base[k]["sbie"]
        passed = bool((pbt > 0 and tax >= .16 * pbt) or pbt <= sbie or (revenue < 10e6 * 1500 and pbt < 1e6 * 1500))
        tests[j] = {"revenue": revenue, "profit": pbt, "tax": tax, "passes": passed}
        if passed:
            safe |= set(members)
    groups, tt, qdmtt = {}, np.zeros(n), np.zeros(n)
    for k in CODES:
        i = at[k]
        if not in_scope[i] or k in safe:
            continue
        minority = [CODES[a] for a in range(n) if R.Mosg[a, i]] or ([k] if R.mocec[i] and not R.ie[i] else [])
        joint = [CODES[int(R.jv_id[i]) - 1]] if R.jv_id[i] else []
        groups.setdefault((country[k], (minority or joint or ["main"])[0], bool(R.ie[i])), []).append(k)
    result = []
    for key, members in groups.items():
        part = lambda k: R.alpha[at[k]]                            # 7.4.4 to 7.4.6: the group's share of an Investment Entity
        income = {k: base[k]["income"] * part(k) for k in members}
        # 7.4.3: of its own taxes those on that share of its income; taxes allocated to it under 4.3 in full.
        tax = {k: (base[k]["covered"] - base[k]["moved"]) * part(k) + base[k]["moved"] for k in members}
        net, taxes, exclusion = sum(income.values()), sum(tax.values()), sum(base[k]["sbie"] * part(k) for k in members)
        if net > 0:
            regular, extra = pos(.15 - pos(taxes) / net) * pos(net - exclusion), 0.
        else:                                                      # 4.1.5
            regular, extra = 0., pos(.15 * net - taxes) if taxes < 0 else 0.
        keys = {k: pos(income[k]) if net > 0 else (pos(.15 * income[k] - tax[k]) if tax[k] < 0 else 0) for k in members}
        gross = regular + extra
        for k in members:
            if gross > 0:
                (qdmtt if "qdmtt" in LAW[key[0]] else tt)[at[k]] += gross * keys[k] / sum(keys.values())
        result.append({"country": key[0], "members": members, "income": net, "tax": taxes, "sbie": exclusion, "gross": gross})
    inverse = lambda x: 1 / x if x > 1e-9 else 0
    iir = {f"{CODES[i]}>{CODES[j]}": R.Net[i, j] * inverse(R.alpha[j]) * tt[j] for i in range(n) for j in range(n) if R.Net[i, j] * tt[j] > 0}
    undertaxed = float(R.ratio @ tt)
    keys = {j: [sum(g[9] for g in GROUP if g[2] == j and R.ce[at[g[0]]] and not R.ie[at[g[0]]]), sum(base[g[0]]["recorded"] for g in GROUP if g[2] == j and R.ce[at[g[0]]] and not R.ie[at[g[0]]])]
            for j in LAW if "qutpr" in LAW[j]}
    total = [sum(v[x] for v in keys.values()) for x in (0, 1)]
    return {"groups": result, "tests": tests, "qdmtt": dict(zip(CODES, qdmtt.tolist())), "iir": iir, "utpr": {j: undertaxed * (a / total[0] + b / total[1]) / 2 for j, (a, b) in keys.items()}}


def consolidated(c, R):
    """Revenue, profit and net assets of the group, by leaving out what lies within it. No goodwill, no profit in stocks."""
    at = {k: i for i, k in enumerate(CODES)}
    full = [g[0] for g in GROUP if g[8] != "EQUITY"]
    avg, end = {g[0]: RATES[g[3]][0] for g in GROUP}, {g[0]: RATES[g[3]][1] for g in GROUP}
    flow = lambda k, test: sum(l["amount"] for d in c[k].docs for l in d["lines"] if test(l)) * avg[k]
    own = {k: -flow(k, lambda l: ACCOUNTS[l["account"]][2] in "re") + flow(k, lambda l: l["account"] == "div_in" and l["partner"]) for k in CODES}
    associate = {g[0]: g[7] * own[g[0]] for g in GROUP if g[8] == "EQUITY"}
    share = {}

    def of_owners(k):                                              # the share of the UPE's shareholders in a company
        g = next(x for x in GROUP if x[0] == k)
        return 1 if g[8] == "UPE" else g[7] * of_owners(g[6]) if g[6] else 0
    for k in CODES:
        share[k] = of_owners(k)
    worth = lambda k: sum(l["amount"] for l in c[k].opening + [l for d in c[k].docs for l in d["lines"]] if ACCOUNTS[l["account"]][2] in "al" and l["account"] != "subs") * end[k]
    return {
        "revenue": sum(-flow(k, lambda l: l["account"] == "sales") for k in full),
        "profit": sum(own[k] for k in full) + sum(associate.values()),
        "ownersProfit": sum(own[k] * share[k] for k in CODES),
        "equity": sum(worth(k) for k in full) + sum(g[7] * worth(g[0]) for g in GROUP if g[8] == "EQUITY"),
    }


def main(root):
    c, capital = build()
    for x in c.values():
        x.docs.sort(key=lambda d: d["date"])
    with contextlib.redirect_stdout(io.StringIO()):
        R = taxing_rights(root)
    base = pillar_two(c, R)
    result = {"companies": base, **top_up(R, base, c), "consolidated": consolidated(c, R)}

    def plain(v, digits=2):
        if isinstance(v, dict):
            return {k: plain(x, 8 if k == "rates" else digits) for k, x in v.items()}
        if isinstance(v, (list, tuple)):
            return [plain(x, digits) for x in v]
        return round(float(v), digits) if isinstance(v, (float, np.floating)) else v

    book = {
        "year": YEAR, "currency": GROUP_CURRENCY, "rates": {k: v for k, v in RATES.items() if k != GROUP_CURRENCY}, "law": LAW, "elections": ELECTIONS,
        "accounts": {k: v[:2] for k, v in ACCOUNTS.items()},
        "companies": [dict(zip(("code", "name", "country", "currency", "chart", "controller", "holder", "share", "kind", "employees"), g), capital=capital[g[0]],
                           opening=[[l["account"], l["amount"], l["partner"]] for l in c[g[0]].opening],
                           docs=[[d["date"], d["text"], [[l["account"], l["amount"], l["tag"], l["base"], l["rate"], l["partner"]] for l in d["lines"]]] for d in c[g[0]].docs]) for g in GROUP],
        "expected": result,
    }
    with open(os.path.join(HERE, "realistic.json"), "w") as fh:
        json.dump(plain(book), fh, ensure_ascii=False, separators=(",", ":"))
        fh.write("\n")
    lines = [l for x in c.values() for d in x.docs for l in d["lines"]]
    print(len(CODES), "companies,", sum(len(x.docs) for x in c.values()), "documents,", len(lines), "lines,", len({t for l in lines if l["tag"] for t in l["tag"].split("+")}), "tags")
    for g in result["groups"]:
        print(g["country"], g["members"], *(f"{g[k] / 1e8:,.1f}" for k in ("income", "tax", "sbie", "gross")), f"{g['tax'] / g['income']:.1%}")
    print(result["tests"], result["iir"], result["utpr"], result["consolidated"], sep="\n")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(os.path.abspath(sys.argv[1]))
