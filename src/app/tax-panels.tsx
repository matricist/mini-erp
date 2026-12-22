import Link from "next/link";
import { notFound } from "next/navigation";
import { database } from "../db/client.ts";
import { type Counterparty, findProfile, type Payee, type PayeeKind } from "../db/tax.ts";
import { bookFields } from "../lib/events/books.ts";
import { eventType } from "../lib/events/rules.ts";
import type { ModuleKey, Values } from "../lib/events/types.ts";
import type { ReturnLine } from "../lib/tax/vat.ts";
import { createEvent } from "./actions.ts";
import { alone, company, companyPath, currentYear, events, modulesOf } from "./data.ts";
import { EventForm, type Lists } from "./forms.tsx";
import { money } from "./ui.tsx";

/** The company of a tax screen, or not found where the module does not apply or is off. */
export async function taxCompany(params: Promise<{ code: string }>, module?: ModuleKey) {
  const c = await company(params);
  if (c.legalForm !== "individual" || (module && !(await modulesOf(c.id)).includes(module))) notFound();
  const year = await currentYear();
  return { c, base: companyPath(c), year, db: await database(), profile: await findProfile(await database(), c.id, year) };
}
export const ProfileFirst = ({ base }: { base: string }) => <p className="note">먼저 <Link href={`${base}/tax-settings`}>세무 기준</Link>에서 과세 유형과 업종을 정해 주세요. 세금 계산이 이 값에 따라 달라집니다.</p>;

export async function EntryPanel({ types, current, href, entityId, year, lists, children }: { types: string[]; current: string; href: string; entityId: number; year: number; lists?: Lists; children?: React.ReactNode }) {
  const type = eventType(current), solo = await alone();
  return (
    <section className="card">
      <div className="row" style={{ marginBottom: 16 }}>
        {types.map((t) => <Link key={t} className={`button ${t === current ? "" : "plain"}`} href={`${href}&type=${t}`}>{eventType(t).name}</Link>)}
        {children}
      </div>
      <EventForm key={current} action={createEvent} year={year} entityId={entityId} lists={lists} companies={[]}
        type={{ key: type.key, name: type.name, fields: (solo ? bookFields(type) : type.fields).map(({ when: _, ...f }) => f) }} />
    </section>
  );
}

export const recorded = async (entityId: number, types: string[]) => (await events(`and b.entity_id = $2 and b.type in (${types.map((_, i) => `$${i + 3}`).join(", ")})`, [entityId, ...types])).sort((a, b) => b.date.localeCompare(a.date));

/** The label of the chosen option. */
export const chosen = (type: string, key: string, v: Values) => eventType(type).fields.find((f) => f.key === key)?.options?.find(([k]) => k === v[key])?.[1];
const KIND: Record<string, PayeeKind> = { salary_payment: "employee", daily_wage: "daily", fee_payment: "service" };
export const listsFor = (type: string, counterparties: Counterparty[], payees: Payee[]): Lists => ({ counterparty: counterparties, payee: payees.filter((p) => p.kind === KIND[type]) });

const won = (x: number) => (Math.round(x) === 0 ? "0" : money(Math.round(x)));
export function ReturnTable({ lines, numbered }: { lines: ReturnLine[]; numbered: boolean }) {
  return (
    <div className="scroll"><table>
      <thead><tr>{numbered && <th>번호</th>}<th>항목</th><th className="n">금액</th><th className="n">세액</th></tr></thead>
      <tbody>{lines.map((l) => (
        <tr key={l.label} className={l.total ? "sum" : undefined}>{numbered && <td className="name soft">{l.no && `(${l.no})`}</td>}<td>{l.label}</td><td className="n">{l.base === null ? "" : won(l.base)}</td><td className="n">{l.tax === null ? "" : won(l.tax)}</td></tr>
      ))}</tbody>
    </table></div>
  );
}
