/** Opening the next fiscal year, closing a year into it, and taking a closing back. */
import type { Database, Queryable } from "./client.ts";
import { insertEntry } from "./ledger.ts";
import { loadYear, missingRates, type YearData } from "./queries.ts";

interface Year { year: number; closed: boolean }
export const listYears = (db: Queryable) => db.query<Year>("select year, closed from fiscal_years order by year");

async function years(tx: Queryable): Promise<Year[]> {
  await tx.query("lock table fiscal_years in share row exclusive mode");
  return listYears(tx);
}

/** Adds the year after the last one, with the interests and the law of the last one to start from. */
export function openNextYear(db: Database): Promise<number> {
  return db.transaction(async (tx) => {
    const all = await years(tx), last = all[all.length - 1], open = all.filter((y) => !y.closed);
    if (open.length > 1) throw new Error(`먼저 ${open[0].year}년을 마감해 주세요.`);
    const next = last.year + 1;
    await tx.query("insert into fiscal_years (year, initial_phase) select $1, initial_phase from fiscal_years where year = $2", [next, last.year]);
    await tx.query(
      `insert into holdings (fiscal_year, holder_id, investee_id, ratio, net_assets_acquired, investee_rate, holder_rate)
       select $1, holder_id, investee_id, ratio, net_assets_acquired, investee_rate, holder_rate from holdings where fiscal_year = $2 order by id`, [next, last.year]);
    await tx.query(
      `insert into jurisdiction_rules (fiscal_year, jurisdiction, name, iir, qiir, domestic_iir, self_iir, qutpr, qdmtt)
       select $1, jurisdiction, name, iir, qiir, domestic_iir, self_iir, qutpr, qdmtt from jurisdiction_rules where fiscal_year = $2`, [next, last.year]);
    await tx.query("insert into p2_year_inputs (fiscal_year, upe_tax_rate) select $1, upe_tax_rate from p2_year_inputs where fiscal_year = $2", [next, last.year]);
    if (last.closed) await carryOver(tx, last.year, next);
    return next;
  });
}

/** Closes the earliest open year. Its balances become the opening balances of the next year. */
export function closeYear(db: Database, year: number): Promise<void> {
  return db.transaction(async (tx) => {
    const all = await years(tx), row = all.find((y) => y.year === year);
    if (!row) throw new Error(`${year}년 자료가 없습니다.`);
    if (row.closed) throw new Error("이미 마감한 연도입니다.");
    const earlier = all.find((y) => y.year < year && !y.closed);
    if (earlier) throw new Error(`먼저 ${earlier.year}년을 마감해 주세요.`);
    const [n] = await tx.query<{ waiting: number; drafts: number; reviews: number }>(
      `select (select count(*) from business_events where fiscal_year = $1 and status = 'needs_judgement')::int as waiting,
              (select count(*) from journal_entries where fiscal_year = $1 and status = 'draft')::int as drafts,
              (select count(*) from erp_reviews where fiscal_year = $1 and status = 'open')::int as reviews`, [year]);
    if (n.waiting) throw new Error(`판단이 필요한 거래가 ${n.waiting}건 남아 있습니다.`);
    if (n.reviews) throw new Error(`장부에 넣지 못한 ERP 전표가 ${n.reviews}건 남아 있습니다. 검토 필요 목록에서 정리해 주세요.`);
    if (n.drafts) throw new Error(`승인하지 않은 전표가 ${n.drafts}건 남아 있습니다.`);
    if (all.some((y) => y.year === year + 1)) await carryOver(tx, year, year + 1);
    await tx.query("update fiscal_years set closed = true where year = $1", [year]);
  });
}

export function reopenYear(db: Database, year: number): Promise<void> {
  return db.transaction(async (tx) => {
    const all = await years(tx);
    if (!all.find((y) => y.year === year)?.closed) throw new Error("마감한 연도가 아닙니다.");
    if (all.some((y) => y.year > year && y.closed)) throw new Error("이후 연도가 마감되어 있습니다. 나중 연도부터 마감을 취소해 주세요.");
    await tx.query("delete from journal_entries where fiscal_year = $1 and carried", [year + 1]);
    await tx.query("update fiscal_years set closed = false where year = $1", [year]);
  });
}

const cents = (x: number) => Math.round(x * 100) / 100;

async function carryOver(tx: Queryable, year: number, next: number): Promise<void> {
  const d = await loadYear(tx, year);
  const missing = missingRates(d);
  if (missing.length) throw new Error(`${missing.join(", ")} 환율을 먼저 입력해 주세요.`);
  const typed = await tx.query<{ name: string }>(
    `select distinct e.name from journal_entries j join entities e on e.id = j.entity_id
     where j.fiscal_year = $1 and j.source = 'opening' and j.entity_id in (select entity_id from journal_entries where fiscal_year = $2 and status = 'posted')
       and not exists (select 1 from journal_entries r where r.reverses_id = j.id)`, [next, year]);
  if (typed.length) throw new Error(`${next}년에 직접 입력한 기초잔액이 있습니다: ${typed.map((t) => t.name).join(", ")}. 먼저 역분개하거나 가져오기를 취소해 주세요.`);

  const accounts = new Map(d.accounts.map((a) => [a.code, a])), retained = d.accounts.find((a) => a.role === "retained_earnings")!.code;
  for (const e of d.entities) {
    const rows = new Map<string, { account: string; partnerId: number | null; p2Tag: string | null; amount: number }>();
    for (const l of d.lines) {
      const a = accounts.get(l.account)!;
      // The income statement and the dividends of the year close into retained earnings, which take what is left.
      if (l.entityId !== e.id || l.account === retained || !(a.category === "asset" || a.category === "liability" || (a.category === "equity" && a.role !== "dividends_declared"))) continue;
      const p2Tag = a.role === "tangible" ? l.p2Tag : null, key = [l.account, l.partnerId, p2Tag].join("|");
      const row = rows.get(key) ?? { account: l.account, partnerId: l.partnerId, p2Tag, amount: 0 };
      row.amount = cents(row.amount + l.amount);
      rows.set(key, row);
    }
    const lines = [...rows.values()].filter((l) => l.amount !== 0);
    const rest = cents(-lines.reduce((s, l) => s + l.amount, 0));
    if (rest !== 0) lines.push({ account: retained, partnerId: null, p2Tag: null, amount: rest });
    if (lines.length) {
      const id = await insertEntry(tx, { entityId: e.id, year: next, date: `${next}-01-01`, description: `${year}년에서 이월`, source: "opening", lines }, false);
      await tx.query("update journal_entries set carried = true, status = 'posted' where id = $1", [id]);
    }
    if (e.currency !== d.settings.currency) await carryEquity(tx, d, e.id, e.name, retained, next);
  }
  for (const v of d.inventory) {
    // Until the closing stock of the new year is entered, nothing counts as sold.
    await tx.query(
      `insert into inventory_profits (fiscal_year, seller_id, buyer_id, opening, closing, tax_rate) values ($1, $2, $3, $4, $4, $5)
       on conflict (fiscal_year, seller_id, buyer_id) do update set opening = excluded.opening`, [next, v.sellerId, v.buyerId, v.closing, v.taxRate]);
  }
}

/** Equity of a foreign company keeps the rates of the years it arose in. */
async function carryEquity(tx: Queryable, d: YearData, entityId: number, name: string, retained: string, next: number) {
  const accounts = new Map(d.accounts.map((a) => [a.code, a]));
  const average = d.rates.find((r) => r.currency === d.entities.find((e) => e.id === entityId)!.currency)!.average;
  const known = new Map(d.historical.filter((h) => h.id === entityId).map((h) => [h.account, h.amount]));
  const amounts = new Map<string, number>(), local = new Map<string, number>();
  const add = (m: Map<string, number>, k: string, x: number) => m.set(k, (m.get(k) ?? 0) + x);
  for (const l of d.lines) {
    const a = accounts.get(l.account)!;
    if (l.entityId !== entityId || a.category === "asset" || a.category === "liability") continue;
    if (a.translation === "historical" || (l.opening && a.category === "equity")) add(local, l.account, l.amount);
    else add(amounts, a.category === "equity" && a.role !== "dividends_declared" ? l.account : retained, l.amount * average);
  }
  for (const [account, x] of local) {
    if (Math.abs(x) < 0.005) continue;
    const amount = known.get(account) ?? (accounts.get(account)!.translation === "average" ? x * average : undefined);
    if (amount === undefined) throw new Error(`${name}의 ${accounts.get(account)!.name} 환산액을 먼저 입력해 주세요.`);
    add(amounts, account, amount);
  }
  for (const [account, amount] of amounts) {
    await tx.query(
      `insert into historical_equity (fiscal_year, entity_id, account_code, amount) values ($1, $2, $3, $4)
       on conflict (fiscal_year, entity_id, account_code) do update set amount = excluded.amount`, [next, entityId, account, cents(amount)]);
  }
}
