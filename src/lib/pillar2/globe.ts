/** GloBE Income, Adjusted Covered Taxes and the substance-based exclusion of each company, read from journal lines. */
import type { Account } from "../consolidation/engine.ts";
import type { P2Tag } from "../events/types.ts";
import { sbieRates } from "./topup.ts";

export interface LedgerLine {
  entityId: number;
  account: string;
  partnerId: number | null;
  /** Debit positive, group currency at the average rate. */
  amount: number;
  p2Tag: P2Tag | null;
  p2Amount: number | null;
  opening: boolean;
}

export const ITEMS = {
  fanil: "회계상 순이익",
  taxes: "법인세비용 더하기",
  dividends: "제외배당 빼기",
  equityIncome: "지분법이익 빼기",
  disallowed: "벌금 등 더하기",
  income: "글로벌최저한세소득",
  currentTax: "당기법인세",
  deferredTax: "이연법인세 (최대 15%)",
  allocatedTax: "배당 원천세 배분",
  covered: "조정대상조세",
  payroll: "적격 인건비",
  tangible: "평균 유형자산",
  sbie: "실질기반제외소득",
} as const;
export type Item = keyof typeof ITEMS;

export interface GlobeResult {
  items: Record<Item, number>;
  /** Lines whose Pillar Two treatment has not been decided, and the treatment used meanwhile. */
  open: { account: string; amount: number; assumed: string }[];
}

export function globe(entityIds: number[], accounts: Account[], lines: LedgerLine[], year: number): Map<number, GlobeResult> {
  const role = new Map(accounts.map((a) => [a.code, a]));
  const out = new Map<number, GlobeResult>(
    entityIds.map((id) => [id, { items: Object.fromEntries(Object.keys(ITEMS).map((k) => [k, 0])) as Record<Item, number>, open: [] }]),
  );
  for (const l of lines) {
    const g = out.get(l.entityId), a = role.get(l.account);
    if (!g || !a) continue;
    const t = g.items;
    if (a.category === "revenue" || a.category === "expense") t.fanil -= l.amount;
    switch (a.role) {
      case "current_tax":
        t.taxes += l.amount;
        if (l.p2Tag === "tax_to_payer" && l.partnerId !== null && out.has(l.partnerId)) {
          out.get(l.partnerId)!.items.allocatedTax += l.amount;
        } else if (l.p2Tag !== "not_covered_tax") t.currentTax += l.amount;
        break;
      case "deferred_tax":
        t.taxes += l.amount;
        t.deferredTax += l.p2Amount ?? l.amount;
        if (!l.p2Tag) g.open.push({ account: a.name, amount: l.amount, assumed: "적용세율을 몰라 전액을 대상조세로 계산" });
        break;
      case "p2_tax":
        t.taxes += l.amount;
        break;
      case "dividend_income":
        if (l.p2Tag === "excluded_dividend" || (!l.p2Tag && l.partnerId !== null)) t.dividends += l.amount;
        else if (!l.p2Tag) g.open.push({ account: a.name, amount: -l.amount, assumed: "보유 형태를 몰라 소득에 포함" });
        break;
      case "equity_income":
        t.equityIncome += l.amount;
        break;
      case "payroll":
        if (l.p2Tag === "eligible_payroll") t.payroll += l.amount;
        else if (!l.p2Tag) g.open.push({ account: a.name, amount: l.amount, assumed: "근무지를 몰라 실질기반제외에서 제외" });
        break;
      case "tangible":
        t.tangible += l.opening ? l.amount : l.amount / 2; // average of the opening and the closing balance
        break;
    }
    if (l.p2Tag === "disallowed") t.disallowed += l.amount;
  }
  const [payrollRate, tangibleRate] = sbieRates(year);
  for (const { items: t } of out.values()) {
    t.income = t.fanil + t.taxes + t.dividends + t.equityIncome + t.disallowed;
    t.covered = t.currentTax + t.deferredTax + t.allocatedTax;
    t.sbie = payrollRate * Math.max(t.payroll, 0) + tangibleRate * Math.max(t.tangible, 0);
  }
  return out;
}
