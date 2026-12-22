import "server-only";
import { cache } from "react";
import type { ItemCode } from "../lib/pillar2/items.ts";
import { database } from "../db/client.ts";
import { consolidation, loadYear, pillar2 } from "../db/queries.ts";

export const currentYear = cache(async () => {
  const db = await database();
  const [row] = await db.query<{ year: number }>("select max(year) as year from fiscal_years");
  if (!row?.year) throw new Error("회계연도가 없습니다. npm run db:migrate -- --sample 로 샘플을 넣을 수 있습니다.");
  return row.year;
});
export const yearData = cache(async () => loadYear(await database(), await currentYear()));
export const consolidated = cache(async () => consolidation(await yearData()));
export const minimumTax = cache(async () => pillar2(await yearData()));

export const pendingCounts = cache(async () => {
  const db = await database();
  const [r] = await db.query<{ judgement: number; pillar2: number; approval: number }>(
    `select (select count(*) from business_events where fiscal_year = $1 and status = 'needs_judgement')::int as judgement,
            (select count(*) from business_events where fiscal_year = $1 and pillar2_open and status in ('posted', 'awaiting_approval', 'no_entry'))::int as pillar2,
            (select count(*) from journal_entries where fiscal_year = $1 and status = 'draft')::int as approval`, [await currentYear()]);
  return r;
});

export interface EventView {
  id: number; type: string; entityId: number; entity: string; currency: string; date: string; description: string;
  payload: Record<string, string | number | null>; status: string; pillar2Open: boolean;
}
export async function events(where = "", params: (string | number)[] = []) {
  const db = await database();
  return db.query<EventView>(
    `select b.id, b.type, b.entity_id as "entityId", e.name as entity, e.currency, b.event_date::text as date, b.description, b.payload,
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

export interface EntryView {
  id: number; entityId: number; entity: string; currency: string; date: string; description: string; status: string; source: string;
  eventId: number | null; reversesId: number | null; reversedBy: number | null; total: number;
}
export async function entries(where = "", params: (string | number)[] = []) {
  const db = await database();
  return db.query<EntryView>(
    `select j.id, j.entity_id as "entityId", e.name as entity, e.currency, j.entry_date::text as date, j.description, j.status, j.source,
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
