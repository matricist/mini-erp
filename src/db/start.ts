/** Opening the books: what every group or single company needs before its first transaction. */
import { type LegalForm, type ModuleKey, MODULES, modulesFor } from "../lib/events/types.ts";
import { EVENT_TYPES } from "../lib/events/rules.ts";
import { ACCOUNTS } from "./accounts.ts";
import type { Database, Queryable } from "./client.ts";

export async function openBooks(tx: Queryable, b: { name: string; currency: string; year: number }): Promise<void> {
  await tx.query("insert into settings (group_name, group_currency) values ($1, $2)", [b.name, b.currency]);
  await tx.query("insert into fiscal_years (year) values ($1)", [b.year]);
  for (const a of ACCOUNTS) {
    await tx.query("insert into accounts (code, name, category, translation, role) values ($1, $2, $3, $4, $5)", [a.code, a.name, a.category, a.translation, a.role]);
  }
}

export async function setModules(tx: Queryable, entityId: number, on: ModuleKey[]): Promise<void> {
  // Those of the other legal form stay unset, so that they are on if the form is changed.
  const [{ form }] = await tx.query<{ form: LegalForm }>("select legal_form as form from entities where id = $1", [entityId]);
  for (const k of modulesFor(form)) {
    await tx.query("insert into entity_modules (entity_id, module, enabled) values ($1, $2, $3) on conflict (entity_id, module) do update set enabled = excluded.enabled", [entityId, k, on.includes(k)]);
  }
}

export interface NewCompany { name: string; jurisdiction: string; currency: string; year: number; modules?: ModuleKey[]; legalForm?: LegalForm }

/** One company on its own. It is stored as its own ultimate parent, so that a group can grow under it later. */
export function startCompany(db: Database, c: NewCompany, then?: (tx: Queryable, id: number) => Promise<void>): Promise<void> {
  return db.transaction(async (tx) => {
    if ((await tx.query("select 1 from settings")).length) throw new Error("이미 자료가 있습니다.");
    await openBooks(tx, c);
    const [{ id }] = await tx.query<{ id: number }>("insert into entities (code, name, jurisdiction, currency, is_upe, legal_form) values ('MAIN', $1, $2, $3, true, $4) returning id", [c.name, c.jurisdiction, c.currency, c.legalForm ?? "corporation"]);
    if (c.modules) await setModules(tx, id, c.modules);
    await then?.(tx, id);
  });
}

/** Corporation or sole proprietor. The taxes differ, so it no longer changes once such transactions exist. */
export async function setLegalForm(db: Database, entityId: number, form: LegalForm): Promise<void> {
  const other = EVENT_TYPES.filter((t) => (MODULES[t.module].only ?? form) !== form).map((t) => t.key);
  const used = await db.query(`select 1 from business_events where entity_id = $1 and status <> 'void' and type in (${other.map((_, i) => `$${i + 2}`).join(", ")}) limit 1`, [entityId, ...other]);
  if (used.length) throw new Error("이미 세금 모듈의 거래가 있어 사업 형태를 바꿀 수 없습니다.");
  await db.query("update entities set legal_form = $2 where id = $1", [entityId, form]);
}
