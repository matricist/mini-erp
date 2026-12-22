import "server-only";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { eventType } from "../lib/events/rules.ts";
import { modulesFor, type ModuleKey } from "../lib/events/types.ts";
import type { ItemCode } from "../lib/pillar2/items.ts";
import { database } from "../db/client.ts";
import { consolidation, loadWithCarry, loadYear, missingRates as ratesMissing, pillar2 } from "../db/queries.ts";
import { listYears } from "../db/years.ts";

/** False until the first screen has opened the books. */
export const started = cache(async () => (await (await database()).query("select 1 from settings")).length > 0);
export const years = cache(async () => listYears(await database()));
/** The year being looked at: the one chosen in the side bar, otherwise the latest. */
export const YEAR_COOKIE = "year";
export const currentYear = cache(async () => {
  const all = await years();
  if (!all.length) redirect("/");
  const chosen = Number((await cookies()).get(YEAR_COOKIE)?.value);
  return all.find((y) => y.year === chosen)?.year ?? all[all.length - 1].year;
});
export const yearData = cache(async () => loadYear(await database(), await currentYear()));
export const missingRates = cache(async () => ratesMissing(await yearData()));
async function ratesFirst() {
  if ((await missingRates()).length) redirect("/group/settings?tab=rates");
}
export const consolidated = cache(async () => { await ratesFirst(); return consolidation(await yearData()); });
/** The year with what the earlier years leave to its Pillar Two calculation. */
export const carriedData = cache(async () => loadWithCarry(await database(), await currentYear()));
export const minimumTax = cache(async () => { await ratesFirst(); return pillar2(await carriedData()); });

/** One company and no group: consolidation and Pillar Two stay out of sight. */
export const alone = cache(async () => (await yearData()).entities.length === 1);

/** Whether the screens of a company can show what becomes of its entries in the group. */
export const inGroup = cache(async () => !(await alone()) && (await missingRates()).length === 0);

/** The company named in the address. */
export async function company(params: Promise<{ code: string }>) {
  const code = decodeURIComponent((await params).code);
  return (await yearData()).entities.find((e) => e.code === code) ?? notFound();
}
/** The modules a company has turned on. */
export const modulesOf = cache(async (entityId: number): Promise<ModuleKey[]> => {
  const off = new Set((await (await database()).query<{ module: string }>("select module from entity_modules where entity_id = $1 and not enabled", [entityId])).map((r) => r.module));
  return modulesFor((await yearData()).entities.find((e) => e.id === entityId)!.legalForm).filter((k) => !off.has(k));
});
export const companyPath = (e: { code: string }) => `/company/${encodeURIComponent(e.code)}`;
/** An event belongs to its company, unless it changes only the Pillar Two calculation of the group. */
export const eventPath = (e: { id: number; type: string; code: string }) =>
  eventType(e.type).offLedger ? `/group/adjustments/${e.id}` : `${companyPath(e)}/events/${e.id}`;

export interface Pending { judgement: number; approval: number; pillar2: number }
/** What is left to do, by company. */
export const pending = cache(async () => {
  const db = await database();
  const rows = await db.query<Pending & { id: number }>(
    `select e.id,
            (select count(*) from business_events b where b.entity_id = e.id and b.fiscal_year = $1 and b.status = 'needs_judgement')::int as judgement,
            (select count(*) from business_events b where b.entity_id = e.id and b.fiscal_year = $1 and b.pillar2_open and b.status in ('posted', 'awaiting_approval', 'no_entry'))::int as pillar2,
            (select count(*) from journal_entries j where j.entity_id = e.id and j.fiscal_year = $1 and j.status = 'draft')::int as approval
     from entities e`, [await currentYear()]);
  return new Map(rows.map((r) => [r.id, r]));
});

export interface EventView {
  id: number; type: string; entityId: number; entity: string; code: string; currency: string; date: string; description: string;
  payload: Record<string, string | number | null>; status: string; pillar2Open: boolean;
}
export async function events(where = "", params: (string | number)[] = []) {
  const db = await database();
  return db.query<EventView>(
    `select b.id, b.type, b.entity_id as "entityId", e.name as entity, e.code, e.currency, b.event_date::text as date, b.description, b.payload,
            b.status, b.pillar2_open as "pillar2Open"
     from business_events b join entities e on e.id = b.entity_id where b.fiscal_year = $1 ${where} order by b.id desc`,
    [await currentYear(), ...params]);
}

/** Events whose adjustment is the amount of one of their lines, by the treatment of that line. */
export async function taggedEvents() {
  const db = await database();
  return db.query<{ eventId: number; item: ItemCode }>(
    `select distinct b.id as "eventId", case l.p2_tag when 'excluded_dividend' then 'GIR2002' when 'disallowed' then 'GIR2007' else 'GIR2405' end as item
     from journal_lines l join journal_entries e on e.id = l.entry_id join business_events b on b.id = e.event_id
     where b.fiscal_year = $1 and b.status = 'posted' and l.p2_tag in ('excluded_dividend', 'disallowed', 'not_covered_tax') order by 1`, [await currentYear()]);
}

export const eventNames = cache(async () => new Map((await events()).map((e) => [e.id, e.description || eventType(e.type).name])));

export interface EntryView {
  id: number; entityId: number; entity: string; code: string; currency: string; date: string; description: string; status: string; source: string;
  eventId: number | null; reversesId: number | null; reversedBy: number | null; total: number;
}
export async function entries(where = "", params: (string | number)[] = []) {
  const db = await database();
  return db.query<EntryView>(
    `select j.id, j.entity_id as "entityId", e.name as entity, e.code, e.currency, j.entry_date::text as date, j.description, j.status, j.source,
            j.event_id as "eventId", j.reverses_id as "reversesId", (select r.id from journal_entries r where r.reverses_id = j.id) as "reversedBy",
            (select coalesce(sum(amount) filter (where amount > 0), 0) from journal_lines l where l.entry_id = j.id)::float8 as total
     from journal_entries j join entities e on e.id = j.entity_id where j.fiscal_year = $1 ${where} order by j.id desc`,
    [await currentYear(), ...params]);
}
export interface LineView { no: number; account: string; amount: number; partnerId: number | null; partner: string | null; p2Tag: string | null; p2Amount: number | null }
export async function entryLines(id: number) {
  const db = await database();
  return db.query<LineView>(
    `select l.line_no as no, l.account_code as account, l.amount::float8 as amount, l.partner_id as "partnerId", p.name as partner,
            l.p2_tag as "p2Tag", l.p2_amount::float8 as "p2Amount"
     from journal_lines l left join entities p on p.id = l.partner_id where l.entry_id = $1 order by l.line_no`, [id]);
}
