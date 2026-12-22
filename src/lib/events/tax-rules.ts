/** Transactions of a sole proprietor that value added tax, withholding and individual income tax are worked out from. */
import type { Role } from "../consolidation/engine.ts";
import { DEDUCTIBLE, vatOf } from "../tax/vat.ts";
import { localTax } from "../tax/withholding.ts";
import type { EventType, Field, Line, Values } from "./types.ts";

const num = (v: Values, k: string) => Number(v[k] ?? 0) || 0;
const settlement = (credit: string): Field => ({ key: "settlement", label: "결제", kind: "select", need: "entry", options: [["credit", credit], ["cash", "현금·계좌이체"]] });
const counterparty: Field = { key: "counterparty", label: "거래처", kind: "counterparty", need: "optional" };
const vat: Field = { key: "vat", label: "부가가치세 (비우면 10%)", kind: "money", need: "optional" };
const regime: Field = {
  key: "regime", label: "과세 유형", kind: "select", need: "derived",
  options: [["general", "일반과세자"], ["simplified", "간이과세자"], ["exempt", "면세사업자"]],
};
const payee: Field = { key: "payee", label: "받는 사람", kind: "payee", need: "entry" };
const location: Field = {
  key: "location", label: "근무지", kind: "select", need: "pillar2", options: [["local", "회사 소재지국에서 근무"], ["abroad", "주로 다른 나라에서 근무"]],
  question: "직원이 회사 소재지국에서 근무하나요?", why: "소재지국에서 일한 인건비만 실질기반제외소득에 들어갑니다 (모델규정 5.3.3).",
};
const workplace = (v: Values) => (!v.location ? undefined : v.location === "local" ? "eligible_payroll" as const : "not_eligible_payroll" as const);

const ITEMS: [key: string, label: string, role: Role][] = [
  ["inventory", "상품·원재료", "inventory"], ["agri", "면세 농축수산물 원재료", "inventory"], ["asset", "비품·설비 (고정자산)", "tangible"],
  ["rent", "임차료", "rent"], ["supplies", "소모품", "supplies"], ["utilities", "수도광열·통신", "utilities"], ["vehicle", "차량 유지", "vehicle"],
  ["entertainment", "기업업무추진 (거래처 접대)", "entertainment"], ["welfare", "직원 복리후생", "welfare"], ["advertising", "광고선전", "advertising"],
  ["fees", "지급수수료", "fees"], ["premium", "보험료", "premium"], ["dues", "세금과공과", "dues"], ["other", "그 밖의 비용", "expense"],
];
const DEDUCT: [string, string][] = [
  ["yes", "공제: 과세사업에 사용"], ["common", "공통: 과세사업과 면세사업에 함께 사용"], ["unrelated", "불공제: 사업과 관련 없음"], ["car", "불공제: 승용차 구입·유지"],
  ["entertainment", "불공제: 기업업무추진비"], ["exempt", "불공제: 면세사업에 사용"], ["land", "불공제: 토지 관련"], ["unregistered", "불공제: 사업자등록 전 매입"], ["seller", "불공제: 공제할 수 없는 영수증 (간이과세자 등)"],
];
export const DENIED_LABEL = new Map(DEDUCT);
const bearsTax = (v: Values) => v.regime !== "exempt" && DEDUCTIBLE.has(String(v.evidence)) && vatOf("purchase", v) > 0;
/** Entertainment is never deductible, so nobody is asked. */
const asked = (v: Values) => bearsTax(v) && v.item !== "entertainment";

export const TAX_EVENT_TYPES: EventType[] = [
  {
    key: "vat_sale", module: "vat", name: "매출",
    fields: [
      counterparty, { key: "amount", label: "공급가액 (간이·면세사업자는 받은 총액)", kind: "money", need: "entry" }, vat,
      {
        key: "evidence", label: "발행한 증빙", kind: "select", need: "entry",
        options: [["tax_invoice", "세금계산서"], ["card", "신용카드"], ["cash_receipt", "현금영수증"], ["other", "그 밖의 과세 매출 (증빙 없음)"], ["zero_invoice", "영세율 세금계산서"], ["zero_other", "영세율 기타 (직수출 등)"], ["exempt", "면세 (계산서 등)"]],
      },
      settlement("외상 (카드대금 포함)"),
      {
        key: "supplied", label: "공급 완료", kind: "select", need: "posting", options: [["yes", "물건이나 용역을 넘김"], ["no", "아직 넘기지 않음 (선금)"]],
        question: "물건이나 용역을 이미 넘겼나요?", why: "넘기기 전에 받은 돈은 매출이 아니라 선수금입니다. 부가가치세는 증빙을 먼저 발행했으면 그때 신고합니다.",
      },
      regime,
    ],
    build(v) {
      const a = num(v, "amount"), tax = vatOf("sale", v), cash = v.settlement === "cash", done = v.supplied === "yes";
      return {
        lines: [{ role: cash ? "cash" : "receivable", amount: a + tax }, { role: done ? "sales" : "payable", amount: -a }, { role: "vat_out", amount: -tax }],
        reasons: [
          done ? "공급을 마쳐 매출로 인식했습니다." : "아직 공급하지 않아 선수금으로 기록했습니다. 공급하면 전표로 매출로 옮겨 주세요.",
          tax ? "고객에게서 받은 부가가치세는 매출이 아니라 나라에 낼 돈입니다." : v.regime === "simplified" ? "간이과세자는 받은 총액이 매출이고, 부가가치세는 신고할 때 비용으로 처리합니다." : "부가가치세가 붙지 않는 매출입니다.",
        ],
      };
    },
  },
  {
    key: "vat_purchase", module: "vat", name: "매입",
    fields: [
      counterparty, { key: "amount", label: "공급가액 (세액이 없으면 총액)", kind: "money", need: "entry" }, { ...vat, label: "부가가치세 (비우면 10%, 면세면 0)" },
      {
        key: "evidence", label: "받은 증빙", kind: "select", need: "entry",
        options: [["tax_invoice", "세금계산서"], ["card", "신용카드"], ["cash_receipt", "현금영수증 (지출증빙)"], ["exempt_invoice", "계산서 (면세)"], ["none", "간이영수증 또는 증빙 없음"]],
      },
      settlement("외상·카드 (나중에 지급)"),
      {
        key: "item", label: "산 것", kind: "select", need: "posting", options: ITEMS.map(([k, l]) => [k, l]),
        question: "무엇을 샀나요?", why: "재고와 고정자산은 자산으로 남고 나머지는 비용입니다. 면세 농축수산물은 의제매입세액공제를 받습니다.",
      },
      {
        key: "deduct", label: "매입세액 공제", kind: "select", need: "posting", options: DEDUCT, when: asked,
        question: "이 매입의 부가가치세를 공제받을 수 있나요?",
        why: "사업과 관련 없는 지출, 승용차(1,000cc 이하 경차, 9인승 이상, 운수업 등의 영업용은 제외), 기업업무추진비, 면세사업용, 토지 관련 매입은 공제하지 않습니다 (부가가치세법 39조).",
      },
      regime,
    ],
    build(v) {
      const a = num(v, "amount"), tax = vatOf("purchase", v), [, label, role] = ITEMS.find(([k]) => k === v.item)!;
      const deducted = v.regime === "general" && asked(v) && (v.deduct === "yes" || v.deduct === "common");
      const reasons = [`${label}: ${role === "inventory" ? "팔거나 만들 때까지 재고자산입니다." : role === "tangible" ? "여러 해 쓰므로 유형자산입니다." : "올해 비용입니다."}`];
      if (tax && deducted) reasons.push(v.deduct === "common" ? "공통매입세액은 신고할 때 면세 매출 비율만큼 공제에서 뺍니다." : "부담한 부가가치세는 신고할 때 돌려받으므로 비용이 아닙니다.");
      else if (tax) reasons.push("공제받지 못하는 부가가치세는 산 것의 원가나 비용에 더했습니다.");
      if (v.item === "agri") reasons.push(v.evidence === "none" ? "계산서나 카드 전표가 없어 의제매입세액공제에 넣지 않습니다." : "신고할 때 의제매입세액공제를 계산합니다.");
      return { lines: [{ role, amount: a + (deducted ? 0 : tax) }, { role: "vat_in", amount: deducted ? tax : 0 }, { role: v.settlement === "cash" ? "cash" : "payable", amount: -a - tax }], reasons };
    },
  },
  {
    key: "vat_payment", module: "vat", name: "부가가치세 납부·환급",
    fields: [
      { key: "amount", label: "금액", kind: "money", need: "entry" },
      { key: "kind", label: "구분", kind: "select", need: "entry", options: [["final", "신고한 세액 납부"], ["notice", "예정고지·예정부과 세액 납부"], ["refund", "환급받음"]] },
    ],
    build(v) {
      const a = num(v, "amount"), refund = v.kind === "refund";
      return {
        lines: [{ role: refund ? "receivable" : v.kind === "notice" ? "prepaid_tax" : "vat_payable", amount: refund ? -a : a }, { role: "cash", amount: refund ? a : -a }],
        reasons: [refund ? "신고할 때 받을 돈으로 기록한 환급세액을 받았습니다." : v.kind === "notice" ? "예정고지로 낸 세액은 확정신고 때 뺍니다." : "신고할 때 미지급부가세로 기록한 세액을 냈습니다."],
      };
    },
  },
  {
    key: "salary_payment", module: "withholding", name: "급여 지급",
    fields: [
      { ...payee, label: "직원" }, { key: "amount", label: "과세 급여", kind: "money", need: "entry" }, { key: "nontaxable", label: "비과세 급여 (식대 월 20만원까지 등)", kind: "money", need: "optional" },
      { key: "incomeTax", label: "소득세 (비우면 간이세액표)", kind: "money", need: "optional" }, { key: "pension", label: "국민연금 (비우면 요율로)", kind: "money", need: "optional" },
      { key: "health", label: "건강·장기요양 (비우면 요율로)", kind: "money", need: "optional" }, { key: "employment", label: "고용보험 (비우면 요율로)", kind: "money", need: "optional" },
      { key: "employer", label: "4대보험 사업주 부담", kind: "money", need: "derived" }, location,
    ],
    build(v) {
      const gross = num(v, "amount") + num(v, "nontaxable"), tax = num(v, "incomeTax"), held = tax + localTax(tax), own = num(v, "pension") + num(v, "health") + num(v, "employment"), employer = num(v, "employer");
      return {
        lines: [
          { role: "payroll", amount: gross, p2Tag: workplace(v) }, { role: "employer_insurance", amount: employer },
          { role: "withheld_tax", amount: -held }, { role: "insurance_payable", amount: -own - employer }, { role: "cash", amount: held + own - gross },
        ],
        reasons: ["소득세와 지방소득세, 직원 몫의 4대보험료를 떼고 지급했습니다. 뗀 돈은 다음 달 10일까지 낼 예수금입니다.", ...(employer ? ["사업주 몫의 4대보험료는 급여와 별도의 비용입니다. 산재보험은 업종별로 달라 넣지 않았습니다."] : [])],
      };
    },
  },
  {
    key: "daily_wage", module: "withholding", name: "일용직 지급",
    fields: [
      { ...payee, label: "일용직" }, { key: "amount", label: "일급", kind: "money", need: "entry" }, { key: "days", label: "일한 날 수", kind: "number", need: "entry" },
      { key: "incomeTax", label: "소득세", kind: "money", need: "derived" }, { key: "employment", label: "고용보험 (비우면 요율로)", kind: "money", need: "optional" }, { key: "employer", label: "고용보험 사업주 부담", kind: "money", need: "derived" }, location,
    ],
    build(v) {
      const gross = num(v, "amount") * num(v, "days"), tax = num(v, "incomeTax"), held = tax + localTax(tax), own = num(v, "employment"), employer = num(v, "employer");
      return {
        lines: [
          { role: "payroll", amount: gross, p2Tag: workplace(v) }, { role: "employer_insurance", amount: employer },
          { role: "withheld_tax", amount: -held }, { role: "insurance_payable", amount: -own - employer }, { role: "cash", amount: held + own - gross },
        ],
        reasons: [tax ? "하루 15만원을 넘는 일급에 6%를 곱하고 55%를 세액공제한 금액을 뗐습니다." : "뗄 소득세가 없습니다. 일급이 15만원 이하이거나 세액이 1,000원보다 적습니다."],
      };
    },
  },
  {
    key: "fee_payment", module: "withholding", name: "프리랜서·강사료 지급",
    fields: [
      payee, { key: "amount", label: "지급액 (떼기 전)", kind: "money", need: "entry" },
      {
        key: "nature", label: "소득 구분", kind: "select", need: "posting", options: [["business", "사업소득: 계속·반복해서 하는 일"], ["occasional", "기타소득: 어쩌다 한 번 하는 일"]],
        question: "받는 사람이 이 일을 계속·반복해서 하나요?",
        why: "직업적으로 되풀이하면 사업소득이라 3%(2027년부터 대부분 2%)를 떼고, 일시적인 강연 같은 것이면 기타소득이라 필요경비 60%를 뺀 금액의 20%를 뗍니다. 지방소득세는 그 10%입니다.",
      },
      { key: "incomeTax", label: "소득세", kind: "money", need: "derived" },
    ],
    build(v) {
      const a = num(v, "amount"), tax = num(v, "incomeTax"), held = tax + localTax(tax);
      return {
        lines: [{ role: "fees", amount: a }, { role: "withheld_tax", amount: -held }, { role: "cash", amount: held - a }],
        reasons: [v.nature === "business" ? "사업소득으로 보아 지급액에 원천징수세율을 곱해 뗐습니다." : tax ? "기타소득으로 보아 필요경비 60%를 뺀 금액의 20%를 뗐습니다." : "기타소득금액이 5만원 이하라 뗄 세금이 없습니다."],
      };
    },
  },
  {
    key: "withholding_payment", module: "withholding", name: "원천세·4대보험 납부",
    fields: [
      { key: "amount", label: "금액", kind: "money", need: "entry" },
      { key: "kind", label: "구분", kind: "select", need: "entry", options: [["tax", "원천세 (소득세와 지방소득세)"], ["insurance", "4대보험료"]] },
    ],
    build: (v) => ({
      lines: [{ role: v.kind === "tax" ? "withheld_tax" : "insurance_payable", amount: num(v, "amount") }, { role: "cash", amount: -num(v, "amount") }],
      reasons: ["급여를 줄 때 떼어 둔 예수금을 냈습니다. 비용은 이미 기록했습니다."],
    }),
  },
  {
    key: "owner_transfer", module: "income", name: "사업주 인출·출자",
    fields: [
      { key: "amount", label: "금액", kind: "money", need: "entry" },
      { key: "kind", label: "구분", kind: "select", need: "entry", options: [["draw", "인출: 생활비, 본인 소득세와 보험료 등"], ["contribute", "출자: 개인 돈을 사업에 넣음"]] },
    ],
    build(v) {
      const a = v.kind === "draw" ? num(v, "amount") : -num(v, "amount");
      return { lines: [{ role: "owner" as const, amount: a }, { role: "cash", amount: -a }], reasons: ["개인사업자와 사업은 한 사람이므로 급여나 비용이 아니라 자본의 증감입니다. 종합소득세도 사업의 비용이 아닙니다."] };
    },
  },
  {
    key: "inventory_count", module: "income", name: "기말재고 정리",
    fields: [
      { key: "counted", label: "남아 있는 재고의 원가", kind: "money", need: "entry" }, { key: "cost", label: "매출원가", kind: "money", need: "derived" },
    ],
    build: (v): { lines: Line[]; reasons: string[] } => ({
      lines: [{ role: "cogs", amount: num(v, "cost") }, { role: "inventory", amount: -num(v, "cost") }],
      reasons: ["장부의 재고에서 남아 있는 재고를 뺀 금액을 매출원가로 옮겼습니다."],
    }),
  },
];
