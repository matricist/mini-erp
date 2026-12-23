/**
 * The sample group as an ERP would send it: the file in samples/ goes through the same reading as any other.
 * What an ERP does not know is added here: the law of each country, and what the return asks for.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import type { Database, Queryable } from "./client.ts";
import { startFromErp } from "./erp.ts";
import { recordEvent } from "./ledger.ts";
import { groupData, YEAR } from "./seed.ts";

export const SAMPLE = "sap-hanbit-2025.xlsx";
/** Company codes of the sample companies. */
export const CODES: Record<string, string> = { HQ: "1000", ELEC: "1100", JV: "1900", VINA: "3100", ASIA: "4100", PHIL: "4200", USA: "5100" };

export async function seedErp(db: Database): Promise<boolean> {
  if ((await db.query("select 1 from settings")).length) return false;
  await startFromErp(db, SAMPLE, readFileSync(path.join(process.cwd(), "samples", SAMPLE)), { name: "한빛그룹 (SAP 연동 샘플)", currency: "KRW", year: YEAR, preset: "sap" }, async (tx) => {
    const ids = new Map((await tx.query<{ id: number; code: string }>("select id, code from entities")).map((e) => [e.code, e.id]));
    const id = (code: string) => ids.get(CODES[code])!;
    await groupData(tx, id);
    // Decided outside the ledger of either company, so no ERP document carries it.
    const inner: Database = { ...db, query: tx.query, transaction: (run: (t: Queryable) => Promise<unknown>) => run(tx) } as Database;
    await recordEvent(inner, { type: "transfer_pricing", entityId: id("ELEC"), date: `${YEAR}-12-31`, description: "한빛아메리카 수출가격 조정", values: { amount: 600e6, mirror: "yes", partner: id("USA") } });
  });
  return true;
}
