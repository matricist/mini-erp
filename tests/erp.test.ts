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
import { DIRECT, tagOf } from "../src/lib/erp/connection.ts";
import { postingWorkbook, template } from "../src/lib/erp/files.ts";
import { readFile, toDate, toNumber } from "../src/lib/erp/read.ts";
import { SHEETS } from "../src/lib/erp/spec.ts";
import { ITEM_INPUTS } from "../src/lib/erp/coverage.ts";
import { ADJUSTMENTS, isItem } from "../src/lib/pillar2/items.ts";
import { loadFiling } from "../src/db/filing.ts";
import { informationReturn } from "../src/lib/gir/build.ts";
import { returnPages } from "../src/lib/gir/excel.ts";
import { schemaErrors } from "../src/lib/gir/validate.ts";
import { booked } from "../scripts/erp-sample.ts";
import { DOCS, refreshed } from "../scripts/spec.ts";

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

describe("a database where the system judged dividends by itself", () => {
  it("asks a person in open years, and leaves closed years as they were", async () => {
    const db = await blank();
    await db.exec("create table erp_migrations (name text primary key, applied_at timestamptz not null default now())");
    for (const f of readdirSync("supabase/migrations").sort().filter((x) => x < "0014")) await db.exec(`${readFileSync(`supabase/migrations/${f}`, "utf8")}\ninsert into erp_migrations (name) values ('${f}');`);
    const accounts = ["('1010','예금','asset','closing','cash')", "('4020','배당금수익','revenue','average','dividend_income')", "('4050','처분이익','revenue','average','investment_gain')"];
    await db.exec(`insert into settings (group_name, group_currency) values ('그룹', 'KRW'); insert into fiscal_years (year) values (2024), (2025);
      insert into entities (code, name, jurisdiction, currency, is_upe) values ('A', '가', 'KR', 'KRW', true); insert into securities (name, issued_shares) values ('주식', 1000);
      insert into accounts (code, name, category, translation, role) values ${accounts.join(",")} on conflict do nothing;
      insert into share_movements (entity_id, security_id, kind, moved_on, shares, amount) values (1, 1, 'acquire', '2020-01-01', 50, 5);`);
    for (const [i, [year, type, account]] of ([[2024, "dividend_received", "4020"], [2025, "dividend_received", "4020"], [2025, "share_valuation", "4050"]] as const).entries()) {
      await db.exec(`insert into business_events (type, entity_id, fiscal_year, event_date, description, payload, status) values ('${type}', 1, ${year}, '${year}-06-30', '', '{"amount":100,"source":"earnings","security":1}', 'posted');
        insert into journal_entries (entity_id, fiscal_year, entry_date, description, source, event_id) values (1, ${year}, '${year}-06-30', '', 'event', ${i + 1});
        insert into journal_lines (entry_id, line_no, account_code, amount, p2_tag) values (${i + 1}, 1, '1010', 100, null), (${i + 1}, 2, '${account}', -100, 'by_holding');
        update journal_entries set status = 'posted' where id = ${i + 1};`);
    }
    await db.exec("update fiscal_years set closed = true where year = 2024");
    expect(await migrate(db)).toEqual(["0014_holding_choice.sql", "0015_connection.sql", "0016_fewer_tags.sql"]);
    expect(await db.query("select pillar2_open as open from business_events order by id")).toEqual([{ open: false }, { open: true }, { open: true }]);
    expect((await db.query<{ tag: string | null }>("select p2_tag as tag from journal_lines where line_no = 2 order by entry_id")).map((l) => l.tag)).toEqual(["by_holding", null, null]);
    expect(pillar2(await loadYear(db, 2024)).base.get(1)!.items.GIR2002).toBe(-100);
    expect(pillar2(await loadYear(db, 2025)).base.get(1)!.open.map((o) => o.assumed)).toEqual(["제외배당인지 정하지 않아 소득에 포함", "제외지분손익인지 정하지 않아 소득에 포함"]);
    await db.close();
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

  it("moves income to a permanent establishment and tax to the company it is on, and reports both", async () => {
    // 5100 stands for the establishment of 1100: one line of income, one of payroll, and taxes under two rules.
    const [us, them] = ["1100", "5100"], of = async (c: string) => profit(db, c), before = [await of(us), await of(them)], [{ code: tax }] = await db.query<{ code: string }>("select account as code from erp_accounts where account_code = '5910'");
    const head = (n: string, account: string, amount: number, partner: string, code: string, base: string | number = "") => [[us, Y, n, "20250930", account, partner, amount, "KRW", "", "", code, base, ""], [us, Y, n, "20250930", "11000100", "", -amount, "KRW", "", "", "", "", ""]];
    const done = await put(db, ...head("960", "41000000", -9e6, them, "P01"), ...head("961", "61100000", 2e6, them, "P01"), ...head("962", tax, 3e6, them, "T21", 1e6), ...head("963", tax, 5e5, them, "T23"));
    expect([done.loaded, done.tagging]).toEqual([4, 0]);
    const now = [await of(us), await of(them)], gained = (k: "fanil" | "income" | "covered" | "payroll", i: number) => now[i][k] - before[i][k];
    expect([gained("fanil", 0), gained("fanil", 1)]).toEqual([7e6 - 3.5e6, 0].map((x) => expect.closeTo(x, 0)));
    expect([gained("income", 0), gained("income", 1)]).toEqual([0, 7e6].map((x) => expect.closeTo(x, 0)));
    expect([gained("payroll", 0), gained("payroll", 1)]).toEqual([0, 2e6].map((x) => expect.closeTo(x, 0)));
    expect([gained("covered", 0), gained("covered", 1)]).toEqual([2e6, 1.5e6].map((x) => expect.closeTo(x, 0)));
    expect(now[1].allocations.filter((m) => m.amount > 0).map((m) => m.basis)).toEqual(expect.arrayContaining(["GIR2301", "GIR2303"]));
    const d = await loadWithCarry(db, Y), { xml } = informationReturn(d, pillar2(d), { ...await loadFiling(db, Y), accountingStandard: "K-IFRS", filerId: d.entities.find((e) => e.isUpe)!.id }, { now: new Date("2026-12-22T00:00:00Z"), changed: false });
    expect(await schemaErrors(xml!)).toEqual([]);
    expect(xml).toMatch(/GIR1701[\s\S]*GIR2301/);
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
    expect(await erp.decide(db, { entryId: l.entryId, lineNo: l.lineNo, tagging: { code: "N00", base: null, rate: null }, alike: true, always: true })).toBeGreaterThanOrEqual(2);
    await put(db, ...pay("952", { code: "" }));
    expect((await erp.listOpenLines(db, Y)).filter((x) => x.doc.startsWith("95"))).toEqual([]);
    await expect(erp.decide(db, { entryId: l.entryId, lineNo: l.lineNo, tagging: { code: "D00", base: null, rate: 20 } })).rejects.toThrow("이 계정에 쓸 수 없는");
  });
});

describe("a database with tags that changed nothing", () => {
  it("reads them as N00, with the same result", async () => {
    const db = await open();
    await seedErp(db);
    // As it stood before: the tags of then on a dividend, a tax and a payroll line, in a closed year as well.
    await db.exec(`update journal_lines set p2_code = 'W02', erp_tag = 'W02', p2_tag = 'not_eligible_payroll' where (entry_id, line_no) = (select entry_id, line_no from journal_lines where p2_code = 'W01' order by 1, 2 limit 1);
      update journal_lines set p2_code = 'T01', erp_tag = 'T01' where p2_tag is null and p2_code is null and account_code = '5910'; update erp_accounts set p2_code = 'W02' where account = '61100000'; insert into erp_tags values ('DIV', 'I01');
      delete from erp_migrations where name like '0016%'; update fiscal_years set closed = true;`);
    const before = pillar2(await loadWithCarry(db, Y)).payable;
    expect(await migrate(db)).toEqual(["0016_fewer_tags.sql"]);
    expect((await db.query<{ code: string }>("select distinct p2_code as code from journal_lines where p2_code is not null union select p2_code from erp_accounts where p2_code is not null")).every((x) => P2_CODES.some((c) => c.code === x.code) || x.code === "W09")).toBe(true);
    expect(pillar2(await loadWithCarry(db, Y)).payable).toEqual(before);
    expect((await erp.loadConnection(db)).tags).toEqual({ DIV: "N00", T01: "N00", W02: "N00" });
    expect((await erp.unknownTags(db)).map((x) => x.value)).toEqual(["W09"]);
    await db.close();
  });
});

describe("a company with names of its own", () => {
  it("connects its columns and tag values, before or after the ledger came", async () => {
    const db = await open(), own = ["법인", "연도", "전표", "일자", "계정", "상대", "금액", "통화", "세무구분", "ledger"], columns = { journals: Object.fromEntries(["company", "year", "doc", "date", "account", "partner", "amount", "currency", "code"].map((k, i) => [k, own[i]])) };
    await erp.startFromErp(db, "양식.xlsx", await template(ACCOUNTS, true), { name: "예시", currency: "KRW", year: Y });
    const doc = (n: string, tag: string, ledger = "") => [["1000", Y, n, "20250131", "61100000", "", 100, "KRW", tag, ledger], ["1000", Y, n, "20250131", "11000100", "", -100, "KRW", "", ledger]];
    const send = (...rows: (string | number)[][]) => erp.importFile(db, "원장.csv", csv(own, ...rows), { year: Y });
    const tags = async () => (await db.query<{ code: string }>("select p2_code as code from journal_lines l join journal_entries e on e.id = l.entry_id where erp_doc like 'K%' and line_no = 1 order by erp_doc")).map((l) => l.code);
    await expect(send(...doc("K1", "해외"))).rejects.toThrow("이름 연결");
    await erp.mapAccounts(db, [{ chart: "", account: "61100000", target: "5110", code: null }, { chart: "", account: "11000100", target: "1010", code: null }]);
    await erp.saveConnection(db, { preset: null, columns, tags: { 국내: "W01" } });
    // A tag may also be written by its name.
    expect(await send(...doc("K1", "해외"), ...doc("K2", "국내"), ...doc("K3", "적격 인건비"), ...doc("K4", "해외"))).toMatchObject({ loaded: 4, tagging: 2 });
    expect(await tags()).toEqual(["해외", "W01", "W01", "해외"]);
    expect(await erp.unknownTags(db)).toEqual([{ value: "해외", lines: 2 }]);
    const chosen = (await erp.listOpenLines(db, Y)).find((l) => l.doc === "K4")!;
    await erp.decide(db, { entryId: chosen.entryId, lineNo: chosen.lineNo, tagging: { code: "W01", base: null, rate: null } });
    expect(await erp.saveConnection(db, { preset: null, columns, tags: { 국내: "W01", 해외: "N00" } })).toEqual({ lines: 1 });
    // What a person has chosen stays.
    expect(await tags()).toEqual(["N00", "W01", "W01", "W01"]);
    expect(await erp.unknownTags(db)).toEqual([]);
    expect((await send(...doc("K1", "해외"))).same).toBe(1);
    await expect(send(...doc("K8", "", "A"), ...doc("K9", "", "B"))).rejects.toThrow("원장이 여럿");
    await expect(erp.saveConnection(db, { preset: null, columns: { journals: { doc: "가", line: "가" } }, tags: {} })).rejects.toThrow("두 번");
    await expect(erp.saveConnection(db, { preset: null, columns: {}, tags: { 가: "Z99" } })).rejects.toThrow("골라");
    expect(Object.keys((await erp.loadConnection(db)).tags)).toHaveLength(2);
    await db.close();
  });
  it("may give one of our codes another meaning", () => {
    expect([tagOf("i02", DIRECT), tagOf("I02", { ...DIRECT, tags: { I02: "N00" } }), tagOf("제외배당", DIRECT), tagOf(null, DIRECT), tagOf("모름", DIRECT)]).toEqual(["I02", "N00", "I02", null, "모름"]);
  });
});

describe("a group that sends only trial balances", () => {
  it("is calculated from them, until its journal comes", async () => {
    const db = await open(), book = await template(ACCOUNTS, true);
    // The example rows of the template are themselves a file that can be read.
    expect(Object.keys(await readFile("양식.xlsx", book)).sort()).toEqual(SHEETS.map((s) => s.kind).sort());
    const { id } = await erp.startFromErp(db, "양식.xlsx", book, { name: "예시", currency: "KRW", year: Y, preset: "sap" });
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
    await expect(erp.startFromErp(db, "x.csv", csv(HEAD, []), { name: "x", currency: "KRW", year: Y, preset: "sap" })).rejects.toThrow("회사 시트");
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
    ["T03", "current_tax", {}], ["I10", "payroll", {}], ["D00", "deferred_tax", {}], ["D00", "deferred_tax", { rate: 230 }], ["D00", "deferred_tax", { rate: 0.231 }], ["I10", "payroll", { base: -70 }], ["I12", "payroll", { base: -70 }], ["I13", "cogs", { base: -90, partner: true }], ["I02", "dividend_income", { base: -500 }], ["T21", "current_tax", {}], ["T23", "current_tax", { partner: true, base: 101 }], ["P01", "sales", {}],
  ])("%s on %s is for accounting to look at", (code, role, more) => expect(go(code, role, 100, more).issue).toBe(true));
  it("leaves alone what needs no code", () => {
    for (const role of ["sales", "expense", "cash", "current_tax", "tangible"] as Role[]) expect(go(null, role, 100)).toMatchObject({ issue: false, items: {} });
    expect(go(null, "dividend_income", -100, { partner: true }).tag).toBe("excluded_dividend");
  });
  it("leave a line as the books have it with N00, and change something with any other", () => {
    expect([go("N00", "dividend_income", -100), go("N00", "dividend_income", -100, { partner: true })].map((x) => [x.tag, x.items, x.issue])).toEqual(Array(2).fill(["included_dividend", {}, false]));
    expect([go("N00", "current_tax", 100, { partner: true }), go("N00", "payroll", 100)].map((x) => [x.tag, x.items, x.issue])).toEqual([["covered_tax", {}, false], ["not_eligible_payroll", {}, false]]);
    for (const c of P2_CODES.filter((x) => x.code !== "N00")) for (const role of c.roles) {
      const more = { partner: true, base: c.base?.required ? 40 : undefined, rate: c.rate ? 30 : undefined }, own = go(c.code, role, 100, more), none = treat({ code: "N00", role, amount: 100, base: null, rate: null, partner: true });
      expect(own.issue, c.code).toBe(false);
      expect([own.tag, own.amount, own.items], `${c.code} on ${role}`).not.toEqual([none.tag, none.amount, {}]);
    }
  });
  it("are each defined once, on known items", () => {
    expect(new Set(P2_CODES.map((c) => c.code)).size).toBe(P2_CODES.length);
    expect(P2_CODES.flatMap((c) => c.items).every(isItem)).toBe(true);
    expect(P2_CODES.every((c) => c.code.length === 3)).toBe(true);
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
    expect(await migrate(db)).toEqual(["0013_erp_interface.sql", "0014_holding_choice.sql", "0015_connection.sql", "0016_fewer_tags.sql"]);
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
    expect((await readFile("a.csv", bytes, { ...DIRECT, preset: "sap" })).journals![0].cells).toMatchObject({ company: "1000", text: "급여" });
  });
  it("refuses a file it does not know", async () => {
    await expect(readFile("a.csv", csv(["이름", "금액"], ["가", 1]))).rejects.toThrow("인터페이스에 맞는 시트");
  });
});
