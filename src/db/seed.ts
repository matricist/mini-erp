/** The sample group: seven companies, one year. Every name, amount and exchange rate is made up. */
import type { Values } from "../lib/events/types.ts";
import type { Database, Queryable } from "./client.ts";
import { insertEntry, recordEvent } from "./ledger.ts";
import { openBooks } from "./start.ts";

export const YEAR = 2025;
const M = 1e6;

// code, name, jurisdiction, currency, controller, employees, flags
export const COMPANIES: [string, string, string, string, string | null, number, string?][] = [
  ["HQ", "한빛홀딩스", "KR", "KRW", null, 60, "is_upe"],
  ["ELEC", "한빛전자", "KR", "KRW", "HQ", 420],
  ["VINA", "한빛비나", "VN", "VND", "ELEC", 1800],
  ["ASIA", "한빛아시아", "SG", "SGD", "HQ", 45],
  ["PHIL", "한빛필리핀", "PH", "PHP", "ASIA", 900],
  ["USA", "한빛아메리카", "US", "USD", "HQ", 35],
  ["JV", "한빛에너지", "KR", "KRW", null, 90, "equity_method"],
];
// holder, investee, ratio, net assets acquired (own currency), rate of the investee, rate of the holder
export const HOLDINGS: [string, string, number, number, number, number][] = [
  ["HQ", "ELEC", 1, 200_000 * M, 1, 1],
  ["ELEC", "VINA", 1, 2_000_000 * M, 0.05, 1],
  ["HQ", "ASIA", 0.75, 100 * M, 950, 1],
  ["ASIA", "PHIL", 0.9, 1_500 * M, 22, 950],
  ["HQ", "USA", 1, 20 * M, 1200, 1],
  ["HQ", "JV", 0.5, 60_000 * M, 1, 1],
];
export const RATES: [string, number, number][] = [["USD", 1420, 1440], ["VND", 0.055, 0.0548], ["SGD", 1085, 1115], ["PHP", 24.8, 24.5]];
// Capital and opening retained earnings in the group currency, at the rates of their own dates
const HISTORICAL: [string, number, number][] = [["VINA", 100_000, 21_000], ["ASIA", 95_000, 10_500], ["PHIL", 33_000, 7_000], ["USA", 24_000, 6_500]];
// jurisdiction, name, rules in force for fiscal years beginning on 2025-01-01. Checked in December 2026 against
// the OECD Central Record of Legislation (IIR and QDMTT of KR, SG, VN) and the jurisdiction pages of
// www.pillartwoportal.com (KR, SG, VN, US). The Korean QDMTT starts in 2026. PH is in neither source.
const RULES: [string, string, string[]][] = [
  ["KR", "대한민국", ["iir", "qiir", "qutpr"]],
  ["SG", "싱가포르", ["iir", "qiir", "qdmtt"]],
  ["VN", "베트남", ["iir", "qiir", "qdmtt"]],
  ["PH", "필리핀", []],
  ["US", "미국", []],
];

/** Opening balances in millions of the own currency: cash is what is left. */
interface Opening { inventory?: number; tangible: number; borrowings?: number; capital: number; retained: number; investments?: [string, number][]; /** Shares outside the group. */ shares?: number }
const OPENING: Record<string, Opening> = {
  HQ: { tangible: 50_000, borrowings: 60_000, capital: 300_000, retained: 180_000, investments: [["ELEC", 200_000], ["ASIA", 80_000], ["USA", 24_000], ["JV", 30_000]], shares: 6_000 },
  ELEC: { inventory: 60_000, tangible: 90_000, borrowings: 20_000, capital: 200_000, retained: 45_000, investments: [["VINA", 100_000]] },
  VINA: { inventory: 400_000, tangible: 950_000, borrowings: 300_000, capital: 2_000_000, retained: 400_000 },
  ASIA: { inventory: 20, tangible: 8, capital: 100, retained: 10, investments: [["PHIL", 33]] },
  PHIL: { inventory: 300, tangible: 850, capital: 1_500, retained: 300 },
  USA: { inventory: 6, tangible: 2, capital: 20, retained: 5 },
  JV: { inventory: 4_000, tangible: 50_000, capital: 60_000, retained: 10_000 },
};

type E = [company: string, type: string, date: string, description: string, values: Values, partner?: string];
/** Amounts in millions of the own currency; `rate` is a percentage. */
const EVENTS: E[] = [
  // 판매와 구매
  ["VINA", "purchase", "06-30", "원재료 매입", { amount: 3_100_000, settlement: "cash", nature: "inventory" }],
  ["VINA", "sale", "09-30", "한빛전자 납품", { amount: 2_800_000, settlement: "cash", control: "yes", cost: 2_150_000 }, "ELEC"],
  ["VINA", "sale", "12-20", "한빛전자 12월 납품", { amount: 200_000, settlement: "credit", control: "yes", cost: 150_000 }, "ELEC"],
  ["VINA", "sale", "11-30", "현지 판매", { amount: 1_000_000, settlement: "cash", control: "yes", cost: 750_000 }],
  ["ELEC", "purchase", "09-30", "한빛비나 제품 매입", { amount: 154_000, settlement: "cash", nature: "inventory" }, "VINA"],
  ["ELEC", "purchase", "12-20", "한빛비나 12월 매입", { amount: 10_960, settlement: "credit", nature: "inventory" }, "VINA"],
  ["ELEC", "purchase", "08-31", "부품 매입", { amount: 215_000, settlement: "cash", nature: "inventory" }],
  ["ELEC", "sale", "10-31", "국내외 매출", { amount: 400_000, settlement: "cash", control: "yes", cost: 335_000 }],
  ["ELEC", "sale", "09-30", "한빛아메리카 수출", { amount: 48_000, settlement: "cash", control: "yes", cost: 36_000 }, "USA"],
  ["ELEC", "sale", "12-15", "한빛아메리카 12월 수출", { amount: 12_000, settlement: "credit", control: "yes", cost: 9_000 }, "USA"],
  ["USA", "purchase", "09-30", "한빛전자 제품 매입", { amount: 33.9, settlement: "cash", nature: "inventory" }, "ELEC"],
  ["USA", "purchase", "12-15", "한빛전자 12월 매입", { amount: 8.333333, settlement: "credit", nature: "inventory" }, "ELEC"],
  ["USA", "sale", "12-10", "미국 판매", { amount: 50, settlement: "cash", control: "yes", cost: 42 }],
  ["PHIL", "purchase", "05-31", "원재료 매입", { amount: 1_550, settlement: "cash", nature: "inventory" }],
  ["PHIL", "sale", "10-31", "한빛아시아 납품", { amount: 1_400, settlement: "cash", control: "yes", cost: 950 }, "ASIA"],
  ["PHIL", "sale", "12-22", "한빛아시아 12월 납품", { amount: 100, settlement: "credit", control: "yes", cost: 70 }, "ASIA"],
  ["PHIL", "sale", "11-30", "현지 판매", { amount: 700, settlement: "cash", control: "yes", cost: 480 }],
  ["ASIA", "purchase", "10-31", "한빛필리핀 제품 매입", { amount: 32, settlement: "cash", nature: "inventory" }, "PHIL"],
  ["ASIA", "purchase", "12-22", "한빛필리핀 12월 매입", { amount: 2.197309, settlement: "credit", nature: "inventory" }, "PHIL"],
  ["ASIA", "purchase", "07-31", "상품 매입", { amount: 27, settlement: "cash", nature: "inventory" }],
  ["ASIA", "sale", "11-30", "동남아 판매", { amount: 80, settlement: "cash", control: "yes", cost: 62 }],
  ["JV", "purchase", "06-30", "연료 매입", { amount: 70_000, settlement: "cash", nature: "inventory" }],
  ["JV", "sale", "12-31", "전력 판매", { amount: 90_000, settlement: "cash", control: "yes", cost: 70_000 }],
  // 급여, 감가상각, 용역
  ...([["HQ", 8_000], ["ELEC", 30_000], ["VINA", 250_000], ["ASIA", 6], ["PHIL", 200], ["USA", 3], ["JV", 6_000]] as const).map(
    ([c, amount]): E => [c, "payroll", "12-25", "연간 급여", { amount, location: "local" }]),
  ...([["HQ", 1_000], ["ELEC", 10_000], ["VINA", 100_000], ["ASIA", 0.8], ["PHIL", 80], ["USA", 0.2], ["JV", 4_000]] as const).map(
    ([c, amount]): E => [c, "depreciation", "12-31", "연간 감가상각비", { amount }]),
  ...([["HQ", 3_000], ["ELEC", 12_000], ["VINA", 50_000], ["ASIA", 2.2], ["PHIL", 70], ["USA", 2], ["JV", 2_000]] as const).map(
    ([c, amount]): E => [c, "purchase", "12-31", "판매비와관리비", { amount, settlement: "cash", nature: "service" }]),
  ["ELEC", "purchase", "12-31", "한빛홀딩스 경영지원 용역", { amount: 6_000, settlement: "credit", nature: "service" }, "HQ"],
  ["VINA", "asset_expenditure", "04-15", "생산라인 증설", { amount: 80_000, nature: "capital" }],
  // 배당
  ["ELEC", "dividend_declared", "03-28", "결산배당", { amount: 10_000 }],
  ["HQ", "dividend_received", "03-28", "한빛전자 결산배당", { amount: 10_000, source: "earnings" }, "ELEC"],
  ["PHIL", "dividend_declared", "04-10", "결산배당", { amount: 100 }],
  ["ASIA", "dividend_received", "04-10", "한빛필리핀 배당", { amount: 2.057143, withholding: 0.205714, source: "earnings" }, "PHIL"],
  ["JV", "dividend_declared", "04-20", "결산배당", { amount: 2_000 }],
  ["HQ", "dividend_received", "04-20", "한빛에너지 배당", { amount: 1_000, source: "earnings" }, "JV"],
  ["HQ", "dividend_declared", "04-25", "결산배당", { amount: 5_000 }],
  // 세금
  ["HQ", "current_tax", "12-31", "법인세", { amount: 300, nature: "income" }],
  ["ELEC", "current_tax", "12-31", "법인세", { amount: 4_600, nature: "income" }],
  ["VINA", "current_tax", "12-31", "법인세 (감면 10%)", { amount: 55_000, nature: "income" }],
  ["ASIA", "current_tax", "12-31", "법인세", { amount: 1.5, nature: "income" }],
  ["PHIL", "current_tax", "12-31", "법인세 (경제특구 5%)", { amount: 17.5, nature: "income" }],
  ["USA", "current_tax", "12-31", "연방·주 법인세", { amount: 0.65, nature: "income" }],
  ["JV", "current_tax", "12-31", "법인세", { amount: 1_700, nature: "income" }],
  // 그룹 밖 주식: 사실만 기록하고, 처분원가와 필라2 보유기간은 따로 계산한다
  ["HQ", "share_purchase", "03-03", "대한부품 추가 취득", { amount: 3_600, shares: 30_000, security: 1 }],
  ["HQ", "dividend_received", "04-30", "대한부품 결산배당", { amount: 900, source: "earnings", security: 1, treatment: "partial", excluded: 600 }],
  ["HQ", "share_disposal", "09-05", "대한부품 일부 처분", { amount: 1_300, shares: 10_000, measure: "pl", security: 1, treatment: "included" }],
  // 필라2 조정이 생기는 거래
  ["ELEC", "pension", "12-31", "퇴직연금", { amount: 2_500, contribution: 1_900, fund: "fund", location: "local" }],
  ["ELEC", "stock_compensation", "12-31", "임원 주식보상", { amount: 900, deduction: 1_300, location: "local" }],
  ["ELEC", "tax_credit", "12-31", "연구개발 세액공제", { amount: 700, booked: "tax", refundable: "no" }],
  ["ELEC", "revaluation", "12-31", "본사 토지 재평가", { amount: 5_000 }],
  ["ELEC", "deferred_tax", "12-31", "토지 재평가 이연법인세", { amount: 1_155, rate: 23.1, origin: "oci" }],
  ["HQ", "current_tax", "08-20", "공정거래 과징금", { amount: 400, nature: "penalty", large: "yes" }],
  ["ELEC", "transfer_pricing", "12-31", "한빛아메리카 수출가격 조정", { amount: 600, mirror: "yes" }, "USA"],
  // 판단이 필요한 거래
  ["HQ", "dividend_received", "11-14", "대한부품 중간배당", { amount: 1_200, withholding: 0 }],
  ["ELEC", "asset_expenditure", "10-05", "2공장 설비 교체", { amount: 3_000 }],
  ["USA", "sale", "12-30", "연말 선적분 (도착지 인도)", { amount: 1.8, settlement: "credit" }],
  ["ELEC", "deferred_tax", "12-31", "감가상각 차이 이연법인세", { amount: 880 }],
];

/** What the group needs besides its books: equity at historical rates, the law, stock profits and the filing. */
export async function groupData(tx: Queryable, id: (code: string) => number): Promise<void> {
  for (const [code, capital, retained] of HISTORICAL) {
    for (const [account, amount] of [["3010", capital], ["3020", retained]] as const) {
      await tx.query("insert into historical_equity (fiscal_year, entity_id, account_code, amount) values ($1, $2, $3, $4)", [YEAR, id(code), account, -amount * M]);
    }
  }
  for (const [j, name, on] of RULES) {
    await tx.query(`insert into jurisdiction_rules (fiscal_year, jurisdiction, name, iir, qiir, qutpr, qdmtt) values ($1, $2, $3, $4, $5, $6, $7)
      on conflict (fiscal_year, jurisdiction) do update set name = excluded.name, iir = excluded.iir, qiir = excluded.qiir, qutpr = excluded.qutpr, qdmtt = excluded.qdmtt`,
      [YEAR, j, name, on.includes("iir"), on.includes("qiir"), on.includes("qutpr"), on.includes("qdmtt")]);
  }
  await tx.query("update entities set tin = 'SAMPLE-' || code");
  await tx.query("insert into p2_filings (fiscal_year, accounting_standard, test_data) values ($1, 'K-IFRS', true)", [YEAR]);
  await tx.query("insert into p2_year_inputs (fiscal_year, eur_rate, upe_tax_rate) values ($1, $2, $3)", [YEAR, 1_500, 0.24]);
  for (const [seller, buyer, opening, closing, rate] of [["ELEC", "USA", 800, 1_200, 0.25], ["VINA", "ELEC", 500, 900, 0.231]] as const) {
    await tx.query("insert into inventory_profits (fiscal_year, seller_id, buyer_id, opening, closing, tax_rate) values ($1, $2, $3, $4, $5, $6)",
      [YEAR, id(seller), id(buyer), opening * M, closing * M, rate]);
  }
}

export async function seed(db: Database): Promise<boolean> {
  if ((await db.query("select 1 from settings")).length) return false;
  await db.transaction(async (tx) => {
    await openBooks(tx, { name: "한빛그룹 (샘플)", currency: "KRW", year: YEAR });
    const id = new Map<string, number>();
    for (const [code, name, jurisdiction, currency, controller, employees, flag] of COMPANIES) {
      const [row] = await tx.query<{ id: number }>(
        `insert into entities (code, name, jurisdiction, currency, controller_id, employees, is_upe, equity_method)
         values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
        [code, name, jurisdiction, currency, controller && id.get(controller)!, employees, flag === "is_upe", flag === "equity_method"]);
      id.set(code, row.id);
    }
    for (const [holder, investee, ratio, assets, rate, holderRate] of HOLDINGS) {
      await tx.query(
        "insert into holdings (holder_id, investee_id, ratio, net_assets_acquired, investee_rate, holder_rate, fiscal_year) values ($1, $2, $3, $4, $5, $6, $7)",
        [id.get(holder)!, id.get(investee)!, ratio, assets, rate, holderRate, YEAR]);
    }
    for (const [currency, average, closing] of RATES) {
      await tx.query("insert into fx_rates (fiscal_year, currency, average, closing) values ($1, $2, $3, $4)", [YEAR, currency, average, closing]);
    }
    await groupData(tx, (code) => id.get(code)!);
    for (const [code, o] of Object.entries(OPENING)) {
      const lines = [
        ["1200", o.inventory ?? 0], ["1400", o.tangible], ["1300", o.shares ?? 0], ["2100", -(o.borrowings ?? 0)], ["3010", -o.capital], ["3020", -o.retained],
        ...(o.investments ?? []).map(([to, cost]) => ["1300", cost, id.get(to)!] as const),
      ].filter((l) => l[1] !== 0).map(([account, amount, partnerId]) => ({ account: String(account), amount: Number(amount) * M, partnerId: partnerId as number | undefined }));
      lines.unshift({ account: "1010", amount: -lines.reduce((s, l) => s + l.amount, 0), partnerId: undefined });
      await insertEntry(tx, { entityId: id.get(code)!, year: YEAR, date: `${YEAR}-01-01`, description: "기초잔액", source: "opening", lines }, true);
    }
    // Entries typed in directly by accounting. HQ bills 50 more than 한빛전자 has recorded, so that the reconciliation shows a difference.
    await insertEntry(tx, {
      entityId: id.get("HQ")!, year: YEAR, date: `${YEAR}-12-31`, description: "한빛전자 경영지원 용역 수익", source: "manual",
      lines: [{ account: "1100", amount: 6_050 * M, partnerId: id.get("ELEC") }, { account: "4040", amount: -6_050 * M, partnerId: id.get("ELEC") }],
    }, true);
    await insertEntry(tx, {
      entityId: id.get("HQ")!, year: YEAR, date: `${YEAR}-12-31`, description: "차입금 이자", source: "manual",
      lines: [{ account: "5210", amount: 2_400 * M }, { account: "1010", amount: -2_400 * M }],
    }, true);
    // 대한부품: 60,000 of 1,000,000 shares since 2023, at the cost in the opening balance of HQ
    const [{ id: security }] = await tx.query<{ id: number }>("insert into securities (name, issued_shares) values ('대한부품 보통주', 1000000) returning id");
    await tx.query("insert into share_movements (entity_id, security_id, kind, moved_on, shares, amount) values ($1, $2, 'acquire', '2023-05-10', 60000, $3)", [id.get("HQ")!, security, 6_000 * M]);
    const inner: Database = { ...db, query: tx.query, transaction: (run) => run(tx) };
    for (const [company, type, day, description, values, partner] of EVENTS) {
      const scaled = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, typeof v === "number" && !["rate", "shares", "security"].includes(k) ? Math.round(v * M * 100) / 100 : v]));
      await recordEvent(inner, {
        type, entityId: id.get(company)!, date: `${YEAR}-${day}`, description,
        values: { ...scaled, ...("security" in values && { security }), partner: partner ? id.get(partner)! : null },
      });
    }
  });
  return true;
}
