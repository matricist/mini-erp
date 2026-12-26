/** The tags, the reading of files, and what happens to rows that do not fit. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Role } from "../src/lib/accounts.ts";
import { P2_CODES, p2Code, treat } from "../src/lib/erp/codes.ts";
import { ITEM_INPUTS } from "../src/lib/erp/coverage.ts";
import { ENTRIES } from "../src/lib/erp/entries.ts";
import { OVERLAPS, resolve } from "../src/lib/erp/overlaps.ts";
import { type Book, readFile, toNumber } from "../src/lib/erp/read.ts";
import { SHEETS } from "../src/lib/erp/spec.ts";
import { ADJUSTMENTS, isItem } from "../src/lib/pillar2/items.ts";
import { sample } from "../scripts/sample-data.ts";
import { bookFile, run, template } from "../src/node.ts";
import { DOCS, refreshed } from "../scripts/spec.ts";
import { pair, type Rows, sheet, year } from "./pair.ts";

const now = new Date("2026-12-22T01:02:03.004Z"), go = (b: Book) => run(b, { now });
const csv = (...rows: (string | number)[][]) => new TextEncoder().encode(rows.map((r) => r.join(",")).join("\n"));
const of = (b: Book, code: string) => { const r = go(b); return r.result!.base.get(r.data!.entities.find((e) => e.code === code)!.id)!; };

describe("a trial balance that does not fit", () => {
  it.each<[string, Rows, RegExp]>([
    ["a company nobody knows", year([["61", 100, "W01"]], "9999"), /not in the sheet Control/], ["another year", year([["61", 100, "W01"]]).map((r) => ({ ...r, year: 2031 })), /the year is 2031/], ["no year", year([["61", 100, "W01"]]).map((r) => ({ ...r, year: null })), /no fiscal year/],
    ["an account nobody has mapped", year([["77", 100]]), /without a mapping: 77/], ["a counterparty nobody knows", year([["41", -100, "", undefined, "5555"]]), /not in the group: 5555/], ["itself as counterparty", year([["41", -100, "", undefined, "1000"]]), /the company itself/],
    ["debits unlike credits", year([["61", 100, "W01"]]).slice(0, 1), /differ by 100/], ["an amount that is no number", [...year([["61", 100, "W01"]]), { company: "1000", year: 2025, account: "65", closing: "1,23" }], /not a number: 1,23/],
    ["no closing balance", [...year([["61", 100, "W01"]]), { company: "1000", year: 2025, account: "65" }], /no closing balance/], ["a tag amount on nothing", [...year([["61", 100, "W01"]]), { company: "1000", year: 2025, account: "42", code: "I05", closing: 0, base: 5 }], /movement of the year is 0/],
  ])("%s stays out as a whole, with the reason, and stops the return", (_, rows, why) => {
    const { review, gir, entries, result, data, problems } = go(pair([...rows, ...year([["65", 7]], "3000")]));
    expect(review.held).toHaveLength(1);
    expect(review.held[0].reasons.join("\n")).toMatch(why);
    expect(problems.some((x) => x.stops && x.sheet === "balances")).toBe(true);
    expect([gir!.xml, entries]).toEqual([null, []]);
    // The other company is calculated all the same.
    expect(data!.entities.map((e) => result!.base.get(e.id)!.fanil)).toEqual([0, -7]);
  });
  it("is asked for where it is missing, but not of a company that says it has nothing", () => {
    expect(go(pair(year([["65", 7]]))).problems.filter((x) => x.stops).map((x) => x.text)).toEqual([expect.stringContaining("no trial balance of Branch")]);
    expect(go(pair([...year([["65", 7]]), { company: "3000", year: 2025, account: "11", closing: 0 }])).problems.filter((x) => x.stops)).toEqual([]);
  });
  it("is told apart from an amount that only lacks a tag, which stays in", () => {
    const { review, gir, problems } = go(pair([...year([["61", 100], ["61", 50, "I12", 20], ["61", 5, "home"]]), ...year([["65", 7]], "3000")]));
    expect(review.held).toEqual([]);
    expect(review.open.map((x) => [x.amount, x.code])).toEqual([[100, null], [50, "I12"], [5, "HOME"]]);
    expect(gir!.xml).toBeTruthy();
    expect(problems.map((x) => x.text).join()).toContain("Amounts without a tag");
  });
  it("shows where it differs from the plain one of the ERP", () => {
    const plain = (cash: number, pay: number) => sheet("check", [["11", cash], ["61", pay]].map(([account, closing]) => ({ company: "1000", year: 2025, account, closing }))), b = pair([...year([["61", 30, "W01"], ["61", 50, "N00"]]), ...year([["65", 7]], "3000")]);
    expect(go({ ...b, check: plain(-100, 100) }).review.differences.map((x) => [x.account, x.plain - x.tagged])).toEqual([["11", -20], ["61", 20]]);
    expect(go({ ...b, check: plain(-80, 80) }).review.differences).toEqual([]);
  });
});

describe("a trial balance that fits", () => {
  it("brings opening balances, which are no income", () => {
    const b = pair([{ company: "1000", year: 2025, account: "11", opening: 500, closing: 300 }, { company: "1000", year: 2025, account: "30", opening: -500, closing: -500 }, { company: "1000", year: 2025, account: "61", code: "W01", closing: 200 }, ...year([["65", 7]], "3000")]);
    expect([of(b, "1000").fanil, of(b, "1000").payroll]).toEqual([-200, 200]);
    expect(go(b).data!.lines.filter((l) => l.opening).map((l) => [l.account, l.amount])).toEqual([["1010", 500], ["3010", -500]]);
  });
  it("moves income to a permanent establishment and tax to the company it is on, and reports both", () => {
    // 3000 stands for the establishment: income, payroll that counts there and payroll that does not, a fine, a pension, and taxes under two rules.
    const b = pair([...year([["41", -9e6, "P01", undefined, "3000"], ["61", 2e6, "P01 W01", undefined, "3000"], ["61", 1e6, "P01+N00", undefined, "3000"], ["65", 4e5, "I07/P01", undefined, "3000"], ["61", 5e5, "P01 I10 W01", 2e5, "3000"],
      ["91", 3e6, "T21", 1e6, "3000"], ["91", 5e5, "T23", undefined, "3000"], ["91", 7e5, "T21 T02", 6e5, "3000"]]), { company: "3000", year: 2025, account: "11", closing: 0 }]);
    expect(go(b).review.open).toEqual([]);
    const [us, them] = [of(b, "1000"), of(b, "3000")];
    // 9.0 less 3.9 of expenses; the fine and what the pension accrued above the contribution come back at the establishment.
    expect([us.fanil, us.income, them.fanil, them.income]).toEqual([5.1e6 - 4.2e6, 0, 0, 5.1e6 + 4e5 + 3e5].map((x) => expect.closeTo(x, 0)));
    expect([us.items.GIR2007, us.items.GIR2010, them.items.GIR2007, them.items.GIR2010]).toEqual([0, 0, 4e5, 3e5]);
    expect([us.payroll, them.payroll]).toEqual([0, 2.5e6]);
    // 0.7 on excluded income: 0.6 moves and is left out there, 0.1 is left out here.
    expect([us.covered, us.items.GIR2405, them.covered, them.items.GIR2405]).toEqual([2e6, -1e5, 1.5e6, -6e5].map((x) => expect.closeTo(x, 0)));
    expect(them.allocations.map((m) => m.basis).sort()).toEqual(["GIR2301", "GIR2303"]);
    expect(go(b).gir!.xml).toMatch(/GIR1701[\s\S]*GIR2301/);
  });
  it("posts the Top-up Tax to the accounts of the company, and then only what has changed", () => {
    const b = sample(), entries = go(b).entries, p = entries[0];
    expect(entries.map((x) => [x.company, x.lines.length, x.lines[0].account])).toEqual([["3100", 2, "75300000"], ["4100", 2, "75300000"]]);
    const back = (times: number) => go({ ...b, balances: [...b.balances!, ...sheet("balances", p.lines.map((l) => ({ company: p.company, year: 2025, account: l.account, closing: l.amount * times })))] });
    expect(back(1).entries.map((x) => x.company)).toEqual(["4100"]);
    expect(back(2).entries[0].lines[0].amount).toBe(-p.lines[0].amount);
    // The tax of the year does not depend on what is booked of it.
    expect(back(1).result!.payable).toEqual(go(b).result!.payable);
  });
});

describe("names of a company's own", () => {
  it("connect columns and tag values, in the file or in the sheet Names", async () => {
    const own = ["Entity", "FY", "GL", "IC", "TaxClass", "Balance", "Basis"], names = sheet("names", [...["company", "year", "account", "counterparty", "tag", "closing", "tag_amount"].map((key, i) => ({ sheet: "Tagged trial balance", key, name: own[i] })),
      { sheet: "tag", key: "W01", name: "HOME" }, { sheet: "tag", key: "I12 W01", name: "OPTIONS" }]);
    const rows: [string, number, string][] = [["ABROAD", 1, ""], ["HOME", 2, ""], ["ABROAD", 4, ""], ["OPTIONS", 5, "2"], ["HOME ABROAD", 7, ""]];
    const file = csv(own, ...rows.map(([tag, amount, base]) => ["1000", 2025, "61", "", tag, amount, base]), ["1000", 2025, "11", "", "", -19, ""]);
    await expect(readFile("tb.csv", file)).rejects.toThrow(/heading/i);
    const b = { ...pair([]), names, ...(await readFile("tb.csv", file, { names })) }, r = go(b);
    expect(r.review.open.map((x) => x.code)).toEqual(["ABROAD", "ABROAD", "HOME ABROAD"]);
    expect(of(b, "1000").payroll).toBe(2 + 5);
    const more = { ...b, names: [...names, ...sheet("names", [{ sheet: "tag", key: "N00", name: "ABROAD" }])] };
    // Payroll cannot be both at home and abroad.
    expect(go(more).review.open.map((x) => x.amount)).toEqual([7]);
  });
  it("are refused where they stand for two things or for nothing", () => {
    const say = (...names: Record<string, string>[]) => go({ ...pair([]), names: sheet("names", names) }).review.faults.filter((x) => x.sheet === "names").length;
    expect([say({ sheet: "Tagged trial balance", key: "account", name: "A" }, { sheet: "Tagged trial balance", key: "counterparty", name: "A" }), say({ sheet: "tag", key: "Z99", name: "B" }), say({ sheet: "tag", key: "I02", name: "DIV" })].map(Boolean)).toEqual([true, true, false]);
  });
});

describe("files", () => {
  it("are read back from the template with its examples", async () => {
    const b = await readFile("template.xlsx", await template(true));
    expect(Object.keys(b).sort()).toEqual(SHEETS.map((s) => s.kind).sort());
    expect(go(b).data!.entities.map((e) => [e.code, e.isUpe])).toEqual([["1000", true], ["3000", false]]);
  });
  it("keep the whole input, so that a saved one gives the same result", async () => {
    expect(go(await readFile("saved.xlsx", await bookFile(sample()))).gir!.xml).toBe(go(sample()).gir!.xml);
  });
  it("hold numbers as an ERP writes them", () => {
    expect(["1,234.50-", "-12", "1 000", "", "1,23", "1.234,56", "abc"].map((x) => toNumber(x || null))).toEqual([-1234.5, -12, 1000, null, undefined, undefined, undefined]);
  });
  it("may be CSV with another delimiter and SAP headings", async () => {
    const names = sheet("settings", [{ field: "names_preset", value: "sap" }]), text = new TextEncoder().encode("RBUKRS;GJAHR;RACCT;CLOSING;P2CODE\n1000;2025;0061100000;5;W01");
    expect((await readFile("a.csv", text, { settings: names })).balances![0].cells).toMatchObject({ company: "1000", account: "0061100000", code: "W01" });
  });
  it("are refused when nothing in them is known", async () => {
    await expect(readFile("a.csv", csv(["who", "how much"], ["me", 1]))).rejects.toThrow();
  });
});

describe("the tags", () => {
  const go = (code: string | null, role: Role, amount: number, more: { base?: number; rate?: number; partner?: boolean } = {}) => {
    const t = treat({ code, role, amount, base: more.base ?? null, rate: more.rate ?? null, partner: more.partner ?? false });
    return { tag: t.tag, amount: t.amount, issue: t.issue !== null, items: Object.fromEntries(t.adjustments.map((a) => [a.partner ? `${a.item} there` : a.item, a.amount])) };
  };
  // Positive raises GloBE Income or Covered Taxes. A gain or income is a credit, so its line is negative.
  it.each<[string, Role, number, { base?: number; rate?: number; partner?: boolean }, Record<string, number>]>([
    ["I02", "dividend_income", -100, { base: -60 }, { GIR2002: -60 }], ["I03", "investment_gain", -100, {}, { GIR2003: -100 }], ["I04", "oci", -100, {}, { GIR2004: 100 }],
    ["I06", "fx_gain", -100, { base: 20 }, { GIR2006: -120 }], ["I08", "retained_earnings", 100, {}, { GIR2008: -100 }], ["I10 W01", "payroll", 100, { base: 70 }, { GIR2010: 30 }],
    ["I12 N00", "payroll", 100, { base: 130 }, { GIR2012: -30 }], ["I15", "asset_gain", 100, {}, { GIR2015: 100 }], ["I15", "asset_gain", -100, { base: -300 }, { GIR2015: 200 }],
    ["I17", "interest", 100, { partner: true }, { GIR2017: 100 }], ["I20", "dividends_declared", 100, {}, { GIR2020: -100 }], ["T04", "expense", 100, {}, { GIR2001: 100, GIR2401: 100 }],
    ["T05", "current_tax", 100, {}, { GIR2408: -100 }], ["T07", "tax_payable", 100, {}, { GIR2402: 100 }], ["T08", "other_income", -100, {}, { GIR2001: -100, GIR2407: -100 }],
    ["T09", "current_tax", -100, {}, { GIR2014: 100, GIR2403: 100 }], ["T10", "other_income", -100, {}, { GIR2014: -100, GIR2406: -100 }], ["T17", "oci", 100, { rate: 25 }, { GIR2417: 60 }],
    ["D01", "deferred_tax", 100, {}, { GIR2501: -100 }], ["D08", "deferred_tax", -100, {}, { GIR2508: 100 }],
    ["I05", "asset_gain", -100, { base: -30 }, { GIR2005: -70 }], ["I13", "sales", -100, { base: -120, partner: true }, { GIR2013: 20 }], ["I13", "cogs", 100, { base: 120, partner: true }, { GIR2013: -20 }],
    ["I19", "other_income", -100, {}, { GIR2019: -100 }], ["T11", "current_tax", -100, {}, { GIR2404: 100 }], ["T12", "current_tax", -100, {}, { GIR2410: 100 }],
  ])("%s on %s", (code, role, amount, more, items) => {
    const plus = go(code, role, amount, more), minus = go(code, role, -amount, { ...more, base: more.base === undefined ? undefined : -more.base });
    expect(plus).toMatchObject({ issue: false, items });
    // A reversal in the ERP takes it back.
    expect(minus.items).toEqual(Object.fromEntries(Object.entries(items).map(([k, x]) => [k, -x])));
  });
  it("recasts deferred tax, and a loss from below as well", () => {
    expect(go("D00", "deferred_tax", 100, { rate: 25 }).amount).toBe(60);
    expect(go("D00", "deferred_tax", 100, { rate: 10 }).amount).toBe(100);
    expect(go("D10", "deferred_tax", -100, { rate: 10 }).amount).toBe(-150);
  });
  it.each<[string | null, Role, { base?: number; rate?: number; partner?: boolean }]>([
    [null, "payroll", {}], [null, "dividend_income", {}], [null, "deferred_tax", {}], [null, "oci", {}], [null, "current_tax", { partner: true }], ["W01", "sales", {}], ["X99", "expense", {}],
    ["T03", "current_tax", {}], ["I10 W01", "payroll", {}], ["I10", "payroll", { base: 70 }], ["P01", "payroll", { partner: true }], ["W01 N00", "payroll", {}], ["N00 I07", "expense", {}], ["I10 I12 W01", "payroll", { base: 70 }], ["I07 X99", "expense", {}], ["P01 I13", "sales", { partner: true, base: 90 }], ["I08 I09", "retained_earnings", {}], ["D06 D10", "deferred_tax", { rate: 20 }], ["T02 T03 T05", "current_tax", { partner: true }], ["D00", "deferred_tax", {}], ["D00", "deferred_tax", { rate: 230 }], ["D00", "deferred_tax", { rate: 0.231 }], ["I10 W01", "payroll", { base: -70 }], ["I12 W01", "payroll", { base: -70 }], ["I13", "cogs", { base: -90, partner: true }], ["I02", "dividend_income", { base: -500 }], ["T21", "current_tax", {}], ["T23", "current_tax", { partner: true, base: 101 }], ["P01", "sales", {}],
  ])("%s on %s is for accounting to look at", (code, role, more) => expect(go(code, role, 100, more).issue).toBe(true));
  it("leaves alone what needs no code", () => {
    for (const role of ["sales", "expense", "cash", "current_tax", "tangible"] as Role[]) expect(go(null, role, 100)).toMatchObject({ issue: false, items: {} });
    expect(go(null, "dividend_income", -100, { partner: true }).tag).toBe("excluded_dividend");
  });
  it("leave a line as the books have it with N00, and change something with any other", () => {
    expect([go("N00", "dividend_income", -100), go("N00", "dividend_income", -100, { partner: true })].map((x) => [x.tag, x.items, x.issue])).toEqual(Array(2).fill(["included_dividend", {}, false]));
    expect([go("N00", "current_tax", 100, { partner: true }), go("N00", "payroll", 100)].map((x) => [x.tag, x.items, x.issue])).toEqual([["covered_tax", {}, false], ["not_eligible_payroll", {}, false]]);
    for (const c of P2_CODES.filter((x) => x.code !== "N00")) for (const role of c.roles) {
      const more = { partner: true, base: c.base?.required ? 40 : undefined, rate: c.rate ? 30 : undefined }, own = go(role === "payroll" && !["N00", "W01"].includes(c.code) ? `${c.code} W01` : c.code, role, 100, more), none = treat({ code: "N00", role, amount: 100, base: null, rate: null, partner: true });
      expect(own.issue, c.code).toBe(false);
      expect([own.tag, own.amount, own.items], `${c.code} on ${role}`).not.toEqual([none.tag, none.amount, {}]);
    }
  });
  // One amount under two rules: what counts, and where.
  it.each<[string, Role, number, { base?: number; rate?: number; partner?: boolean }, Record<string, number>, string | null]>([
    ["I03 I15", "investment_gain", -100, { base: -40 }, { GIR2003: -100 }, null], ["I05 I03", "asset_gain", -100, { base: -40 }, { GIR2003: -100 }, null],
    ["I12 W01", "payroll", 100, { base: 60 }, { GIR2012: 40 }, "eligible_payroll"], ["I12 N00", "payroll", 100, { base: 60 }, { GIR2012: 40 }, "not_eligible_payroll"],
    ["P01 W01", "payroll", 100, { partner: true }, {}, "pe_payroll"], ["P01 N00", "payroll", 100, { partner: true }, {}, "pe_income"], ["P01 I12 W01", "payroll", 100, { partner: true, base: 60 }, { "GIR2012 there": 40 }, "pe_payroll"],
    ["P01 I07", "expense", 100, { partner: true }, { "GIR2007 there": 100 }, "pe_income"], ["P01 I03", "investment_gain", -100, { partner: true }, { "GIR2003 there": -100 }, "pe_income"],
    ["T02 T03", "current_tax", 100, { partner: true }, {}, "tax_to_payer"], ["T02 T03", "current_tax", 100, { partner: true, base: 70 }, { GIR2405: -30 }, "tax_to_payer"],
    ["T02 T21", "current_tax", 100, { partner: true }, { "GIR2405 there": -100 }, "tax_main_pe"], ["T02 T23", "current_tax", 100, { partner: true, base: 70 }, { GIR2405: -30, "GIR2405 there": -70 }, "tax_cfc"],
    ["T05 T06", "current_tax", 100, {}, { GIR2408: -100 }, "covered_tax"], ["T05 T03", "current_tax", 100, { partner: true, base: 70 }, { GIR2408: -100 }, "covered_tax"], ["T02 T05 T06", "current_tax", 100, {}, {}, "not_covered_tax"],
    ["D00 D04", "deferred_tax", 100, {}, { GIR2504: -100 }, "covered_tax"], ["D05 D01 D10", "deferred_tax", 100, { rate: 20 }, { GIR2501: -100 }, "covered_tax"], ["D00 D10", "deferred_tax", -100, { rate: 10 }, {}, "covered_tax"],
  ])("%s on %s", (codes, role, amount, more, items, tag) => {
    const [first, ...rest] = codes.split(" "), got = go(codes, role, amount, more), turned = go([...rest, first].join(" "), role, amount, more);
    expect(got).toMatchObject({ issue: false, tag });
    expect(got.items).toEqual(items);
    expect(turned, "whatever the order").toEqual(got);
  });
  it("leave something that counts, or go to accounting, however many stand together", () => {
    for (const role of new Set(P2_CODES.flatMap((c) => c.roles))) {
      const own = P2_CODES.filter((c) => c.roles.includes(role)).map((c) => c.code);
      for (const x of own) for (const y of own) for (const z of own) {
        const set = [...new Set([x, y, z])], { apply, notes, clash } = resolve(set, role);
        expect(apply.length, set.join()).toBeGreaterThan(0);
        // Of two that need an amount only one can count: a row has one tag amount.
        if (!clash) expect(apply.filter((c) => p2Code(c)!.base).length, set.join()).toBeLessThan(2);
        if (!clash && set.length > 1) expect(notes.length, set.join()).toBeGreaterThan(0);
      }
    }
  });
  it("have every rule for overlaps on known tags, with its source, and only one for a pair", () => {
    const pairs = OVERLAPS.flatMap((o) => o.a.flatMap((a) => o.b.map((b) => [a, b].sort().join())));
    expect(new Set(pairs).size).toBe(pairs.length);
    for (const o of OVERLAPS) for (const a of o.a) for (const b of o.b) expect(p2Code(a)!.roles.some((x) => p2Code(b)!.roles.includes(x)), `${a} ${b}`).toBe(true);
    expect(OVERLAPS.every((o) => o.source.startsWith("https://") && o.why && o.article)).toBe(true);
  });
  it("are each defined once, on known items", () => {
    expect(new Set(P2_CODES.map((c) => c.code)).size).toBe(P2_CODES.length);
    expect(P2_CODES.flatMap((c) => c.items).every(isItem)).toBe(true);
    expect(P2_CODES.every((c) => c.code.length === 3)).toBe(true);
  });
});

describe("figures that are possible, but more often a mistake", () => {
  const said = (b: Book) => go(b).problems.filter((p) => !p.stops).map((p) => p.text).join("\n"), rows: Rows = [...year([["61", 100, "I10 W01", 70]]), ...year([["41", -50]], "3000")];
  it("are named, and still calculated", () => {
    expect(said(pair(rows))).not.toMatch(/count twice|ten times|for one euro/);
    expect(said(pair([...rows, ...rows]))).toMatch(/Parent: 2 pairs of rows are the same/);
    expect(said(pair([...year([["61", 100, "I10 W01", 7000]]), ...year([["41", -50]], "3000")]))).toMatch(/7,000 is more than ten times/);
    expect(said({ ...pair(rows), settings: [...pair(rows).settings!.filter((r) => r.cells.field !== "eur_rate"), ...sheet("settings", [{ field: "eur_rate", value: 1.5 }])], rates: sheet("rates", [{ year: 2025, currency: "EUR", average: 1550 }]) })).toMatch(/1\.5, but Exchange rates has 1550/);
  });
});

describe("an interest in the profits", () => {
  const held = (profit: number | null, more: Rows = []) => { const b = pair(year([["61", 100, "W01"]])); return go({ ...b, holdings: sheet("holdings", [{ holder: "1000", company: "3000", ratio: 60, profit }, ...more]) }); };
  it("is the interest where it is empty", () => expect(held(null).data!.holdings[0]).toMatchObject({ ratio: 0.6, profit: 0.6 }));
  it("may differ from it, down to nothing", () => { expect(held(85).data!.holdings[0]).toMatchObject({ ratio: 0.6, profit: 0.85 }); expect(held(0).data!.holdings[0].profit).toBe(0); });
  it("cannot be above 100%, alone or in sum", () => {
    expect(held(101).problems.map((p) => p.text).join()).toMatch(/interest in the profits must be from 0 to 100/);
    expect(held(85, [{ holder: "OUTSIDE", company: "3000", ratio: 40, profit: 20 }]).problems.map((p) => p.text).join()).toMatch(/interests in the profits .* add up to 105%/);
  });
});

describe("the specification", () => {
  it("in docs is the one the app follows (npm run spec)", () => {
    for (const name of Object.keys(DOCS)) {
      const doc = readFileSync(name, "utf8");
      expect(refreshed(name, doc), name).toBe(doc);
    }
  });
  it("knows a source, or that there is none, for every item of the return", () => {
    expect(ITEM_INPUTS.map((x) => x.input)).toEqual(ADJUSTMENTS.map((a) => a.code));
    // What the calculation makes by itself apart, a tagged item is one that a tag gives.
    for (const c of P2_CODES) for (const i of c.items) expect(ITEM_INPUTS.find((x) => x.input === i)!.source, `${c.code} ${i}`).toBe("tag");
    expect(new Set(ENTRIES.map((e) => e.code)).size).toBe(ENTRIES.length);
  });
});
