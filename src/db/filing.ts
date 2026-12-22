/** What is typed in for the GloBE Information Return: who files it, and how the companies are identified. */
import type { Filing } from "../lib/gir/build.ts";
import type { Database, Queryable } from "./client.ts";

const BLANK: Filing = { filerId: null, role: "GIR401", accountingStandard: "", statements: "GIR501", contact: "", note: "", testData: false, phaseStart: null };

/** The filing of a year. One not started yet begins with the answers of the year before. */
export async function loadFiling(db: Queryable, year: number): Promise<Filing & { saved: boolean }> {
  const [row] = await db.query<Filing & { year: number }>(
    `select fiscal_year as year, filer_id as "filerId", role, accounting_standard as "accountingStandard", statements, contact, note, test_data as "testData", phase_start::text as "phaseStart"
     from p2_filings where fiscal_year <= $1 order by fiscal_year desc limit 1`, [year]);
  if (!row) return { ...BLANK, saved: false };
  const { year: of, ...filing } = row;
  return { ...filing, note: of === year ? filing.note : "", saved: of === year };
}
export function saveFiling(db: Database, year: number, f: Filing): Promise<void> {
  return db.transaction((tx) => save(tx, year, f));
}
async function save(db: Queryable, year: number, f: Filing) {
  if (f.phaseStart && Number(f.phaseStart.slice(0, 4)) > year) throw new Error("초기 단계의 시작일은 이 회계연도보다 늦을 수 없습니다.");
  if (f.filerId !== null) {
    const [filer] = await db.query<{ upe: boolean }>("select is_upe as upe from entities where id = $1", [f.filerId]);
    if (!filer) throw new Error("신고하는 회사를 찾을 수 없습니다.");
    if (filer.upe !== (f.role === "GIR401")) throw new Error(filer.upe ? "최종모기업이 신고하면 자격도 최종모기업이어야 합니다." : "최종모기업이 아닌 회사의 자격을 골라 주세요.");
  } else if (f.role !== "GIR401") throw new Error("최종모기업이 신고하면 자격도 최종모기업이어야 합니다.");
  await db.query(
    `insert into p2_filings (fiscal_year, filer_id, role, accounting_standard, statements, contact, note, test_data, phase_start) values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     on conflict (fiscal_year) do update set filer_id = excluded.filer_id, role = excluded.role, accounting_standard = excluded.accounting_standard, statements = excluded.statements,
       contact = excluded.contact, note = excluded.note, test_data = excluded.test_data, phase_start = excluded.phase_start`,
    [year, f.filerId, f.role, f.accountingStandard.trim(), f.statements, f.contact.trim(), f.note.trim(), f.testData, f.phaseStart]);
  // Article 9.3 takes the Top-up Tax out of the UTPR, so the calculation follows the date.
  await db.query("update fiscal_years set initial_phase = $2 where year = $1", [year, f.phaseStart !== null]);
}
export interface Identity { entityId: number; tin: string | null; tinType: string; excludedType: string | null }
export function saveIdentities(db: Database, list: Identity[]): Promise<void> {
  return db.transaction(async (tx) => {
    for (const x of list) await tx.query("update entities set tin = $2, tin_type = $3, excluded_type = $4 where id = $1", [x.entityId, x.tin?.trim() || null, x.tinType, x.excludedType]);
  });
}
/** Whether companies or interests differ from the year before; null where that year is not in the books. */
export async function structureChanged(db: Queryable, year: number): Promise<boolean | null> {
  if (!(await db.query("select 1 from fiscal_years where year = $1", [year - 1])).length) return null;
  const held = "select holder_id, investee_id, ratio from holdings where fiscal_year = ";
  const [row] = await db.query<{ changed: boolean }>(
    `select exists (select 1 from entities where first_year = $1) or exists ((${held}$1) except (${held}$2)) or exists ((${held}$2) except (${held}$1)) as changed`, [year, year - 1]);
  return row.changed;
}
