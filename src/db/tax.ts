/** Taxes of a sole proprietor: what the records hold, the returns made from them, and the entry that closes a period. */
import type { Values } from "../lib/events/types.ts";
import { type Adjustment, entertainmentLimit, type IncomeAnswers, incomeReturn } from "../lib/tax/income.ts";
import { deadline, floor10, INDUSTRIES, type Profile, REGIMES } from "../lib/tax/profile.ts";
import { type Document, type Extras, inPeriod, lastDay, NO_EXTRAS, type Period, periodsOf, type VatReturn, vatOf, vatReturn } from "../lib/tax/vat.ts";
import { dailyTax, employmentPremium, healthPremium, localTax, occasionalTax, type Payment, pensionPremium, salaryTax, serviceRate, stabilityPremium, withholdingReturn } from "../lib/tax/withholding.ts";
import type { Database, Queryable } from "./client.ts";

const num = (v: Values, k: string) => Number(v[k] ?? 0) || 0;
const blank = (x: unknown) => x === undefined || x === null || x === "";
const NO_PROFILE = "세무 기준에서 과세 유형과 업종을 먼저 정해 주세요.";

export async function findProfile(db: Queryable, entityId: number, year: number): Promise<Profile | null> {
  const [p] = await db.query<Profile>(
    `select regime, industry, consumer, prior_sales::float8 as "priorSales", efile, licensed, half_yearly_withholding as "halfYearly"
     from tax_profiles where entity_id = $1 and fiscal_year = $2`, [entityId, year]);
  return p ?? null;
}
async function profileOf(db: Queryable, entityId: number, year: number) {
  const p = await findProfile(db, entityId, year);
  if (!p) throw new Error(NO_PROFILE);
  return p;
}
export async function saveProfile(db: Database, entityId: number, year: number, p: Profile): Promise<void> {
  await db.transaction(async (tx) => {
    const before = await findProfile(tx, entityId, year);
    if (before && before.regime !== p.regime && (await tx.query("select 1 from business_events where entity_id = $1 and fiscal_year = $2 and type in ('vat_sale', 'vat_purchase') and status <> 'void' limit 1", [entityId, year])).length) {
      throw new Error("이미 매출이나 매입이 있어 과세 유형을 바꿀 수 없습니다. 유형에 따라 전표가 달라집니다.");
    }
    if (before && (await filedPeriods(tx, entityId, year)).length) throw new Error("신고를 확정한 기간이 있습니다. 확정을 취소한 뒤 바꿔 주세요.");
    await writeProfile(tx, entityId, year, p);
  });
}
export async function writeProfile(tx: Queryable, entityId: number, year: number, p: Profile): Promise<void> {
  if (!(p.industry in INDUSTRIES)) throw new Error("업종을 골라 주세요.");
  if (!(p.regime in REGIMES)) throw new Error("과세 유형을 골라 주세요.");
  if (p.regime === "simplified" && INDUSTRIES[p.industry].valueAdded === null) throw new Error(`${INDUSTRIES[p.industry].name}은 간이과세자가 될 수 없습니다.`);
  await tx.query(
    `insert into tax_profiles (entity_id, fiscal_year, regime, industry, consumer, prior_sales, efile, licensed, half_yearly_withholding) values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     on conflict (entity_id, fiscal_year) do update set regime = excluded.regime, industry = excluded.industry, consumer = excluded.consumer, prior_sales = excluded.prior_sales,
       efile = excluded.efile, licensed = excluded.licensed, half_yearly_withholding = excluded.half_yearly_withholding`,
    [entityId, year, p.regime, p.industry, p.consumer, p.priorSales, p.efile, p.licensed, p.halfYearly]);
}

/** Sales on the books, as the prior year of the next one. */
const salesOf = async (db: Queryable, entityId: number, year: number) => (await db.query<{ amount: number }>(
  `select coalesce(-sum(l.amount), 0)::float8 as amount from journal_lines l join journal_entries j on j.id = l.entry_id join accounts a on a.code = l.account_code
   where j.entity_id = $1 and j.fiscal_year = $2 and j.status = 'posted' and a.role = 'sales'`, [entityId, year]))[0].amount;

/** Starts the next year from the profile of this one. Closing the year brings the final sales, unless a return already rests on the figure. */
export async function carryProfiles(tx: Queryable, year: number, next: number): Promise<void> {
  for (const { id } of await tx.query<{ id: number }>("select entity_id as id from tax_profiles where fiscal_year = $1", [year])) {
    if ((await filedPeriods(tx, id, next)).length) continue;
    const p = await findProfile(tx, id, next) ?? await profileOf(tx, id, year);
    await writeProfile(tx, id, next, { ...p, priorSales: Math.max(0, await salesOf(tx, id, year)) });
  }
}

/** A closed year takes no more entries, so its value added tax has to be settled first. */
export async function refuseUnfiled(tx: Queryable, year: number): Promise<void> {
  for (const { id, name } of await tx.query<{ id: number; name: string }>("select e.id, e.name from tax_profiles p join entities e on e.id = p.entity_id where p.fiscal_year = $1 order by e.id", [year])) {
    const y = (await vatYear(tx, id, year))!, open = y.periods.find((p) => !p.filed && y.documents.some((d) => inPeriod(p.period, d.date)));
    if (open && y.profile.regime !== "exempt") throw new Error(`${name}의 ${year}년 ${open.period === 0 ? "" : `${open.period}기 `}부가가치세 신고 금액을 먼저 확정해 주세요.`);
  }
}

export interface Counterparty { id: number; name: string; businessNo: string | null }
export const listCounterparties = (db: Queryable, entityId: number) => db.query<Counterparty>(
  `select id, name, business_no as "businessNo" from counterparties where entity_id = $1 order by name`, [entityId]);
/** The check digit of a business registration number. */
export function validBusinessNo(no: string): boolean {
  if (!/^\d{10}$/.test(no)) return false;
  const d = [...no].map(Number), s = [1, 3, 7, 1, 3, 7, 1, 3, 5].reduce((sum, w, i) => sum + w * d[i], 0) + Math.floor((d[8] * 5) / 10);
  return (10 - (s % 10)) % 10 === d[9];
}
export async function addCounterparty(db: Queryable, entityId: number, name: string, businessNo: string): Promise<void> {
  const no = businessNo.replaceAll("-", "");
  if (!name) throw new Error("거래처 이름을 입력해 주세요.");
  if (no && !validBusinessNo(no)) throw new Error("사업자등록번호가 올바르지 않습니다.");
  await db.query("insert into counterparties (entity_id, name, business_no) values ($1, $2, $3)", [entityId, name, no || null]);
}

export type PayeeKind = "employee" | "daily" | "service";
export interface Payee {
  id: number; name: string; kind: PayeeKind; family: number; children: number; ratio: number; pension: boolean; health: boolean; employment: boolean; keepsRate: boolean;
}
const PAYEE = `select id, name, kind, family, children, withholding_ratio as ratio, pension, health, employment, keeps_rate as "keepsRate" from payees`;
export const listPayees = (db: Queryable, entityId: number) => db.query<Payee>(`${PAYEE} where entity_id = $1 order by name`, [entityId]);
export async function addPayee(db: Queryable, entityId: number, p: Omit<Payee, "id">): Promise<void> {
  if (!p.name) throw new Error("이름을 입력해 주세요.");
  if (!Number.isInteger(p.family) || p.family < 1 || p.family > 50) throw new Error("공제대상가족은 본인을 넣어 1명 이상이어야 합니다.");
  if (!Number.isInteger(p.children) || p.children < 0 || p.children >= p.family) throw new Error("자녀는 공제대상가족 수에 들어 있어야 합니다.");
  await db.query("insert into payees (entity_id, name, kind, family, children, withholding_ratio, pension, health, employment, keeps_rate) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)",
    [entityId, p.name, p.kind, p.family, p.children, p.ratio, p.pension, p.health, p.employment, p.keepsRate]);
}

export interface TaxEvent { entity_id: number; fiscal_year: number; event_date: string; type: string; payload: Values }
const PAID_TO: Record<string, PayeeKind> = { salary_payment: "employee", daily_wage: "daily", fee_payment: "service" };

/** Fills in what the records decide: the regime, the tax and premiums to withhold, the cost of goods sold. */
export async function deriveTax(tx: Queryable, e: TaxEvent): Promise<void> {
  const v = e.payload, date = e.event_date;
  if (v.counterparty && !(await tx.query("select 1 from counterparties where id = $1 and entity_id = $2", [Number(v.counterparty), e.entity_id])).length) throw new Error("이 회사의 거래처가 아닙니다.");
  if (e.type === "vat_sale" || e.type === "vat_purchase") {
    v.regime = (await profileOf(tx, e.entity_id, e.fiscal_year)).regime;
    const kind = e.type === "vat_sale" ? "sale" : "purchase";
    if (num(v, "vat") > 0 && vatOf(kind, v) === 0 && !(kind === "purchase" && v.item === undefined)) {
      throw new Error(v.regime === "general" || kind === "purchase" ? "부가가치세가 없는 거래입니다. 세액을 비우거나 증빙을 확인해 주세요." : "이 과세 유형에서는 받은 총액만 입력해 주세요.");
    }
  }
  if (e.type in PAID_TO) {
    const [p] = await tx.query<Payee>(`${PAYEE} where id = $1 and entity_id = $2`, [Number(v.payee), e.entity_id]);
    if (!p || p.kind !== PAID_TO[e.type]) throw new Error("받는 사람의 구분이 이 거래와 다릅니다.");
    const pay = num(v, "amount"), fill = (k: string, x: number) => { if (blank(v[k])) v[k] = x; };
    if (e.type === "salary_payment") {
      fill("incomeTax", salaryTax(pay, p, date));
      fill("pension", p.pension ? pensionPremium(pay, date) : 0);
      fill("health", p.health ? healthPremium(pay, date) : 0);
      fill("employment", p.employment ? employmentPremium(pay) : 0);
      v.employer = num(v, "pension") + num(v, "health") + (num(v, "employment") ? num(v, "employment") + stabilityPremium(pay) : 0);
      if (num(v, "incomeTax") + localTax(num(v, "incomeTax")) + num(v, "pension") + num(v, "health") + num(v, "employment") > pay + num(v, "nontaxable")) throw new Error("떼는 금액이 급여보다 많습니다.");
    } else if (e.type === "daily_wage") {
      const total = pay * num(v, "days");
      v.incomeTax = dailyTax(pay, num(v, "days"));
      fill("employment", p.employment ? employmentPremium(total) : 0);
      v.employer = num(v, "employment") ? num(v, "employment") + stabilityPremium(total) : 0;
    } else if (v.nature) {
      v.incomeTax = v.nature === "business" ? floor10(pay * serviceRate(date, p.keepsRate)) : occasionalTax(pay);
    }
  }
  if (e.type === "inventory_count") {
    const [{ book }] = await tx.query<{ book: number }>(
      `select coalesce(sum(l.amount), 0)::float8 as book from journal_lines l join journal_entries j on j.id = l.entry_id join accounts a on a.code = l.account_code
       where j.entity_id = $1 and j.fiscal_year = $2 and j.status = 'posted' and a.role = 'inventory' and j.entry_date <= $3::text::date`, [e.entity_id, e.fiscal_year, date]);
    if (num(v, "counted") > book + 0.005) throw new Error(`장부의 재고 ${book.toLocaleString("ko-KR")}보다 많습니다. 빠진 매입이 있는지 확인해 주세요.`);
    v.cost = Math.round((book - num(v, "counted")) * 100) / 100;
  }
}

interface FiledRow { period: Period; badDebt: number; otherCredit: number; penalty: number; cardCredit: number; due: number; entryId: number | null }
/** Filed returns that stand: their entry has not been reversed. */
export const filedPeriods = (db: Queryable, entityId: number, year: number) => db.query<FiledRow>(
  `select period, bad_debt::float8 as "badDebt", other_credit::float8 as "otherCredit", penalty::float8 as penalty, card_credit::float8 as "cardCredit", due::float8 as due, entry_id as "entryId"
   from vat_returns r where entity_id = $1 and fiscal_year = $2 and not exists (select 1 from journal_entries j where j.reverses_id = r.entry_id) order by period`, [entityId, year]);

const VAT_EVENTS = new Set(["vat_sale", "vat_purchase"]);
/** The documents and the advance payment of a filed period no longer change. */
export async function refuseIfFiled(tx: Queryable, e: Pick<TaxEvent, "entity_id" | "fiscal_year" | "event_date" | "type" | "payload">): Promise<void> {
  if (!VAT_EVENTS.has(e.type) && !(e.type === "vat_payment" && e.payload.kind === "notice")) return;
  if ((await filedPeriods(tx, e.entity_id, e.fiscal_year)).some((f) => inPeriod(f.period, e.event_date))) {
    throw new Error("부가가치세 신고를 확정한 기간입니다. 신고서에서 확정을 취소한 뒤 고쳐 주세요.");
  }
}

interface Row { id: number; type: string; date: string; status: string; description: string; values: Values }
const eventsOf = (db: Queryable, entityId: number, year: number, types: string[]) => db.query<Row>(
  `select id, type, event_date::text as date, status, description, payload as values from business_events
   where entity_id = $1 and fiscal_year = $2 and status <> 'void' and type in (${types.map((_, i) => `$${i + 3}`).join(", ")}) order by event_date, id`, [entityId, year, ...types]);

export interface VatPeriod { period: Period; result: VatReturn; extras: Extras; filed: FiledRow | null; /** Documents left out because they have no posted entry yet. */ waiting: number }
export interface VatDocument extends Document { id: number; status: string; description: string }
export async function vatYear(db: Queryable, entityId: number, year: number, draft?: { period: Period; extras: Extras }) {
  const profile = await findProfile(db, entityId, year);
  if (!profile) return null;
  const rows = await eventsOf(db, entityId, year, ["vat_sale", "vat_purchase", "vat_payment"]), filed = await filedPeriods(db, entityId, year);
  const documents: VatDocument[] = rows.filter((r) => VAT_EVENTS.has(r.type)).map((r) => ({ ...r, kind: r.type === "vat_sale" ? "sale" : "purchase" }));
  const periods: VatPeriod[] = [];
  let used = 0;
  for (const period of periodsOf(profile)) {
    const own = documents.filter((d) => inPeriod(period, d.date)), standing = filed.find((f) => f.period === period) ?? null;
    const extras: Extras = standing ?? (draft?.period === period ? draft.extras : NO_EXTRAS);
    const notice = rows.filter((r) => r.type === "vat_payment" && r.values.kind === "notice" && r.status === "posted" && inPeriod(period, r.date)).reduce((s, r) => s + num(r.values, "amount"), 0);
    const result = vatReturn({ profile, year, documents: own.filter((d) => d.status === "posted"), extras, notice, cardCreditUsed: used });
    used += result.cardCredit;
    periods.push({ period, result, extras, filed: standing, waiting: own.filter((d) => d.status !== "posted").length });
  }
  return { profile, documents, periods };
}

/** The entry that turns the tax accounts of a period into one amount due. */
export function closingLines(r: VatReturn, regime: Profile["regime"]): [role: string, amount: number][] {
  const lines: [string, number][] = regime === "simplified"
    ? [["dues", r.output - r.credits]]
    : [["vat_out", r.output], ["vat_in", -r.inputBooked], ["expense", r.commonDenied], ["cogs", -r.deemed], ["receivable", -r.badDebt], ["other_income", -r.credits]];
  lines.push(["dues", r.penalty], ["prepaid_tax", -r.notice], r.due >= 0 ? ["vat_payable", -r.due] : ["receivable", -r.due]);
  return lines.filter(([, x]) => Math.abs(x) >= 0.005);
}

export function fileVat(db: Database, entityId: number, year: number, period: Period, extras: Extras,
  insert: (tx: Queryable, e: { date: string; description: string; lines: { account: string; amount: number }[] }) => Promise<number>): Promise<number | null> {
  return db.transaction(async (tx) => {
    await tx.query("select 1 from entities where id = $1 for update", [entityId]);
    for (const x of Object.values(extras)) if (!Number.isFinite(x) || x < 0) throw new Error("금액은 0 이상이어야 합니다.");
    const y = await vatYear(tx, entityId, year, { period, extras });
    if (!y) throw new Error(NO_PROFILE);
    const p = y.periods.find((x) => x.period === period);
    if (!p) throw new Error("이 과세 유형에는 없는 신고 기간입니다.");
    if (p.filed) throw new Error("이미 확정한 신고입니다.");
    if (p.waiting) throw new Error(`아직 전표가 확정되지 않은 증빙이 ${p.waiting}건 있습니다. 판단과 승인을 먼저 끝내 주세요.`);
    // The yearly cap on the card credit runs through the periods in order.
    const earlier = y.periods.find((x) => x.period < period && !x.filed);
    if (earlier && y.documents.some((d) => inPeriod(earlier.period, d.date))) throw new Error("앞선 과세기간의 신고를 먼저 확정해 주세요.");
    if (y.periods.some((x) => x.period > period && x.filed)) throw new Error("뒤 과세기간의 신고가 확정되어 있습니다. 그 확정을 먼저 취소해 주세요.");
    const code = new Map((await tx.query<{ role: string; code: string }>("select role, code from accounts where role is not null")).map((r) => [r.role, r.code]));
    const lines = closingLines(p.result, y.profile.regime).map(([role, amount]) => ({ account: code.get(role)!, amount }));
    const entry = lines.length ? await insert(tx, { date: lastDay(year, period), description: `부가가치세 신고 (${period === 0 ? "연간" : `${period}기 확정`})`, lines }) : null;
    await tx.query(
      `insert into vat_returns (entity_id, fiscal_year, period, bad_debt, other_credit, penalty, card_credit, due, entry_id) values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       on conflict (entity_id, fiscal_year, period) do update set bad_debt = excluded.bad_debt, other_credit = excluded.other_credit, penalty = excluded.penalty,
         card_credit = excluded.card_credit, due = excluded.due, entry_id = excluded.entry_id`,
      [entityId, year, period, p.result.badDebt, extras.otherCredit, extras.penalty, p.result.cardCredit, p.result.due, entry]);
    return entry;
  });
}

export async function withholdingYear(db: Queryable, entityId: number, year: number) {
  const profile = await findProfile(db, entityId, year), payees = await listPayees(db, entityId);
  const rows = await eventsOf(db, entityId, year, Object.keys(PAID_TO));
  const payments: Payment[] = rows.filter((r) => r.status === "posted").map((r) => {
    const v = r.values, tax = num(v, "incomeTax");
    return {
      type: r.type as Payment["type"], payee: Number(v.payee), month: Number(r.date.slice(5, 7)), tax, local: localTax(tax), occasional: v.nature === "occasional",
      paid: r.type === "daily_wage" ? num(v, "amount") * num(v, "days") : num(v, "amount") + num(v, "nontaxable"),
    };
  });
  const half = profile?.halfYearly ?? false;
  const periods = (half ? [[1, 6], [7, 12]] : Array.from({ length: 12 }, (_, i) => [i + 1, i + 1])).map(([from, to]) => {
    const own = payments.filter((p) => p.month >= from && p.month <= to);
    return { from, to, due: to === 12 ? deadline(year + 1, 1, 10) : deadline(year, to + 1, 10), count: own.length, ...withholdingReturn(own) };
  }).filter((p) => p.count);
  const people = payees.map((p) => {
    const own = payments.filter((x) => x.payee === p.id), sum = (k: "paid" | "tax" | "local") => own.reduce((s, x) => s + x[k], 0);
    return { ...p, count: own.length, paid: sum("paid"), tax: sum("tax"), local: sum("local") };
  });
  return { half, periods, people, waiting: rows.filter((r) => r.status !== "posted").length };
}

/** Adjustments that the records themselves show, before those typed in. */
async function automaticAdjustments(db: Queryable, entityId: number, year: number, sales: number): Promise<Adjustment[]> {
  const out: Adjustment[] = [], add = (label: string, amount: number, why: string) => { if (Math.abs(amount) >= 0.5) out.push({ label, amount: Math.round(amount), why }); };
  const balance = new Map((await db.query<{ role: string; amount: number }>(
    `select a.role, sum(l.amount)::float8 as amount from journal_lines l join journal_entries j on j.id = l.entry_id join accounts a on a.code = l.account_code
     where j.entity_id = $1 and j.fiscal_year = $2 and j.status = 'posted' and a.role is not null group by a.role`, [entityId, year])).map((r) => [r.role, r.amount]));
  const bought = (await eventsOf(db, entityId, year, ["vat_purchase"])).filter((r) => r.status === "posted").map((r) => r.values);
  const paid = (v: Values) => num(v, "amount") + vatOf("purchase", v), total = (test: (v: Values) => boolean, of: (v: Values) => number = paid) => bought.filter(test).reduce((s, v) => s + of(v), 0);

  add("업무와 관련 없는 지출", total((v) => v.deduct === "unrelated" && v.item !== "asset" && v.item !== "inventory"), "소득세법 33조. 부가가치세까지 전부 필요경비에서 뺍니다.");
  add("사업자등록 전 매입세액", total((v) => v.deduct === "unregistered" && v.item !== "asset" && v.item !== "inventory", (v) => vatOf("purchase", v)), "공제받지 못한 매입세액 중 필요경비로 인정되지 않는 것입니다 (소득세법 33조).");
  const bare = total((v) => v.item === "entertainment" && v.evidence === "none" && num(v, "amount") > 30_000);
  add("증빙 없는 기업업무추진비", bare, "3만원을 넘는데 세금계산서, 카드, 현금영수증이 없습니다 (소득세법 35조). 경조금은 20만원까지 인정되니 해당하면 아래에서 빼 주세요.");
  add("기업업무추진비 한도 초과", Math.max(0, (balance.get("entertainment") ?? 0) - bare - total((v) => v.item === "entertainment" && v.deduct === "unrelated") - entertainmentLimit(sales)), `중소기업의 한도 ${Math.round(entertainmentLimit(sales)).toLocaleString("ko-KR")}원을 넘은 금액입니다 (소득세법 35조).`);
  add("비용으로 기록한 소득세", (balance.get("current_tax") ?? 0) + (balance.get("deferred_tax") ?? 0), "소득세와 지방소득세는 필요경비가 아닙니다 (소득세법 33조).");
  add("부가가치세 가산세", (await filedPeriods(db, entityId, year)).reduce((s, f) => s + f.penalty, 0), "가산세는 필요경비가 아닙니다 (소득세법 33조).");
  const [{ interest }] = await db.query<{ interest: number }>(
    `select coalesce(sum((payload ->> 'amount')::numeric), 0)::float8 as interest from business_events
     where entity_id = $1 and fiscal_year = $2 and type = 'interest' and status = 'posted' and payload ->> 'direction' = 'received'`, [entityId, year]);
  add("이자와 배당 수익", (balance.get("dividend_income") ?? 0) - interest, "사업소득이 아니라 이자소득과 배당소득입니다. 한 해 2,000만원을 넘으면 따로 합산해야 합니다.");
  return out;
}

export async function incomeYear(db: Queryable, entityId: number, year: number) {
  const profile = await findProfile(db, entityId, year);
  if (!profile) return null;
  const totals = new Map((await db.query<{ category: string; amount: number }>(
    `select a.category, sum(l.amount)::float8 as amount from journal_lines l join journal_entries j on j.id = l.entry_id join accounts a on a.code = l.account_code
     where j.entity_id = $1 and j.fiscal_year = $2 and j.status = 'posted' group by a.category`, [entityId, year])).map((r) => [r.category, r.amount]));
  const [sales] = await db.query<{ amount: number | null }>(
    `select -sum(l.amount)::float8 as amount from journal_lines l join journal_entries j on j.id = l.entry_id join accounts a on a.code = l.account_code
     where j.entity_id = $1 and j.fiscal_year = $2 and j.status = 'posted' and a.role = 'sales'`, [entityId, year]);
  const automatic = await automaticAdjustments(db, entityId, year, sales?.amount ?? 0);
  const manual = await db.query<Adjustment & { id: number }>("select id, label, amount::float8 as amount from income_tax_adjustments where entity_id = $1 and fiscal_year = $2 order by id", [entityId, year]);
  const [saved] = await db.query<{ answers: IncomeAnswers }>("select answers from income_tax_inputs where entity_id = $1 and fiscal_year = $2", [entityId, year]);
  const answers = saved?.answers ?? {}, revenue = 0 - (totals.get("revenue") ?? 0), expenses = totals.get("expense") ?? 0;
  const vat = await vatYear(db, entityId, year), book = await db.query<{ amount: number }>(
    `select coalesce(sum(l.amount), 0)::float8 as amount from journal_lines l join journal_entries j on j.id = l.entry_id join accounts a on a.code = l.account_code
     where j.entity_id = $1 and j.fiscal_year = $2 and j.status = 'posted' and a.role = 'inventory'`, [entityId, year]);
  const [open] = await db.query<{ n: number }>("select count(*)::int as n from business_events where entity_id = $1 and fiscal_year = $2 and status in ('needs_judgement', 'awaiting_approval')", [entityId, year]);
  const counted = (await eventsOf(db, entityId, year, ["inventory_count"])).length > 0;
  return {
    profile, revenue, expenses, automatic, manual, answers,
    result: incomeReturn({ profile, year, revenue, expenses, adjustments: [...automatic, ...manual], answers }),
    /** What still stands between the books and a return. */
    todo: { open: open.n, vat: (vat?.periods ?? []).filter((p) => !p.filed).map((p) => p.period), inventory: !counted && book[0].amount > 0 },
  };
}
