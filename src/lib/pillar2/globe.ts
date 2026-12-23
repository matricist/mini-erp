/** GloBE Income, Adjusted Covered Taxes and the substance-based exclusion of each company, from journal lines and adjustments. */
import type { Account } from "../consolidation/engine.ts";
import { ofEstablishment, type P2Tag } from "../events/types.ts";
import { ADJUSTMENTS, type ItemCode, itemName } from "./items.ts";
import { sbieRates } from "./topup.ts";

export interface LedgerLine {
  entityId: number;
  account: string;
  partnerId: number | null;
  /** Debit positive, group currency at the average rate. */
  amount: number;
  p2Tag: P2Tag | null;
  /** Deferred tax: the amount recast at the Minimum Rate. */
  p2Amount: number | null;
  opening: boolean;
}

/** An adjustment that is not simply the amount of a journal line. Positive raises GloBE Income or Covered Taxes. */
export interface AdjustmentLine {
  entityId: number;
  item: ItemCode;
  /** Group currency at the average rate. */
  amount: number;
  /** Set while an answer is missing: how the amount was treated meanwhile. */
  assumed: string | null;
}

export interface Move { other: number; basis: string; amount: number }
/** The rule under which tax on a line belongs to the company at the other end: GIR2301-2309. */
const ALLOCATED: Partial<Record<P2Tag, string>> = { tax_main_pe: "GIR2301", tax_transparent: "GIR2302", tax_cfc: "GIR2303", tax_hybrid: "GIR2304", tax_to_payer: "GIR2305", tax_from_pe: "GIR2308" };

export interface GlobeResult {
  fanil: number;
  income: number;
  /** Current tax expense in the accounts. */
  currentTax: number;
  /** Income moved between a main entity and its permanent establishment (Article 3.4). */
  transferred: number;
  /** Covered Taxes moved to the company whose income they are on, e.g. tax on a dividend to its payer (Articles 4.3.2 and 4.3.4). */
  allocated: number;
  covered: number;
  deferredExpense: number;
  /** The effect of recasting at the Minimum Rate, and its parts: deferred tax recorded above that rate, and losses recorded below it. */
  recast: number;
  recastHigher: number;
  recastLower: number;
  deferred: number;
  payroll: number;
  tangible: number;
  sbie: number;
  /** The net amount of each adjustment. */
  items: Record<ItemCode, number>;
  /** Its additions and its reductions, which the return shows apart. */
  additions: Partial<Record<ItemCode, number>>;
  reductions: Partial<Record<ItemCode, number>>;
  /** What `allocated` and `transferred` consist of, by the company at the other end and the rule. */
  allocations: Move[];
  transfers: Move[];
  /** Amounts whose Pillar Two treatment has not been decided, and the treatment used meanwhile. */
  open: { name: string; amount: number; assumed: string }[];
}

const blank = (): GlobeResult => ({
  fanil: 0, income: 0, currentTax: 0, transferred: 0, allocated: 0, covered: 0, deferredExpense: 0, recast: 0, recastHigher: 0, recastLower: 0, deferred: 0, payroll: 0, tangible: 0, sbie: 0,
  items: Object.fromEntries(ADJUSTMENTS.map((a) => [a.code, 0])) as Record<ItemCode, number>, additions: {}, reductions: {}, allocations: [], transfers: [], open: [],
});
function add(g: GlobeResult, item: ItemCode, amount: number) {
  g.items[item] += amount;
  const side = amount > 0 ? g.additions : g.reductions;
  side[item] = (side[item] ?? 0) + amount;
}
function move(list: Move[], other: number, basis: string, amount: number) {
  const m = list.find((x) => x.other === other && x.basis === basis);
  if (m) m.amount += amount; else list.push({ other, basis, amount });
}

export function globe(entityIds: number[], accounts: Account[], lines: LedgerLine[], adjustments: AdjustmentLine[], year: number): Map<number, GlobeResult> {
  const role = new Map(accounts.map((a) => [a.code, a]));
  const out = new Map(entityIds.map((id) => [id, blank()]));
  for (const l of lines) {
    const g = out.get(l.entityId), a = role.get(l.account);
    if (!g || !a) continue;
    if (a.category === "revenue" || a.category === "expense") g.fanil -= l.amount;
    const other = l.partnerId === null ? undefined : out.get(l.partnerId);
    if (ofEstablishment(l.p2Tag) && other) {
      g.transferred += l.amount; other.transferred -= l.amount;
      move(g.transfers, l.partnerId!, "GIR1701", l.amount); move(other.transfers, l.entityId, "GIR1701", -l.amount);
      if (l.p2Tag === "pe_payroll") other.payroll += l.amount;
    }
    switch (a.role) {
      case "current_tax":
        add(g, "GIR2001", l.amount);
        g.currentTax += l.amount;
        if (l.p2Tag && ALLOCATED[l.p2Tag] && other) {
          const tax = l.p2Amount ?? l.amount, basis = ALLOCATED[l.p2Tag]!;
          g.allocated -= tax; other.allocated += tax;
          move(g.allocations, l.partnerId!, basis, -tax); move(other.allocations, l.entityId, basis, tax);
        } else if (l.p2Tag === "not_covered_tax") add(g, "GIR2405", -l.amount);
        break;
      case "deferred_tax":
        add(g, "GIR2001", l.amount);
        g.deferredExpense += l.amount;
        if (l.p2Amount !== null) g[Math.abs(l.p2Amount) > Math.abs(l.amount) ? "recastLower" : "recastHigher"] += l.p2Amount - l.amount;
        if (!l.p2Tag) g.open.push({ name: a.name, amount: l.amount, assumed: "적용세율을 몰라 전액을 대상조세로 계산" });
        break;
      case "p2_tax":
        add(g, "GIR2001", l.amount);
        break;
      case "dividend_income":
        if (l.p2Tag === "excluded_dividend" || (!l.p2Tag && l.partnerId !== null)) add(g, "GIR2002", l.amount);
        else if (!l.p2Tag) g.open.push({ name: a.name, amount: -l.amount, assumed: "제외배당인지 정하지 않아 소득에 포함" });
        break;
      case "equity_income":
        add(g, "GIR2003", l.amount);
        break;
      case "payroll":
        if (l.p2Tag === "eligible_payroll") g.payroll += l.amount;
        else if (!l.p2Tag) g.open.push({ name: a.name, amount: l.amount, assumed: "근무지를 몰라 실질기반제외에서 제외" });
        break;
      case "tangible":
        // Average of the opening and the closing balance, without revaluations.
        if (l.p2Tag !== "not_eligible_tangible") g.tangible += l.opening ? l.amount : l.amount / 2;
        break;
    }
    if (l.p2Tag === "disallowed") add(g, "GIR2007", l.amount);
  }
  for (const x of adjustments) {
    const g = out.get(x.entityId);
    if (!g) continue;
    add(g, x.item, x.amount);
    if (x.assumed) g.open.push({ name: itemName(x.item), amount: x.amount, assumed: x.assumed });
  }
  const [payrollRate, tangibleRate] = sbieRates(year);
  for (const g of out.values()) {
    const sum = (group: string) => ADJUSTMENTS.reduce((s, a) => (a.group === group ? s + g.items[a.code] : s), 0);
    g.recast = g.recastHigher + g.recastLower;
    g.deferred = g.deferredExpense + sum("deferred") + g.recast;
    g.items.GIR2416 = g.deferred;
    g.income = g.fanil + g.transferred + sum("income");
    g.covered = g.currentTax + g.allocated + sum("tax");
    g.sbie = payrollRate * Math.max(g.payroll, 0) + tangibleRate * Math.max(g.tangible, 0);
  }
  return out;
}
