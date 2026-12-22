/** Opening the books: what every group or single company needs before its first transaction. */
import { MODULE_KEYS, type ModuleKey } from "../lib/events/types.ts";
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
  for (const k of MODULE_KEYS) {
    await tx.query("insert into entity_modules (entity_id, module, enabled) values ($1, $2, $3) on conflict (entity_id, module) do update set enabled = excluded.enabled", [entityId, k, on.includes(k)]);
  }
}

export interface NewCompany { name: string; jurisdiction: string; currency: string; year: number; modules?: ModuleKey[] }

/** One company on its own. It is stored as its own ultimate parent, so that a group can grow under it later. */
export function startCompany(db: Database, c: NewCompany): Promise<void> {
  return db.transaction(async (tx) => {
    if ((await tx.query("select 1 from settings")).length) throw new Error("이미 자료가 있습니다.");
    await openBooks(tx, c);
    const [{ id }] = await tx.query<{ id: number }>("insert into entities (code, name, jurisdiction, currency, is_upe) values ('MAIN', $1, $2, $3, true) returning id", [c.name, c.jurisdiction, c.currency]);
    if (c.modules) await setModules(tx, id, c.modules);
  });
}
