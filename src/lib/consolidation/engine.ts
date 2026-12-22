/**
 * Consolidation of one fiscal year, in the group currency.
 *
 * Interests in a subsidiary are measured with the same matrix as Pillar Two. With X the direct interests,
 * E the net assets of each company on its own, and A the replacement of each investment by its goodwill,
 * the equity V that belongs to the shareholders of each company solves
 *
 *     V = E + A + X V     so     V = (I - X)^-1 (E + A)
 *
 * and the non-controlling interest of company j is (1 - sum_i X_ij) V_j. Chains, several holders and
 * holdings between subsidiaries need no separate rule. Profit is split the same way.
 *
 * Amounts are signed: debit positive, credit negative.
 */
import { EPS, leontief, multiplyVector, zeros } from "../matrix.ts";

export type Category = "asset" | "liability" | "equity" | "revenue" | "expense";
export type Translation = "closing" | "average" | "historical";
export type Role =
  | "cash" | "receivable" | "inventory" | "tangible" | "investment" | "goodwill" | "dta" | "payable" | "tax_payable" | "p2_payable" | "borrowings"
  | "capital" | "retained_earnings" | "dividends_declared" | "cta" | "nci" | "oci" | "other_equity"
  | "sales" | "dividend_income" | "equity_income" | "cogs" | "payroll" | "depreciation" | "expense" | "other_income" | "interest" | "investment_gain" | "asset_gain" | "fx_gain"
  | "current_tax" | "deferred_tax" | "p2_tax"
  | "vat_in" | "vat_out" | "vat_payable" | "prepaid_tax" | "withheld_tax" | "insurance_payable" | "owner"
  | "rent" | "supplies" | "utilities" | "vehicle" | "entertainment" | "welfare" | "advertising" | "fees" | "premium" | "dues" | "employer_insurance";

export interface Account {
  code: string;
  name: string;
  category: Category;
  translation: Translation;
  role: Role | null;
}
export interface Company {
  id: number;
  code: string;
  name: string;
  currency: string;
  isUpe: boolean;
  equityMethod: boolean;
  controllerId: number | null;
}
export interface Holding {
  holderId: number;
  investeeId: number;
  ratio: number;
  /** Net assets of the investee when acquired, in its own currency. */
  netAssetsAcquired: number;
  /** Group currency per unit of the investee's and the holder's currency when acquired. */
  investeeRate: number;
  holderRate: number;
}
export interface Balance {
  entityId: number;
  account: string;
  partnerId: number | null;
  amount: number;
  /** Carried from earlier years: equity then keeps its historical amount. */
  opening?: boolean;
}
export interface InventoryProfit {
  sellerId: number;
  buyerId: number;
  opening: number;
  closing: number;
  taxRate: number;
}
export interface ConsolidationInput {
  groupCurrency: string;
  companies: Company[];
  holdings: Holding[];
  accounts: Account[];
  rates: Record<string, { average: number; closing: number }>;
  /** Group-currency amount of accounts kept at historical rates, by `${entityId}|${account}`. */
  historical: Record<string, number>;
  balances: Balance[];
  inventory: InventoryProfit[];
}
export interface Elimination {
  key: "balances" | "transactions" | "inventory" | "dividends" | "equity";
  title: string;
  lines: { account: string; amount: number; note: string }[];
}
export interface Issue {
  level: "error" | "warning";
  message: string;
}

export function consolidate(input: ConsolidationInput) {
  const { companies, accounts, holdings } = input;
  const n = companies.length;
  const N = [...Array(n).keys()];
  const issues: Issue[] = [];
  const error = (message: string) => issues.push({ level: "error", message });
  const warn = (message: string) => issues.push({ level: "warning", message });
  const at = new Map(companies.map((c, i) => [c.id, i]));
  const account = new Map(accounts.map((a) => [a.code, a]));
  const codeOf = (role: Role) => {
    const a = accounts.find((x) => x.role === role);
    if (!a) throw new Error(`계정과목에 ${role} 역할이 없습니다.`);
    return a.code;
  };
  const isPl = (a: Account) => a.category === "revenue" || a.category === "expense";

  const upes = N.filter((i) => companies[i].isUpe);
  if (upes.length !== 1) throw new Error("최종모기업은 하나여야 합니다.");
  const upe = upes[0];

  // ---- Scope: what the parent controls is consolidated; what an equity-method company controls stays inside its group.
  const root = N.map((i) => {
    const seen = new Set<number>();
    let k = i;
    while (!companies[k].equityMethod && companies[k].controllerId !== null) {
      if (seen.has(k)) throw new Error("지배 관계가 순환합니다.");
      seen.add(k);
      const up = at.get(companies[k].controllerId!);
      if (up === undefined) break;
      k = up;
    }
    return k;
  });
  const full = root.map((r) => r === upe);
  root.forEach((r, i) => {
    if (!full[i] && !companies[r].equityMethod) warn(`${companies[i].name}: 지배기업도 지분법 표시도 없어 연결에서 빠졌습니다.`);
  });

  // ---- Interests, over shares outstanding (treasury shares removed)
  const X = zeros(n);
  const treasury = N.map(() => 0);
  for (const h of holdings) if (h.holderId === h.investeeId) treasury[at.get(h.investeeId)!] += h.ratio;
  const links = holdings.flatMap((h) => {
    const i = at.get(h.holderId), j = at.get(h.investeeId);
    if (i === undefined || j === undefined || i === j) return [];
    if (!(full[i] || root[i] === root[j])) return [];
    if (j === upe) {
      error(`${companies[i].name}: 최종모기업 주식을 보유하고 있습니다. 이 구조의 연결은 아직 지원하지 않습니다.`);
      return [];
    }
    if (!full[j] && !companies[root[j]].equityMethod) return [];
    X[i][j] += h.ratio / (1 - treasury[j]);
    return [{ ...h, i, j, share: h.ratio / (1 - treasury[j]) }];
  });
  N.forEach((j) => {
    if (X.reduce((s, row) => s + row[j], 0) > 1 + EPS) error(`${companies[j].name}: 지분율 합계가 100%를 넘습니다.`);
  });
  const L = leontief(X);
  const outsideShare = N.map((j) => (full[j] && j !== upe ? Math.max(0, 1 - N.reduce((s, i) => s + (full[i] ? X[i][j] : 0), 0)) : 0));

  // ---- Translation
  const rate = (i: number, kind: "average" | "closing") => {
    const c = companies[i].currency;
    if (c === input.groupCurrency) return 1;
    const r = input.rates[c]?.[kind];
    if (!r) throw new Error(`${c} 환율이 없습니다.`);
    return r;
  };
  type Line = { i: number; a: Account; partner: number | null; amount: number };
  const lines: Line[] = [];
  const historicalLocal = new Map<string, number>();
  for (const b of input.balances) {
    const i = at.get(b.entityId), a = account.get(b.account);
    if (i === undefined || !a) continue;
    const partner = b.partnerId === null ? null : (at.get(b.partnerId) ?? null);
    if ((a.translation === "historical" || (b.opening && a.category === "equity")) && companies[i].currency !== input.groupCurrency) {
      const key = `${b.entityId}|${b.account}`;
      historicalLocal.set(key, (historicalLocal.get(key) ?? 0) + b.amount);
      continue;
    }
    const r = a.translation === "average" ? rate(i, "average") : rate(i, "closing");
    lines.push({ i, a, partner, amount: b.amount * r });
  }
  for (const [key, local] of historicalLocal) {
    if (Math.abs(local) < 0.005) continue;
    const [id, code] = key.split("|");
    const i = at.get(Number(id))!;
    const amount = input.historical[key];
    if (amount === undefined && account.get(code)!.translation === "historical") {
      error(`${companies[i].name}의 ${account.get(code)!.name}: 역사적 환율 환산액이 없습니다.`);
    }
    lines.push({ i, a: account.get(code)!, partner: null, amount: amount ?? local * rate(i, account.get(code)!.translation === "average" ? "average" : "closing") });
  }
  const ctaCode = codeOf("cta");
  const ctaOwn = N.map((i) => lines.reduce((s, l) => (l.i === i ? s + l.amount : s), 0)); // credit positive
  ctaOwn.forEach((amount, i) => {
    if (Math.abs(amount) > 1e-6) lines.push({ i, a: account.get(ctaCode)!, partner: null, amount: -amount });
  });

  const total = (test: (l: Line) => boolean) => lines.reduce((s, l) => (test(l) ? s + l.amount : s), 0);
  const netAssets = N.map((i) => total((l) => l.i === i && (l.a.category === "asset" || l.a.category === "liability")));
  const profit = N.map((i) => -total((l) => l.i === i && isPl(l.a)));

  const eliminations: Elimination[] = [];
  const entry = (key: Elimination["key"], title: string): Elimination => {
    const e: Elimination = { key, title, lines: [] };
    eliminations.push(e);
    return e;
  };
  const post = (e: Elimination, code: string, amount: number, note: string) => {
    if (Math.abs(amount) > 1e-6) e.lines.push({ account: code, amount, note });
  };

  // ---- 1, 2. Balances and transactions between consolidated companies
  const balances = entry("balances", "내부 채권·채무 제거");
  const transactions = entry("transactions", "내부거래 제거");
  const SEPARATE = new Set<Role | null>(["investment", "dividend_income", "sales", "current_tax"]);
  const reconciliation: { a: number; b: number; kind: "채권·채무" | "손익"; debit: number; credit: number; difference: number }[] = [];
  const cogs = codeOf("cogs");
  for (const p of N) {
    for (const q of N) {
      if (!full[p] || !full[q] || p === q) continue;
      const sales = lines.filter((l) => l.i === p && l.partner === q && l.a.role === "sales");
      for (const l of sales) {
        const note = `${companies[p].name} → ${companies[q].name}`;
        post(transactions, l.a.code, -l.amount, note);
        post(transactions, cogs, l.amount, note);
      }
      if (p > q) continue;
      for (const [e, kind, pl] of [[balances, "채권·채무", false], [transactions, "손익", true]] as const) {
        const both = lines.filter(
          (l) => ((l.i === p && l.partner === q) || (l.i === q && l.partner === p)) &&
            l.a.category !== "equity" && isPl(l.a) === pl && !SEPARATE.has(l.a.role),
        );
        const debit = both.reduce((s, l) => s + Math.max(l.amount, 0), 0);
        const credit = both.reduce((s, l) => s + Math.max(-l.amount, 0), 0);
        if (debit === 0 && credit === 0) continue;
        const matched = Math.min(debit, credit);
        reconciliation.push({ a: companies[p].id, b: companies[q].id, kind, debit, credit, difference: debit - credit });
        if (Math.abs(debit - credit) > Math.max(1, 1e-5 * debit)) {
          warn(`${companies[p].name} ↔ ${companies[q].name}: 내부 ${kind} 금액이 서로 다릅니다. 일치하는 금액만 제거했습니다.`);
        }
        for (const l of both) {
          const side = l.amount > 0 ? debit : credit;
          post(e, l.a.code, -l.amount * (matched / side), `${companies[l.i].name} ↔ ${companies[l.partner!].name}`);
        }
      }
    }
  }

  // ---- 3. Unrealised profit in inventories
  const stock = entry("inventory", "재고 미실현이익 제거");
  const unrealised = N.map(() => 0), unrealisedChange = N.map(() => 0);
  for (const v of input.inventory) {
    const s = at.get(v.sellerId), b = at.get(v.buyerId);
    if (s === undefined || b === undefined || !full[s] || !full[b]) continue;
    const note = `${companies[s].name} → ${companies[b].name}`;
    const change = v.closing - v.opening;
    post(stock, codeOf("inventory"), -v.closing, note);
    post(stock, cogs, change, note);
    post(stock, codeOf("dta"), v.closing * v.taxRate, note);
    post(stock, codeOf("deferred_tax"), -change * v.taxRate, note);
    post(stock, codeOf("retained_earnings"), v.opening * (1 - v.taxRate), note);
    unrealised[s] += v.closing * (1 - v.taxRate);
    unrealisedChange[s] += change * (1 - v.taxRate);
  }

  // ---- 4. Dividends within the group
  const dividends = entry("dividends", "내부배당 제거");
  const intragroup = N.map(() => 0);
  const declared = codeOf("dividends_declared"), investment = codeOf("investment");
  let fromAssociates = 0;
  for (const l of lines) {
    if (l.a.role !== "dividend_income" || l.partner === null || X[l.i][l.partner] === 0) continue;
    intragroup[l.i] -= l.amount;
    if (!full[l.i]) continue;
    const note = `${companies[l.partner].name} → ${companies[l.i].name}`;
    post(dividends, l.a.code, -l.amount, note);
    if (full[l.partner]) post(dividends, declared, l.amount, note);
    else {
      post(dividends, investment, l.amount, note);
      fromAssociates -= l.amount;
    }
  }

  // ---- 5. Investment and equity, goodwill, equity method, non-controlling interests
  const ociCode = accounts.find((a) => a.role === "oci")?.code;
  const oci = N.map((i) => -total((l) => l.i === i && l.a.code === ociCode));
  const goodwill = links.map((h) => {
    const cost = total((l) => l.i === h.i && l.a.role === "investment" && l.partner === h.j);
    if (Math.abs(cost) < 1e-6) warn(`${companies[h.i].name}의 장부에 ${companies[h.j].name} 투자주식이 없습니다.`);
    const costAtAcquisition = (cost / rate(h.i, "closing")) * (companies[h.i].currency === input.groupCurrency ? 1 : h.holderRate);
    const investeeRate = companies[h.j].currency === input.groupCurrency ? 1 : h.investeeRate;
    const local = Math.max(0, costAtAcquisition / investeeRate - h.share * h.netAssetsAcquired);
    return { ...h, cost, costAtAcquisition, local, atAcquisition: local * investeeRate, closing: local * rate(h.j, "closing") };
  });
  const own = N.map((i) => netAssets[i] - unrealised[i]);
  const ownProfit = N.map((i) => profit[i] - intragroup[i] - unrealisedChange[i]);
  const own2 = [...own], cta = [...ctaOwn];
  for (const g of goodwill) {
    own2[g.i] += g.closing - g.cost;
    cta[g.i] += g.closing - g.atAcquisition - (g.cost - g.costAtAcquisition);
  }
  const V = multiplyVector(L, own2), P = multiplyVector(L, ownProfit), Vcta = multiplyVector(L, cta), Voci = multiplyVector(L, oci);
  const nci = N.map((j) => outsideShare[j] * V[j]);
  const nciProfit = N.map((j) => outsideShare[j] * P[j]);
  const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);
  const associates = goodwill.filter((g) => full[g.i] && !full[g.j]).map((g) => ({
    holderId: g.holderId, investeeId: g.investeeId, share: g.share, goodwill: g.closing,
    carrying: g.closing + g.share * V[g.j], profit: g.share * P[g.j],
  }));
  const carrying = sum(associates.map((x) => x.carrying)), equityProfit = sum(associates.map((x) => x.profit));

  const equity = entry("equity", "투자·자본 상계와 비지배지분");
  const eliminated = goodwill.filter((g) => full[g.i]);
  for (const g of eliminated) post(equity, investment, -g.cost, `${companies[g.i].name}의 ${companies[g.j].name} 투자`);
  for (const g of eliminated.filter((x) => full[x.j])) post(equity, codeOf("goodwill"), g.closing, companies[g.j].name);
  post(equity, investment, carrying + fromAssociates, "관계·공동기업 지분법 장부금액");
  post(equity, codeOf("equity_income"), -equityProfit, "지분법이익");

  // Equity: what the subsidiaries report is removed; the parent's share and the non-controlling interests replace it.
  const re = codeOf("retained_earnings");
  let parentCapital = 0;
  for (const a of accounts.filter((x) => x.category === "equity" && x.code !== re && x.code !== ctaCode && x.code !== ociCode && x.role !== "nci")) {
    const removedAlready = a.code === declared ? sum(dividends.lines.filter((l) => l.account === declared).map((l) => l.amount)) : 0;
    post(equity, a.code, -total((l) => l.a.code === a.code && full[l.i] && l.i !== upe) - removedAlready, "종속기업 자본");
    parentCapital -= total((l) => l.a.code === a.code && l.i === upe);
  }
  post(equity, ctaCode, -total((l) => l.a.code === ctaCode && full[l.i]) - Vcta[upe], "지배기업 몫으로 조정");
  if (ociCode) post(equity, ociCode, -total((l) => l.a.code === ociCode && full[l.i]) - Voci[upe], "지배기업 몫으로 조정");
  post(equity, codeOf("nci"), -(sum(nci) - sum(nciProfit)), "당기순이익 배분 전 비지배지분");
  const openingRe = V[upe] - parentCapital - Vcta[upe] - Voci[upe] - P[upe]; // parentCapital is net of the parent's own dividends
  const stockRe = sum(stock.lines.filter((l) => l.account === re).map((l) => l.amount));
  post(equity, re, -openingRe - total((l) => l.a.code === re && full[l.i]) - stockRe, "지배기업 몫으로 조정");

  // Every entry must balance; for the last one this proves V, the goodwill and the split of equity.
  const scale = Math.max(1, ...lines.map((l) => Math.abs(l.amount)));
  for (const e of eliminations) {
    const difference = sum(e.lines.map((l) => l.amount));
    if (Math.abs(difference) > scale * 1e-9 + 0.01) error(`${e.title} 분개가 ${difference.toFixed(2)} 만큼 맞지 않습니다.`);
  }

  const paidIn = parentCapital + total((l) => l.a.code === declared && l.i === upe);

  // ---- Worksheet
  const inScope = N.filter((i) => full[i]);
  const rows = accounts.map((a) => {
    const byCompany = inScope.map((i) => total((l) => l.i === i && l.a.code === a.code));
    const adjustments = eliminations.map((e) => sum(e.lines.filter((l) => l.account === a.code).map((l) => l.amount)));
    const simple = sum(byCompany);
    return { account: a, byCompany, simple, adjustments, consolidated: simple + sum(adjustments) };
  }).filter((r) => Math.abs(r.consolidated) + Math.abs(r.simple) + sum(r.adjustments.map(Math.abs)) > 0.005);
  const of = (test: (a: Account) => boolean) => sum(rows.filter((r) => test(r.account)).map((r) => r.consolidated));

  return {
    issues, rows, eliminations: eliminations.filter((e) => e.lines.length), reconciliation, associates,
    scope: inScope.map((i) => companies[i].id),
    goodwill: goodwill.filter((g) => full[g.i] && full[g.j]).map(({ i: _i, j: _j, ...g }) => g),
    companies: N.map((i) => ({
      id: companies[i].id, consolidated: full[i], effective: i === upe ? 1 : L[upe][i], outsideShare: outsideShare[i],
      reportedProfit: profit[i], ownProfit: ownProfit[i], profitToShareholders: P[i], nci: nci[i], nciProfit: nciProfit[i], equity: V[i],
    })),
    totals: {
      assets: of((a) => a.category === "asset"),
      liabilities: -of((a) => a.category === "liability"),
      revenue: -of((a) => a.role === "sales"),
      profit: -of(isPl),
      ownersProfit: P[upe], nciProfit: sum(nciProfit),
      ownersEquity: V[upe], nci: sum(nci), cta: Vcta[upe],
      capital: paidIn,
      oci: Voci[upe],
      retainedEarnings: V[upe] - paidIn - Vcta[upe] - Voci[upe],
    },
  };
}
export type Consolidation = ReturnType<typeof consolidate>;
