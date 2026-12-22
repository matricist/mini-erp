/** Where one journal line ends up: in the consolidated statements and in the Pillar Two calculation. */
import type { Account } from "../consolidation/engine.ts";
import { P2_TAGS, type P2Tag } from "./types.ts";

export interface TraceInput {
  account: Account;
  partnerId: number | null;
  p2Tag: P2Tag | null;
  /** Companies consolidated in full. */
  scope: Set<number>;
  entityId: number;
}

export function consolidationEffect({ account: a, partnerId, scope, entityId }: TraceInput): string {
  if (!scope.has(entityId)) return "지분법 회사이므로 합산하지 않고 지분법이익·투자주식에 반영";
  if (a.role === "investment") return partnerId ? "종속기업 자본과 상계하거나 지분법으로 대체" : "합산";
  if (a.role === "dividend_income" && partnerId) return scope.has(partnerId) ? "내부배당으로 제거" : "지분법 투자주식에서 차감";
  if (a.category === "equity") return "종속기업이면 자본 상계로 제거";
  if (partnerId && scope.has(partnerId) && a.role !== "current_tax") {
    return a.category === "revenue" || a.category === "expense" ? "내부거래로 제거" : "내부 채권·채무로 제거";
  }
  return "합산";
}

export function pillar2Effect({ account: a, p2Tag }: TraceInput): string {
  if (p2Tag) return P2_TAGS[p2Tag];
  switch (a.role) {
    case "current_tax": return "대상조세";
    case "deferred_tax": return "판단 필요: 적용세율";
    case "dividend_income": return "소득에 포함, 보유 내역 없음";
    case "payroll": return "판단 필요: 근무지";
    case "p2_tax": return "소득에 다시 더하고 대상조세에서 제외";
    case "equity_income": return "지분법이익 차감";
    case "tangible": return "실질기반제외 유형자산";
  }
  return a.category === "revenue" || a.category === "expense" ? "회계상 순이익에 포함" : "영향 없음";
}
