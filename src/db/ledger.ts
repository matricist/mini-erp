/** Writing to the books: business events, manual entries, approval, reversal. */
import { evaluate, eventType } from "../lib/events/rules.ts";
import { type LegalForm, MODULES } from "../lib/events/types.ts";
import type { Adjustment, Context, Values } from "../lib/events/types.ts";
import { type CostMethod, type Movement, position } from "../lib/shares.ts";
import type { Database, Queryable } from "./client.ts";
import { deriveTax, fileVat, refuseIfFiled } from "./tax.ts";
import type { Extras, Period } from "../lib/tax/vat.ts";

export type EventStatus = "needs_judgement" | "awaiting_approval" | "posted" | "no_entry" | "void";
export interface EntryLine {
  account: string;
  amount: number;
  partnerId?: number | null;
  p2Tag?: string | null;
  p2Amount?: number | null;
}
export interface NewEntry {
  entityId: number;
  year: number;
  date: string;
  description: string;
  source: "manual" | "event" | "opening" | "pillar2" | "reversal" | "tax";
  eventId?: number | null;
  reversesId?: number | null;
  lines: EntryLine[];
}

const cents = (x: number) => Math.round(x * 100) / 100;

export async function insertEntry(tx: Queryable, e: NewEntry, post: boolean): Promise<number> {
  const [{ id }] = await tx.query<{ id: number }>(
    `insert into journal_entries (entity_id, fiscal_year, entry_date, description, source, event_id, reverses_id)
     values ($1, $2, $3::text::date, $4, $5, $6, $7) returning id`,
    [e.entityId, e.year, e.date, e.description, e.source, e.eventId ?? null, e.reversesId ?? null],
  );
  let no = 0;
  for (const l of e.lines) {
    await tx.query(
      `insert into journal_lines (entry_id, line_no, account_code, amount, partner_id, p2_tag, p2_amount) values ($1, $2, $3, $4, $5, $6, $7)`,
      [id, ++no, l.account, cents(l.amount), l.partnerId ?? null, l.p2Tag ?? null, l.p2Amount == null ? null : cents(l.p2Amount)],
    );
  }
  if (post) await tx.query("update journal_entries set status = 'posted' where id = $1", [id]);
  return id;
}

async function context(tx: Queryable): Promise<Context> {
  const ids = new Set((await tx.query<{ id: number }>("select id from entities")).map((r) => r.id));
  return { isGroupCompany: (id) => ids.has(id) };
}

const roles = async (tx: Queryable) =>
  new Map((await tx.query<{ role: string; code: string }>("select role, code from accounts where role is not null")).map((r) => [r.role, r.code]));

async function saveAdjustments(tx: Queryable, event: EventRow, adjustments: Adjustment[]) {
  await tx.query("delete from p2_adjustments where event_id = $1", [event.id]);
  for (const a of adjustments) {
    await tx.query("insert into p2_adjustments (event_id, entity_id, item, amount, election, assumed) values ($1, $2, $3, $4, $5, $6)",
      [event.id, a.entityId ?? event.entity_id, a.item, cents(a.amount), a.election ?? null, a.assumed ?? null]);
  }
}

interface EventRow {
  id: number;
  type: string;
  entity_id: number;
  fiscal_year: number;
  event_date: string;
  description: string;
  payload: Values;
  status: EventStatus;
  pillar2_open: boolean;
}
const EVENT = `select id, type, entity_id, fiscal_year, event_date::text, description, payload, status, pillar2_open from business_events where id = $1`;

async function getEvent(tx: Queryable, id: number): Promise<EventRow> {
  const [event] = await tx.query<EventRow>(`${EVENT} for update`, [id]);
  if (!event) throw new Error("거래를 찾을 수 없습니다.");
  return event;
}

export interface MovementRow extends Movement { eventId: number | null }
/** Every movement of a holding that stands, in the order it happened. */
export const movementsOf = (tx: Queryable, entityId: number, securityId: number) => tx.query<MovementRow>(
  `select m.event_id as "eventId", m.kind, m.moved_on::text as date, m.shares::float8 as shares, m.amount::float8 as amount
   from share_movements m left join business_events b on b.id = m.event_id
   where m.entity_id = $1 and m.security_id = $2 and (b.id is null or b.status <> 'void') order by m.moved_on, m.id`, [entityId, securityId]);

/**
 * Records what an event does to a holding and works out what the books need from it: the carrying amount under the
 * cost-flow method, and how the company measures the holding.
 */
async function applyShares(tx: Queryable, event: EventRow): Promise<void> {
  const v = event.payload, security = v.security ? Number(v.security) : null;
  if (security === null) return;
  const all = await movementsOf(tx, event.entity_id, security), own = all.findIndex((m) => m.eventId === event.id);
  const before = own < 0 ? all : all.slice(0, own); // an event waiting for a judgement is recorded already
  const kind = eventType(event.type).shares?.(v) ?? null;
  if (!kind) {
    if (event.type === "dividend_received" && !v.partner && position(before.filter((m) => m.date <= event.event_date), "average").shares === 0) {
      throw new Error("배당일에 이 종목을 보유한 기록이 없습니다. 보유 주식을 먼저 등록해 주세요.");
    }
    return;
  }
  if (own < 0 && before.some((m) => m.date > event.event_date)) throw new Error("이 종목에는 더 늦은 날짜의 거래가 이미 있습니다. 날짜 순서대로 입력해 주세요.");
  const [{ method }] = await tx.query<{ method: CostMethod }>("select share_cost_method as method from settings");
  const movement: Movement = {
    kind, date: event.event_date, shares: kind === "acquire" || kind === "dispose" ? Number(v.shares) : 0, amount: kind === "dispose" ? 0 : Number(v.amount),
  };
  const after = position([...before, movement], method); // refuses a sale of more than is held
  if (own < 0) {
    await tx.query("insert into share_movements (entity_id, security_id, event_id, kind, moved_on, shares, amount) values ($1, $2, $3, $4, $5::text::date, $6, $7)",
      [event.entity_id, security, event.id, kind, movement.date, movement.shares, movement.amount]);
  }
  if (kind === "dispose" || kind === "value") {
    v.carrying = cents(kind === "dispose" ? after.sold : position(before, method).carrying);
    if (v.measure) {
      await tx.query(`insert into share_measures (entity_id, security_id, measure) values ($1, $2, $3) on conflict do nothing`, [event.entity_id, security, v.measure]);
    }
    const [known] = await tx.query<{ measure: string }>("select measure from share_measures where entity_id = $1 and security_id = $2", [event.entity_id, security]);
    if (known && v.measure && known.measure !== v.measure) throw new Error("이 종목은 이미 다른 방법으로 손익을 인식하고 있습니다. 보유 주식에서 확인해 주세요.");
    if (known) v.measure = known.measure;
  }
  await tx.query("update business_events set payload = $2::text::jsonb where id = $1", [event.id, JSON.stringify(v)]);
}

/** Later trades rest on this one: their carrying amounts would change under posted entries. */
async function refuseIfFollowed(tx: Queryable, eventId: number): Promise<void> {
  const rows = await tx.query(
    `select 1 from share_movements m join share_movements n on n.entity_id = m.entity_id and n.security_id = m.security_id and (n.moved_on, n.id) > (m.moved_on, m.id)
     join business_events b on b.id = n.event_id and b.status <> 'void' where m.event_id = $1`, [eventId]);
  if (rows.length) throw new Error("이 종목의 이후 거래가 있습니다. 나중 거래부터 취소하거나 역분개해 주세요.");
}

/** Applies the rule of an event that has no entry yet: posts, drafts, or leaves it waiting for a judgement. */
async function applyRule(tx: Queryable, event: EventRow): Promise<EventStatus> {
  const type = eventType(event.type);
  if (event.payload.partner && Number(event.payload.partner) === event.entity_id) throw new Error("거래처가 자기 회사입니다.");
  evaluate(type, event.payload, await context(tx)); // refuses bad input before anything is worked out from it
  await applyShares(tx, event);
  if (MODULES[type.module].only === "individual") {
    await refuseIfFiled(tx, event);
    await deriveTax(tx, event);
    await tx.query("update business_events set payload = $2::text::jsonb where id = $1", [event.id, JSON.stringify(event.payload)]);
  }
  const result = evaluate(type, event.payload, await context(tx));
  let status: EventStatus = "needs_judgement";
  if (!result.posting.length) {
    if (!result.lines.length) status = "no_entry";
    else {
      const [rule] = await tx.query<{ auto_post: boolean }>("select auto_post from posting_rules where event_type = $1", [event.type]);
      const auto = rule?.auto_post ?? true;
      const code = await roles(tx);
      // Rounding may leave a cent; the last line takes it.
      const lines = result.lines.map((l) => ({ account: code.get(l.role)!, amount: cents(l.amount), partnerId: l.partnerId, p2Tag: l.p2Tag, p2Amount: l.p2Amount }));
      lines[lines.length - 1].amount = cents(-lines.slice(0, -1).reduce((s, l) => s + l.amount, 0));
      await insertEntry(tx, {
        entityId: event.entity_id, year: event.fiscal_year, date: event.event_date,
        description: event.description || type.name, source: "event", eventId: event.id, lines,
      }, auto);
      status = auto ? "posted" : "awaiting_approval";
    }
  }
  await saveAdjustments(tx, event, result.adjustments);
  const open = result.pillar2.length > 0;
  await tx.query("update business_events set status = $2, pillar2_open = $3 where id = $1", [event.id, status, open]);
  return status;
}

export interface NewEvent {
  type: string;
  entityId: number;
  date: string;
  description: string;
  values: Values;
}

export function recordEvent(db: Database, e: NewEvent): Promise<{ id: number; status: EventStatus }> {
  return db.transaction(async (tx) => {
    const type = eventType(e.type);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date)) throw new Error("거래일을 입력해 주세요.");
    const only = MODULES[type.module].only, [entity] = await tx.query<{ form: LegalForm }>("select legal_form as form from entities where id = $1", [e.entityId]);
    if (only && entity && only !== entity.form) throw new Error(only === "individual" ? "개인사업자만 쓰는 모듈입니다." : "법인만 쓰는 모듈입니다.");
    if (!type.offLedger && (await tx.query("select 1 from entity_modules where entity_id = $1 and module = $2 and not enabled", [e.entityId, type.module])).length) {
      throw new Error("이 회사에서 꺼 둔 모듈입니다. 모듈 관리에서 켜 주세요.");
    }
    const values = Object.fromEntries(type.fields.filter((f) => f.need !== "derived").map((f) => [f.key, e.values[f.key] ?? null]).filter(([, v]) => v !== null && v !== ""));
    const [{ id }] = await tx.query<{ id: number }>(
      `insert into business_events (type, entity_id, fiscal_year, event_date, description, payload, status)
       values ($1, $2, $3, $4::text::date, $5, $6::text::jsonb, 'needs_judgement') returning id`,
      [e.type, e.entityId, Number(e.date.slice(0, 4)), e.date, e.description, JSON.stringify(values)],
    );
    return { id, status: await applyRule(tx, await getEvent(tx, id)) };
  });
}

/** Adds the answers accounting gave. Before posting they complete the rule; afterwards only Pillar Two answers count. */
export function answerEvent(db: Database, id: number, answers: Values): Promise<EventStatus> {
  return db.transaction(async (tx) => {
    const event = await getEvent(tx, id);
    const type = eventType(event.type);
    const before = event.status === "needs_judgement";
    if (event.status === "void" || (event.status === "no_entry" && !event.pillar2_open)) throw new Error("이미 끝난 거래입니다.");
    const accepted = type.fields.filter((f) => (f.need === "pillar2" || (before && f.need === "posting")) && answers[f.key] != null && answers[f.key] !== "");
    event.payload = { ...event.payload, ...Object.fromEntries(accepted.map((f) => [f.key, answers[f.key]])) };
    await tx.query("update business_events set payload = $2::text::jsonb where id = $1", [id, JSON.stringify(event.payload)]);
    if (before) return applyRule(tx, event);

    const result = evaluate(type, event.payload, await context(tx));
    const code = await roles(tx);
    for (const l of result.lines) {
      await tx.query(
        `update journal_lines set p2_tag = $3, p2_amount = $4
         where account_code = $2 and entry_id in (select id from journal_entries where event_id = $1 and source = 'event')`,
        [id, code.get(l.role)!, l.p2Tag ?? null, l.p2Amount == null ? null : cents(l.p2Amount)],
      );
    }
    await saveAdjustments(tx, event, result.adjustments);
    await tx.query("update business_events set pillar2_open = $2 where id = $1", [id, result.pillar2.length > 0]);
    return event.status;
  });
}

export function voidEvent(db: Database, id: number): Promise<void> {
  return db.transaction(async (tx) => {
    const event = await getEvent(tx, id);
    if (event.status === "posted") throw new Error("전표가 확정된 거래입니다. 전표를 역분개해 주세요.");
    await refuseIfFollowed(tx, id);
    await tx.query("delete from journal_entries where event_id = $1 and status = 'draft'", [id]);
    await tx.query("update business_events set status = 'void', pillar2_open = false where id = $1", [id]);
  });
}

/** An entry typed in by accounting, on its own or to settle an event the rules could not. */
export function recordManual(db: Database, e: Omit<NewEntry, "source"> & { opening?: boolean }, post: boolean): Promise<number> {
  return db.transaction(async (tx) => {
    if (e.eventId) {
      const event = await getEvent(tx, e.eventId);
      if (event.status !== "needs_judgement") throw new Error("이미 전표가 있는 거래입니다.");
      if (event.entity_id !== e.entityId) throw new Error("거래와 전표의 회사가 다릅니다.");
      await tx.query("update business_events set status = $2, pillar2_open = false where id = $1", [e.eventId, post ? "posted" : "awaiting_approval"]);
    }
    return insertEntry(tx, { ...e, source: e.opening ? "opening" : "manual" }, post);
  });
}

/** Shares held before the first year in this ledger. */
export function addOpeningLot(db: Database, l: { entityId: number; securityId: number; date: string; shares: number; cost: number }): Promise<void> {
  return db.transaction(async (tx) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(l.date)) throw new Error("취득일을 입력해 주세요.");
    const [{ first }] = await tx.query<{ first: number }>("select min(year) as first from fiscal_years");
    if (Number(l.date.slice(0, 4)) >= first) throw new Error(`${first}년부터는 주식 취득 거래로 입력해 주세요.`);
    if (!(l.shares > 0) || !(l.cost >= 0)) throw new Error("주식 수와 취득원가를 확인해 주세요.");
    if ((await movementsOf(tx, l.entityId, l.securityId)).some((m) => m.eventId !== null)) throw new Error("이 종목에는 이미 거래가 있어 기초 보유분을 더할 수 없습니다.");
    await tx.query("insert into share_movements (entity_id, security_id, kind, moved_on, shares, amount) values ($1, $2, 'acquire', $3::text::date, $4, $5)",
      [l.entityId, l.securityId, l.date, l.shares, cents(l.cost)]);
  });
}

export function setCostMethod(db: Database, method: CostMethod): Promise<void> {
  return db.transaction(async (tx) => {
    const used = await tx.query("select 1 from share_movements m join business_events b on b.id = m.event_id where m.kind = 'dispose' and b.status <> 'void' limit 1");
    const [{ now }] = await tx.query<{ now: string }>("select share_cost_method as now from settings");
    if (used.length && now !== method) throw new Error("이미 처분한 주식이 있어 원가흐름 가정을 바꿀 수 없습니다. 회계정책 변경으로 따로 처리해야 합니다.");
    await tx.query("update settings set share_cost_method = $1", [method]);
  });
}

export function approveEntry(db: Database, id: number): Promise<void> {
  return db.transaction(async (tx) => {
    const [row] = await tx.query<{ event_id: number | null }>(
      "update journal_entries set status = 'posted' where id = $1 and status = 'draft' returning event_id", [id]);
    if (!row) throw new Error("승인할 전표가 없습니다.");
    if (row.event_id) {
      await refuseIfFiled(tx, await getEvent(tx, row.event_id));
      await tx.query("update business_events set status = 'posted' where id = $1", [row.event_id]);
    }
  });
}

export function deleteDraft(db: Database, id: number): Promise<void> {
  return db.transaction(async (tx) => {
    const [row] = await tx.query<{ event_id: number | null }>(
      "delete from journal_entries where id = $1 and status = 'draft' returning event_id", [id]);
    if (!row) throw new Error("임시 전표만 지울 수 있습니다.");
    if (row.event_id) await refuseIfFollowed(tx, row.event_id);
    if (row.event_id) await tx.query("update business_events set status = 'void', pillar2_open = false where id = $1", [row.event_id]);
  });
}

export function reverseEntry(db: Database, id: number): Promise<number> {
  return db.transaction(async (tx) => {
    const [e] = await tx.query<{ entity_id: number; fiscal_year: number; entry_date: string; description: string; event_id: number | null; source: string; carried: boolean }>(
      "select entity_id, fiscal_year, entry_date::text, description, event_id, source, carried from journal_entries where id = $1 and status = 'posted'", [id]);
    if (!e) throw new Error("확정된 전표만 역분개할 수 있습니다.");
    if (e.carried) throw new Error("이월된 기초잔액은 이전 연도의 마감을 취소하고 고쳐 주세요.");
    if (e.source === "reversal") throw new Error("역분개 전표는 다시 역분개할 수 없습니다.");
    if ((await tx.query("select 1 from journal_entries where reverses_id = $1", [id])).length) throw new Error("이미 역분개한 전표입니다.");
    if (e.event_id) {
      await refuseIfFollowed(tx, e.event_id);
      await refuseIfFiled(tx, await getEvent(tx, e.event_id));
    }
    if (e.source === "tax") await refuseIfLaterFiled(tx, id);
    const lines = await tx.query<{ account: string; amount: number; partner: number | null; tag: string | null; p2: number | null }>(
      `select account_code as account, amount::float8 as amount, partner_id as partner, p2_tag as tag, p2_amount::float8 as p2
       from journal_lines where entry_id = $1 order by line_no`, [id]);
    const reversal = await insertEntry(tx, {
      entityId: e.entity_id, year: e.fiscal_year, date: e.entry_date, description: `역분개: ${e.description}`, source: "reversal",
      eventId: e.event_id, reversesId: id,
      lines: lines.map((l) => ({ account: l.account, amount: -l.amount, partnerId: l.partner, p2Tag: l.tag, p2Amount: l.p2 === null ? null : -l.p2 })),
    }, true);
    if (e.event_id) await tx.query("update business_events set status = 'void', pillar2_open = false where id = $1", [e.event_id]);
    return reversal;
  });
}

/** Returns are filed in order, so they are taken back from the last one. */
async function refuseIfLaterFiled(tx: Queryable, entryId: number): Promise<void> {
  const later = await tx.query(
    `select 1 from vat_returns r join vat_returns n on n.entity_id = r.entity_id and n.fiscal_year = r.fiscal_year and n.period > r.period
     where r.entry_id = $1 and not exists (select 1 from journal_entries j where j.reverses_id = n.entry_id)`, [entryId]);
  if (later.length) throw new Error("뒤 과세기간의 부가가치세 신고가 확정되어 있습니다. 그 확정을 먼저 취소해 주세요.");
}

/** Closes the value added tax accounts of a period into the amount due. Reversing the entry takes the return back. */
export const fileVatReturn = (db: Database, entityId: number, year: number, period: Period, extras: Extras) =>
  fileVat(db, entityId, year, period, extras, (tx, e) => insertEntry(tx, { ...e, entityId, year, source: "tax" }, true));
