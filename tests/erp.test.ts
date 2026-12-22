import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ACCOUNTS } from "../src/db/accounts.ts";
import { type Database, migrate, openPglite, openPostgres } from "../src/db/client.ts";
import * as erp from "../src/db/erp.ts";
import { answerEvent, approveEntry, recordManual, reverseEntry } from "../src/db/ledger.ts";
import { consolidation, draftPillar2Entries, loadWithCarry, loadYear, pillar2 } from "../src/db/queries.ts";
import { CODES, seedErp } from "../src/db/sample-erp.ts";
import { seed } from "../src/db/seed.ts";
import { closeYear } from "../src/db/years.ts";
import type { Role } from "../src/lib/consolidation/engine.ts";
import { P2_CODES, treat } from "../src/lib/erp/codes.ts";
import { postingWorkbook, template } from "../src/lib/erp/files.ts";
import { readFile, toDate, toNumber } from "../src/lib/erp/read.ts";
import { SHEETS } from "../src/lib/erp/spec.ts";
import { isItem } from "../src/lib/pillar2/items.ts";
import { loadFiling } from "../src/db/filing.ts";
import { informationReturn } from "../src/lib/gir/build.ts";
import { returnPages } from "../src/lib/gir/excel.ts";
import { schemaErrors } from "../src/lib/gir/validate.ts";
import { booked } from "../scripts/erp-sample.ts";
import { refreshed } from "../scripts/spec.ts";

const Y = 2025, csv = (...rows: (string | number)[][]) => new TextEncoder().encode(rows.map((r) => r.join(",")).join("\n"));
const HEAD = ["RBUKRS", "GJAHR", "BELNR", "BUDAT", "RACCT", "RASSC", "HSL", "RHCUR", "SGTXT", "XBLNR", "YY1_P2CODE_COB", "ZZP2BASE", "P2RATE"];
/** A new database: in this process, or on the PostgreSQL server that TEST_DATABASE_URL names. */
async function blank(): Promise<Database> {
  if (!process.env.TEST_DATABASE_URL) return openPglite();
  const server = await openPostgres(process.env.TEST_DATABASE_URL), name = `erp_${randomUUID().replaceAll("-", "")}`, url = new URL(process.env.TEST_DATABASE_URL);
  await server.exec(`create database ${name}`);
  await server.close();
  url.pathname = `/${name}`;
  return openPostgres(url.href);
}
const open = async () => { const db = await blank(); await migrate(db); return db; };
const at = async (db: Database, code: string) => (await db.query<{ id: number }>("select id from entities where code = $1", [code]))[0].id;
const put = (db: Database, ...rows: (string | number)[][]) => erp.importFile(db, "전표.csv", csv(HEAD, ...rows), { year: Y });
const profit = async (db: Database, code: string) => { const id = await at(db, code); return pillar2(await loadWithCarry(db, Y)).base.get(id)!; };

describe("the sample group out of an ERP", () => {
  let db: Database;
  beforeAll(async () => { db = await open(); await seedErp(db); }, 60_000);
  afterAll(() => db.close());

  it("holds back what does not fit, with the reason, and books the rest", async () => {
    const list = await erp.listReviews(db), why = Object.fromEntries(list.map((r) => [r.doc, r.reasons.map((x) => x.text).join(" / ")]));
    expect(Object.keys(why).sort()).toEqual(["1900000901", "1900000902", "1900000903", "1900000905"]);
    expect(why["1900000901"]).toContain("65500000");
    expect(why["1900000902"]).toContain("7700");
    expect(why["1900000903"]).toContain("USD");
    expect(why["1900000905"]).toContain("90,000,000");
    const open = await erp.listOpenLines(db, Y);
    expect(open.map((l) => l.text).sort()).toEqual(["8월 특별상여", "감가상각 차이 이연법인세", "대한부품 중간배당"]);
    // The balances of the ERP name exactly the companies whose documents are missing.
    const wrong = (await erp.reconcile(db, Y)).filter((r) => r.differences.length).map((r) => r.entityId).sort();
    expect(wrong).toEqual((await Promise.all(["ELEC", "USA", "ASIA", "HQ"].map((c) => at(db, CODES[c])))).sort());
  });

  it("comes to the same consolidation and the same Top-up Tax as the transactions typed into the modules", async () => {
    const typed = await open();
    await seed(typed);
    await booked(typed);
    await answerEvent(typed, (await typed.query<{ id: number }>("select id from business_events where description = '감가상각 차이 이연법인세'"))[0].id, { rate: 22 });
    await recordManual(typed, { entityId: await at(typed, "PHIL"), year: Y, date: "2025-08-15", description: "8월 특별상여", lines: [{ account: "5110", amount: 3e6, p2Tag: "eligible_payroll" }, { account: "1010", amount: -3e6 }] }, true);

    const copy = await open();
    await seedErp(copy);
    for (const l of await erp.listOpenLines(copy, Y)) {
      // 60,000 shares held for more than a year out of 80,000, as the module works out by itself
      const tagging = l.role === "deferred_tax" ? { code: "D00", base: null, rate: 22 } : l.role === "payroll" ? { code: "W01", base: null, rate: null } : { code: "I02", base: (l.amount * 60) / 80, rate: null };
      await erp.decide(copy, { entryId: l.entryId, lineNo: l.lineNo, tagging });
    }
    expect(await erp.listOpenLines(copy, Y)).toEqual([]);
    const [a, b] = [await loadWithCarry(typed, Y), await loadWithCarry(copy, Y)], [pa, pb] = [pillar2(a), pillar2(b)];
    for (const e of a.entities) {
      const x = pa.base.get(e.id)!, y = pb.base.get(b.entities.find((o) => o.code === CODES[e.code])!.id)!;
      for (const k of ["fanil", "income", "covered", "deferred", "payroll", "tangible", "sbie"] as const) expect(y[k], `${e.name} ${k}`).toBeCloseTo(x[k], 0);
      for (const [item, amount] of Object.entries(x.items)) expect(y.items[item as keyof typeof y.items], `${e.name} ${item}`).toBeCloseTo(amount, 0);
    }
    expect(pa.groups.some((g) => g.gross > 0)).toBe(true);
    expect(pb.groups.map((g) => [g.key.split("|")[0], Math.round(g.gross)])).toEqual(pa.groups.map((g) => [g.key.split("|")[0], Math.round(g.gross)]));
    const [ca, cb] = [consolidation(a), consolidation(b)];
    for (const k of ["revenue", "profit", "ownersProfit", "nciProfit", "assets", "ownersEquity", "nci"] as const) expect(cb.totals[k], k).toBeCloseTo(ca.totals[k], 0);
    await typed.close(); await copy.close();
  }, 60_000);

  it("reads the same file again without changing anything", async () => {
    const count = async () => (await db.query<{ n: number }>("select count(*)::int as n from journal_entries"))[0].n, before = await count();
    const again = await erp.importFile(db, "again.xlsx", readFileSync("samples/sap-hanbit-2025.xlsx"), { year: Y });
    expect([again.loaded, again.review]).toEqual([0, 4]);
    expect(await count()).toBe(before);
  });

  it("makes the return, and says in the workbook what the XML says", async () => {
    const d = await loadWithCarry(db, Y), { xml, tree, problems } = informationReturn(d, pillar2(d), await loadFiling(db, Y), { now: new Date("2026-12-22T00:00:00Z"), changed: false });
    expect(problems.filter((x) => x.stops)).toEqual([]);
    expect(await schemaErrors(xml!)).toEqual([]);
    const pages = returnPages(tree!, { country: (c) => c }), last = pages[pages.length - 1].lines.slice(1).map((l) => String(l.cells[1]));
    // Read from the text of the file: every value between two tags.
    const plain = (x: string) => x.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"').replaceAll("&amp;", "&");
    const values = [...xml!.matchAll(/<([\w:.-]+)[^>]*>([^<]+)<\/\1>/g)].map((m) => plain(m[2]));
    expect(values.length).toBeGreaterThan(300);
    const rest = [...last];
    for (const v of values) { const i = rest.indexOf(v); expect(i, v).toBeGreaterThanOrEqual(0); rest.splice(i, 1); }
  });

  it("sends the Top-up Tax back, and knows it when it returns", async () => {
    expect(await draftPillar2Entries(db, Y)).toBeGreaterThan(0);
    for (const p of await erp.listPostings(db, Y)) await approveEntry(db, p.id);
    const list = await erp.listPostings(db, Y), p = list[0], before = pillar2(await loadWithCarry(db, Y)).payable;
    expect(list.every((x) => x.problem === null && x.lines.length === 2)).toBe(true);
    expect((await postingWorkbook(list)).length).toBeGreaterThan(1000);
    const rows = (amount: number) => p.lines.map((l) => [p.company, Y, "2000000001", "20251231", l.account!, "", Math.sign(l.amount) * amount, p.currency, "", p.reference, "", "", ""]);
    const right = Math.abs(p.lines[0].amount);
    expect((await put(db, ...rows(right + 1))).review).toBe(1);
    expect((await put(db, ...rows(right))).returned).toBe(1);
    expect((await erp.listPostings(db, Y))[0].erpDoc).toBe("2000000001");
    expect((await erp.listReviews(db)).some((r) => r.doc === "2000000001")).toBe(false);
    expect(pillar2(await loadWithCarry(db, Y)).payable).toEqual(before);
    await expect(reverseEntry(db, p.id)).rejects.toThrow("이미 올라간");
  });
});

describe("one document after another", () => {
  let db: Database;
  const pay = (doc: string, over: Partial<Record<string, string | number>> = {}, last: (string | number)[] = []) => {
    const r = { company: "1100", year: Y, date: "20250630", account: "61100000", partner: "", amount: 1000, currency: "KRW", ref: "", code: "W01", ...over };
    return [[r.company, r.year, doc, r.date, r.account, r.partner, r.amount, r.currency, "급여", r.ref, r.code, "", ""], last.length ? last : [r.company, r.year, doc, r.date, "11000100", "", `${r.amount}-`, r.currency, "급여", "", "", "", ""]] as (string | number)[][];
  };
  const reasons = async (doc: string) => (await erp.listReviews(db)).find((r) => r.doc === doc)?.reasons.map((r) => r.kind);
  beforeAll(async () => { db = await open(); await seedErp(db); for (const r of await erp.listReviews(db)) await erp.excludeDocument(db, r.id, "시험"); }, 60_000);
  afterAll(() => db.close());

  it.each<[string, Partial<Record<string, string | number>>, string[]]>([
    ["900", { company: "9999" }, ["company"]], ["901", { year: 2031, date: "20310630" }, ["year"]], ["902", { date: "20250230" }, ["form", "form"]], ["903", { date: "20260101" }, ["form"]],
    ["904", { currency: "USD" }, ["form"]], ["905", { account: "77777777" }, ["account"]], ["906", { partner: "5555" }, ["company"]], ["907", { partner: "1100" }, ["form"]], ["", {}, ["form", "form"]],
  ])("document %s waits for accounting", async (doc, over, kinds) => {
    const done = await put(db, ...pay(doc, over));
    expect([done.loaded, done.review]).toEqual([0, doc ? 1 : 2]);
    if (doc) expect(await reasons(doc)).toEqual(kinds);
  });

  it("lets good documents through beside bad ones, and takes a bad one once its cause is gone", async () => {
    const done = await put(db, ...pay("910"), ...pay("911", { account: "88880000" }));
    expect([done.loaded, done.review]).toEqual([1, 1]);
    expect((await erp.listAccounts(db)).find((a) => a.account === "88880000")).toMatchObject({ target: null });
    expect((await erp.mapAccounts(db, [{ chart: "", account: "88880000", target: "5110", code: null }])).loaded).toBe(1);
    expect(await reasons("911")).toBeUndefined();
  });

  it("asks before a changed document replaces the one in the books", async () => {
    await put(db, ...pay("920"));
    expect((await put(db, ...pay("920"))).same).toBe(1);
    expect((await put(db, ...pay("920", { amount: 1500 }))).loaded).toBe(0);
    expect(await reasons("920")).toEqual(["replace"]);
    const line = async () => (await db.query<{ amount: number }>("select l.amount::float8 as amount from journal_lines l join journal_entries e on e.id = l.entry_id where erp_doc = '920' and line_no = 1"))[0].amount;
    expect(await line()).toBe(1000);
    await erp.replaceDocument(db, (await erp.listReviews(db)).find((r) => r.doc === "920")!.id);
    expect(await line()).toBe(1500);
    expect(await reasons("920")).toBeUndefined();
  });

  it("keeps an excluded document out until it changes", async () => {
    await put(db, ...pay("930", { currency: "USD" }));
    const { id } = (await erp.listReviews(db)).find((r) => r.doc === "930")!;
    await expect(erp.excludeDocument(db, id, " ")).rejects.toThrow("이유");
    await erp.excludeDocument(db, id, "시험 전표");
    expect((await put(db, ...pay("930", { currency: "USD" }))).excluded).toBe(1);
    expect((await put(db, ...pay("930"))).loaded).toBe(1);
  });

  it("takes an import out of the books again", async () => {
    const before = (await profit(db, "1100")).fanil, done = await put(db, ...pay("940", { amount: 5e6 }));
    expect((await profit(db, "1100")).fanil).toBeCloseTo(before - 5e6);
    await erp.cancelImport(db, done.id);
    expect((await profit(db, "1100")).fanil).toBeCloseTo(before);
  });

  it("corrects nothing here that the ERP keeps, and closes no year with documents waiting", async () => {
    const [{ id }] = await db.query<{ id: number }>("select id from journal_entries where erp_doc = '910'");
    await expect(reverseEntry(db, id)).rejects.toThrow("ERP에서 역분개");
    await expect(closeYear(db, Y)).rejects.toThrow("검토 필요");
  });

  it("moves lines already read when their account is mapped anew", async () => {
    const row = { chart: "", account: "61100000" }, first = (await erp.listAccounts(db)).find((a) => a.account === row.account)!;
    const before = await profit(db, "1100");
    await erp.mapAccounts(db, [{ ...row, target: "5130", code: null }]);
    const moved = await profit(db, "1100");
    expect(moved.fanil).toBe(before.fanil);
    expect(moved.payroll).toBeLessThan(before.payroll);
    // The codes of payroll do not fit an ordinary expense.
    expect((await erp.listOpenLines(db, Y)).some((l) => l.erpAccount === row.account && l.issue.includes("쓸 수 없는"))).toBe(true);
    await expect(erp.mapAccounts(db, [{ ...row, target: null, code: null }])).rejects.toThrow("비울 수 없습니다");
    await erp.mapAccounts(db, [{ ...row, target: first.target, code: null }]);
    expect(await profit(db, "1100")).toEqual(before);
  });

  it("applies one answer to all lines alike, and to files to come", async () => {
    await put(db, ...pay("950", { code: "" }), ...pay("951", { code: "" }));
    const [l] = (await erp.listOpenLines(db, Y)).filter((x) => x.doc === "950");
    expect(await erp.decide(db, { entryId: l.entryId, lineNo: l.lineNo, tagging: { code: "W02", base: null, rate: null }, alike: true, always: true })).toBeGreaterThanOrEqual(2);
    await put(db, ...pay("952", { code: "" }));
    expect((await erp.listOpenLines(db, Y)).filter((x) => x.doc.startsWith("95"))).toEqual([]);
    await expect(erp.decide(db, { entryId: l.entryId, lineNo: l.lineNo, tagging: { code: "D00", base: null, rate: 20 } })).rejects.toThrow("이 계정에 쓸 수 없는");
  });
});

describe("a group that sends only trial balances", () => {
  it("is calculated from them, until its journal comes", async () => {
    const db = await open(), book = await template(ACCOUNTS, true);
    // The example rows of the template are themselves a file that can be read.
    expect(Object.keys(await readFile("양식.xlsx", book)).sort()).toEqual(SHEETS.map((s) => s.kind).sort());
    const { id } = await erp.startFromErp(db, "양식.xlsx", book, { name: "예시", currency: "KRW", year: Y });
    expect((await loadYear(db, Y)).entities.map((e) => [e.code, e.isUpe])).toEqual([["1000", true], ["3000", false]]);
    await erp.cancelImport(db, id); // the companies stay
    const tb = (rows: (string | number)[][]) => erp.importFile(db, "시산표.csv", csv(["RBUKRS", "GJAHR", "RACCT", "HSLVT", "CLOSING"], ...rows), { year: Y });
    await erp.mapAccounts(db, [["11", "1010"], ["30", "3010"], ["61", "5110"]].map(([account, target]) => ({ chart: "", account, target, code: null })));
    expect((await tb([["1000", Y, "11", 500, 300], ["1000", Y, "30", -500, -500], ["1000", Y, "61", 0, 200]])).loaded).toBe(2);
    expect((await profit(db, "1000")).fanil).toBe(-200);
    expect((await erp.reconcile(db, Y)).flatMap((r) => r.differences)).toEqual([]);
    await put(db, ["1000", Y, "1", "20250131", "61", "", 150, "KRW", "", "", "W01", "", ""], ["1000", Y, "1", "20250131", "11", "", -150, "KRW", "", "", "", "", ""]);
    expect((await profit(db, "1000")).fanil).toBe(-150);
    expect((await erp.reconcile(db, Y)).flatMap((r) => r.differences.map((x) => [x.account, x.erp - x.books]))).toEqual([["1010", -50], ["5110", 50]]);
    await db.close();
  });
  it("refuses a file without the companies", async () => {
    const db = await open();
    await expect(erp.startFromErp(db, "x.csv", csv(HEAD, []), { name: "x", currency: "KRW", year: Y })).rejects.toThrow("회사 시트");
    expect(await db.query("select 1 from settings")).toEqual([]);
    await db.close();
  });
});

describe("the codes", () => {
  const go = (code: string | null, role: Role, amount: number, more: { base?: number; rate?: number; partner?: boolean } = {}) => {
    const t = treat({ code, role, amount, base: more.base ?? null, rate: more.rate ?? null, partner: more.partner ?? false });
    return { tag: t.tag, amount: t.amount, issue: t.issue !== null, items: Object.fromEntries(t.adjustments.map((a) => [a.item, a.amount])) };
  };
  // Positive raises GloBE Income or Covered Taxes. A gain or income is a credit, so its line is negative.
  it.each<[string, Role, number, { base?: number; rate?: number; partner?: boolean }, Record<string, number>]>([
    ["I02", "dividend_income", -100, { base: -60 }, { GIR2002: -60 }], ["I03", "investment_gain", -100, {}, { GIR2003: -100 }], ["I04", "oci", -100, {}, { GIR2004: 100 }],
    ["I06", "fx_gain", -100, { base: 20 }, { GIR2006: -120 }], ["I08", "retained_earnings", 100, {}, { GIR2008: -100 }], ["I10", "payroll", 100, { base: 70 }, { GIR2010: 30 }],
    ["I12", "payroll", 100, { base: 130 }, { GIR2012: -30 }], ["I15", "asset_gain", 100, {}, { GIR2015: 100 }], ["I15", "asset_gain", -100, { base: -300 }, { GIR2015: 200 }],
    ["I17", "interest", 100, { partner: true }, { GIR2017: 100 }], ["I20", "dividends_declared", 100, {}, { GIR2020: -100 }], ["T04", "expense", 100, {}, { GIR2001: 100, GIR2401: 100 }],
    ["T05", "current_tax", 100, {}, { GIR2408: -100 }], ["T07", "tax_payable", 100, {}, { GIR2402: 100 }], ["T08", "other_income", -100, {}, { GIR2001: -100, GIR2407: -100 }],
    ["T09", "current_tax", -100, {}, { GIR2014: 100, GIR2403: 100 }], ["T10", "other_income", -100, {}, { GIR2014: -100, GIR2406: -100 }], ["T17", "oci", 100, { rate: 25 }, { GIR2417: 60 }],
    ["D01", "deferred_tax", 100, {}, { GIR2501: -100 }],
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
    ["T03", "current_tax", {}], ["I10", "payroll", {}], ["D00", "deferred_tax", {}], ["D00", "deferred_tax", { rate: 230 }], ["I02", "dividend_income", { base: -500 }],
  ])("%s on %s is for accounting to look at", (code, role, more) => expect(go(code, role, 100, more).issue).toBe(true));
  it("leaves alone what needs no code", () => {
    for (const role of ["sales", "expense", "cash", "current_tax", "tangible"] as Role[]) expect(go(null, role, 100)).toMatchObject({ issue: false, items: {} });
    expect(go(null, "dividend_income", -100, { partner: true }).tag).toBe("excluded_dividend");
  });
  it("are each defined once, on known items", () => {
    expect(new Set(P2_CODES.map((c) => c.code)).size).toBe(P2_CODES.length);
    expect(P2_CODES.flatMap((c) => c.items).every(isItem)).toBe(true);
    expect(P2_CODES.every((c) => c.code.length === 3)).toBe(true);
  });
});

describe("the specification", () => {
  it("in docs is the one the app follows (npm run spec)", () => {
    const doc = readFileSync("docs/sap-interface.md", "utf8");
    expect(refreshed(doc)).toBe(doc);
  });
});

describe("a database of the version with taxes of sole proprietors", () => {
  const before = async () => {
    const db = await blank();
    await db.exec("create table erp_migrations (name text primary key, applied_at timestamptz not null default now())");
    for (const f of readdirSync("supabase/migrations").sort().filter((x) => x < "0013")) await db.exec(`${readFileSync(`supabase/migrations/${f}`, "utf8")}\ninsert into erp_migrations (name) values ('${f}');`);
    await db.exec("insert into settings (group_name, group_currency) values ('가게', 'KRW'); insert into fiscal_years (year) values (2026); insert into entities (code, name, jurisdiction, currency, is_upe) values ('MAIN', '가게', 'KR', 'KRW', true);");
    return db;
  };
  it("goes on where nobody used them", async () => {
    const db = await before();
    expect(await migrate(db)).toEqual(["0013_erp_interface.sql"]);
    await db.close();
  });
  it("is left whole when the change fails halfway", async () => {
    const db = await before();
    await db.exec("alter table entities add column erp_chart text"); // in the way, after the old tables are dropped
    await expect(migrate(db)).rejects.toThrow("erp_chart");
    expect((await db.query("select 1 from information_schema.tables where table_name = 'vat_returns'")).length).toBe(1);
    await db.close();
  });
  it("is left as it is where somebody did", async () => {
    const db = await before();
    await db.exec("update entities set legal_form = 'individual'");
    await expect(migrate(db)).rejects.toThrow("자료는 그대로 있습니다");
    expect(await db.query("select legal_form from entities")).toEqual([{ legal_form: "individual" }]);
    expect(await db.query("select 1 from erp_migrations where name like '0013%'")).toEqual([]);
    expect((await db.query("select 1 from information_schema.tables where table_name = 'vat_returns'")).length).toBe(1);
    await db.close();
  });
});

describe("reading", () => {
  it("numbers and dates as SAP writes them", () => {
    expect(["1,234.50-", "-12", "1 000", "", "1,23", "1.234,56", "abc"].map((x) => toNumber(x || null))).toEqual([-1234.5, -12, 1000, null, undefined, undefined, undefined]);
    expect(["20250331", "2025-03-31", "2025.03.31", "20250231", "31.03.2025"].map(toDate)).toEqual(["2025-03-31", "2025-03-31", "2025-03-31", null, null]);
  });
  it("Korean text saved by Excel as CSV, whatever the delimiter", async () => {
    // "급여" in EUC-KR
    const head = new TextEncoder().encode("BUKRS;GJAHR;BELNR;BUDAT;RACCT;HSL;RHCUR;SGTXT\n1000;2025;1;20250101;0061100000;5;KRW;"), bytes = new Uint8Array([...head, 0xb1, 0xde, 0xbf, 0xa9]);
    expect((await readFile("a.csv", bytes)).journals![0].cells).toMatchObject({ company: "1000", text: "급여" });
  });
  it("refuses a file it does not know", async () => {
    await expect(readFile("a.csv", csv(["이름", "금액"], ["가", 1]))).rejects.toThrow("규격에 맞는 시트");
  });
});
