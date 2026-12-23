import type { Role } from "../consolidation/engine.ts";
import { ADJUSTMENTS, type ItemCode } from "../pillar2/items.ts";
import { type Subject, TREATMENTS } from "../pillar2/advice.ts";
import type { Adjustment, Context, EventType, Field, Line, P2Tag, Values } from "./types.ts";

const num = (v: Values, k: string) => Number(v[k] ?? 0) || 0;
const id = (v: Values, k: string) => (v[k] ? Number(v[k]) : null);
const inGroup = (v: Values, ctx: Context) => Boolean(v.partner && ctx.isGroupCompany(Number(v.partner)));

const blank = (x: unknown) => x === undefined || x === null || x === "";

const amount: Field = { key: "amount", label: "금액", kind: "money", need: "entry" };
const partner = (label: string): Field => ({ key: "partner", label, kind: "company", need: "optional" });
const settlement = (credit: string): Field => ({
  key: "settlement", label: "결제", kind: "select", need: "entry", options: [["credit", credit], ["cash", "현금"]],
});

const location: Field = {
  key: "location", label: "근무지", kind: "select", need: "pillar2",
  options: [["local", "회사 소재지국에서 근무"], ["abroad", "주로 다른 나라에서 근무"]],
  question: "직원들이 회사 소재지국에서 근무하나요?",
  why: "소재지국에서 일한 인건비만 실질기반제외소득에 들어갑니다 (모델규정 5.3.3).",
};
const workplace = (v: Values): P2Tag | undefined =>
  !v.location ? undefined : v.location === "local" ? "eligible_payroll" : "not_eligible_payroll";
const counter: Field = {
  key: "counter", label: "바뀌는 자산·부채", kind: "select", need: "entry",
  options: [["receivable", "매출채권및기타채권"], ["payable", "매입채무및기타채무"], ["borrowings", "차입금"], ["inventory", "재고자산"], ["tangible", "유형자산"]],
};
const counterRole = (v: Values) => v.counter as Role;
const security: Field = { key: "security", label: "종목", kind: "security", need: "entry" };
const shares: Field = { key: "shares", label: "주식 수", kind: "number", need: "entry" };
const carrying: Field = { key: "carrying", label: "장부금액", kind: "money", need: "derived" };
const measure: Field = {
  key: "measure", label: "손익 인식", kind: "select", need: "posting",
  options: [["pl", "당기손익"], ["oci", "기타포괄손익"]],
  question: "당기손익-공정가치 주식인가요, 기타포괄손익-공정가치 주식인가요?",
  why: "평가·처분손익이 순이익에 들어가는지 기타포괄손익에 들어가는지가 달라집니다 (K-IFRS 1109). 한 번 답하면 이 회사의 같은 종목에 계속 씁니다.",
};
const options = (subject: Subject) => Object.entries(TREATMENTS[subject]) as [string, string][];
const gainTreatment: Field = {
  key: "treatment", label: "필라2 처리", kind: "select", need: "pillar2", advised: true, options: options("gain"),
  question: "제외지분손익인가요?",
  why: "그룹 전체 지분율이 10% 이상인 주식의 손익은 필라2 소득에서 뺍니다 (모델규정 3.2.1(c)).",
  when: (v) => v.measure === "pl" && !blank(v.carrying) && num(v, "amount") !== num(v, "carrying"),
};
const shareGain = (v: Values, gain: number): Line => ({ role: v.measure === "oci" ? "oci" : "investment_gain", amount: -gain });
const shareGainReason = (v: Values) => [v.measure === "oci"
  ? "기타포괄손익은 회계상 순이익에 없으므로 필라2에서도 조정하지 않습니다."
  : "그룹 전체 지분율이 10% 이상이면 필라2 소득에서 뺍니다 (3.2.1(c)). 제안을 보고 사람이 정합니다."];
const shareGainAdjustments = (v: Values, gain: number): Adjustment[] => v.measure === "oci" || !gain || v.treatment === "included" ? []
  : v.treatment === "excluded" ? [{ item: "GIR2003", amount: -gain }] : [{ item: "GIR2003", amount: 0, assumed: "제외지분손익인지 정하지 않아 소득에 포함" }];
/** Deferred tax that the Total Deferred Tax Adjustment Amount leaves out, by its origin. */
const DEFERRED_ITEM: Record<string, ItemCode> = {
  excluded: "GIR2501", disallowed: "GIR2502", unclaimed: "GIR2503", valuation: "GIR2504", rate_change: "GIR2505", credit: "GIR2506",
};

export const EVENT_TYPES: EventType[] = [
  {
    key: "dividend_received", module: "investment", name: "배당금 수취",
    shares: (v) => (v.security && v.source === "premium" ? "return" : null),
    fields: [
      partner("배당한 회사 (그룹사면 선택)"),
      {
        key: "security", label: "종목 (외부 주식이면 선택)", kind: "security", need: "posting",
        question: "어느 종목의 배당인가요?",
        why: "보유 주식에 등록한 종목 중에서 고릅니다. 종목을 알면 취득 기록으로 지분율과 보유기간을 계산해 필라2의 제외배당 여부를 제안합니다 (모델규정 3.2.1(b)).",
        when: (v, ctx) => !inGroup(v, ctx),
      },
      { ...amount, label: "배당금 총액 (원천징수 전)" },
      { key: "withholding", label: "원천징수세액", kind: "money", need: "optional" },
      {
        key: "source", label: "배당 재원", kind: "select", need: "posting",
        options: [["earnings", "이익잉여금"], ["premium", "자본준비금 (감액배당)"]],
        question: "배당 재원이 이익잉여금인가요, 자본준비금인가요?",
        why: "이익잉여금 배당은 배당금수익이고, 자본준비금을 돌려받은 것이면 투자주식 장부금액에서 뺍니다.",
      },
      {
        key: "treatment", label: "필라2 처리", kind: "select", need: "pillar2", advised: true, options: options("dividend"),
        question: "제외배당인가요?",
        why: "그룹 지분율이 10% 이상이거나 1년 이상 보유한 주식의 배당은 필라2 소득에서 뺍니다 (모델규정 3.2.1(b)).",
        when: (v, ctx) => !inGroup(v, ctx) && v.source === "earnings",
      },
      {
        key: "excluded", label: "배당 중 제외배당 금액", kind: "money", need: "pillar2", advised: true,
        question: "제외배당은 얼마인가요?", when: (v) => v.treatment === "partial",
      },
    ],
    build(v, ctx) {
      const gross = num(v, "amount"), tax = num(v, "withholding"), p = id(v, "partner"), group = inGroup(v, ctx);
      const outside = !group && v.source !== "premium";
      if (outside && v.treatment === "partial" && num(v, "excluded") > gross) throw new Error("제외배당 금액은 배당금 총액보다 클 수 없습니다.");
      // What a person has chosen to leave out of GloBE Income.
      const out = !outside ? 0 : v.treatment === "excluded" ? gross : v.treatment === "partial" ? num(v, "excluded") : 0;
      const tag = (all: P2Tag, not: P2Tag) => (blank(v.treatment) ? undefined : out === gross ? all : not);
      const adjustments: Adjustment[] = out && out !== gross ? [{ item: "GIR2002", amount: -out }, { item: "GIR2405", amount: (-tax * out) / gross }] : [];
      const lines: Line[] = [{ role: "cash", amount: gross - tax }];
      const reasons: string[] = [];
      if (tax) {
        lines.push({
          role: "current_tax", amount: tax, partnerId: group ? p : null,
          p2Tag: group ? "tax_to_payer" : v.source === "premium" ? "not_covered_tax" : tag("not_covered_tax", "covered_tax"),
        });
        if (group) reasons.push("그룹사 배당의 원천세는 배당을 지급한 회사의 대상조세로 배분합니다 (4.3.2(e)).");
        else reasons.push("필라2 소득에서 빠지는 배당에 붙은 세금은 대상조세에서도 뺍니다 (4.1.3(a)).");
      }
      if (v.source === "premium") {
        lines.push({ role: "investment", amount: -gross, partnerId: p });
        reasons.push("재원이 자본준비금이므로 투자금 회수로 보아 투자주식 장부금액을 줄였습니다.");
      } else {
        lines.push({
          role: "dividend_income", amount: -gross, partnerId: p,
          p2Tag: group ? "excluded_dividend" : tag("excluded_dividend", "included_dividend"),
        });
        reasons.push("재원이 이익잉여금이므로 배당금수익으로 인식했습니다.");
        if (!group) reasons.push("필라2의 제외배당 여부는 배당일의 그룹 지분율과 주식별 보유기간에 달려 있습니다 (3.2.1(b)). 제안을 보고 사람이 정합니다.");
        if (group) reasons.push("그룹사 배당이므로 연결에서 제거되고, 필라2에서는 제외배당입니다.");
      }
      return { lines, reasons, adjustments };
    },
  },
  {
    key: "dividend_declared", module: "investment", name: "배당금 지급",
    fields: [amount],
    build: (v) => ({
      lines: [{ role: "dividends_declared", amount: num(v, "amount") }, { role: "cash", amount: -num(v, "amount") }],
      reasons: ["주주에 대한 배당은 비용이 아니라 자본의 감소입니다."],
    }),
  },
  {
    key: "share_purchase", module: "investment", name: "주식 취득", shares: () => "acquire",
    fields: [security, { ...amount, label: "취득원가" }, shares],
    build: (v) => ({
      lines: [{ role: "investment", amount: num(v, "amount") }, { role: "cash", amount: -num(v, "amount") }],
      reasons: ["취득한 날짜와 수량은 보유 주식에 기록했습니다. 처분원가와 필라2 보유기간은 이 기록으로 계산합니다."],
    }),
  },
  {
    key: "share_disposal", module: "investment", name: "주식 처분", shares: () => "dispose",
    fields: [security, { ...amount, label: "처분대금" }, { ...shares, label: "처분한 주식 수" }, { ...carrying, label: "처분한 주식의 장부금액" }, measure, gainTreatment],
    build(v) {
      const gain = num(v, "amount") - num(v, "carrying");
      return {
        lines: [{ role: "cash", amount: num(v, "amount") }, { role: "investment", amount: -num(v, "carrying") }, shareGain(v, gain)],
        reasons: ["처분한 주식의 장부금액은 회계의 원가흐름 가정으로 계산했습니다.", ...shareGainReason(v)],
        adjustments: shareGainAdjustments(v, gain),
      };
    },
  },
  {
    key: "share_valuation", module: "investment", name: "주식 공정가치 평가", shares: () => "value",
    fields: [security, { ...amount, label: "보유한 주식 전체의 공정가치" }, { ...carrying, label: "평가 전 장부금액" }, measure, gainTreatment],
    build(v) {
      const gain = num(v, "amount") - num(v, "carrying");
      return { lines: [{ role: "investment", amount: gain }, shareGain(v, gain)], reasons: ["공정가치와 장부금액의 차이가 평가손익입니다.", ...shareGainReason(v)], adjustments: shareGainAdjustments(v, gain) };
    },
  },
  {
    key: "interest", module: "investment", name: "이자",
    fields: [
      partner("상대 회사 (그룹사면 선택)"), amount,
      { key: "direction", label: "구분", kind: "select", need: "entry", options: [["paid", "이자 지급"], ["received", "이자 수취"]] },
      {
        key: "arrangement", label: "그룹내 금융약정", kind: "select", need: "pillar2",
        options: [["normal", "해당하지 않음"], ["low_tax", "저세율국 회사의 비용만 늘리는 약정"]],
        question: "저세율국 회사의 비용을 늘리면서 고세율국 상대 회사의 과세소득은 그만큼 늘지 않는 약정인가요?",
        why: "그런 약정의 이자비용은 저세율국 회사의 필라2 소득에서 뺄 수 없습니다 (모델규정 3.2.7).",
        when: (v, ctx) => v.direction === "paid" && inGroup(v, ctx),
      },
    ],
    build(v, ctx) {
      const a = num(v, "amount"), p = id(v, "partner"), paid = v.direction === "paid", low = v.arrangement === "low_tax";
      const asked = paid && inGroup(v, ctx) && !v.arrangement;
      return {
        lines: paid ? [{ role: "interest", amount: a, partnerId: p }, { role: "cash", amount: -a }]
          : [{ role: "cash", amount: a }, { role: "other_income", amount: -a, partnerId: p }],
        adjustments: paid && low ? [{ item: "GIR2017", amount: a }] : asked ? [{ item: "GIR2017", amount: 0, assumed: "금융약정 여부를 몰라 비용으로 인정" }] : [],
        reasons: [paid ? "이자비용으로 인식했습니다." : "이자수익으로 인식했습니다.", ...(paid && low ? ["저세율국 회사의 비용만 늘리는 약정이므로 필라2 소득에 다시 더합니다 (3.2.7)."] : [])],
      };
    },
  },
  {
    key: "hybrid_distribution", module: "investment", name: "신종자본증권 분배금 지급",
    fields: [
      amount,
      {
        key: "capital", label: "규제 자본 여부", kind: "select", need: "pillar2",
        options: [["yes", "은행·보험 규제상 기타기본자본 또는 제한기본자본"], ["no", "해당하지 않음"]],
        question: "은행이나 보험회사의 건전성 규제에 따라 발행한 자본증권인가요?",
        why: "규제 자본의 분배금은 자본으로 회계처리했어도 필라2에서는 비용으로 봅니다 (모델규정 3.2.10).",
      },
    ],
    build(v) {
      const a = num(v, "amount"), yes = v.capital === "yes";
      return {
        lines: [{ role: "dividends_declared", amount: a }, { role: "cash", amount: -a }],
        adjustments: v.capital === "no" ? [] : [{ item: "GIR2020", amount: yes ? -a : 0, assumed: yes ? undefined : "규제 자본인지 몰라 비용으로 보지 않음" }],
        reasons: ["자본으로 분류한 증권의 분배금이므로 비용이 아니라 자본의 감소입니다.", ...(yes ? ["규제 자본이므로 필라2 소득에서는 비용으로 뺍니다 (3.2.10)."] : [])],
      };
    },
  },
  {
    key: "sale", module: "sales", name: "제품 매출",
    fields: [
      partner("거래처 (그룹사면 선택)"), { ...amount, label: "판매금액" }, settlement("외상"),
      {
        key: "control", label: "통제 이전", kind: "select", need: "posting",
        options: [["yes", "고객에게 이전됨"], ["no", "아직 이전되지 않음"]],
        question: "제품의 통제가 고객에게 이전되었나요?",
        why: "통제가 이전된 때 매출을 인식합니다 (K-IFRS 1115). 그 전에 받은 돈은 계약부채입니다.",
      },
      {
        key: "cost", label: "판매한 제품의 원가", kind: "money", need: "posting",
        question: "판매한 제품의 원가는 얼마인가요?", why: "매출과 같은 시점에 매출원가를 인식해야 합니다.",
        when: (v) => v.control !== "no",
      },
    ],
    build(v) {
      const a = num(v, "amount"), c = num(v, "cost"), p = id(v, "partner"), cash = v.settlement === "cash";
      if (v.control === "no") {
        return cash
          ? {
              lines: [{ role: "cash", amount: a }, { role: "payable", amount: -a, partnerId: p }],
              reasons: ["통제가 이전되지 않아 받은 돈을 계약부채로 기록했습니다."],
            }
          : { lines: [], reasons: ["통제가 이전되지 않았고 받은 돈도 없어 전표가 필요하지 않습니다."] };
      }
      return {
        lines: [
          { role: cash ? "cash" : "receivable", amount: a, partnerId: cash ? null : p },
          { role: "sales", amount: -a, partnerId: p },
          { role: "cogs", amount: c }, { role: "inventory", amount: -c },
        ],
        reasons: ["통제가 이전되어 매출과 매출원가를 함께 인식했습니다."],
      };
    },
  },
  {
    key: "purchase", module: "purchase", name: "구매",
    fields: [
      partner("거래처 (그룹사면 선택)"), amount, settlement("외상"),
      {
        key: "nature", label: "구매한 것", kind: "select", need: "posting",
        options: [["inventory", "재고자산"], ["service", "용역·소모품"], ["asset", "유형자산"]],
        question: "재고, 용역·소모품, 유형자산 중 무엇을 샀나요?",
        why: "자산으로 남길지 바로 비용으로 처리할지가 달라집니다.",
      },
    ],
    build(v) {
      const a = num(v, "amount"), p = id(v, "partner"), cash = v.settlement === "cash";
      const role = v.nature === "inventory" ? "inventory" : v.nature === "asset" ? "tangible" : "expense";
      return {
        lines: [
          { role, amount: a, partnerId: role === "expense" ? p : null },
          { role: cash ? "cash" : "payable", amount: -a, partnerId: cash ? null : p },
        ],
        reasons: [role === "expense" ? "용역·소모품이므로 당기 비용입니다." : "미래에 쓰거나 팔 것이므로 자산입니다."],
      };
    },
  },
  {
    key: "asset_expenditure", module: "asset", name: "설비 지출",
    fields: [
      amount,
      {
        key: "nature", label: "지출 성격", kind: "select", need: "posting",
        options: [["capital", "성능·수명이 늘어남 (자본적 지출)"], ["repair", "원래 상태 유지 (수익적 지출)"]],
        question: "설비의 성능이나 수명이 늘어나는 지출인가요?",
        why: "늘어나면 유형자산에 더하고, 유지·수선이면 비용입니다 (K-IFRS 1016). 유형자산은 필라2 실질기반제외에도 들어갑니다.",
      },
    ],
    build(v) {
      const a = num(v, "amount"), capital = v.nature === "capital";
      return {
        lines: [{ role: capital ? "tangible" : "expense", amount: a }, { role: "cash", amount: -a }],
        reasons: [capital ? "자본적 지출이므로 유형자산에 더했습니다." : "수익적 지출이므로 비용으로 처리했습니다."],
      };
    },
  },
  {
    key: "depreciation", module: "asset", name: "감가상각",
    fields: [amount],
    build: (v) => ({
      lines: [{ role: "depreciation", amount: num(v, "amount") }, { role: "tangible", amount: -num(v, "amount") }],
      reasons: ["유형자산 장부금액을 직접 줄였습니다."],
    }),
  },
  {
    key: "payroll", module: "hr", name: "급여",
    fields: [
      amount,
      location,
    ],
    build: (v) => ({
      lines: [
        {
          role: "payroll", amount: num(v, "amount"),
          p2Tag: workplace(v),
        },
        { role: "cash", amount: -num(v, "amount") },
      ],
      reasons: ["급여는 근무한 기간의 비용입니다."],
    }),
  },
  {
    key: "revaluation", module: "asset", name: "유형자산 재평가",
    fields: [
      { ...amount, label: "장부금액 증감 (감소면 음수)", signed: true },
      { key: "profit", label: "그중 당기손익으로 인식한 금액", kind: "money", need: "optional", signed: true },
    ],
    build(v) {
      const a = num(v, "amount"), profit = num(v, "profit"), oci = a - profit;
      return {
        lines: [
          { role: "tangible", amount: a, p2Tag: "not_eligible_tangible" },
          { role: "oci", amount: -oci }, { role: "asset_gain", amount: -profit },
        ],
        adjustments: [{ item: "GIR2004", amount: oci }],
        reasons: [
          "재평가잉여금은 기타포괄손익이라 회계상 순이익에 없습니다. 이후 감가상각비와 맞도록 필라2 소득에 넣습니다 (3.2.1(d)).",
          "재평가로 늘어난 장부금액은 실질기반제외 유형자산에 넣지 않습니다 (5.3.4).",
        ],
      };
    },
  },
  {
    key: "asset_gain", module: "asset", name: "자산 처분·평가·손상",
    fields: [
      {
        key: "kind", label: "구분", kind: "select", need: "entry",
        options: [["disposal", "처분"], ["value", "공정가치 평가 또는 손상"]],
      },
      { ...amount, label: "이익 (손실이면 음수)", signed: true },
      { key: "proceeds", label: "처분대금", kind: "money", need: "optional" },
      { key: "excluded", label: "처분 전까지 필라2에서 뺀 평가손익 누계", kind: "money", need: "optional", books: false, signed: true },
    ],
    build(v) {
      const a = num(v, "amount"), disposal = v.kind === "disposal", proceeds = disposal ? num(v, "proceeds") : 0;
      return {
        lines: [{ role: "cash", amount: proceeds }, { role: "tangible", amount: a - proceeds }, { role: "asset_gain", amount: -a }],
        adjustments: [{ item: "GIR2015", amount: disposal ? num(v, "excluded") : -a, election: "3.2.5" }],
        reasons: [disposal
          ? "처분대금과 장부금액의 차이가 처분손익입니다. 실현주의를 선택했다면 그동안 뺀 평가손익을 처분할 때 넣습니다 (3.2.5)."
          : "평가·손상 손익은 회계상 순이익에 들어 있습니다. 실현주의를 선택한 나라에서만 필라2 소득에서 뺍니다 (3.2.5)."],
      };
    },
  },
  {
    key: "pension", module: "hr", name: "퇴직연금",
    fields: [
      { ...amount, label: "당기 퇴직급여 비용" },
      { key: "contribution", label: "올해 낸 기여금", kind: "money", need: "optional" },
      {
        key: "fund", label: "적립 방식", kind: "select", need: "pillar2",
        options: [["fund", "사외 연금기금에 적립"], ["direct", "회사가 직원에게 직접 지급"]],
        question: "사외 연금기금에 적립하는 제도인가요?",
        why: "연금기금에 적립하는 제도는 비용이 아니라 낸 기여금만큼 필라2 비용으로 봅니다 (모델규정 3.2.1(i)).",
      },
      location,
    ],
    build(v) {
      const a = num(v, "amount"), paid = num(v, "contribution"), x = a - paid;
      return {
        lines: [{ role: "payroll", amount: a, p2Tag: workplace(v) }, { role: "cash", amount: -paid }, { role: "payable", amount: -x }],
        adjustments: v.fund === "direct" ? [] : [{ item: "GIR2010", amount: x, assumed: v.fund ? undefined : "적립 방식을 몰라 연금기금으로 보고 기여금 기준으로 계산" }],
        reasons: ["비용과 기여금의 차이는 퇴직급여부채입니다.", ...(v.fund === "fund" ? ["필라2에서는 비용 대신 낸 기여금을 뺍니다 (3.2.1(i))."] : [])],
      };
    },
  },
  {
    key: "stock_compensation", module: "hr", name: "주식기준보상",
    fields: [
      { ...amount, label: "당기 보상비용" },
      {
        key: "deduction", label: "세무상 손금으로 인정된 금액", kind: "money", need: "pillar2",
        question: "올해 세무상 손금으로 인정된 금액은 얼마인가요? 없으면 0을 입력해 주세요.",
        why: "이 나라에서 주식기준보상 선택을 했다면 회계 비용 대신 세무상 손금을 뺍니다 (모델규정 3.2.2). 선택하지 않았다면 결과에 영향이 없습니다.",
      },
      location,
    ],
    build(v) {
      const a = num(v, "amount"), known = !blank(v.deduction);
      return {
        lines: [{ role: "payroll", amount: a, p2Tag: workplace(v) }, { role: "other_equity", amount: -a }],
        adjustments: [{ item: "GIR2012", amount: known ? a - num(v, "deduction") : 0, election: "3.2.2", assumed: known ? undefined : "세무상 손금을 몰라 회계 비용 그대로 계산" }],
        reasons: ["주식결제형 보상이므로 비용과 자본을 함께 인식했습니다."],
      };
    },
  },
  {
    key: "current_tax", module: "tax", name: "세금·벌과금",
    fields: [
      amount,
      {
        key: "nature", label: "세금 종류", kind: "select", need: "posting",
        options: [
          ["income", "소득에 대한 법인세"], ["expensed", "판관비로 처리하는 대상조세"],
          ["penalty", "벌금·과태료"], ["illegal", "뇌물 등 불법 지급"],
        ],
        books: [["income", "소득에 대한 법인세"], ["penalty", "벌금·과태료"], ["illegal", "뇌물 등 불법 지급"]],
        question: "소득에 대한 세금인가요, 벌금이나 불법 지급인가요?",
        why: "법인세비용과 판매비와관리비로 나뉩니다. 필라2에서도 대상조세인지 다시 더할 비용인지가 달라집니다.",
      },
      {
        key: "timing", label: "불확실하거나 늦게 내는 세금", kind: "select", need: "optional", books: false,
        options: [["uncertain", "불확실한 세무처리에 대한 세금"], ["late", "3년 안에 내지 않을 세금"]],
      },
      {
        key: "large", label: "벌금 규모", kind: "select", need: "pillar2",
        options: [["yes", "5만 유로 이상"], ["no", "5만 유로 미만"]],
        question: "벌금이 5만 유로 이상인가요?",
        why: "5만 유로 이상인 벌금만 필라2 소득에 다시 더합니다 (모델규정 3.2.1(g)).",
        when: (v) => v.nature === "penalty",
      },
    ],
    build(v) {
      const a = num(v, "amount");
      if (v.nature === "penalty" || v.nature === "illegal") {
        const add = v.nature === "illegal" || v.large === "yes";
        return {
          lines: [{ role: "expense", amount: a, p2Tag: add ? "disallowed" : undefined }, { role: "payable", amount: -a }],
          adjustments: add || v.large ? [] : [{ item: "GIR2007", amount: a, assumed: "5만 유로 이상인지 몰라 소득에 다시 더함" }],
          reasons: [
            "법인세가 아니라 비용입니다.",
            ...(add ? ["정책적으로 부인하는 비용이므로 필라2 소득에 다시 더합니다 (3.2.1(g))."] : v.large ? ["5만 유로 미만이므로 필라2에서도 비용입니다 (3.2.1(g))."] : []),
          ],
        };
      }
      const expensed = v.nature === "expensed";
      const adjustments: Adjustment[] = expensed ? [{ item: "GIR2001", amount: a }, { item: "GIR2401", amount: a }] : [];
      const reasons = [expensed
        ? "판관비에 들어간 대상조세이므로 필라2 소득에 다시 더하고 대상조세에도 더합니다 (3.2.1(a), 4.1.2(a))."
        : "소득에 대한 세금이므로 법인세비용이고 필라2 대상조세입니다."];
      if (v.timing === "uncertain") {
        adjustments.push({ item: "GIR2408", amount: -a });
        reasons.push("불확실한 세무처리에 대한 세금은 실제로 낼 때까지 대상조세에서 뺍니다 (4.1.3(d)).");
      } else if (v.timing === "late") {
        adjustments.push({ item: "GIR2409", amount: -a });
        reasons.push("3년 안에 내지 않을 세금은 대상조세에서 뺍니다 (4.1.3(e)).");
      }
      return {
        lines: [expensed ? { role: "expense", amount: a } : { role: "current_tax", amount: a, p2Tag: "covered_tax" }, { role: "tax_payable", amount: -a }],
        adjustments, reasons,
      };
    },
  },
  {
    key: "tax_payment", module: "tax", name: "세금 납부",
    fields: [
      amount,
      { key: "uncertain", label: "그중 전에 대상조세에서 뺀 불확실한 세무처리 세금", kind: "money", need: "optional", books: false },
    ],
    build(v) {
      const a = num(v, "amount"), u = num(v, "uncertain");
      return {
        lines: [{ role: "tax_payable", amount: a }, { role: "cash", amount: -a }],
        adjustments: [{ item: "GIR2402", amount: u }],
        reasons: ["미지급 세금을 냈습니다.", ...(u ? ["불확실한 세무처리 때문에 뺐던 세금은 낸 해에 대상조세로 더합니다 (4.1.2(c))."] : [])],
      };
    },
  },
  {
    key: "tax_refund", module: "tax", name: "세금 환급",
    fields: [
      amount,
      {
        key: "booked", label: "회계처리", kind: "select", need: "posting",
        options: [["tax", "법인세비용에서 차감"], ["income", "기타수익"]],
        question: "환급액을 법인세비용에서 뺐나요, 기타수익으로 잡나요?",
        why: "전표가 달라집니다. 기타수익으로 잡으면 대상조세가 줄지 않으므로 필라2에서 따로 빼야 합니다 (모델규정 4.1.3(c)).",
      },
    ],
    build(v) {
      const a = num(v, "amount"), income = v.booked === "income";
      return {
        lines: [{ role: "tax_payable", amount: a }, income ? { role: "other_income", amount: -a } : { role: "current_tax", amount: -a, p2Tag: "covered_tax" }],
        adjustments: income ? [{ item: "GIR2001", amount: -a }, { item: "GIR2407", amount: -a }] : [],
        reasons: [income ? "환급액을 필라2 소득에서 빼고 대상조세에서도 뺍니다 (3.2.1(a), 4.1.3(c))." : "법인세비용이 줄어 대상조세도 함께 줄었습니다.",
          "이미 신고한 연도의 세금이 100만 유로 이상 줄었다면 그 연도를 다시 계산해야 합니다 (4.6.1)."],
      };
    },
  },
  {
    key: "tax_credit", module: "tax", name: "세액공제",
    fields: [
      amount,
      {
        key: "booked", label: "회계처리", kind: "select", need: "posting",
        options: [["tax", "법인세비용에서 차감"], ["income", "기타수익 (정부보조금)"]],
        question: "세액공제를 법인세비용에서 빼나요, 기타수익으로 잡나요?", why: "전표가 달라집니다.",
      },
      {
        key: "refundable", label: "환급·양도 가능 여부", kind: "select", need: "pillar2",
        options: [["qualified", "4년 안에 현금 환급되거나 시장에서 양도 가능"], ["no", "그 밖의 세액공제"]],
        question: "4년 안에 현금으로 환급되거나 시장에서 양도할 수 있는 세액공제인가요?",
        why: "적격 세액공제는 소득으로, 그 밖의 세액공제는 세금 감소로 봅니다. 같은 금액이라도 실효세율이 크게 달라집니다 (모델규정 3.2.4).",
      },
    ],
    build(v) {
      const a = num(v, "amount"), income = v.booked === "income";
      const adjustments: Adjustment[] = [], reasons: string[] = [];
      if (v.refundable === "qualified" && !income) {
        adjustments.push({ item: "GIR2014", amount: a }, { item: "GIR2403", amount: a });
        reasons.push("적격 세액공제이므로 소득에 더하고, 줄어든 대상조세를 되돌립니다 (3.2.4, 4.1.2(d)).");
      } else if (v.refundable === "no" && income) {
        adjustments.push({ item: "GIR2014", amount: -a }, { item: "GIR2406", amount: -a });
        reasons.push("비적격 세액공제이므로 소득에서 빼고 대상조세도 줄입니다 (3.2.4, 4.1.3(b)).");
      } else if (v.refundable) reasons.push("회계처리와 필라2 처리가 같아 조정하지 않습니다.");
      else adjustments.push({ item: "GIR2014", amount: 0, assumed: "적격 여부를 몰라 회계처리 그대로 계산" });
      return {
        lines: [{ role: "tax_payable", amount: a }, income ? { role: "other_income", amount: -a } : { role: "current_tax", amount: -a, p2Tag: "covered_tax" }],
        adjustments, reasons,
      };
    },
  },
  {
    key: "deferred_tax", module: "tax", name: "이연법인세",
    fields: [
      { ...amount, label: "이연법인세비용 (수익이면 음수)", signed: true },
      {
        key: "origin", label: "발생 원인이 특별하면 선택", kind: "select", need: "optional",
        options: [
          ["loss", "글로벌최저한세 결손금"], ["excluded", "필라2 소득에서 빠지는 항목"], ["disallowed", "불확실한 세무처리, 계열사 배당 예정분"],
          ["unclaimed", "5년 안에 내지 않아 청구하지 않는 부채"], ["valuation", "이연법인세자산의 평가·인식 조정"],
          ["rate_change", "세율 변경에 따른 재측정"], ["credit", "세액공제의 발생과 사용"],
          ["oci", "기타포괄손익에 인식, 관련 손익이 필라2 소득에 포함"], ["oci_excluded", "기타포괄손익에 인식, 관련 손익이 필라2 소득에 없음"],
        ],
        books: [["oci", "기타포괄손익에 인식한 항목"]],
      },
      {
        key: "rate", label: "적용한 세율 (%)", kind: "percent", need: "pillar2",
        question: "이연법인세를 계산할 때 쓴 세율은 몇 %인가요?",
        why: "세율이 15%를 넘으면 필라2에서는 15%로 다시 계산합니다 (모델규정 4.4.1).",
        when: (v) => blank(v.origin) || v.origin === "loss" || v.origin === "oci",
      },
    ],
    build(v) {
      const a = num(v, "amount"), rate = num(v, "rate"), origin = String(v.origin ?? "");
      const lines = (line: Line): Line[] => [line, { role: "dta", amount: -a }];
      // A loss at a lower rate is recast upwards as well (Article 4.4.3).
      const recast = rate > 15 || (rate > 0 && origin === "loss") ? (a * 15) / rate : a;
      const recastReason = recast === a ? [] : [`${rate}%로 계산한 금액을 필라2에서는 15%로 다시 계산했습니다 (${rate > 15 ? "4.4.1" : "4.4.3"}).`];
      if (origin === "oci" || origin === "oci_excluded") {
        const included = origin === "oci";
        return {
          lines: lines({ role: "oci", amount: a }),
          adjustments: included ? [{ item: "GIR2417", amount: recast, assumed: rate > 0 ? undefined : "적용세율을 몰라 전액을 대상조세로 계산" }] : [],
          reasons: [included ? "관련 손익이 필라2 소득에 들어가므로 기타포괄손익에 인식한 세금도 대상조세에 더합니다 (4.1.1(c))."
            : "관련 손익이 필라2 소득에 없으므로 이 세금도 대상조세에 넣지 않습니다.", ...recastReason],
        };
      }
      const removed = DEFERRED_ITEM[origin];
      if (removed) {
        return {
          lines: lines({ role: "deferred_tax", amount: a, p2Tag: "covered_tax" }), adjustments: [{ item: removed, amount: -a }],
          reasons: ["총이연법인세조정금액에 넣지 않는 항목이므로 뺍니다 (4.4.1)."],
        };
      }
      return {
        lines: lines({ role: "deferred_tax", amount: a, ...(rate > 0 && { p2Tag: "covered_tax", p2Amount: recast }) }),
        reasons: recastReason.length ? recastReason : ["이연법인세자산·부채의 변동입니다."],
      };
    },
  },
  {
    key: "transfer_pricing", module: "tax", name: "이전가격 조정", offLedger: true,
    fields: [
      { ...partner("거래 상대 그룹사"), need: "entry" },
      { ...amount, label: "이 회사 소득의 증가 (감소면 음수)", signed: true },
      {
        key: "mirror", label: "상대 회사의 대응 조정", kind: "select", need: "pillar2",
        options: [["yes", "상대 회사도 반대로 조정"], ["no", "상대 회사는 조정하지 않음"]],
        question: "상대 회사의 소득도 같은 금액만큼 반대로 조정하나요?",
        why: "국경을 넘는 그룹내 거래는 두 회사에 같은 정상가격을 써야 하므로 보통 양쪽을 함께 조정합니다. 한 나라만 조정해 이중과세나 이중비과세가 생기는 경우는 예외입니다 (모델규정 3.2.3).",
      },
    ],
    build(v) {
      const a = num(v, "amount"), both = v.mirror !== "no";
      return {
        lines: [],
        adjustments: [
          { item: "GIR2013", amount: a, assumed: v.mirror ? undefined : "상대 회사도 반대로 조정하는 것으로 계산" },
          ...(both ? [{ item: "GIR2013" as const, amount: -a, entityId: Number(v.partner) }] : []),
        ],
        reasons: ["장부는 그대로 두고 필라2 소득만 정상가격으로 맞췄습니다 (3.2.3)."],
      };
    },
  },
  {
    key: "pillar2_adjustment", module: "tax", name: "필라2 조정", offLedger: true,
    fields: [
      {
        key: "item", label: "조정 항목", kind: "select", need: "entry",
        options: ADJUSTMENTS.filter((a) => a.code !== "GIR2416").map((a) => [a.code, `${a.article} ${a.name}`]),
      },
      { ...amount, label: "소득이나 대상조세의 증가 (감소면 음수)", signed: true },
    ],
    build: (v) => ({
      lines: [], adjustments: [{ item: String(v.item) as ItemCode, amount: num(v, "amount") }],
      reasons: ["장부 밖에서 계산한 조정입니다. 적요에 근거를 남겨 주세요."],
    }),
  },
  {
    key: "foreign_exchange", module: "closing", name: "외환손익",
    fields: [
      { ...amount, label: "외환이익 (손실이면 음수)", signed: true },
      counter,
      {
        key: "functional", label: "세무상 기능통화", kind: "select", need: "pillar2",
        options: [["same", "회계 기능통화와 같음"], ["different", "회계 기능통화와 다름"]],
        question: "세금을 계산할 때 쓰는 기능통화가 회계 기능통화와 같은가요?",
        why: "두 통화가 다르면 회계와 세무의 외환손익이 어긋나므로 세무상 기능통화 기준으로 맞춥니다 (모델규정 3.2.1(f)).",
      },
      {
        key: "taxGain", label: "세무상 기능통화로 잰 외환이익 (손실이면 음수)", kind: "money", need: "pillar2", signed: true,
        question: "같은 항목을 세무상 기능통화로 재면 외환이익이 얼마인가요? 없으면 0을 입력해 주세요.",
        why: "회계상 외환손익을 빼고 이 금액을 넣습니다 (모델규정 3.2.1(f)).",
        when: (v) => v.functional === "different",
      },
    ],
    build(v) {
      const a = num(v, "amount"), different = v.functional === "different", known = !blank(v.taxGain);
      return {
        lines: [{ role: counterRole(v), amount: a }, { role: "fx_gain", amount: -a }],
        adjustments: v.functional === "same" ? []
          : [{ item: "GIR2006", amount: different && known ? num(v, "taxGain") - a : 0, assumed: different && known ? undefined : "세무상 기능통화 기준 금액을 몰라 회계 금액 그대로 계산" }],
        reasons: ["외화 채권·채무를 환산한 차이는 당기손익입니다.", ...(different && known ? ["세무상 기능통화 기준 외환손익으로 바꿨습니다 (3.2.1(f))."] : [])],
      };
    },
  },
  {
    key: "correction", module: "closing", name: "전기오류·회계정책 변경",
    fields: [
      { ...amount, label: "기초 이익잉여금 증가 (감소면 음수)", signed: true },
      counter,
      {
        key: "nature", label: "이유", kind: "select", need: "pillar2",
        options: [["error", "전기오류 수정"], ["policy", "회계정책 변경"], ["reopen", "전기오류 수정으로 전기 대상조세가 100만 유로 이상 감소"]],
        question: "전기오류 수정인가요, 회계정책 변경인가요?",
        why: "기초 자본에 바로 반영한 금액은 올해 필라2 소득에 넣습니다. 전기 세금이 크게 줄어든 오류는 올해가 아니라 그 연도를 다시 계산합니다 (모델규정 3.2.1(h), 4.6.1).",
      },
      {
        key: "period", label: "어느 기간의 금액인가", kind: "select", need: "pillar2",
        options: [["in", "필라2가 적용된 연도"], ["before", "필라2 적용 전 연도"]],
        question: "필라2가 적용된 연도의 소득에 해당하는 금액인가요?",
        why: "필라2 소득에 들어갔어야 할 금액만 조정합니다 (모델규정 3.2.1(h)).",
        when: (v) => v.nature !== "reopen",
      },
    ],
    build(v) {
      const a = num(v, "amount"), known = Boolean(v.nature && v.period), none = v.nature === "reopen" || v.period === "before";
      return {
        lines: [{ role: counterRole(v), amount: a }, { role: "retained_earnings", amount: -a }],
        adjustments: none ? [] : [{ item: v.nature === "policy" ? "GIR2009" : "GIR2008", amount: a, assumed: known ? undefined : "필라2가 적용된 연도의 금액으로 보고 올해 소득에 포함" }],
        reasons: ["지난 기간의 손익이므로 당기손익이 아니라 기초 이익잉여금을 고쳤습니다.",
          ...(v.nature === "reopen" ? ["전기 세금이 크게 줄어든 오류이므로 그 연도의 실효세율을 다시 계산해야 합니다 (4.6.1)."] : none || !known ? [] : ["올해 순이익에 없으므로 필라2 소득에 따로 넣습니다 (3.2.1(h))."])],
      };
    },
  },
  {
    key: "debt_release", module: "closing", name: "채무면제이익",
    fields: [
      partner("채권자 (그룹사면 선택)"), amount,
      {
        key: "distress", label: "면제 사유", kind: "select", need: "pillar2",
        options: [
          ["court", "법원 등이 감독하는 도산절차, 소득에서 빼기로 선택"], ["insolvent", "제3자 채무가 있고 1년 안에 지급불능 예상, 소득에서 빼기로 선택"],
          ["no", "해당하지 않거나 선택하지 않음"],
        ],
        question: "도산절차나 지급불능 때문에 면제받았고, 필라2 소득에서 빼기로 선택했나요?",
        why: "해당하는 회사는 선택에 따라 채무면제이익을 필라2 소득에서 뺄 수 있습니다 (모델규정 3.2.1 채무면제 선택). 부채가 자산보다 많다는 이유만으로 뺄 때는 한도가 있으므로 해당하지 않음을 고르고 필라2 조정(GIR2011)으로 입력해 주세요.",
      },
    ],
    build(v, ctx) {
      const a = num(v, "amount"), out = v.distress === "court" || v.distress === "insolvent", p = inGroup(v, ctx) ? id(v, "partner") : null;
      return {
        lines: [{ role: "borrowings", amount: a, partnerId: p }, { role: "other_income", amount: -a, partnerId: p }],
        adjustments: v.distress === "no" ? [] : [{ item: "GIR2011", amount: out ? -a : 0, assumed: out ? undefined : "면제 사유를 몰라 소득에 포함" }],
        reasons: ["갚지 않아도 되는 빚은 당기이익입니다.", ...(out ? ["도산 상태에서 면제받아 필라2 소득에서 뺐습니다."] : [])],
      };
    },
  },
];

export const eventType = (key: string) => {
  const t = EVENT_TYPES.find((e) => e.key === key);
  if (!t) throw new Error(`알 수 없는 거래 유형입니다: ${key}`);
  return t;
};

export interface Evaluation {
  /** Fields that must be answered before an entry can be made. */
  posting: Field[];
  /** Fields the Pillar Two calculation still needs. */
  pillar2: Field[];
  lines: Line[];
  adjustments: Adjustment[];
  reasons: string[];
}

export function evaluate(type: EventType, v: Values, ctx: Context): Evaluation {
  const missing = (need: Field["need"]) =>
    type.fields.filter((f) => f.need === need && blank(v[f.key]) && (!f.when || f.when(v, ctx)));
  const entry = missing("entry");
  if (entry.length) throw new Error(`${entry.map((f) => f.label).join(", ")}을(를) 입력해 주세요.`);
  for (const f of type.fields) {
    if ((f.kind === "money" || f.kind === "percent" || f.kind === "number") && !blank(v[f.key]) && !Number.isFinite(Number(v[f.key]))) {
      throw new Error(`${f.label}에 숫자를 입력해 주세요.`);
    }
    if (f.kind === "select" && !blank(v[f.key]) && !f.options!.some(([o]) => o === v[f.key])) {
      throw new Error(`${f.label}의 값이 올바르지 않습니다.`);
    }
  }
  for (const f of type.fields) {
    if (f.kind === "money" && !f.signed && num(v, f.key) < 0) throw new Error(`${f.label}은(는) 0 이상이어야 합니다.`);
    if (f.kind === "number" && !blank(v[f.key]) && num(v, f.key) <= 0) throw new Error(`${f.label}은(는) 0보다 커야 합니다.`);
    if (f.key === "amount" && num(v, "amount") === 0) throw new Error(f.signed ? "금액은 0이 아니어야 합니다." : "금액은 0보다 커야 합니다.");
  }
  if (num(v, "withholding") > Math.abs(num(v, "amount"))) {
    throw new Error("원천징수세액은 0 이상이고 배당금 총액 이하여야 합니다.");
  }
  if (num(v, "uncertain") > Math.abs(num(v, "amount"))) throw new Error("불확실한 세무처리 세금은 납부한 금액 이하여야 합니다.");
  const posting = missing("posting"), pillar2 = missing("pillar2");
  if (posting.length) return { posting, pillar2, lines: [], adjustments: [], reasons: [] };
  const { lines, reasons, adjustments = [] } = type.build(v, ctx);
  return { posting, pillar2, lines: lines.filter((l) => l.amount !== 0), adjustments: adjustments.filter((a) => a.amount !== 0 || a.assumed), reasons };
}
