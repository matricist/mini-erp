/** The sample sole proprietor: a snack bar, one year. Every name and amount is made up. */
import type { Values } from "../lib/events/types.ts";
import type { Database } from "./client.ts";
import { fileVatReturn, insertEntry, recordEvent } from "./ledger.ts";
import { INDIVIDUAL_STARTER } from "../lib/events/types.ts";
import { startCompany } from "./start.ts";
import { addCounterparty, addPayee, listCounterparties, listPayees, writeProfile } from "./tax.ts";
import { NO_EXTRAS } from "../lib/tax/vat.ts";

const YEAR = 2026;
type E = [type: string, date: string, description: string, values: Values, who?: string];

const month = (m: number): E[] => {
  const d = (day: number) => `${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`, end = new Date(YEAR, m, 0).getDate(), busy = [9, 9, 10, 10, 11, 11, 10, 9, 10, 11, 11, 12][m - 1];
  return [
    ["vat_purchase", d(5), `${m}월 채소와 쌀`, { amount: 1_800_000 + 30_000 * m, evidence: "exempt_invoice", settlement: "cash", item: "agri" }, "푸른농산"],
    ["vat_purchase", d(6), `${m}월 떡과 어묵`, { amount: 1_500_000, evidence: "tax_invoice", settlement: "cash", item: "inventory", deduct: "yes" }, "한솔식품"],
    ["vat_purchase", d(10), `${m}월 임차료`, { amount: 1_200_000, evidence: "tax_invoice", settlement: "cash", item: "rent", deduct: "yes" }, "대성빌딩"],
    ["vat_purchase", d(20), `${m}월 전기·가스·통신`, { amount: 420_000, evidence: "card", settlement: "cash", item: "utilities", deduct: "yes" }],
    ["salary_payment", d(25), `${m}월 급여`, { amount: 2_300_000, nontaxable: 200_000 }, "김하늘"],
    ["vat_sale", d(end), `${m}월 카드 매출`, { amount: busy * 1_000_000, evidence: "card", settlement: "cash", supplied: "yes" }],
    ["vat_sale", d(end), `${m}월 현금영수증 매출`, { amount: busy * 150_000, evidence: "cash_receipt", settlement: "cash", supplied: "yes" }],
  ];
};
const EVENTS: E[] = [
  ...Array.from({ length: 12 }, (_, i) => month(i + 1)).flat(),
  ["vat_purchase", "02-12", "튀김기 구입", { amount: 3_000_000, evidence: "tax_invoice", settlement: "cash", item: "asset", deduct: "yes" }, "주방나라"],
  ["vat_purchase", "03-18", "거래처 식사 접대", { amount: 150_000, evidence: "card", settlement: "cash", item: "entertainment" }],
  ["vat_purchase", "05-02", "승용차 주유", { amount: 80_000, evidence: "card", settlement: "cash", item: "vehicle", deduct: "car" }],
  ["daily_wage", "05-05", "어린이날 보조", { amount: 200_000, days: 2 }, "이바다"],
  ["fee_payment", "06-10", "메뉴판 디자인", { amount: 500_000, nature: "business" }, "박노을"],
  ["vat_sale", "06-20", "단체 도시락", { amount: 2_000_000, evidence: "tax_invoice", settlement: "credit", supplied: "yes" }, "한마음학원"],
  ["vat_payment", "10-20", "2기 예정고지 납부", { amount: 500_000, kind: "notice" }],
  // Left open on purpose: the judgement list of the sample.
  ["fee_payment", "11-15", "위생 교육 강사료", { amount: 300_000 }, "최가람"],
  ["vat_purchase", "12-03", "마트 카드 결제", { amount: 230_000, evidence: "card", settlement: "credit" }],
  ["owner_transfer", "12-20", "생활비 인출", { amount: 12_000_000, kind: "draw" }],
];

export async function seedSole(db: Database): Promise<boolean> {
  if ((await db.query("select 1 from settings")).length) return false;
  let entity = 0;
  await startCompany(db, { name: "샘플 분식", jurisdiction: "KR", currency: "KRW", year: YEAR, legalForm: "individual", modules: [...INDIVIDUAL_STARTER] }, async (tx, id) => {
    entity = id;
    await writeProfile(tx, id, YEAR, { regime: "general", industry: "restaurant", consumer: true, priorSales: 98_000_000, efile: true, licensed: false, halfYearly: false });
    for (const name of ["푸른농산", "한솔식품", "대성빌딩", "주방나라", "한마음학원"]) await addCounterparty(tx, id, name, "");
    const person = { family: 1, children: 0, ratio: 100, pension: false, health: false, employment: false, keepsRate: false };
    await addPayee(tx, id, { ...person, name: "김하늘", kind: "employee", pension: true, health: true, employment: true });
    await addPayee(tx, id, { ...person, name: "이바다", kind: "daily", employment: true });
    for (const name of ["박노을", "최가람"]) await addPayee(tx, id, { ...person, name, kind: "service" });
    const names = new Map([...(await listCounterparties(tx, id)), ...(await listPayees(tx, id)).map((p) => ({ ...p, name: `@${p.name}` }))].map((x) => [x.name, x.id]));
    await insertEntry(tx, {
      entityId: id, year: YEAR, date: `${YEAR}-01-01`, description: "기초잔액", source: "opening",
      lines: [{ account: "1010", amount: 15_000_000 }, { account: "1200", amount: 800_000 }, { account: "1400", amount: 12_000_000 }, { account: "3010", amount: -27_800_000 }],
    }, true);
    const inner: Database = { ...db, query: tx.query, transaction: (run) => run(tx) };
    const record = ([type, day, description, values, who]: E) => recordEvent(inner, {
      type, entityId: id, date: `${YEAR}-${day}`, description, values: { ...values, ...(who && (names.has(`@${who}`) ? { payee: names.get(`@${who}`)! } : { counterparty: names.get(who)! })) },
    });
    const early = (e: E) => e[1] <= "06-30";
    for (const e of EVENTS.filter(early)) await record(e);
    await fileVatReturn(inner, id, YEAR, 1, NO_EXTRAS);
    for (const e of EVENTS.filter((x) => !early(x))) await record(e);
    await record(["depreciation", "12-31", "튀김기와 인테리어 감가상각", { amount: 2_600_000 }]);
    await record(["inventory_count", "12-31", "기말재고", { counted: 900_000 }]);
    await tx.query("insert into income_tax_inputs (entity_id, fiscal_year, answers) values ($1, $2, $3::text::jsonb)",
      [id, YEAR, JSON.stringify({ family: 3, children: 1, pension: 2_400_000, umbrella: 3_000_000 })]);
  });
  return entity > 0;
}
