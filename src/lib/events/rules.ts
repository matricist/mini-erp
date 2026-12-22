import type { Context, EventType, Field, Line, Values } from "./types.ts";

const num = (v: Values, k: string) => Number(v[k] ?? 0) || 0;
const id = (v: Values, k: string) => (v[k] ? Number(v[k]) : null);
const inGroup = (v: Values, ctx: Context) => Boolean(v.partner && ctx.isGroupCompany(Number(v.partner)));

const amount: Field = { key: "amount", label: "금액", kind: "money", need: "entry" };
const partner = (label: string): Field => ({ key: "partner", label, kind: "company", need: "optional" });
const settlement = (credit: string): Field => ({
  key: "settlement", label: "결제", kind: "select", need: "entry", options: [["credit", credit], ["cash", "현금"]],
});

export const EVENT_TYPES: EventType[] = [
  {
    key: "dividend_received", module: "investment", name: "배당금 수취",
    fields: [
      partner("배당한 회사 (그룹사면 선택)"),
      { ...amount, label: "배당금 총액 (원천징수 전)" },
      { key: "withholding", label: "원천징수세액", kind: "money", need: "optional" },
      {
        key: "source", label: "배당 재원", kind: "select", need: "posting",
        options: [["earnings", "이익잉여금"], ["premium", "자본준비금 (감액배당)"]],
        question: "배당 재원이 이익잉여금인가요, 자본준비금인가요?",
        why: "이익잉여금 배당은 배당금수익이고, 자본준비금을 돌려받은 것이면 투자주식 장부금액에서 뺍니다.",
      },
      {
        key: "holding", label: "보유 형태", kind: "select", need: "pillar2",
        options: [["long", "지분 10% 이상이거나 1년 이상 보유"], ["short", "지분 10% 미만이고 1년 미만 보유"]],
        question: "지분 10% 미만이면서 1년 미만 보유한 주식인가요?",
        why: "단기 포트폴리오 배당만 글로벌최저한세소득에 남고, 나머지는 제외배당으로 차감합니다 (모델규정 3.2.1(b)).",
        when: (v, ctx) => v.source !== "premium" && !inGroup(v, ctx),
      },
    ],
    build(v, ctx) {
      const gross = num(v, "amount"), tax = num(v, "withholding"), p = id(v, "partner"), group = inGroup(v, ctx);
      const lines: Line[] = [{ role: "cash", amount: gross - tax }];
      const reasons: string[] = [];
      const short = !group && v.holding === "short";
      const open = !group && !v.holding && v.source !== "premium";
      if (tax) {
        lines.push({
          role: "current_tax", amount: tax, partnerId: group ? p : null,
          p2Tag: group ? "tax_to_payer" : short ? "covered_tax" : open ? undefined : "not_covered_tax",
        });
        if (group) reasons.push("그룹사 배당의 원천세는 배당을 지급한 회사의 대상조세로 배분합니다 (4.3.2(e)).");
        else if (!short && !open) reasons.push("제외배당에 붙은 세금은 대상조세에서 뺍니다 (4.1.3(a)).");
      }
      if (v.source === "premium") {
        lines.push({ role: "investment", amount: -gross, partnerId: p });
        reasons.push("재원이 자본준비금이므로 투자금 회수로 보아 투자주식 장부금액을 줄였습니다.");
      } else {
        lines.push({
          role: "dividend_income", amount: -gross, partnerId: p,
          p2Tag: open ? undefined : short ? "included_dividend" : "excluded_dividend",
        });
        reasons.push("재원이 이익잉여금이므로 배당금수익으로 인식했습니다.");
        if (short) reasons.push("단기 포트폴리오 배당이므로 필라2 소득에 그대로 둡니다 (3.2.1(b)).");
        else if (!group && !open) reasons.push("10% 이상이거나 1년 이상 보유한 주식의 배당이므로 필라2에서는 제외배당입니다 (3.2.1(b)).");
        if (group) reasons.push("그룹사 배당이므로 연결에서 제거되고, 필라2에서는 제외배당입니다.");
      }
      return { lines, reasons };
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
      {
        key: "location", label: "근무지", kind: "select", need: "pillar2",
        options: [["local", "회사 소재지국에서 근무"], ["abroad", "주로 다른 나라에서 근무"]],
        question: "직원들이 회사 소재지국에서 근무하나요?",
        why: "소재지국에서 일한 인건비만 실질기반제외소득에 들어갑니다 (모델규정 5.3.3).",
      },
    ],
    build: (v) => ({
      lines: [
        {
          role: "payroll", amount: num(v, "amount"),
          p2Tag: !v.location ? undefined : v.location === "local" ? "eligible_payroll" : "not_eligible_payroll",
        },
        { role: "cash", amount: -num(v, "amount") },
      ],
      reasons: ["급여는 근무한 기간의 비용입니다."],
    }),
  },
  {
    key: "current_tax", module: "tax", name: "세금 부담액",
    fields: [
      amount,
      {
        key: "nature", label: "세금 종류", kind: "select", need: "posting",
        options: [["income", "소득에 대한 법인세"], ["penalty", "벌금·과태료"]],
        question: "소득에 대한 세금인가요, 벌금·과태료인가요?",
        why: "법인세비용과 판매비와관리비로 나뉘고, 필라2에서도 법인세만 대상조세입니다.",
      },
    ],
    build(v) {
      const a = num(v, "amount");
      return v.nature === "penalty"
        ? {
            lines: [{ role: "expense", amount: a, p2Tag: "disallowed" }, { role: "payable", amount: -a }],
            reasons: ["벌금·과태료는 법인세가 아니라 비용입니다. 건당 5만 유로 이상이면 필라2 소득에 다시 더합니다 (3.2.1(g)). 여기서는 더하는 것으로 처리했습니다."],
          }
        : {
            lines: [{ role: "current_tax", amount: a, p2Tag: "covered_tax" }, { role: "tax_payable", amount: -a }],
            reasons: ["소득에 대한 세금이므로 법인세비용이고 필라2 대상조세입니다."],
          };
    },
  },
  {
    key: "deferred_tax", module: "tax", name: "이연법인세",
    fields: [
      { ...amount, label: "이연법인세비용 (수익이면 음수)" },
      {
        key: "rate", label: "적용한 세율 (%)", kind: "percent", need: "pillar2",
        question: "이연법인세를 계산할 때 쓴 세율은 몇 %인가요?",
        why: "세율이 15%를 넘으면 필라2에서는 15%로 다시 계산합니다 (모델규정 4.4.1).",
      },
    ],
    build(v) {
      const a = num(v, "amount"), rate = num(v, "rate");
      const line: Line = { role: "deferred_tax", amount: a };
      if (rate > 0) Object.assign(line, { p2Tag: "covered_tax", p2Amount: rate > 15 ? (a * 15) / rate : a });
      return {
        lines: [line, { role: "dta", amount: -a }],
        reasons: rate > 15 ? [`${rate}%로 계산한 금액을 필라2에서는 15%로 다시 계산했습니다.`] : ["이연법인세자산·부채의 변동입니다."],
      };
    },
  },
];

export const eventType = (key: string) => {
  const t = EVENT_TYPES.find((e) => e.key === key);
  if (!t) throw new Error(`알 수 없는 거래 유형입니다: ${key}`);
  return t;
};

const blank = (x: unknown) => x === undefined || x === null || x === "";

export interface Evaluation {
  /** Fields that must be answered before an entry can be made. */
  posting: Field[];
  /** Fields the Pillar Two calculation still needs. */
  pillar2: Field[];
  lines: Line[];
  reasons: string[];
}

export function evaluate(type: EventType, v: Values, ctx: Context): Evaluation {
  const missing = (need: Field["need"]) =>
    type.fields.filter((f) => f.need === need && blank(v[f.key]) && (!f.when || f.when(v, ctx)));
  const entry = missing("entry");
  if (entry.length) throw new Error(`${entry.map((f) => f.label).join(", ")}을(를) 입력해 주세요.`);
  for (const f of type.fields) {
    if ((f.kind === "money" || f.kind === "percent") && !blank(v[f.key]) && !Number.isFinite(Number(v[f.key]))) {
      throw new Error(`${f.label}에 숫자를 입력해 주세요.`);
    }
    if (f.kind === "select" && !blank(v[f.key]) && !f.options!.some(([o]) => o === v[f.key])) {
      throw new Error(`${f.label}의 값이 올바르지 않습니다.`);
    }
  }
  const signed = type.key === "deferred_tax";
  if (signed ? num(v, "amount") === 0 : num(v, "amount") <= 0) throw new Error("금액은 0보다 커야 합니다.");
  if (num(v, "withholding") < 0 || num(v, "withholding") > Math.abs(num(v, "amount"))) {
    throw new Error("원천징수세액은 0 이상이고 배당금 총액 이하여야 합니다.");
  }
  if (num(v, "cost") < 0) throw new Error("원가는 0 이상이어야 합니다.");
  const posting = missing("posting"), pillar2 = missing("pillar2");
  if (posting.length) return { posting, pillar2, lines: [], reasons: [] };
  const { lines, reasons } = type.build(v, ctx);
  return { posting, pillar2, lines: lines.filter((l) => l.amount !== 0), reasons };
}
