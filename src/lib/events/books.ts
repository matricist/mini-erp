/**
 * What a company outside any group sees of the events: the bookkeeping, without consolidation and Pillar Two.
 * Nothing is lost by hiding it. The questions stay open, and the group finds them if one is formed later.
 */
import type { EventType, Field } from "./types.ts";

const GROUP = /필라2|대상조세|연결|그룹|최저한세|\d\.\d+\.\d/;

/** Roles of the accounts that only a consolidation or Pillar Two fills. */
export const GROUP_ROLES: ReadonlySet<string> = new Set(["goodwill", "p2_payable", "p2_tax", "cta", "nci", "equity_income"]);

/** Leaves out the sentences that are about the group. */
export const bookText = (text: string) => text.split(/(?<=\.) /).filter((s) => !GROUP.test(s)).join(" ");

export function bookFields(type: EventType): Field[] {
  return type.fields.filter((f) => f.need !== "pillar2" && f.kind !== "company" && f.books !== false)
    .map((f) => ({ ...f, ...(Array.isArray(f.books) && { options: f.books }), label: f.label.replace(/ \([^)]*선택\)$/, ""), why: f.why && bookText(f.why) }));
}
