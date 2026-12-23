/**
 * Writes samples/sap-hanbit-2025.xlsx: the tagged trial balances of the sample group the way SAP might name them,
 * with a few amounts that accounting has to look at. `npm run sample` after a change to src/db/seed.ts or to the interface.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { migrate, openPglite, type Queryable } from "../src/db/client.ts";
import { answerEvent } from "../src/db/ledger.ts";
import { loadYear } from "../src/db/queries.ts";
import { CODES, SAMPLE } from "../src/db/sample-erp.ts";
import { COMPANIES, HOLDINGS, RATES, seed, YEAR } from "../src/db/seed.ts";
import { DIRECT, headingOf } from "../src/lib/erp/connection.ts";
import { sheetOf, type SheetKind } from "../src/lib/erp/spec.ts";
import { type Page, workbook } from "../src/lib/workbook.ts";

/** Accounts of the sample ERP: made up, eight digits as in SAP. account, name, account of this app, default code */
const CHART: [string, string, string, string?][] = [
  ["11000100", "보통예금", "1010"], ["12100000", "외상매출금", "1100"], ["12100900", "외상매출금 관계회사", "1100"], ["13600000", "상품·제품", "1200"], ["16100000", "종속·관계기업투자", "1300"], ["16200000", "지분증권", "1300"],
  ["14000000", "유형자산", "1400"], ["14090000", "유형자산 재평가", "1400", "A01"], ["19000000", "이연법인세자산", "1600"], ["21100000", "외상매입금", "2010"], ["21100900", "외상매입금 관계회사", "2010"],
  ["24000000", "차입금", "2100"], ["22000000", "미지급법인세", "2200"], ["22100000", "미지급법인세 (필라2)", "2210"], ["30100000", "자본금", "3010"], ["33000000", "이익잉여금", "3020"], ["33500000", "배당금", "3030"],
  ["31500000", "재평가잉여금", "3050"], ["31700000", "주식선택권", "3060"], ["41000000", "제품매출", "4010"], ["41000900", "관계회사매출", "4010"], ["70100000", "배당금수익", "4020"], ["70900000", "잡이익", "4040"],
  ["70200000", "지분증권처분이익", "4050"], ["50300000", "매출원가", "5010"], ["61100000", "급여", "5110"], ["61150000", "퇴직급여", "5110"], ["61180000", "주식보상비용", "5110"], ["64000000", "감가상각비", "5120"],
  ["65000000", "판매비와관리비", "5130"], ["65900000", "벌과금", "5130", "I07"], ["71100000", "이자비용", "5210"], ["75100000", "당기법인세비용", "5910"], ["75200000", "이연법인세비용", "5920"], ["75300000", "법인세비용 (필라2)", "5930"],
];
const pick = (target: string, partner: boolean, type: string | null) => {
  const own = CHART.filter((c) => c[2] === target).map((c) => c[0]);
  if (target === "1100" || target === "2010" || target === "4010") return own[partner ? 1 : 0];
  if (target === "1300") return own[partner ? 0 : 1];
  if (target === "1400") return own[type === "revaluation" ? 1 : 0];
  if (target === "5110") return own[type === "pension" ? 1 : type === "stock_compensation" ? 2 : 0];
  if (target === "5130") return own[type === "current_tax" ? 1 : 0];
  return own[0];
};

/** The sample group with its open questions answered the way the ERP has booked them. */
export async function booked(db: Awaited<ReturnType<typeof openPglite>>) {
  const id = async (text: string) => (await db.query<{ id: number }>("select id from business_events where description = $1", [text]))[0].id;
  await answerEvent(db, await id("대한부품 중간배당"), { security: (await db.query<{ id: number }>("select id from securities"))[0].id, source: "earnings", treatment: "partial", excluded: 900_000_000 });
  await answerEvent(db, await id("2공장 설비 교체"), { nature: "capital" });
  await answerEvent(db, await id("연말 선적분 (도착지 인도)"), { control: "no" });
}

type Out = (string | number)[];
export async function sampleRows(db: Queryable): Promise<Record<SheetKind, Out[]>> {
  const d = await loadYear(db, YEAR), code = new Map(d.entities.map((e) => [e.id, CODES[e.code]]));
  const lines = await db.query<{ entry: number; event: number | null; type: string | null; values: Record<string, number | string>; source: string; entity: number; date: string; text: string; line: number; account: string; role: string; partner: number | null; amount: number; tag: string | null }>(
    `select j.id as entry, j.event_id as event, b.type, b.payload as values, j.source, j.entity_id as entity, j.entry_date::text as date, j.description as text, l.line_no as line, l.account_code as account, a.role, l.partner_id as partner, l.amount::float8 as amount, l.p2_tag as tag
     from journal_entries j join journal_lines l on l.entry_id = j.id join accounts a on a.code = l.account_code left join business_events b on b.id = j.event_id where j.status = 'posted' order by j.entity_id, j.entry_date, j.id, l.line_no`);
  const sums = new Map<string, { opening: number; closing: number; base: number | null }>(), whole = new Map<string, number>();
  // One row for each account, trading partner, tag and rate; amounts with a tag amount stand apart from those without.
  const add = (company: string, account: string, partner: string, [p2, base, rate]: [string, string, string], amount: number, opening = false) => {
    const key = [company, account, partner, p2, rate, base === "" ? "" : "sized"].join("|"), sum = sums.get(key) ?? { opening: 0, closing: 0, base: null };
    sums.set(key, { opening: sum.opening + (opening ? amount : 0), closing: sum.closing + amount, base: base === "" ? sum.base : (sum.base ?? 0) + Number(base) });
    whole.set(`${company}|${account}`, (whole.get(`${company}|${account}`) ?? 0) + amount);
  };
  for (const l of lines) {
    const opening = l.source === "opening";
    add(code.get(l.entity)!, pick(l.account, l.partner !== null, l.type), l.partner === null ? "" : code.get(l.partner)!, opening ? ["", "", ""] : tagging(l), l.amount, opening);
  }
  /** The tags the ERP has put on the amount. Two are left open on purpose: 중간배당 and the deferred tax without a rate. */
  function tagging(l: (typeof lines)[number]): [string, string, string] {
    if (l.role === "payroll") return l.type === "pension" ? ["I10 W01", String(l.values.contribution), ""] : l.type === "stock_compensation" ? ["I12 W01", String(l.values.deduction), ""] : ["W01", "", ""];
    if (l.role === "dividend_income") return l.text === "대한부품 결산배당" ? ["I02", String(-Number(l.values.excluded)), ""] : ["", "", ""];
    if (l.role === "investment_gain") return [l.values.treatment === "excluded" ? "I03" : "N00", "", ""];
    if (l.role === "current_tax") return [l.partner === null ? "" : "T03", "", ""];
    if (l.role === "deferred_tax") return ["D00", "", ""];
    if (l.role === "oci") return l.type === "revaluation" ? ["I04", "", ""] : ["T17", "", String(l.values.rate)];
    return ["", "", ""];
  }
  // A value nobody has connected with a tag, and an expense the extract by tag has missed: only the check knows it.
  add(CODES.PHIL, "61100000", "", ["W09", "", ""], 3e6); add(CODES.PHIL, "11000100", "", ["", "", ""], -3e6);
  for (const [account, amount] of [["65000000", 90e6], ["11000100", -90e6]] as const) whole.set(`${CODES.HQ}|${account}`, (whole.get(`${CODES.HQ}|${account}`) ?? 0) + amount);
  const name = (account: string) => CHART.find((c) => c[0] === account)![1], round = (x: number) => Math.round(x * 100) / 100;
  return {
    companies: COMPANIES.map(([c, name, country, currency, controller, employees, flag]) => {
      const h = HOLDINGS.find((x) => x[1] === c);
      return [CODES[c], CODES[c], name, country, currency, "", controller ? CODES[controller] : "", h ? CODES[h[0]] : "", h ? h[2] * 100 : "", h ? h[3] : "", h ? h[4] : "", h ? h[5] : "", flag === "is_upe" ? "UPE" : flag === "equity_method" ? "EQUITY" : "", employees];
    }),
    rates: RATES.map(([currency, average, closing]) => [YEAR, currency, average, closing]),
    accounts: CHART.map(([account, name, target, p2]) => ["", account, name, target, p2 ?? ""]),
    balances: [...sums].map(([key, s]) => { const [company, account, partner, p2, rate] = key.split("|"); return [company, YEAR, account, partner, p2, round(s.opening), round(s.closing), s.base === null ? "" : round(s.base), rate, name(account)]; }),
    check: [...whole].map(([key, amount]) => { const [company, account] = key.split("|"); return [company, YEAR, account, round(amount), name(account)]; }),
  };
}

if (process.argv[1]?.endsWith("erp-sample.ts")) {
  const db = await openPglite();
  await migrate(db);
  await seed(db);
  await booked(db);
  const rows = await sampleRows(db);
  const pages = (Object.keys(rows) as SheetKind[]).map((kind): Page => {
    const s = sheetOf(kind);
    return { name: s.name, raw: true, widths: s.columns.map((c) => Math.max(12, c.label.length * 2 + 2)), sticky: 2, lines: [{ cells: s.columns.map((c) => headingOf(kind, c, { ...DIRECT, preset: "sap" })), style: "head" }, { cells: s.columns.map((c) => c.label), style: "note" }, ...rows[kind].map((cells) => ({ cells }))] };
  });
  mkdirSync("samples", { recursive: true });
  writeFileSync(`samples/${SAMPLE}`, await workbook([{ name: "읽어 주세요", widths: [100], lines: ["SAP에서 뽑았다고 가정한 샘플입니다. 회사, 계정, 금액, 환율은 모두 지어낸 값입니다.", "태그가 없거나 모르는 태그인 금액, 태그가 겹친 금액, 태그로 나누면서 빠진 금액을 일부러 넣었습니다."].map((x) => ({ cells: [x] })) }, ...pages]));
  console.log(Object.entries(rows).map(([k, v]) => `${k} ${v.length}`).join(", "));
  await db.close();
}
