import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ACCOUNTS } from "../src/db/accounts.ts";
import { type Database, migrate, openPglite, openPostgres } from "../src/db/client.ts";
import * as erp from "../src/db/erp.ts";
import { answerEvent, approveEntry, recordManual, reverseEntry } from "../src/db/ledger.ts";
import { consolidation, draftPillar2Entries, loadWithCarry, loadYear, pillar2 } from "../src/db/queries.ts";
import { CODES, seedErp } from "../src/db/sample-erp.ts";
import { seed } from "../src/db/seed.ts";
import { closeYear } from "../src/db/years.ts";
import type { Role } from "../src/lib/consolidation/engine.ts";
import { isKnown, p2Code, P2_CODES, treat } from "../src/lib/erp/codes.ts";
import { OVERLAPS, resolve } from "../src/lib/erp/overlaps.ts";
import { DIRECT, tagOf } from "../src/lib/erp/connection.ts";
import { postingWorkbook, template } from "../src/lib/erp/files.ts";
import { readFile, toNumber } from "../src/lib/erp/read.ts";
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
const HEAD = ["RBUKRS", "GJAHR", "RACCT", "RASSC", "YY1_P2CODE_COB", "HSLVT", "CLOSING", "ZZP2BASE", "P2RATE"];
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
const put = (db: Database, ...rows: (string | number)[][]) => erp.importFile(db, "시산표.csv", csv(HEAD, ...rows), { year: Y });
const profit = async (db: Database, code: string) => { const id = await at(db, code); return pillar2(await loadWithCarry(db, Y)).base.get(id)!; };

describe("the sample group out of an ERP", () => {
  let db: Database;
  beforeAll(async () => { db = await open(); await seedErp(db); }, 60_000);
  afterAll(() => db.close());

  it("books every balance, and lists the amounts whose tag is missing or unknown", async () => {
    expect(await erp.listReviews(db)).toEqual([]);
    const open = await erp.listOpenLines(db, Y);
    expect(open.map((l) => [l.erpName, l.p2Code]).sort()).toEqual([["급여", "W09"], ["배당금수익", null], ["이연법인세비용", "D00"]]);
    // The balances of the ERP name the company whose extract by tag has missed something.
    const wrong = (await erp.reconcile(db, Y)).filter((r) => r.differences.length);
    expect(wrong.map((r) => [r.entityId, r.differences.map((x) => x.erp - x.books)])).toEqual([[await at(db, CODES.HQ), [-90e6, 90e6]]]);
    expect((await erp.listSharedLines(db, Y)).map((l) => l.p2Code).sort()).toEqual(["I10 W01", "I12 W01"]);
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
    expect([again.loaded, again.review]).toEqual([0, 0]);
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
    // The trial balance of the company as it stands once the entry is in it.
    const { balances } = await readFile("sample.xlsx", readFileSync("samples/sap-hanbit-2025.xlsx"), { ...DIRECT, preset: "sap" });
    const of = (k: string) => balances!.filter((x) => x.cells.company === p.company).map((x) => x.cells[k] ?? ""), columns = ["company", "year", "account", "partner", "code", "opening", "closing", "base", "rate"].map(of);
    const send = (times: number) => put(db, ...columns[0].map((_, i) => columns.map((c) => c[i])), ...p.lines.map((l) => [p.company, Y, l.account!, "", "", 0, l.amount * times, "", ""]));
    expect(await send(2)).toMatchObject({ returned: 0, review: 1 });
    expect((await erp.listReviews(db))[0].reasons[0]).toMatchObject({ kind: "returned" });
    expect(await send(1)).toMatchObject({ returned: 1, review: 0, loaded: 0 });
    expect((await erp.listPostings(db, Y))[0].erpDoc).toBe(erp.MOVEMENT);
    expect(await erp.listReviews(db)).toEqual([]);
    expect(await send(1)).toMatchObject({ returned: 0, review: 0, loaded: 0 });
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
    expect(await migrate(db)).toEqual(["0014_holding_choice.sql", "0015_connection.sql", "0016_fewer_tags.sql", "0017_tagged_balances.sql"]);
    expect(await db.query("select pillar2_open as open from business_events order by id")).toEqual([{ open: false }, { open: true }, { open: true }]);
    expect((await db.query<{ tag: string | null }>("select p2_tag as tag from journal_lines where line_no = 2 order by entry_id")).map((l) => l.tag)).toEqual(["by_holding", null, null]);
    expect(pillar2(await loadYear(db, 2024)).base.get(1)!.items.GIR2002).toBe(-100);
    expect(pillar2(await loadYear(db, 2025)).base.get(1)!.open.map((o) => o.assumed)).toEqual(["제외배당인지 정하지 않아 소득에 포함", "제외지분손익인지 정하지 않아 소득에 포함"]);
    await db.close();
  });
});

/** A group of two, a parent in Korea and a branch-like subsidiary in Vietnam, with six accounts. */
async function pair(): Promise<Database> {
  const db = await open();
  const rows: (string | number)[][] = [["1000", "1000", "본사", "KR", "KRW", "", "", "UPE"], ["3000", "3000", "지점", "VN", "KRW", "1000", "1000", ""]];
  await erp.startFromErp(db, "회사.csv", csv(["company", "company_id", "company_name", "country", "currency", "controller", "holder", "kind"], ...rows), { name: "예시", currency: "KRW", year: Y });
  await erp.mapAccounts(db, [["11", "1010"], ["30", "3010"], ["41", "4010"], ["42", "4050"], ["61", "5110"], ["65", "5130"], ["91", "5910"], ["92", "5920"]].map(([account, target]) => ({ chart: "", account, target, code: null })));
  await erp.saveConnection(db, { ...DIRECT, preset: "sap" });
  return db;
}
/** Rows of company 1000 for the year, balanced by cash. account, amount, tags, tag amount, partner */
type Amount = [account: string, amount: number, tags?: string, base?: number, partner?: string, rate?: number];
const year = (rows: Amount[], company = "1000"): (string | number)[][] => [...rows.map(([account, amount, tags, base, partner, rate]) => [company, Y, account, partner ?? "", tags ?? "", 0, amount, base ?? "", rate ?? ""]),
  [company, Y, "11", "", "", 0, -rows.reduce((s, x) => s + x[1], 0), "", ""]];

describe("one trial balance after another", () => {
  let db: Database;
  beforeEach(async () => { db = await pair(); }, 60_000);
  afterEach(() => db.close());
  const kinds = async () => (await erp.listReviews(db)).flatMap((r) => r.reasons.map((x) => x.kind));

  it.each<[string, (string | number)[][], string[]]>([
    ["a company nobody knows", year([["61", 100, "W01"]], "9999"), ["company"]], ["a year that is not open", year([["61", 100, "W01"]]).map((r) => [r[0], 2031, ...r.slice(2)]), ["year"]],
    ["an account nobody has mapped", year([["77", 100]]), ["account"]], ["a partner nobody knows", year([["41", -100, "", undefined, "5555"]]), ["company"]], ["itself as partner", year([["41", -100, "", undefined, "1000"]]), ["form"]],
    ["debits unlike credits", year([["61", 100, "W01"]]).slice(0, 1), ["form"]], ["an amount that is no number", [...year([["61", 100, "W01"]]), ["1000", Y, "65", "", "", 0, "1,23", "", ""]], ["form"]], ["no closing balance", [...year([["61", 100, "W01"]]), ["1000", Y, "65", "", "", 0, "", "", ""]], ["form"]],
    ["a tag amount on nothing", [...year([["61", 100, "W01"]]), ["1000", Y, "42", "", "I05", 0, 0, 5, ""]], ["form"]],
  ])("%s waits for accounting, and nothing of it is in the books", async (_, rows, want) => {
    expect(await put(db, ...rows, ...year([["65", 7]], "3000"))).toMatchObject({ loaded: 1, review: 1 });
    expect(await kinds()).toEqual(want);
    expect((await profit(db, "1000")).fanil).toBe(0);
    expect((await profit(db, "3000")).fanil).toBe(-7);
    if (!want.includes("year")) await expect(closeYear(db, Y)).rejects.toThrow("검토 필요");
  });

  it("takes one once its cause is gone", async () => {
    await put(db, ...year([["88", 100]]));
    expect((await erp.listAccounts(db)).find((a) => a.account === "88")).toMatchObject({ target: null });
    expect((await erp.mapAccounts(db, [{ chart: "", account: "88", target: "5130", code: null }])).loaded).toBe(1);
    expect(await kinds()).toEqual([]);
  });

  it("asks before a changed one replaces the one in the books", async () => {
    await put(db, ...year([["61", 1000, "W01"]]));
    expect((await put(db, ...year([["61", 1000, "W01"]]))).same).toBe(1);
    expect((await put(db, ...year([["61", 1500, "W01"]]))).loaded).toBe(0);
    expect(await kinds()).toEqual(["replace"]);
    expect((await profit(db, "1000")).fanil).toBe(-1000);
    await erp.replaceDocument(db, (await erp.listReviews(db))[0].id);
    expect((await profit(db, "1000")).fanil).toBe(-1500);
    expect(await kinds()).toEqual([]);
  });

  it("keeps an excluded one out until it changes", async () => {
    const wrong = year([["61", 100, "W01"]]).slice(0, 1);
    await put(db, ...wrong);
    const [{ id }] = await erp.listReviews(db);
    await expect(erp.excludeDocument(db, id, " ")).rejects.toThrow("이유");
    await erp.excludeDocument(db, id, "시험");
    expect((await put(db, ...wrong)).excluded).toBe(1);
    expect((await put(db, ...year([["61", 100, "W01"]]))).loaded).toBe(1);
  });

  it("does not count twice what was read voucher by voucher before", async () => {
    await db.exec(`insert into erp_imports (file_name) values ('원장'); insert into journal_entries (entity_id, fiscal_year, entry_date, description, source, import_id, erp_doc) values (${await at(db, "1000")}, ${Y}, '${Y}-01-31', '', 'import', 1, '19');`);
    await put(db, ...year([["61", 100, "W01"]]));
    expect((await erp.listReviews(db))[0].reasons[0].text).toContain("전표 단위");
    await erp.cancelImport(db, 1);
    expect((await erp.recheck(db)).loaded).toBe(1);
  });

  it("moves income to a permanent establishment and tax to the company it is on, and reports both", async () => {
    // 3000 stands for the establishment: income, payroll that counts there and payroll that does not, a fine, a pension, and taxes under two rules.
    const done = await put(db, ...year([["41", -9e6, "P01", undefined, "3000"], ["61", 2e6, "P01 W01", undefined, "3000"], ["61", 1e6, "P01+N00", undefined, "3000"], ["65", 4e5, "I07/P01", undefined, "3000"], ["61", 5e5, "P01 I10 W01", 2e5, "3000"],
      ["91", 3e6, "T21", 1e6, "3000"], ["91", 5e5, "T23", undefined, "3000"], ["91", 7e5, "T21 T02", 6e5, "3000"]]));
    expect([done.loaded, done.tagging]).toEqual([1, 0]);
    const [us, them] = [await profit(db, "1000"), await profit(db, "3000")];
    // 9.0 less 3.9 of expenses; the fine and what the pension accrued above the contribution come back at the establishment.
    expect([us.fanil, us.income, them.fanil, them.income]).toEqual([5.1e6 - 4.2e6, 0, 0, 5.1e6 + 4e5 + 3e5].map((x) => expect.closeTo(x, 0)));
    expect([us.items.GIR2007, us.items.GIR2010, them.items.GIR2007, them.items.GIR2010]).toEqual([0, 0, 4e5, 3e5]);
    expect([us.payroll, them.payroll]).toEqual([0, 2.5e6]);
    // 0.7 on excluded income: 0.6 moves and is left out there, 0.1 is left out here.
    expect([us.covered, us.items.GIR2405, them.covered, them.items.GIR2405]).toEqual([2e6, -1e5, 1.5e6, -6e5].map((x) => expect.closeTo(x, 0)));
    expect(them.allocations.map((m) => m.basis).sort()).toEqual(["GIR2301", "GIR2303"]);
    const d = await loadWithCarry(db, Y), { xml } = informationReturn(d, pillar2(d), { ...await loadFiling(db, Y), accountingStandard: "K-IFRS", filerId: d.entities.find((e) => e.isUpe)!.id }, { now: new Date("2026-12-22T00:00:00Z"), changed: false });
    expect(xml).toMatch(/GIR1701[\s\S]*GIR2301/);
  });

  it("takes an import out of the books again, and reverses nothing that the ERP keeps", async () => {
    const done = await put(db, ...year([["61", 5e6, "W01"]]));
    await expect(reverseEntry(db, (await db.query<{ id: number }>("select id from journal_entries"))[0].id)).rejects.toThrow("ERP에서 역분개");
    expect((await profit(db, "1000")).fanil).toBe(-5e6);
    await erp.cancelImport(db, done.id);
    expect((await profit(db, "1000")).fanil).toBe(0);
  });

  it("moves amounts already read when their account is mapped anew", async () => {
    await put(db, ...year([["61", 100, "W01"], ["61", 50, "N00"]]));
    const row = { chart: "", account: "61", code: null }, before = await profit(db, "1000");
    await erp.mapAccounts(db, [{ ...row, target: "5130" }]);
    const moved = await profit(db, "1000");
    expect([before.payroll, moved.payroll, moved.fanil]).toEqual([100, 0, before.fanil]);
    // The tags of payroll do not fit an ordinary expense.
    expect((await erp.listOpenLines(db, Y)).map((l) => l.issue)).toEqual([expect.stringContaining("쓸 수 없는")]);
    await expect(erp.mapAccounts(db, [{ ...row, target: null }])).rejects.toThrow("비울 수 없습니다");
    await erp.mapAccounts(db, [{ ...row, target: "5110" }]);
    expect(await profit(db, "1000")).toEqual(before);
  });

  it("applies one answer to all amounts alike, and to files to come", async () => {
    await put(db, ...year([["61", 100], ["61", 50, "I12", 20]]), ...year([["61", 70]], "3000"));
    const [l] = (await erp.listOpenLines(db, Y)).filter((x) => x.amount === 100), pick = { entryId: l.entryId, lineNo: l.lineNo };
    await expect(erp.decide(db, { ...pick, tagging: { code: "D00", base: null, rate: 20 } })).rejects.toThrow("이 계정에 쓸 수 없는");
    await expect(erp.decide(db, { ...pick, tagging: { code: "I12 W01", base: 1, rate: null }, always: true })).rejects.toThrow("기본값");
    expect(await erp.decide(db, { ...pick, tagging: { code: "W01", base: null, rate: null }, alike: true, always: true })).toBe(2);
    expect((await erp.listOpenLines(db, Y)).map((x) => x.amount)).toEqual([70]);
    await erp.recheck(db);
    await put(db, ...year([["61", 80]], "3000"));
    await erp.replaceDocument(db, (await erp.listReviews(db))[0].id);
    expect(await erp.listOpenLines(db, Y)).toEqual([]);
  });
});

describe("a database with tags that changed nothing", () => {
  it("reads them as N00, with the same result", async () => {
    const db = await open();
    await seedErp(db);
    // As it stood before: the tags of then on a dividend, a tax and a payroll line, in a closed year as well.
    await db.exec(`update journal_lines set p2_code = 'W02', erp_tag = 'W02', p2_tag = 'not_eligible_payroll' where (entry_id, line_no) = (select entry_id, line_no from journal_lines where p2_code = 'W01' order by 1, 2 limit 1);
      update journal_lines set p2_code = 'T01', erp_tag = 'T01' where p2_tag is null and p2_code is null and account_code = '5910'; update erp_accounts set p2_code = 'W02' where account = '61100000'; insert into erp_tags values ('DIV', 'I01');
      delete from erp_migrations where name >= '0016'; update fiscal_years set closed = true;`);
    const before = pillar2(await loadWithCarry(db, Y)).payable;
    expect(await migrate(db)).toEqual(["0016_fewer_tags.sql", "0017_tagged_balances.sql"]);
    expect((await db.query<{ code: string }>("select distinct p2_code as code from journal_lines where p2_code is not null union select p2_code from erp_accounts where p2_code is not null")).every((x) => isKnown(x.code) || x.code === "W09")).toBe(true);
    expect(pillar2(await loadWithCarry(db, Y)).payable).toEqual(before);
    expect((await erp.loadConnection(db)).tags).toEqual({ DIV: "N00", T01: "N00", W02: "N00" });
    expect((await erp.unknownTags(db)).map((x) => x.value)).toEqual(["W09"]);
    await db.close();
  });
});

describe("a company with names of its own", () => {
  it("connects its columns and tag values, before or after the trial balance came", async () => {
    const db = await pair(), own = ["법인", "연도", "계정", "상대", "세무구분", "잔액", "기준액"], columns = { balances: Object.fromEntries(["company", "year", "account", "partner", "code", "closing", "base"].map((k, i) => [k, own[i]])) };
    await erp.saveConnection(db, DIRECT);
    const send = (...rows: [string, number, string?][]) => erp.importFile(db, "시산표.csv", csv(own, ...rows.map(([tag, amount, base]) => ["1000", Y, "61", "", tag, amount, base ?? ""]), ["1000", Y, "11", "", "", -rows.reduce((s, x) => s + x[1], 0), ""]), { year: Y });
    const tags = async () => (await db.query<{ code: string }>("select p2_code as code from journal_lines where p2_code is not null order by line_no")).map((l) => l.code);
    await expect(send(["해외", 1])).rejects.toThrow("이름 연결");
    await erp.saveConnection(db, { preset: null, columns, tags: { 국내: "W01", 스톡옵션: "I12 W01" } });
    // A tag may also be written by its name, and one value of the company may stand for two.
    expect(await send(["해외", 1], ["국내", 2], ["적격 인건비", 3], ["해외", 4], ["스톡옵션", 5, "2"], ["주식기준보상+국내", 6, "2"], ["국내 해외", 7])).toMatchObject({ loaded: 1, tagging: 3 });
    expect(await tags()).toEqual(["해외", "W01", "W01", "해외", "I12 W01", "I12 W01", "국내 해외"]);
    expect(await erp.unknownTags(db)).toEqual([{ value: "국내 해외", lines: 1 }, { value: "해외", lines: 2 }]);
    const chosen = (await erp.listOpenLines(db, Y)).find((l) => l.amount === 4)!;
    await erp.decide(db, { entryId: chosen.entryId, lineNo: chosen.lineNo, tagging: { code: "W01", base: null, rate: null } });
    expect(await erp.saveConnection(db, { preset: null, columns, tags: { 국내: "W01", 스톡옵션: "I12 W01", 해외: "N00" } })).toEqual({ lines: 2 });
    // What a person has chosen stays. An amount cannot be both at home and abroad.
    expect(await tags()).toEqual(["N00", "W01", "W01", "W01", "I12 W01", "I12 W01", "N00 W01"]);
    expect(await erp.unknownTags(db)).toEqual([]);
    expect((await erp.listOpenLines(db, Y)).map((l) => l.issue)).toEqual([expect.stringContaining("조정이 없다는 뜻")]);
    await expect(erp.saveConnection(db, { preset: null, columns: { balances: { account: "가", partner: "가" } }, tags: {} })).rejects.toThrow("두 번");
    await expect(erp.saveConnection(db, { preset: null, columns: {}, tags: { 가: "Z99" } })).rejects.toThrow("골라");
    expect(Object.keys((await erp.loadConnection(db)).tags)).toHaveLength(3);
    await db.close();
  });
  it("may give one of our codes another meaning", () => {
    expect([tagOf("i02", DIRECT), tagOf("I02", { ...DIRECT, tags: { I02: "N00" } }), tagOf("제외배당", DIRECT), tagOf(null, DIRECT), tagOf("모름", DIRECT)]).toEqual(["I02", "N00", "I02", null, "모름"]);
  });
});

describe("the files of the interface", () => {
  it("are read as the template shows them, and checked against the trial balance of the ERP", async () => {
    const db = await open(), book = await template(ACCOUNTS, true);
    // The example rows of the template are themselves a file that can be read.
    expect(Object.keys(await readFile("양식.xlsx", book)).sort()).toEqual(SHEETS.map((s) => s.kind).sort());
    await erp.startFromErp(db, "양식.xlsx", book, { name: "예시", currency: "KRW", year: Y, preset: "sap" });
    expect((await loadYear(db, Y)).entities.map((e) => [e.code, e.isUpe])).toEqual([["1000", true], ["3000", false]]);
    await db.close();
  });
  it("name the accounts where the two trial balances differ, and a plain one books nothing", async () => {
    const db = await pair(), plain = (rows: (string | number)[][]) => erp.importFile(db, "시산표.csv", csv(["RBUKRS", "GJAHR", "RACCT", "CLOSING"], ...rows), { year: Y });
    expect((await plain([["1000", Y, "11", -100], ["1000", Y, "61", 100]])).loaded).toBe(0);
    expect((await profit(db, "1000")).fanil).toBe(0);
    await put(db, ...year([["61", 30, "W01"], ["61", 50, "N00"]]));
    expect((await erp.reconcile(db, Y)).flatMap((r) => r.differences.map((x) => [x.account, x.erp - x.books]))).toEqual([["1010", -20], ["5110", 20]]);
    await plain([["1000", Y, "11", -80], ["1000", Y, "61", 80]]);
    expect((await erp.reconcile(db, Y)).flatMap((r) => r.differences)).toEqual([]);
    await db.close();
  });
  it("bring the opening balances", async () => {
    const db = await pair();
    expect((await put(db, ["1000", Y, "11", "", "", 500, 300, "", ""], ["1000", Y, "30", "", "", -500, -500, "", ""], ["1000", Y, "61", "", "W01", "", 200, "", ""])).loaded).toBe(2);
    expect((await profit(db, "1000")).fanil).toBe(-200);
    expect((await loadYear(db, Y)).lines.filter((l) => l.opening).map((l) => [l.account, l.amount])).toEqual([["1010", 500], ["3010", -500]]);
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
    expect(await migrate(db)).toEqual(["0013_erp_interface.sql", "0014_holding_choice.sql", "0015_connection.sql", "0016_fewer_tags.sql", "0017_tagged_balances.sql"]);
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
  it("numbers as SAP writes them", () => {
    expect(["1,234.50-", "-12", "1 000", "", "1,23", "1.234,56", "abc"].map((x) => toNumber(x || null))).toEqual([-1234.5, -12, 1000, null, undefined, undefined, undefined]);
  });
  it("Korean text saved by Excel as CSV, whatever the delimiter", async () => {
    // "급여" in EUC-KR
    const head = new TextEncoder().encode("BUKRS;GJAHR;RACCT;CLOSING;P2CODE;TXT50\n1000;2025;0061100000;5;;"), bytes = new Uint8Array([...head, 0xb1, 0xde, 0xbf, 0xa9]);
    expect((await readFile("a.csv", bytes, { ...DIRECT, preset: "sap" })).balances![0].cells).toMatchObject({ company: "1000", name: "급여" });
  });
  it("refuses a file it does not know", async () => {
    await expect(readFile("a.csv", csv(["이름", "금액"], ["가", 1]))).rejects.toThrow("인터페이스에 맞는 시트");
  });
});
