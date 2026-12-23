/**
 * Dividends of shares outside the group and gains on them, as entered in the investment module: what the system
 * suggests for each, and what a person chose. Entries from an ERP bring their treatment as a tag and are not judged here.
 */
import { type Advice, advise, type Choice, differs, type Subject } from "../lib/pillar2/advice.ts";
import type { Queryable } from "./client.ts";
import { electedIn, holdingAt, type YearData } from "./queries.ts";

export interface HoldingQuestion {
  entityId: number;
  securityId: number | null;
  date: string;
  subject: Subject;
  /** Income positive, in the currency of the company. */
  amount: number;
  eventId: number;
}
export function adviceFor(d: YearData, q: HoldingQuestion): Advice {
  const security = d.securities.find((s) => s.id === q.securityId) ?? null;
  const at = security && holdingAt(d, { ...q, securityId: security.id });
  return advise({
    ...q, security, holding: at?.judgement ?? null, holders: at?.holders ?? [], includePortfolio: at?.includePortfolio ?? false,
    realisation: electedIn(d, "3.2.5", { jurisdiction: d.entities.find((e) => e.id === q.entityId)!.jurisdiction }),
  });
}

/** What an event of the investment module asks, or null where the holding does not matter. */
export function questionOf(e: { id: number; type: string; entityId: number; date: string; payload: Record<string, unknown> }, d: YearData): HoldingQuestion | null {
  const v = e.payload, at = { entityId: e.entityId, securityId: v.security ? Number(v.security) : null, date: e.date, eventId: e.id };
  if (e.type === "dividend_received") return v.source === "earnings" && !(v.partner && d.entities.some((x) => x.id === Number(v.partner))) ? { ...at, subject: "dividend", amount: Number(v.amount) } : null;
  if (e.type !== "share_disposal" && e.type !== "share_valuation") return null;
  const amount = Math.round((Number(v.amount) - Number(v.carrying)) * 100) / 100;
  return v.measure === "pl" && v.carrying != null && amount ? { ...at, subject: "gain", amount } : null;
}
export function choiceOf(q: HoldingQuestion, v: Record<string, unknown>): Choice | null {
  if (v.treatment === "excluded") return { treatment: "excluded", excluded: q.amount };
  if (v.treatment === "partial") return v.excluded == null ? null : { treatment: "partial", excluded: Number(v.excluded) };
  return v.treatment === "included" ? { treatment: "included", excluded: 0 } : null;
}

export interface HoldingItem extends HoldingQuestion { text: string; choice: Choice | null; advice: Advice; differs: boolean }
export async function listHoldingItems(db: Queryable, d: YearData): Promise<HoldingItem[]> {
  const events = await db.query<{ id: number; type: string; entityId: number; date: string; text: string; payload: Record<string, unknown> }>(
    `select b.id, b.type, b.entity_id as "entityId", b.event_date::text as date, b.description as text, b.payload from business_events b
     where b.fiscal_year = $1 and b.type in ('dividend_received', 'share_disposal', 'share_valuation') and b.status in ('posted', 'awaiting_approval')
       and exists (select 1 from journal_entries j where j.event_id = b.id and j.source = 'event') order by b.event_date, b.id`, [d.fiscalYear.year]);
  return events.flatMap((e) => {
    const q = questionOf(e, d);
    if (!q) return [];
    const advice = adviceFor(d, q), choice = choiceOf(q, e.payload);
    return [{ ...q, text: e.text, choice, advice, differs: choice !== null && differs(advice, choice) }];
  });
}
