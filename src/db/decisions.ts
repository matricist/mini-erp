/** Writing down Pillar Two decisions: elections, their revocation, and the inputs of the safe harbours. */
import { definition, ELECTION_KEYS, type ElectionKey, type ElectionRecord, refusal, revocableFrom, sameTarget, type Target } from "../lib/pillar2/elections.ts";
import type { JurisdictionInputs } from "../lib/pillar2/safe-harbours.ts";
import type { Database, Queryable } from "./client.ts";
import { listElections } from "./queries.ts";

export interface NewElection extends Target { election: string; electionYear: number }

/** `year` is the open year: an election already made in an earlier return can be written down as well. */
export function elect(db: Database, e: NewElection, year: number): Promise<void> {
  return db.transaction(async (tx) => {
    // One at a time, so that two requests cannot both pass the check below.
    await tx.query("lock table p2_election_records in share row exclusive mode");
    if (!ELECTION_KEYS.includes(e.election as ElectionKey)) throw new Error("선택할 규정을 골라 주세요.");
    const key = e.election as ElectionKey, { scope, term } = definition(key);
    const fits = { jurisdiction: e.jurisdiction !== null && e.entityId === null, entity: e.jurisdiction === null && e.entityId !== null, group: e.jurisdiction === null && e.entityId === null };
    if (!fits[scope]) throw new Error(scope === "entity" ? "회사를 골라 주세요." : "국가를 골라 주세요.");
    if (!Number.isInteger(e.electionYear) || e.electionYear < 2023 || e.electionYear > year) throw new Error(`선택한 해는 2023년부터 ${year}년 사이여야 합니다.`);
    if (term === "annual" && e.electionYear !== year) throw new Error("해마다 고르는 규정은 올해 것만 입력합니다.");
    if (e.jurisdiction !== null && !(await tx.query("select 1 from entities where jurisdiction = $1", [e.jurisdiction])).length) throw new Error("그 나라에는 회사가 없습니다.");
    if (e.entityId !== null) {
      const [company] = await tx.query<{ excluded: boolean; investment: boolean }>("select is_excluded as excluded, is_investment as investment from entities where id = $1", [e.entityId]);
      if (!company) throw new Error("회사를 찾을 수 없습니다.");
      if (key === "1.5.3" && !company.excluded) throw new Error("제외기업에만 고를 수 있습니다.");
      if ((key === "7.5" || key === "7.6") && !company.investment) throw new Error("투자기업에만 고를 수 있습니다.");
    }
    const why = refusal(key, (await listElections(tx)).filter((r) => r.election === key && sameTarget(r, e)), e.electionYear);
    if (why) throw new Error(why);
    await tx.query("insert into p2_election_records (election, jurisdiction, entity_id, election_year) values ($1, $2, $3, $4)", [key, e.jurisdiction, e.entityId, e.electionYear]);
  });
}

async function find(tx: Queryable, id: number): Promise<ElectionRecord> {
  await tx.query("lock table p2_election_records in share row exclusive mode");
  const r = (await listElections(tx)).find((x) => x.id === id);
  if (!r) throw new Error("선택 기록을 찾을 수 없습니다.");
  return r;
}
/** Revokes an election from the open year on. */
export function revoke(db: Database, id: number, year: number): Promise<void> {
  return db.transaction(async (tx) => {
    const r = await find(tx, id);
    if (definition(r.election).term === "annual") throw new Error("해마다 고르는 규정은 취소할 필요 없이 그 해 선택을 지우면 됩니다.");
    if (r.revocationYear !== null) throw new Error("이미 취소한 선택입니다.");
    if (year < revocableFrom(r)) throw new Error(`${revocableFrom(r)}년부터 취소할 수 있습니다.`);
    await tx.query("update p2_election_records set revocation_year = $2 where id = $1", [id, year]);
  });
}
/** Takes back what was typed in: a revocation of the open year if there is one, otherwise the whole record. */
export function erase(db: Database, id: number, year: number): Promise<void> {
  return db.transaction(async (tx) => {
    const r = await find(tx, id);
    if (r.revocationYear === year) await tx.query("update p2_election_records set revocation_year = null where id = $1", [id]);
    else await tx.query("delete from p2_election_records where id = $1", [id]);
  });
}

export async function saveYearInputs(db: Queryable, year: number, v: { eurRate: number | null; upeTaxRate: number | null; inScope?: boolean }) {
  await db.query(
    `insert into p2_year_inputs (fiscal_year, eur_rate, upe_tax_rate, in_scope) values ($1, $2, $3, $4)
     on conflict (fiscal_year) do update set eur_rate = excluded.eur_rate, upe_tax_rate = excluded.upe_tax_rate, in_scope = excluded.in_scope`, [year, v.eurRate, v.upeTaxRate, v.inScope ?? true]);
}
export async function saveJurisdictionInputs(db: Queryable, year: number, v: JurisdictionInputs) {
  if ((v.revenue1 === null) !== (v.income1 === null) || (v.revenue2 === null) !== (v.income2 === null)) throw new Error("이전 연도는 매출과 소득을 함께 입력해 주세요.");
  await db.query(
    `insert into p2_jurisdiction_inputs (fiscal_year, jurisdiction, once_out, cbcr_revenue, cbcr_profit, cbcr_tax, revenue_1, income_1, revenue_2, income_2, fanil_1, fanil_2)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
     on conflict (fiscal_year, jurisdiction) do update set once_out = excluded.once_out, cbcr_revenue = excluded.cbcr_revenue, cbcr_profit = excluded.cbcr_profit,
       cbcr_tax = excluded.cbcr_tax, revenue_1 = excluded.revenue_1, income_1 = excluded.income_1, revenue_2 = excluded.revenue_2, income_2 = excluded.income_2,
       fanil_1 = excluded.fanil_1, fanil_2 = excluded.fanil_2`,
    [year, v.jurisdiction, v.onceOut, v.cbcrRevenue, v.cbcrProfit, v.cbcrTax, v.revenue1, v.income1, v.revenue2, v.income2, v.fanil1 ?? null, v.fanil2 ?? null]);
}
