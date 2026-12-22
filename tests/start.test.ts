import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Database, migrate, openPglite } from "../src/db/client.ts";
import * as ledger from "../src/db/ledger.ts";
import { consolidation, loadYear, pillar2 } from "../src/db/queries.ts";
import { seed } from "../src/db/seed.ts";
import { setModules, startCompany } from "../src/db/start.ts";
import { bookFields, bookText } from "../src/lib/events/books.ts";
import { EVENT_TYPES, eventType } from "../src/lib/events/rules.ts";
import { separateStatements } from "../src/lib/statements.ts";

let db: Database, company = 0;
beforeAll(async () => {
  db = await openPglite();
  await migrate(db);
  await startCompany(db, { name: "한결상사", jurisdiction: "KR", currency: "KRW", year: 2026 });
  company = (await db.query<{ id: number }>("select id from entities"))[0].id;
}, 60_000);
afterAll(() => db.close());

describe("one company without a group", () => {
  it("goes from its opening balance and transactions to its statements", async () => {
    await ledger.recordManual(db, { entityId: company, year: 2026, date: "2026-01-01", description: "기초잔액", opening: true, lines: [{ account: "1010", amount: 1000 }, { account: "3010", amount: -1000 }] }, true);
    const record = (type: string, values: object) => ledger.recordEvent(db, { type, entityId: company, date: "2026-05-31", description: "", values: { ...values } });
    await record("purchase", { amount: 400, settlement: "cash", nature: "inventory" });
    const sale = await record("sale", { amount: 900, settlement: "credit", control: "yes" });
    expect(sale.status).toBe("needs_judgement");
    expect(await ledger.answerEvent(db, sale.id, { cost: 300 })).toBe("posted");
    expect((await record("payroll", { amount: 200 })).status).toBe("posted");
    const d = await loadYear(db, 2026), s = separateStatements(d.accounts, d.lines);
    expect(s.profit).toBeCloseTo(400);
    expect(s.total(s.assets)).toBeCloseTo(1400);
  });
  it("is not asked about a group or Pillar Two", () => {
    for (const t of EVENT_TYPES.filter((x) => !x.offLedger)) {
      const fields = bookFields(t), shown = fields.flatMap((f) => [f.label, f.question ?? "", f.why ?? "", ...(f.options ?? []).map(([, l]) => l)]);
      expect(shown.filter((s) => /필라2|대상조세|그룹|연결|최저한세/.test(s)), t.key).toEqual([]);
      // What is hidden never holds up an entry, and every option offered is one the rule knows.
      expect(t.fields.filter((f) => (f.need === "entry" || f.need === "posting") && !fields.some((x) => x.key === f.key)), t.key).toEqual([]);
      for (const f of fields) for (const [o] of f.options ?? []) expect(t.fields.find((x) => x.key === f.key)!.options!.map(([v]) => v)).toContain(o);
    }
    expect(eventType("sale").fields.length).toBeGreaterThan(bookFields(eventType("sale")).length);
    expect(bookText("비용입니다. 필라2 소득에 다시 더합니다 (3.2.1(g)).")).toBe("비용입니다.");
  });
  it("records only in the modules it has turned on, and keeps what was recorded", async () => {
    const sale = () => ledger.recordEvent(db, { type: "sale", entityId: company, date: "2026-06-30", description: "", values: { amount: 1, settlement: "cash", control: "no" } });
    const count = async () => (await db.query<{ n: number }>("select count(*)::int as n from journal_entries"))[0].n, before = await count();
    await setModules(db, company, ["purchase"]);
    await expect(sale()).rejects.toThrow("꺼 둔 모듈");
    expect(await count()).toBe(before);
    await setModules(db, company, ["sales"]);
    expect((await sale()).status).toBe("posted");
  });
  it("opens its books once", async () => {
    await expect(startCompany(db, { name: "둘째", jurisdiction: "KR", currency: "KRW", year: 2026 })).rejects.toThrow("이미 자료");
    expect(await seed(db)).toBe(false);
  });
  it("becomes a group with the entries it has, and the open Pillar Two questions come up then", async () => {
    await db.query("insert into entities (code, name, jurisdiction, currency, controller_id) values ('SUB', '자회사', 'KR', 'KRW', $1)", [company]);
    await db.query("insert into holdings (fiscal_year, holder_id, investee_id, ratio) select 2026, $1, id, 1 from entities where code = 'SUB'", [company]);
    const d = await loadYear(db, 2026);
    expect(consolidation(d).totals.profit).toBeCloseTo(400);
    expect(pillar2(d).base.get(company)!.income).toBeCloseTo(400);
    expect((await db.query("select 1 from business_events where pillar2_open")).length).toBe(1); // where the employees work
  });
});
