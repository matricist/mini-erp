/**
 * Writes samples/sap-hanbit-2025.xlsx: the entries of the sample group in the form of the ERP interface, with a few
 * documents that do not fit it. `npm run sample` after a change to src/db/seed.ts or to the interface.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { migrate, openPglite, type Queryable } from "../src/db/client.ts";
import { answerEvent } from "../src/db/ledger.ts";
import { judgeHoldings, loadYear } from "../src/db/queries.ts";
import { CODES, SAMPLE } from "../src/db/sample-erp.ts";
import { COMPANIES, HOLDINGS, RATES, seed, YEAR } from "../src/db/seed.ts";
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
  await answerEvent(db, await id("대한부품 중간배당"), { security: (await db.query<{ id: number }>("select id from securities"))[0].id, source: "earnings" });
  await answerEvent(db, await id("2공장 설비 교체"), { nature: "capital" });
  await answerEvent(db, await id("연말 선적분 (도착지 인도)"), { control: "no" });
}

type Out = (string | number)[];
export async function sampleRows(db: Queryable): Promise<Record<SheetKind, Out[]>> {
  const d = await loadYear(db, YEAR), code = new Map(d.entities.map((e) => [e.id, CODES[e.code]])), holdings = new Map(judgeHoldings(d).map((h) => [h.eventId, h]));
  const lines = await db.query<{ entry: number; event: number | null; type: string | null; values: Record<string, number>; source: string; entity: number; date: string; text: string; line: number; account: string; role: string; partner: number | null; amount: number; tag: string | null }>(
    `select j.id as entry, j.event_id as event, b.type, b.payload as values, j.source, j.entity_id as entity, j.entry_date::text as date, j.description as text, l.line_no as line, l.account_code as account, a.role, l.partner_id as partner, l.amount::float8 as amount, l.p2_tag as tag
     from journal_entries j join journal_lines l on l.entry_id = j.id join accounts a on a.code = l.account_code left join business_events b on b.id = j.event_id where j.status = 'posted' order by j.entity_id, j.entry_date, j.id, l.line_no`);
  const journals: Out[] = [], sums = new Map<string, { opening: number; closing: number }>(), numbers = new Map<number, string>(), next = new Map<number, number>();
  for (const l of lines) {
    const account = pick(l.account, l.partner !== null, l.type), partner = l.partner === null ? "" : code.get(l.partner)!, key = [code.get(l.entity), account, partner].join("|"), sum = sums.get(key) ?? { opening: 0, closing: 0 };
    sums.set(key, sum);
    sum.closing += l.amount;
    if (l.source === "opening") { sum.opening += l.amount; continue; }
    if (!numbers.has(l.entry)) { next.set(l.entity, (next.get(l.entity) ?? 1900000000) + 1); numbers.set(l.entry, String(next.get(l.entity))); }
    const [p2, base, rate] = tagging(l);
    journals.push(["0L", code.get(l.entity)!, YEAR, numbers.get(l.entry)!, l.line, l.date.replaceAll("-", ""), account, partner, l.amount, d.entities.find((e) => e.id === l.entity)!.currency, l.text, "", p2, base, rate]);
  }
  /** What accounting would have put on the line. Two are left open on purpose: 중간배당 and the deferred tax without a rate. */
  function tagging(l: (typeof lines)[number]): [string, string, string] {
    const h = l.event === null ? undefined : holdings.get(l.event);
    if (l.role === "payroll") return l.type === "pension" ? ["I10", String(l.values.contribution), ""] : l.type === "stock_compensation" ? ["I12", String(l.values.deduction), ""] : ["W01", "", ""];
    if (l.role === "dividend_income") return h && l.text === "대한부품 결산배당" ? (h.judgement.excluded === 1 ? ["I02", "", ""] : ["I02", String(Math.round(l.amount * h.judgement.excluded * 100) / 100), ""]) : ["", "", ""];
    if (l.role === "investment_gain") return [h?.judgement.major ? "I03" : "N00", "", ""];
    if (l.role === "current_tax") return [l.partner === null ? "T01" : "T03", "", ""];
    if (l.role === "deferred_tax") return ["D00", "", ""];
    if (l.role === "oci") return l.type === "revaluation" ? ["I04", "", ""] : ["T17", "", String(l.values.rate)];
    return ["", "", ""];
  }
  // Documents that do not fit the interface. The trial balance knows them, so the check of the balances shows them too.
  const odd = (company: string, doc: string, day: string, currency: string, rows: [account: string, partner: string, amount: number, text: string, code?: string][]) => rows.forEach(([account, partner, amount, text, p2], i) => {
    journals.push(["0L", CODES[company], YEAR, doc, i + 1, `${YEAR}${day}`, account, partner, amount, currency, text, "", p2 ?? "", "", ""]);
    const key = [CODES[company], account, partner].join("|"), sum = sums.get(key) ?? { opening: 0, closing: 0 };
    sums.set(key, { ...sum, closing: sum.closing + amount });
  });
  odd("ELEC", "1900000901", "1130", "KRW", [["65500000", "", 180e6, "신제품 전시회"], ["11000100", "", -180e6, "신제품 전시회"]]);
  odd("USA", "1900000902", "1118", "USD", [["65000000", "7700", 25_000, "창고 이용료"], ["11000100", "", -25_000, "창고 이용료"]]);
  odd("ASIA", "1900000903", "1005", "USD", [["65000000", "", 40_000, "법률 자문료"], ["11000100", "", -40_000, "법률 자문료"]]);
  odd("PHIL", "1900000904", "0815", "PHP", [["61100000", "", 3e6, "8월 특별상여", "W09"], ["11000100", "", -3e6, "8월 특별상여"]]);
  odd("HQ", "1900000905", "0710", "KRW", [["65000000", "", 90e6, "임차료"], ["11000100", "", -90e6, "임차료"]]);
  journals.pop(); // the extract lost the last line
  const round = (x: number) => Math.round(x * 100) / 100;
  return {
    companies: COMPANIES.map(([c, name, country, currency, controller, employees, flag]) => {
      const h = HOLDINGS.find((x) => x[1] === c);
      return [CODES[c], CODES[c], name, country, currency, "", controller ? CODES[controller] : "", h ? CODES[h[0]] : "", h ? h[2] * 100 : "", h ? h[3] : "", h ? h[4] : "", h ? h[5] : "", flag === "is_upe" ? "UPE" : flag === "equity_method" ? "EQUITY" : "", employees];
    }),
    rates: RATES.map(([currency, average, closing]) => [YEAR, currency, average, closing]),
    accounts: CHART.map(([account, name, target, p2]) => ["", account, name, target, p2 ?? ""]),
    balances: [...sums].map(([key, s]) => { const [company, account, partner] = key.split("|"); return [company, YEAR, account, partner, round(s.opening), round(s.closing), account === "65500000" ? "전시·행사비" : CHART.find((c) => c[0] === account)![1]]; }),
    journals,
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
    return { name: s.name, raw: true, widths: s.columns.map((c) => Math.max(12, c.label.length * 2 + 2)), sticky: 2, lines: [{ cells: s.columns.map((c) => c.field), style: "head" }, { cells: s.columns.map((c) => c.label), style: "note" }, ...rows[kind].map((cells) => ({ cells }))] };
  });
  mkdirSync("samples", { recursive: true });
  writeFileSync(`samples/${SAMPLE}`, await workbook([{ name: "읽어 주세요", widths: [100], lines: ["SAP에서 뽑았다고 가정한 샘플입니다. 회사, 계정, 금액, 환율은 모두 지어낸 값입니다.", "규격에 맞지 않는 전표 몇 건을 일부러 넣었습니다."].map((x) => ({ cells: [x] })) }, ...pages]));
  console.log(Object.entries(rows).map(([k, v]) => `${k} ${v.length}`).join(", "));
  await db.close();
}
