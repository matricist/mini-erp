/**
 * 부가가치세 신고 금액. 줄 번호는 일반과세자 신고서(부가가치세법 시행규칙 별지 21호서식)의 번호다.
 * 2026년에 끝나는 과세기간을 기준으로 확인했고, 해마다 바뀌는 값은 아래 함수에 연도별로 적는다.
 */
import type { Values } from "../events/types.ts";
import { INDUSTRIES, type Industry, type Profile, won } from "./profile.ts";

export type Period = 0 | 1 | 2;
export const PERIODS: Record<Period, string> = { 0: "1월~12월", 1: "1기 (1월~6월)", 2: "2기 (7월~12월)" };
export const periodsOf = (p: Profile): Period[] => (p.regime === "general" ? [1, 2] : p.regime === "simplified" ? [0] : []);
export const periodOf = (p: Profile, date: string): Period => (p.regime === "simplified" ? 0 : Number(date.slice(5, 7)) <= 6 ? 1 : 2);
export const inPeriod = (period: Period, date: string) => period === 0 || (Number(date.slice(5, 7)) <= 6) === (period === 1);
export const lastDay = (year: number, period: Period) => (period === 1 ? `${year}-06-30` : `${year}-12-31`);
/** 과세기간이 끝난 뒤 25일 이내. 휴일이면 다음 영업일로 늦춰진다. */
export const dueDay = (year: number, period: Period) => (period === 1 ? `${year}년 7월 25일` : `${year + 1}년 1월 25일`);

const TAXED_SALE = new Set(["tax_invoice", "card", "cash_receipt", "other"]);
/** Receipts that carry input tax. */
export const DEDUCTIBLE = new Set(["tax_invoice", "card", "cash_receipt"]);
/** The tax of a sale or a purchase: what was typed, or 10% where the transaction bears it. */
export function vatOf(kind: "sale" | "purchase", v: Values): number {
  const bears = kind === "sale" ? v.regime === "general" && TAXED_SALE.has(String(v.evidence)) : DEDUCTIBLE.has(String(v.evidence)) && v.item !== "agri";
  if (!bears) return 0;
  return v.vat === undefined || v.vat === null || v.vat === "" ? won(Number(v.amount) * 0.1) : Number(v.vat);
}

export interface Document {
  kind: "sale" | "purchase";
  date: string;
  values: Values;
}
export interface Extras {
  /** 대손세액 */ badDebt: number;
  /** 그 밖의 경감·공제세액 */ otherCredit: number;
  /** 가산세 */ penalty: number;
}
export const NO_EXTRAS: Extras = { badDebt: 0, otherCredit: 0, penalty: 0 };

/** 신용카드매출전표 등 발행세액공제 (부가가치세법 46조). 1.3%와 1,000만원은 2026년 12월 2일 국회 통과로 2027년 말까지 연장되었다. */
export const cardCreditRule = (year: number) => (year <= 2027 ? { rate: 0.013, cap: 10_000_000 } : { rate: 0.01, cap: 5_000_000 });
/** 전자신고세액공제. 2026년 2월 개정으로 1만원에서 5천원이 되었다. */
export const vatEfileCredit = (year: number) => (year >= 2026 ? 5_000 : 10_000);

/** 의제매입세액 공제율과 한도 (부가가치세법 42조, 시행령 84조), 개인사업자. `base`는 과세기간의 과세표준. */
export function deemedRule(industry: Industry, base: number, year: number) {
  const M = 1e6;
  const [over, under] = {
    restaurant: base <= 200 * M && year <= 2028 ? [9, 109] : [8, 108], bakery: [6, 106], manufacturing: [4, 104], other: [2, 102],
  }[industry.deemed];
  const limit = year > 2027 ? (base <= 200 * M ? 0.5 : 0.4)
    : industry.deemed === "restaurant" ? (base <= 100 * M ? 0.75 : base <= 200 * M ? 0.7 : 0.6)
    : base <= 200 * M ? 0.65 : 0.55;
  return { over, under, limit };
}

export interface ReturnLine { no: string; label: string; base: number | null; tax: number | null; total?: boolean }
export interface VatReturn {
  lines: ReturnLine[];
  /** Amounts that the closing entry of the period needs. */
  output: number;
  inputBooked: number;
  commonDenied: number;
  deemed: number;
  cardCredit: number;
  credits: number;
  notice: number;
  penalty: number;
  badDebt: number;
  /** 납부할 세액. Negative: 환급받을 세액. */
  due: number;
  notes: string[];
}

interface Input {
  profile: Profile; year: number; documents: Document[]; extras: Extras;
  /** 예정고지로 이미 낸 세액 */ notice: number;
  /** 같은 해 앞선 과세기간에 받은 카드 발행공제 */ cardCreditUsed: number;
}

export const vatReturn = (x: Input): VatReturn => (x.profile.regime === "simplified" ? simplified(x) : general(x));

const sums = (all: Document[], kind: Document["kind"]) => {
  const own = all.filter((d) => d.kind === kind);
  return (test: (v: Values) => boolean) => own.filter((d) => test(d.values)).reduce((s, d) => ({ base: s.base + Number(d.values.amount), tax: s.tax + vatOf(kind, d.values) }), { base: 0, tax: 0 });
};
const is = (...keys: string[]) => (v: Values) => keys.includes(String(v.evidence));

function cardCredit(x: Input, cardSales: number, room: number) {
  const rule = cardCreditRule(x.year);
  // 직전 연도 공급가액 10억원 초과 사업자는 제외한다.
  if (!x.profile.consumer || x.profile.priorSales > 1_000_000_000) return 0;
  return Math.max(0, Math.min(won(cardSales * rule.rate), rule.cap - x.cardCreditUsed, room));
}

function general(x: Input): VatReturn {
  const sale = sums(x.documents, "sale"), buy = sums(x.documents, "purchase"), notes: string[] = [], industry: Industry = INDUSTRIES[x.profile.industry];
  const invoice = sale(is("tax_invoice")), card = sale(is("card", "cash_receipt")), other = sale(is("other"));
  const zeroInvoice = sale(is("zero_invoice")), zeroOther = sale(is("zero_other")), exempt = sale(is("exempt"));
  const taxable = invoice.base + card.base + other.base + zeroInvoice.base + zeroOther.base;
  const output = invoice.tax + card.tax + other.tax;

  const goods = buy((v) => v.evidence === "tax_invoice" && v.item !== "asset"), assets = buy((v) => v.evidence === "tax_invoice" && v.item === "asset");
  // Card slips without a right to deduct are not listed at all; tax invoices are listed and then taken out.
  const allowed = (v: Values) => v.deduct === "yes" || v.deduct === "common";
  const cardGoods = buy((v) => is("card", "cash_receipt")(v) && v.item !== "asset" && allowed(v)), cardAssets = buy((v) => is("card", "cash_receipt")(v) && v.item === "asset" && allowed(v));
  const denied = buy((v) => v.evidence === "tax_invoice" && !allowed(v));

  const common = buy((v) => v.deduct === "common" && DEDUCTIBLE.has(String(v.evidence)));
  const share = taxable + exempt.base > 0 ? exempt.base / (taxable + exempt.base) : 0;
  // 안분을 생략하는 경우 (부가가치세법 시행령 81조 2항)
  const small = common.tax < 50_000 || (share < 0.05 && common.tax < 5_000_000);
  const commonDenied = small ? 0 : won(common.tax * share);
  if (common.tax > 0) notes.push(small ? "공통매입세액이 적어 안분하지 않고 모두 공제했습니다." : `공통매입세액 중 면세 비율 ${(share * 100).toFixed(1)}%는 공제하지 않습니다.`);

  const agri = buy((v) => v.item === "agri" && v.evidence !== "none");
  const rule = deemedRule(industry, taxable, x.year), ratio = rule.over / rule.under;
  const deemed = won(Math.min(agri.base, taxable * rule.limit) * ratio);
  if (agri.base > taxable * rule.limit) notes.push(`의제매입세액은 과세표준의 ${rule.limit * 100}%까지만 공제합니다.`);

  const lost = Math.min(x.extras.badDebt, output);
  const extraIn = cardGoods.tax + cardAssets.tax + deemed, listed = goods.tax + assets.tax + extraIn, out = denied.tax + commonDenied;
  const net = output - lost - (listed - out);
  const efile = x.profile.efile ? vatEfileCredit(x.year) : 0;
  const slips = cardCredit(x, card.base + card.tax, Math.max(0, net - efile - x.extras.otherCredit));
  const credits = efile + x.extras.otherCredit + slips;
  if (x.profile.consumer && x.profile.priorSales > 1e9) notes.push("직전 연도 공급가액이 10억원을 넘어 신용카드 발행공제를 받을 수 없습니다.");
  const due = net - credits - x.notice + x.extras.penalty;
  const line = (no: string, label: string, base: number | null, tax: number | null, total = false): ReturnLine => ({ no, label, base, tax, total });
  return {
    output, inputBooked: listed - deemed - denied.tax, commonDenied, deemed, cardCredit: slips, credits, notice: x.notice, penalty: x.extras.penalty, badDebt: lost, due, notes,
    lines: [
      line("1", "과세 세금계산서 발급분", invoice.base, invoice.tax), line("3", "과세 신용카드·현금영수증 발행분", card.base, card.tax), line("4", "과세 기타", other.base, other.tax),
      line("5", "영세율 세금계산서 발급분", zeroInvoice.base, 0), line("6", "영세율 기타", zeroOther.base, 0), line("8", "대손세액 가감", null, -lost),
      line("9", "매출세액 합계", taxable, output - lost, true),
      line("10", "세금계산서 수취분 일반 매입", goods.base, goods.tax), line("11", "세금계산서 수취분 고정자산 매입", assets.base, assets.tax),
      line("14", "그 밖의 공제매입세액", cardGoods.base + cardAssets.base + agri.base, extraIn),
      line("41", "신용카드 등 수령분 일반 매입", cardGoods.base, cardGoods.tax), line("42", "신용카드 등 수령분 고정자산 매입", cardAssets.base, cardAssets.tax), line("43", `의제매입세액 (${rule.over}/${rule.under})`, agri.base, deemed),
      line("16", "공제받지 못할 매입세액", denied.base, out), line("17", "매입세액 차감계", null, listed - out, true),
      line("", net >= 0 ? "납부세액" : "환급세액", null, net, true),
      line("18", "그 밖의 경감·공제세액 (전자신고 포함)", null, efile + x.extras.otherCredit), line("19", "신용카드매출전표 등 발행공제", card.base + card.tax, slips),
      line("22", "예정고지세액", null, x.notice), line("26", "가산세액", null, x.extras.penalty),
      line("27", due >= 0 ? "차감하여 납부할 세액" : "환급받을 세액", null, due, true),
      line("", "면세 매출 (면세사업 수입금액)", exempt.base, null),
    ],
  };
}

/** 간이과세자: 공급대가에 업종별 부가가치율과 10%를 곱하고, 받은 세금계산서 등은 공급대가의 0.5%를 뺀다 (부가가치세법 63조). */
function simplified(x: Input): VatReturn {
  const ratio = INDUSTRIES[x.profile.industry].valueAdded;
  if (ratio === null) throw new Error("이 업종은 간이과세자가 될 수 없습니다. 세무 기준을 확인해 주세요.");
  const sale = sums(x.documents, "sale"), buy = sums(x.documents, "purchase"), notes: string[] = [];
  const taxed = sale((v) => TAXED_SALE.has(String(v.evidence))), zero = sale(is("zero_invoice", "zero_other")), card = sale(is("card", "cash_receipt")), exempt = sale(is("exempt"));
  const allowed = buy((v) => DEDUCTIBLE.has(String(v.evidence)) && v.item !== "agri" && vatOf("purchase", v) > 0 && v.deduct === "yes");
  const output = won(taxed.base * ratio * 0.1), received = Math.min(output, won((allowed.base + allowed.tax) * 0.005));
  let left = output - received;
  const efile = x.profile.efile ? Math.min(left, vatEfileCredit(x.year)) : 0; left -= efile;
  const extra = Math.min(left, x.extras.otherCredit); left -= extra;
  const slips = cardCredit(x, card.base, left); left -= slips;
  // 납부의무 면제 (부가가치세법 69조). 연중에 개업했으면 1년으로 환산해 판단한다.
  const free = taxed.base + zero.base < 48_000_000;
  if (free) notes.push("공급대가가 4,800만원보다 적어 납부할 세액이 없습니다. 신고는 해야 합니다. 올해 개업했다면 1년으로 환산한 금액으로 다시 판단해야 합니다.");
  if (free) left = 0;
  const credits = output - left, due = left - x.notice + x.extras.penalty;
  const line = (label: string, base: number | null, tax: number | null, total = false): ReturnLine => ({ no: "", label, base, tax, total });
  return {
    output, inputBooked: 0, commonDenied: 0, deemed: 0, cardCredit: free ? 0 : slips, credits, notice: x.notice, penalty: x.extras.penalty, badDebt: 0, due, notes,
    lines: [
      line(`과세분 공급대가 × ${ratio * 100}% × 10%`, taxed.base, output), line("영세율 적용분", zero.base, 0), line("매출세액 합계", taxed.base + zero.base, output, true),
      line("매입세금계산서 등 수취세액공제 (공급대가 × 0.5%)", allowed.base + allowed.tax, received), line("전자신고 등 그 밖의 공제", null, efile + extra), line("신용카드매출전표 등 발행공제", card.base, slips),
      ...(free ? [line("납부의무 면제", null, output - received - efile - extra - slips)] : []),
      line("예정부과세액", null, x.notice), line("가산세액", null, x.extras.penalty), line(due >= 0 ? "차감하여 납부할 세액" : "환급받을 세액", null, due, true),
      line("면세 매출 (면세사업 수입금액)", exempt.base, null),
    ],
  };
}
