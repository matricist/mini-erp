/** The books as they come from another ERP: reading a file, holding back what does not fit, and what goes back. */
import { createHash } from "node:crypto";
import type { Role } from "../lib/consolidation/engine.ts";
import { p2Code, type Tagging, treat } from "../lib/erp/codes.ts";
import { type Connection, plain, tagOf } from "../lib/erp/connection.ts";
import { PRESETS } from "../lib/erp/presets.ts";
import { type Cell, readFile, type Row, toDate, toKey, toNumber, type Workbook } from "../lib/erp/read.ts";
import { isReference, reference, type SheetKind, SHEETS } from "../lib/erp/spec.ts";
import type { Database, Queryable } from "./client.ts";
import { cents } from "./ledger.ts";
import { openBooks, setModules } from "./start.ts";

export const OPENING = "기초잔액", MOVEMENT = "시산표 변동액";

export interface DocLine extends Tagging { account: string; partner: string; amount: number; text: string }
export interface Doc {
  kind: "journal" | "opening" | "movement";
  company: string;
  year: number;
  doc: string;
  date: string | null;
  text: string;
  reference: string;
  currencies: string[];
  lines: DocLine[];
  /** What the file itself got wrong, line by line. */
  faults: string[];
}
export interface Reason {
  /** Where accounting settles it. replace: the document is in the books already with other contents. */
  kind: "account" | "company" | "year" | "form" | "replace" | "returned";
  text: string;
}
interface Entity { id: number; name: string; code: string; partner: string; chart: string; currency: string }
interface Context {
  names: Connection;
  entities: Entity[];
  years: Map<number, boolean>;
  roles: Map<string, Role | null>;
  map: Map<string, { account: string | null; code: string | null }>;
}

/** The names and tag values this company has connected with those of the interface. */
export async function loadConnection(tx: Queryable): Promise<Connection> {
  const [[s], own, tags] = [await tx.query<{ preset: string | null }>("select erp_preset as preset from settings"), await tx.query<{ sheet: SheetKind; key: string; name: string }>("select sheet, key, name from erp_columns"),
    await tx.query<{ value: string; code: string }>("select value, code from erp_tags order by value")];
  const columns: Connection["columns"] = {};
  for (const c of own) (columns[c.sheet] ??= {})[c.key] = c.name;
  return { preset: s?.preset ?? null, columns, tags: Object.fromEntries(tags.map((t) => [t.value, t.code])) };
}

const listErpEntities = (tx: Queryable) => tx.query<Entity>(
  `select id, name, coalesce(erp_code, code) as code, coalesce(erp_partner, erp_code, code) as partner, erp_chart as chart, currency from entities`);
async function context(tx: Queryable): Promise<Context> {
  const accounts = await tx.query<{ chart: string; account: string; code: string | null; p2: string | null }>("select chart, account, account_code as code, p2_code as p2 from erp_accounts");
  return {
    names: await loadConnection(tx),
    entities: (await listErpEntities(tx)).map((e) => ({ ...e, code: toKey(e.code), partner: toKey(e.partner) })),
    years: new Map((await tx.query<{ year: number; closed: boolean }>("select year, closed from fiscal_years")).map((y) => [y.year, y.closed])),
    roles: new Map((await tx.query<{ code: string; role: Role | null }>("select code, role from accounts")).map((a) => [a.code, a.role])),
    map: new Map(accounts.map((a) => [`${a.chart}|${a.account}`, { account: a.code, code: a.p2 }])),
  };
}

const list = (xs: string[]) => { const u = [...new Set(xs)]; return u.slice(0, 5).join(", ") + (u.length > 5 ? ` 외 ${u.length - 5}개` : ""); };

/** Everything that keeps a document out of the books. */
function examine(d: Doc, c: Context): { entity: Entity | undefined; reasons: Reason[] } {
  const reasons: Reason[] = [], add = (kind: Reason["kind"], text: string) => reasons.push({ kind, text });
  const entity = c.entities.find((e) => e.code === d.company);
  if (!entity) add("company", d.company ? `등록하지 않은 회사코드입니다: ${d.company}` : "회사코드가 없습니다");
  for (const f of d.faults) add("form", f);
  if (!c.years.has(d.year)) add("year", `${d.year || "회계연도가 없는"}${d.year ? "년은 열지 않은 연도입니다" : " 전표입니다"}`);
  else if (c.years.get(d.year)) add("year", `${d.year}년은 마감한 연도입니다`);
  if (d.date === null) { if (!d.faults.length) add("form", "전기일이 없습니다"); } else if (Number(d.date.slice(0, 4)) !== d.year) add("form", `전기일 ${d.date}이 회계연도 ${d.year}년에 속하지 않습니다`);
  if (entity) {
    const wrong = d.currencies.filter((x) => x !== entity.currency);
    if (d.kind === "journal" && wrong.length) add("form", `통화가 회사 통화 ${entity.currency}와 다릅니다: ${list(wrong.map((x) => x || "없음"))}`);
    const unmapped = d.lines.filter((l) => !c.map.get(`${entity.chart}|${l.account}`)?.account).map((l) => l.account || "계정 없음");
    if (unmapped.length) add("account", `매핑하지 않은 계정입니다: ${list(unmapped)}`);
    if (d.lines.some((l) => l.partner && l.partner === entity.partner)) add("form", "상대 그룹사가 자기 회사입니다");
  }
  const strangers = d.lines.filter((l) => l.partner && !c.entities.some((e) => e.partner === l.partner)).map((l) => l.partner);
  if (strangers.length) add("company", `그룹에 없는 상대 회사 ID입니다: ${list(strangers)}`);
  if (!d.faults.length) {
    const sum = cents(d.lines.reduce((s, l) => s + l.amount, 0));
    if (sum !== 0) add("form", `차변과 대변이 ${Math.abs(sum).toLocaleString("ko-KR")}만큼 맞지 않습니다. 빠진 줄이 있는지 확인해 주세요`);
    else if (d.lines.length < 2) add("form", "전표에 줄이 두 개 이상 있어야 합니다");
  }
  return { entity, reasons };
}

export interface Summary { loaded: number; same: number; review: number; excluded: number; returned: number; otherLedger: number; tagging: number }
const nothing = (): Summary => ({ loaded: 0, same: 0, review: 0, excluded: 0, returned: 0, otherLedger: 0, tagging: 0 });
const hash = (d: Doc) => createHash("sha256").update(JSON.stringify([d.company, d.year, d.doc, d.date, d.text, d.reference, d.currencies, d.lines.map((l) => [l.account, l.partner, l.amount, l.text, l.code, l.base, l.rate]), d.faults])).digest("hex");

/** Puts documents into the books, or on the list of accounting with the reasons why not. */
async function load(tx: Queryable, docs: (Doc & { importId: number })[], replace = false): Promise<Summary> {
  const c = await context(tx), done = nothing();
  const booked = new Map((await tx.query<{ id: number; key: string; hash: string }>(
    `select id, entity_id || '|' || fiscal_year || '|' || erp_doc as key, erp_hash as hash from journal_entries where import_id is not null`)).map((r) => [r.key, r]));
  const held = new Map((await tx.query<{ key: string; hash: string; status: string }>(
    "select company || '|' || fiscal_year || '|' || doc as key, hash, status from erp_reviews")).map((r) => [r.key, r]));
  const settled: object[] = [], reviews: object[] = [], removed: number[] = [], entries: object[] = [], lines: object[] = [], adjustments: object[] = [];
  for (const d of docs) {
    const h = hash(d), key = `${d.company}|${d.year}|${d.doc}`, { entity, reasons } = examine(d, c);
    const old = entity && booked.get(`${entity.id}|${d.year}|${d.doc}`);
    if (old?.hash === h) { done.same++; settled.push({ company: d.company, year: d.year, doc: d.doc }); continue; }
    if (held.get(key)?.status === "excluded" && held.get(key)!.hash === h) { done.excluded++; continue; }
    if (entity && !reasons.length && isReference(d.reference)) {
      const back = await takeBack(tx, d, entity, c);
      if (back === true) { done.returned++; settled.push({ company: d.company, year: d.year, doc: d.doc }); continue; }
      if (back) reasons.push(back);
    }
    if (old && !replace && !reasons.length) reasons.push({ kind: "replace", text: "이미 가져온 전표인데 내용이 바뀌었습니다" });
    if (reasons.length) {
      done.review++;
      const { importId, ...document } = d;
      reviews.push({ import_id: importId, company: d.company, entity_id: entity?.id ?? null, fiscal_year: d.year, doc: d.doc, document, hash: h, reasons });
      continue;
    }
    if (old) removed.push(old.id);
    settled.push({ company: d.company, year: d.year, doc: d.doc });
    done.loaded++;
    const at = { entity_id: entity!.id, fiscal_year: d.year, erp_doc: d.doc };
    entries.push({ ...at, entry_date: d.date, description: d.text || `ERP 전표 ${d.doc}`, source: d.kind === "opening" ? "opening" : "import", import_id: d.importId, erp_hash: h });
    d.lines.forEach((l, i) => {
      const to = c.map.get(`${entity!.chart}|${l.account}`)!, role = c.roles.get(to.account!) ?? null, partner = c.entities.find((e) => l.partner && e.partner === l.partner)?.id ?? null;
      const tagging = { code: tagOf(l.code, c.names) ?? to.code, base: l.base, rate: l.rate };
      // An opening balance has no treatment but the one of its account.
      const t = d.kind === "opening" && role !== "tangible" ? null : treat({ ...tagging, role, amount: l.amount, partner: partner !== null });
      if (t?.issue) done.tagging++;
      lines.push({ ...at, line_no: i + 1, account_code: to.account, amount: l.amount, partner_id: partner, erp_account: l.account, line_text: l.text || null, erp_tag: l.code,
        p2_code: t && tagging.code, p2_base: tagging.base, p2_rate: tagging.rate, p2_tag: t?.tag ?? null, p2_amount: t?.amount ?? null, p2_issue: t?.issue ?? null });
      for (const a of t?.adjustments ?? []) adjustments.push({ ...at, line_no: i + 1, item: a.item, adjustment: a.amount, election: a.election ?? null, assumed: a.assumed ?? null });
    });
  }
  const keys = "(company text, year int, doc text)";
  await each(settled, (json) => tx.query(`delete from erp_reviews r using jsonb_to_recordset($1::text::jsonb) as x${keys} where r.company = x.company and r.fiscal_year = x.year and r.doc = x.doc`, [json]));
  await each(reviews, (json) => tx.query(
    `insert into erp_reviews (import_id, company, entity_id, fiscal_year, doc, document, hash, reasons)
     select * from jsonb_to_recordset($1::text::jsonb) as x(import_id int, company text, entity_id int, fiscal_year int, doc text, document jsonb, hash text, reasons jsonb)
     on conflict (company, fiscal_year, doc) do update set import_id = excluded.import_id, entity_id = excluded.entity_id, document = excluded.document, hash = excluded.hash, reasons = excluded.reasons, status = 'open', note = ''`, [json]));
  await each(removed, (json) => tx.query("delete from journal_entries where id in (select value::int from jsonb_array_elements_text($1::text::jsonb))", [json]));
  await each(entries, (json) => tx.query(
    `insert into journal_entries (entity_id, fiscal_year, entry_date, description, source, import_id, erp_doc, erp_hash)
     select entity_id, fiscal_year, entry_date, description, source, import_id, erp_doc, erp_hash
     from jsonb_to_recordset($1::text::jsonb) as x(entity_id int, fiscal_year int, entry_date date, description text, source text, import_id int, erp_doc text, erp_hash text)`, [json]));
  const join = "join journal_entries e on e.entity_id = x.entity_id and e.fiscal_year = x.fiscal_year and e.erp_doc = x.erp_doc and e.import_id is not null";
  await each(lines, (json) => tx.query(
    `insert into journal_lines (entry_id, line_no, account_code, amount, partner_id, erp_account, line_text, erp_tag, p2_code, p2_base, p2_rate, p2_tag, p2_amount, p2_issue)
     select e.id, x.line_no, x.account_code, x.amount, x.partner_id, x.erp_account, x.line_text, x.erp_tag, x.p2_code, x.p2_base, x.p2_rate, x.p2_tag, x.p2_amount, x.p2_issue
     from jsonb_to_recordset($1::text::jsonb) as x(entity_id int, fiscal_year int, erp_doc text, line_no int, account_code text, amount numeric, partner_id int, erp_account text, line_text text, erp_tag text,
       p2_code text, p2_base numeric, p2_rate numeric, p2_tag text, p2_amount numeric, p2_issue text) ${join}`, [json]));
  await each(adjustments, (json) => tx.query(
    `insert into p2_adjustments (entry_id, line_no, entity_id, item, amount, election, assumed) select e.id, x.line_no, x.entity_id, x.item, x.adjustment, x.election, x.assumed
     from jsonb_to_recordset($1::text::jsonb) as x(entity_id int, fiscal_year int, erp_doc text, line_no int, item text, adjustment numeric, election text, assumed text) ${join}`, [json]));
  if (entries.length) await tx.query("update journal_entries set status = 'posted' where status = 'draft' and import_id is not null");
  return done;
}
async function each(rows: unknown[], run: (json: string) => Promise<unknown>) {
  for (let i = 0; i < rows.length; i += 2000) await run(JSON.stringify(rows.slice(i, i + 2000)));
}

/** A Pillar Two entry of this app that has been posted in the ERP. true: noted, and not counted twice. */
async function takeBack(tx: Queryable, d: Doc, entity: Entity, c: Context): Promise<true | Reason | null> {
  const id = Number(d.reference.split("-")[2]);
  const [e] = await tx.query<{ erp_doc: string | null; amount: number }>(
    `select j.erp_doc, sum(l.amount)::float8 as amount from journal_entries j join journal_lines l on l.entry_id = j.id join accounts a on a.code = l.account_code
     where j.id = $1 and j.entity_id = $2 and j.fiscal_year = $3 and j.source = 'pillar2' and j.status = 'posted' and a.role = 'p2_tax' group by j.erp_doc`, [id, entity.id, d.year]);
  if (!e) return { kind: "returned", text: `참조번호 ${d.reference}에 해당하는 확정된 필라2 전표가 없습니다` };
  if (e.erp_doc === d.doc) return true;
  if (e.erp_doc) return { kind: "returned", text: `필라2 전표 ${d.reference}은 이미 ERP 전표 ${e.erp_doc}(으)로 올라갔습니다` };
  const tax = cents(d.lines.filter((l) => c.roles.get(c.map.get(`${entity.chart}|${l.account}`)!.account!) === "p2_tax").reduce((s, l) => s + l.amount, 0));
  if (tax !== cents(e.amount)) return { kind: "returned", text: `필라2 전표 ${d.reference}의 금액은 ${e.amount.toLocaleString("ko-KR")}인데 ERP에는 ${tax.toLocaleString("ko-KR")}(으)로 올라갔습니다` };
  await tx.query("update journal_entries set erp_doc = $2 where id = $1", [id, d.doc]);
  return true;
}

// ---------------------------------------------------------------- the sheets
const text = (x: Cell) => String(x ?? "").trim();
function wanted(r: Row, sheet: string, key: string, label: string): string {
  const s = text(r.cells[key]);
  if (!s) throw new Error(`${sheet} 시트 ${r.row}행: ${label}이(가) 없습니다.`);
  return s;
}
function figure(r: Row, sheet: string, key: string, label: string): number | null {
  const x = toNumber(r.cells[key]);
  if (x === undefined) throw new Error(`${sheet} 시트 ${r.row}행: ${label}이(가) 숫자가 아닙니다.`);
  return x;
}

async function readCompanies(tx: Queryable, rows: Row[], year: number) {
  const known = await tx.query<{ id: number; key: string }>("select id, coalesce(erp_code, code) as key from entities"), id = new Map(known.map((e) => [toKey(e.key), e.id]));
  const seen = new Set<string>();
  for (const r of rows) {
    const code = wanted(r, "회사", "company", "회사코드"), key = toKey(code);
    if (seen.has(key)) continue; // further rows name further holders
    seen.add(key);
    const [name, country, currency] = [wanted(r, "회사", "name", "회사명"), wanted(r, "회사", "country", "소재지국").toUpperCase(), wanted(r, "회사", "currency", "통화").toUpperCase()];
    if (!/^[A-Z]{2}$/.test(country) || !/^[A-Z]{3}$/.test(currency)) throw new Error(`회사 시트 ${r.row}행: 소재지국은 KR, 통화는 KRW처럼 적어 주세요.`);
    const kind = text(r.cells.kind).toUpperCase();
    if (!["", "UPE", "EQUITY", "EXCLUDED", "INVESTMENT"].includes(kind)) throw new Error(`회사 시트 ${r.row}행: 구분은 UPE, EQUITY, EXCLUDED, INVESTMENT 중 하나입니다.`);
    const values = [name, country, currency, kind === "UPE", kind === "EQUITY", kind === "EXCLUDED", kind === "INVESTMENT", figure(r, "회사", "employees", "종업원 수") ?? 0, code, text(r.cells.partner) || code, text(r.cells.chart).toUpperCase()];
    if (id.has(key)) {
      const [now] = await tx.query<{ currency: string; used: boolean }>("select currency, exists (select 1 from journal_entries where entity_id = $1) as used from entities where id = $1", [id.get(key)!]);
      if (now.used && now.currency !== currency) throw new Error(`회사 시트 ${r.row}행: 전표가 있는 회사의 통화는 바꿀 수 없습니다.`);
      await tx.query(`update entities set name = $1, jurisdiction = $2, currency = $3, is_upe = $4, equity_method = $5, is_excluded = $6, is_investment = $7, employees = $8, erp_code = $9, erp_partner = $10, erp_chart = $11, controller_id = null where id = $12`, [...values, id.get(key)!]);
    } else {
      const [row] = await tx.query<{ id: number }>(
        `insert into entities (name, jurisdiction, currency, is_upe, equity_method, is_excluded, is_investment, employees, erp_code, erp_partner, erp_chart, code, first_year)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $9, (select case when count(*) > 1 then $12::int end from fiscal_years)) returning id`, [...values, year]);
      id.set(key, row.id);
      await setModules(tx, row.id, []); // its transactions come from the ERP
    }
  }
  const find = (r: Row, key: string, label: string) => {
    const k = toKey(r.cells[key]);
    if (!k) return null;
    if (!id.has(k)) throw new Error(`회사 시트 ${r.row}행: ${label} ${k}을(를) 찾을 수 없습니다.`);
    return id.get(k)!;
  };
  const held = new Set<number>();
  for (const r of rows) {
    const own = id.get(toKey(r.cells.company))!, controller = find(r, "controller", "지배하는 회사"), holder = find(r, "holder", "지분을 가진 회사") ?? controller, ratio = figure(r, "회사", "ratio", "지분율");
    if (controller !== null) await tx.query("update entities set controller_id = $2 where id = $1", [own, controller]);
    if (holder === null || ratio === null) continue;
    if (!(ratio > 0 && ratio <= 100)) throw new Error(`회사 시트 ${r.row}행: 지분율은 0보다 크고 100 이하여야 합니다.`);
    if (!held.has(own)) await tx.query("delete from holdings where investee_id = $1 and fiscal_year = $2", [own, year]);
    held.add(own);
    await tx.query("insert into holdings (fiscal_year, holder_id, investee_id, ratio, net_assets_acquired, investee_rate, holder_rate) values ($1, $2, $3, $4, $5, $6, $7)",
      [year, holder, own, ratio / 100, figure(r, "회사", "netAssets", "취득일 순자산") ?? 0, figure(r, "회사", "investeeRate", "취득일 환율") ?? 1, figure(r, "회사", "holderRate", "취득일 투자회사 환율") ?? 1]);
  }
  const [over] = await tx.query<{ name: string }>("select e.name from holdings h join entities e on e.id = h.investee_id where fiscal_year = $1 group by e.name having sum(ratio) > 1.00000001", [year]);
  if (over) throw new Error(`${over.name}의 지분율 합계가 100%를 넘습니다.`);
  // A country without a row would be read as one without the rules, silently.
  await tx.query("insert into jurisdiction_rules (fiscal_year, jurisdiction, name) select distinct $1::int, jurisdiction, jurisdiction from entities on conflict do nothing", [year]);
}

async function readAccounts(tx: Queryable, rows: Row[]) {
  const names = await loadConnection(tx);
  const accounts = new Set((await tx.query<{ code: string }>("select code from accounts")).map((a) => a.code));
  for (const r of rows) {
    const target = toKey(r.cells.target), code = tagOf(text(r.cells.code), names), account = toKey(wanted(r, "계정매핑", "account", "계정"));
    if (target && !accounts.has(target)) throw new Error(`계정매핑 시트 ${r.row}행: 이 도구에 없는 계정입니다: ${target}`);
    if (code && !p2Code(code)) throw new Error(`계정매핑 시트 ${r.row}행: 인터페이스에 없는 필라2 태그입니다: ${code}`);
    await tx.query(`insert into erp_accounts (chart, account, name, account_code, p2_code) values ($1, $2, $3, $4, $5)
      on conflict (chart, account) do update set name = case when excluded.name = '' then erp_accounts.name else excluded.name end, account_code = excluded.account_code, p2_code = excluded.p2_code`,
      [text(r.cells.chart).toUpperCase(), account, text(r.cells.name), target || null, code || null]);
  }
}

function journalDocs(rows: Row[], ledger: string): { docs: Doc[]; other: number } {
  // Two ledgers read as one would count every document twice.
  const ledgers = [...new Set(rows.map((r) => text(r.cells.ledger).toUpperCase()).filter(Boolean))];
  if (!ledger && ledgers.length > 1) throw new Error(`원장이 여럿 들어 있습니다: ${list(ledgers)}. 연결재무제표의 회계기준으로 쓰는 원장 하나를 적어 주세요.`);
  const docs = new Map<string, Doc>();
  let other = 0;
  for (const { row, cells: c } of rows) {
    if (ledger && text(c.ledger) && text(c.ledger).toUpperCase() !== ledger) { other++; continue; }
    const company = toKey(c.company), year = Number(toNumber(c.year)) || 0, doc = toKey(c.doc) || `번호 없음 (${row}행)`, key = `${company}|${year}|${doc}`;
    let d = docs.get(key);
    const date = toDate(c.date), currency = text(c.currency).toUpperCase();
    if (!d) docs.set(key, d = { kind: "journal", company, year, doc, date, text: text(c.text), reference: text(c.reference).toUpperCase(), currencies: [], lines: [], faults: [] });
    const fault = (s: string) => d.faults.push(`${row}행: ${s}`);
    if (!toKey(c.doc)) fault("전표번호가 없습니다");
    if (!date) fault(`전기일을 읽을 수 없습니다: ${text(c.date) || "없음"}`);
    else if (d.date !== date) { if (d.date === null) d.date = date; else fault("같은 전표에 전기일이 둘입니다"); }
    if (!d.currencies.includes(currency)) d.currencies.push(currency);
    d.reference ||= text(c.reference).toUpperCase();
    d.text ||= text(c.text);
    const read = (key: "amount" | "base" | "rate", label: string) => {
      const x = toNumber(c[key]);
      if (x === undefined) fault(`${label}이(가) 숫자가 아닙니다: ${text(c[key])}`);
      return x ?? null;
    };
    const amount = read("amount", "금액"), base = read("base", "태그 금액"), rate = read("rate", "태그 세율");
    if (amount === null && toNumber(c.amount) !== undefined) fault("금액이 없습니다");
    if (amount === 0) continue; // a statistical line changes nothing
    d.lines.push({ account: toKey(c.account), partner: toKey(c.partner), amount: cents(amount ?? 0), text: text(c.text), code: text(c.code).toUpperCase() || null, base: base === null ? null : cents(base), rate });
  }
  return { docs: [...docs.values()].filter((d) => d.lines.length || d.faults.length), other };
}

interface Balance { company: string; year: number; account: string; partner: string; opening: number; closing: number }
function balances(rows: Row[]): Balance[] {
  const out = new Map<string, Balance>();
  for (const r of rows) {
    const b: Balance = {
      company: toKey(wanted(r, "시산표", "company", "회사코드")), year: figure(r, "시산표", "year", "회계연도") ?? 0, account: toKey(wanted(r, "시산표", "account", "계정")), partner: toKey(r.cells.partner),
      opening: figure(r, "시산표", "opening", "기초잔액") ?? 0, closing: figure(r, "시산표", "closing", "기말잔액") ?? 0,
    };
    const key = [b.company, b.year, b.account, b.partner].join("|"), old = out.get(key);
    out.set(key, old ? { ...b, opening: old.opening + b.opening, closing: old.closing + b.closing } : b);
  }
  return [...out.values()].map((b) => ({ ...b, opening: cents(b.opening), closing: cents(b.closing) }));
}

/** Opening balances, and the whole year of a company that sends no journal. */
async function balanceDocs(tx: Queryable, all: Balance[], journals: Doc[]): Promise<Doc[]> {
  const docs: Doc[] = [], entities = (await context(tx)).entities, [{ first }] = await tx.query<{ first: number }>("select min(year) as first from fiscal_years");
  for (const key of new Set(all.map((b) => `${b.company}|${b.year}`))) {
    const own = all.filter((b) => `${b.company}|${b.year}` === key), { company, year } = own[0], entity = entities.find((e) => e.code === company);
    const make = (kind: Doc["kind"], of: (b: Balance) => number): Doc => ({
      kind, company, year, doc: kind === "opening" ? OPENING : MOVEMENT, date: kind === "opening" ? `${year}-01-01` : `${year}-12-31`, text: kind === "opening" ? OPENING : MOVEMENT, reference: "", currencies: [], faults: [],
      lines: own.map((b) => ({ account: b.account, partner: b.partner, amount: cents(of(b)), text: "", code: null, base: null, rate: null })).filter((l) => l.amount !== 0),
    });
    // Only the first year opens from a file; later years open from the closing of the year before.
    const [typed] = entity ? await tx.query("select 1 from journal_entries e where entity_id = $1 and fiscal_year = $2 and source = 'opening' and import_id is null and not exists (select 1 from journal_entries r where r.reverses_id = e.id)", [entity.id, year]) : [];
    const [started] = entity ? await tx.query<{ year: number | null }>("select first_year as year from entities where id = $1", [entity.id]) : [];
    if (!typed && (year === first || started?.year === year)) docs.push(make("opening", (b) => b.opening));
    const [seen] = await tx.query("select 1 from erp_reviews where company = $1 and fiscal_year = $2 and doc not in ($3, $4) union all select 1 from journal_entries where entity_id = $5 and fiscal_year = $2 and source = 'import' and erp_doc <> $4 limit 1", [company, year, OPENING, MOVEMENT, entity?.id ?? 0]);
    if (!seen && !journals.some((j) => j.company === company && j.year === year)) docs.push(make("movement", (b) => b.closing - b.opening));
  }
  return docs.filter((d) => d.lines.length);
}

export interface Options { year: number; ledger?: string }
async function take(tx: Queryable, fileName: string, book: Workbook, o: Options): Promise<Summary & { id: number }> {
  const [{ id }] = await tx.query<{ id: number }>("insert into erp_imports (file_name) values ($1) returning id", [fileName]);
  if (book.companies) await readCompanies(tx, book.companies, o.year);
  for (const r of book.rates ?? []) {
    const [year, average, closing] = [figure(r, "환율", "year", "회계연도"), figure(r, "환율", "average", "평균환율"), figure(r, "환율", "closing", "기말환율")];
    if (!(Number(average) > 0) || !(Number(closing) > 0)) throw new Error(`환율 시트 ${r.row}행: 환율은 0보다 커야 합니다.`);
    await tx.query("insert into fx_rates (fiscal_year, currency, average, closing) values ($1, $2, $3, $4) on conflict (fiscal_year, currency) do update set average = excluded.average, closing = excluded.closing", [year, wanted(r, "환율", "currency", "통화").toUpperCase(), average, closing]);
  }
  if (book.accounts) await readAccounts(tx, book.accounts);
  const { docs, other } = journalDocs(book.journals ?? [], (o.ledger ?? "").trim().toUpperCase()), sums = balances(book.balances ?? []), entities = (await context(tx)).entities;
  const chart = (company: string) => entities.find((e) => e.code === company)?.chart;
  // Accounts nobody has mapped yet appear in the list to be mapped, with the name the file gives.
  const names = new Map<string, { chart: string; account: string; name: string }>();
  const note = (company: string, account: string, name = "") => { const k = chart(company); if (k !== undefined && account && (name || !names.has(`${k}|${account}`))) names.set(`${k}|${account}`, { chart: k, account, name }); };
  for (const d of docs) for (const l of d.lines) note(d.company, l.account);
  for (const r of book.balances ?? []) note(toKey(r.cells.company), toKey(r.cells.account), text(r.cells.name));
  await each([...names.values()], (json) => tx.query(`insert into erp_accounts (chart, account, name) select chart, account, name from jsonb_to_recordset($1::text::jsonb) as x(chart text, account text, name text)
    on conflict (chart, account) do update set name = excluded.name where erp_accounts.name = ''`, [json]));
  const years = new Set((await tx.query<{ year: number }>("select year from fiscal_years")).map((y) => y.year));
  const stored = sums.flatMap((b) => { const e = entities.find((x) => x.code === b.company); return e && years.has(b.year) ? [{ ...b, entity_id: e.id }] : []; });
  // A trial balance replaces the one before it, as a whole.
  for (const k of new Set(stored.map((b) => `${b.entity_id}|${b.year}`))) await tx.query("delete from erp_balances where entity_id = $1 and fiscal_year = $2", k.split("|").map(Number));
  await each(stored, (json) => tx.query(`insert into erp_balances (import_id, entity_id, fiscal_year, account, partner, opening, closing) select ${id}, entity_id, year, account, partner, opening, closing
    from jsonb_to_recordset($1::text::jsonb) as x(entity_id int, year int, account text, partner text, opening numeric, closing numeric)`, [json]));
  // The journal takes the place of the movement a trial balance stood in with.
  for (const k of new Set(docs.map((d) => `${d.company}|${d.year}`))) {
    const [company, year] = k.split("|"), e = entities.find((x) => x.code === company);
    await tx.query("delete from erp_reviews where company = $1 and fiscal_year = $2 and doc = $3", [company, Number(year), MOVEMENT]);
    if (e) await tx.query("delete from journal_entries where entity_id = $1 and fiscal_year = $2 and erp_doc = $3 and import_id is not null", [e.id, Number(year), MOVEMENT]);
  }
  const done = await load(tx, [...await balanceDocs(tx, sums, docs), ...docs].map((d) => ({ ...d, importId: id })));
  await recheckIn(tx); // a mapping or a company in this file may settle what waited
  done.otherLedger = other;
  await tx.query("update erp_imports set summary = $2::text::jsonb where id = $1", [id, JSON.stringify(done)]);
  return { ...done, id };
}

export async function importFile(db: Database, fileName: string, bytes: Uint8Array, o: Options) {
  const book = await readFile(fileName, bytes, await loadConnection(db));
  return db.transaction((tx) => take(tx, fileName, book, o));
}
/** Opens the books of a group from a file that names its companies. */
export async function startFromErp(db: Database, fileName: string, bytes: Uint8Array, g: { name: string; currency: string; year: number; ledger?: string; /** Names the file uses: a key of PRESETS, or those of the interface. */ preset?: string | null }, then?: (tx: Queryable) => Promise<void>) {
  const preset = g.preset || null;
  if (preset && !PRESETS[preset]) throw new Error("열 이름의 예시를 찾을 수 없습니다.");
  const book = await readFile(fileName, bytes, { preset, columns: {}, tags: {} });
  if (!book.companies?.length) throw new Error("처음 올리는 파일에는 회사 시트가 있어야 합니다. 양식을 내려받아 확인해 주세요.");
  return db.transaction(async (tx) => {
    if ((await tx.query("select 1 from settings")).length) throw new Error("이미 자료가 있습니다.");
    await openBooks(tx, g);
    await tx.query("update settings set erp_preset = $1", [preset]);
    const done = await take(tx, fileName, book, g);
    if (!(await tx.query("select 1 from entities where is_upe")).length) throw new Error("회사 시트의 구분에 최종모기업(UPE)이 하나 있어야 합니다.");
    await then?.(tx);
    return done;
  });
}

// ---------------------------------------------------------------- what accounting does with the list
async function recheckIn(tx: Queryable): Promise<Summary> {
  const waiting = await tx.query<{ document: Doc; import_id: number }>("select document, import_id from erp_reviews where status = 'open' order by id");
  return waiting.length ? load(tx, waiting.map((r) => ({ ...r.document, importId: r.import_id }))) : nothing();
}
export const recheck = (db: Database) => db.transaction(recheckIn);

/** Takes the new contents of a document that is in the books already. */
export function replaceDocument(db: Database, reviewId: number): Promise<void> {
  return db.transaction(async (tx) => {
    const [r] = await tx.query<{ document: Doc; import_id: number }>("select document, import_id from erp_reviews where id = $1", [reviewId]);
    if (!r) throw new Error("검토할 전표를 찾을 수 없습니다.");
    const done = await load(tx, [{ ...r.document, importId: r.import_id }], true);
    if (done.review) throw new Error("다른 문제가 남아 있어 바꿀 수 없습니다.");
  });
}
/** Leaves a document out of the books for good, with the reason. null takes it back onto the list. */
export async function excludeDocument(db: Database, reviewId: number, note: string | null): Promise<void> {
  if (note !== null && !note.trim()) throw new Error("제외하는 이유를 적어 주세요.");
  await db.query("update erp_reviews set status = $2, note = $3 where id = $1", [reviewId, note === null ? "open" : "excluded", note?.trim() ?? ""]);
}
export function cancelImport(db: Database, id: number): Promise<void> {
  return db.transaction(async (tx) => {
    await tx.query("delete from journal_entries where import_id = $1", [id]);
    await tx.query("delete from erp_imports where id = $1", [id]);
  });
}

interface Booked extends Tagging { entry: number; line: number; entity: number; chart: string; account: string; target: string; amount: number; partner: boolean; role: Role | null; opening: boolean; /** The tag as the ERP sent it. */ sent: string | null }
/** Lines read from the ERP, in years that are open. */
const bookedLines = (tx: Queryable, where: string, params: (string | number | boolean | null)[]) => tx.query<Booked>(
  `select l.entry_id as entry, l.line_no as line, e.entity_id as entity, n.erp_chart as chart, l.erp_account as account, l.account_code as target, l.amount::float8 as amount, l.partner_id is not null as partner, a.role,
          e.source = 'opening' as opening, l.erp_tag as sent, l.p2_code as code, l.p2_base::float8 as base, l.p2_rate::float8 as rate
   from journal_lines l join journal_entries e on e.id = l.entry_id join entities n on n.id = e.entity_id join accounts a on a.code = l.account_code join fiscal_years y on y.year = e.fiscal_year
   where e.import_id is not null and not y.closed and ${where} order by l.entry_id, l.line_no`, params);

/** Gives a line its account and its Pillar Two treatment anew. */
async function settle(tx: Queryable, l: Booked) {
  const t = l.opening && l.role !== "tangible" ? null : treat(l);
  await tx.query("update journal_lines set account_code = $3, p2_code = $4, p2_base = $5, p2_rate = $6, p2_tag = $7, p2_amount = $8, p2_issue = $9 where entry_id = $1 and line_no = $2",
    [l.entry, l.line, l.target, l.code, l.base, l.rate, t?.tag ?? null, t?.amount ?? null, t?.issue ?? null]);
  await tx.query("delete from p2_adjustments where entry_id = $1 and line_no = $2", [l.entry, l.line]);
  for (const a of t?.adjustments ?? []) {
    await tx.query("insert into p2_adjustments (entry_id, line_no, entity_id, item, amount, election, assumed) values ($1, $2, $3, $4, $5, $6, $7)", [l.entry, l.line, l.entity, a.item, a.amount, a.election ?? null, a.assumed ?? null]);
  }
}

/** Decides the Pillar Two treatment of lines from the ERP. The entry itself does not change. */
export function decide(db: Database, o: { entryId: number; lineNo: number; tagging: Tagging; /** All open lines of the same account and company. */ alike?: boolean; /** Also for files to come. */ always?: boolean }): Promise<number> {
  return db.transaction(async (tx) => {
    const lines = await bookedLines(tx, `((l.entry_id = $1 and l.line_no = $2) or ($3::boolean and l.p2_issue is not null and (e.entity_id, e.fiscal_year, l.erp_account)
      = (select y.entity_id, y.fiscal_year, x.erp_account from journal_lines x join journal_entries y on y.id = x.entry_id where x.entry_id = $1 and x.line_no = $2)))`, [o.entryId, o.lineNo, o.alike ?? false]);
    if (!lines.length) throw new Error("ERP에서 가져온 전표 줄을 찾을 수 없습니다. 마감한 연도인지 확인해 주세요.");
    if (!o.tagging.code) throw new Error("필라2 태그를 골라 주세요.");
    if (o.alike && lines.length > 1 && o.tagging.base !== null) throw new Error("태그 금액은 줄마다 다르므로 여러 줄에 한꺼번에 넣을 수 없습니다.");
    for (const l of lines) {
      const { issue } = treat({ ...l, ...o.tagging });
      if (issue) throw new Error(`${issue}.`);
      await settle(tx, { ...l, ...o.tagging });
    }
    if (o.always) {
      const c = p2Code(o.tagging.code)!;
      if (c.base?.required || c.rate?.required) throw new Error("태그 금액이나 세율이 필요한 태그는 계정의 기본값으로 쓸 수 없습니다.");
      await tx.query("update erp_accounts set p2_code = $3 where chart = $1 and account = $2", [lines[0].chart, lines[0].account, o.tagging.code]);
    }
    return lines.length;
  });
}

/** Connects accounts of the ERP with ours. Lines read before follow, in the years that are open. */
export async function mapAccounts(db: Database, rows: { chart: string; account: string; name?: string; target: string | null; code: string | null }[]): Promise<Summary> {
  return db.transaction(async (tx) => {
    const roles = (await context(tx)).roles;
    for (const r of rows) {
      const account = toKey(r.account);
      if (r.code && !p2Code(r.code)) throw new Error(`인터페이스에 없는 필라2 태그입니다: ${r.code}`);
      if (!account) throw new Error("ERP 계정 번호를 입력해 주세요.");
      const lines = await bookedLines(tx, "n.erp_chart = $1 and l.erp_account = $2", [r.chart, account]);
      if (!r.target && lines.length) throw new Error(`${account} 계정으로 가져온 전표가 있어 매핑을 비울 수 없습니다.`);
      await tx.query(`insert into erp_accounts (chart, account, name, account_code, p2_code) values ($1, $2, $3, $4, $5)
        on conflict (chart, account) do update set account_code = excluded.account_code, p2_code = excluded.p2_code, name = case when excluded.name = '' then erp_accounts.name else excluded.name end`, [r.chart, account, r.name ?? "", r.target, r.code]);
      for (const l of lines) {
        const next = { ...l, target: r.target!, role: roles.get(r.target!) ?? null, code: l.opening ? l.code : l.code ?? r.code };
        if (next.target !== l.target || next.code !== l.code) await settle(tx, next);
      }
    }
    return recheckIn(tx);
  });
}
/** Connects the names and tag values of the company with the interface. Lines read before follow, in the years that are open, unless accounting has chosen their tag. */
export function saveConnection(db: Database, next: Connection): Promise<{ lines: number }> {
  return db.transaction(async (tx) => {
    const before = await loadConnection(tx);
    if (next.preset && !PRESETS[next.preset]) throw new Error("열 이름의 예시를 찾을 수 없습니다.");
    await tx.query("update settings set erp_preset = $1", [next.preset]);
    await tx.query("delete from erp_columns");
    for (const s of SHEETS) {
      const seen = new Set<string>();
      for (const c of s.columns) {
        const name = next.columns[s.kind]?.[c.key]?.trim();
        if (!name) continue;
        if (seen.has(plain(name))) throw new Error(`${s.name} 시트에서 열 이름 ${name}을(를) 두 번 연결했습니다.`);
        seen.add(plain(name));
        await tx.query("insert into erp_columns (sheet, key, name) values ($1, $2, $3)", [s.kind, c.key, name]);
      }
    }
    await tx.query("delete from erp_tags");
    for (const [value, code] of Object.entries(next.tags)) {
      if (!plain(value)) throw new Error("연결할 회사의 태그 값을 적어 주세요.");
      if (!p2Code(code)) throw new Error(`${value}에 연결할 태그를 골라 주세요.`);
      await tx.query("insert into erp_tags (value, code) values ($1, $2) on conflict (value) do update set code = excluded.code", [plain(value), code]);
    }
    const names = await loadConnection(tx);
    let lines = 0;
    for (const l of await bookedLines(tx, "l.erp_tag is not null", [])) {
      const code = tagOf(l.sent, names);
      if (l.opening || code === l.code || tagOf(l.sent, before) !== l.code) continue;
      await settle(tx, { ...l, code });
      lines++;
    }
    return { lines };
  });
}
/** Tag values the ERP has sent that nobody has connected. */
export async function unknownTags(db: Queryable): Promise<{ value: string; lines: number }[]> {
  const names = await loadConnection(db);
  const sent = await db.query<{ value: string; lines: number }>("select l.erp_tag as value, count(*)::int as lines from journal_lines l where l.erp_tag is not null group by 1 order by 1");
  return sent.filter((t) => !p2Code(tagOf(t.value, names)));
}
export function nameCompany(db: Database, e: { id: number; code: string; partner: string; chart: string }): Promise<Summary> {
  return db.transaction(async (tx) => {
    await tx.query("update entities set erp_code = $2, erp_partner = $3, erp_chart = $4 where id = $1", [e.id, e.code.trim() || null, e.partner.trim() || null, e.chart.trim().toUpperCase()]);
    return recheckIn(tx);
  });
}

// ---------------------------------------------------------------- reading
export interface ErpAccount { chart: string; account: string; name: string; target: string | null; code: string | null; lines: number }
export const listAccounts = (db: Queryable) => db.query<ErpAccount>(
  `select m.chart, m.account, m.name, m.account_code as target, m.p2_code as code,
          (select count(*) from journal_lines l join journal_entries j on j.id = l.entry_id join entities e on e.id = j.entity_id where l.erp_account = m.account and e.erp_chart = m.chart)::int as lines
   from erp_accounts m order by m.account_code is not null, m.chart, m.account`);
export interface Review { id: number; entityId: number | null; entity: string | null; company: string; year: number; doc: string; document: Doc; reasons: Reason[]; status: "open" | "excluded"; note: string; file: string }
export const listReviews = (db: Queryable, entityId?: number) => db.query<Review>(
  `select r.id, r.entity_id as "entityId", e.name as entity, r.company, r.fiscal_year as year, r.doc, r.document, r.reasons, r.status, r.note, i.file_name as file
   from erp_reviews r join erp_imports i on i.id = r.import_id left join entities e on e.id = r.entity_id where $1::int is null or r.entity_id = $1 order by r.status desc, r.id`, [entityId ?? null]);
export interface OpenLine { entryId: number; lineNo: number; entityId: number; entity: string; code: string; currency: string; doc: string; date: string; text: string; erpAccount: string; erpName: string; account: string; role: Role | null; amount: number; partner: string | null; p2Code: string | null; issue: string }
/** Lines in the books whose Pillar Two treatment accounting must look at. */
export const listOpenLines = (db: Queryable, year: number, entityId?: number) => db.query<OpenLine>(
  `select l.entry_id as "entryId", l.line_no as "lineNo", e.id as "entityId", e.name as entity, e.code, e.currency, j.erp_doc as doc, j.entry_date::text as date, coalesce(l.line_text, j.description) as text,
          l.erp_account as "erpAccount", coalesce(m.name, '') as "erpName", a.name as account, a.role, l.amount::float8 as amount, p.name as partner, l.p2_code as "p2Code", l.p2_issue as issue
   from journal_lines l join journal_entries j on j.id = l.entry_id join entities e on e.id = j.entity_id join accounts a on a.code = l.account_code
     left join entities p on p.id = l.partner_id left join erp_accounts m on m.chart = e.erp_chart and m.account = l.erp_account
   where l.p2_issue is not null and j.fiscal_year = $1 and ($2::int is null or e.id = $2) order by e.id, l.erp_account, j.entry_date, l.entry_id, l.line_no`, [year, entityId ?? null]);
export interface Import { id: number; file: string; at: string; summary: Partial<Summary>; entries: number }
export const listImports = (db: Queryable) => db.query<Import>(
  `select i.id, i.file_name as file, i.created_at::text as at, i.summary, (select count(*) from journal_entries j where j.import_id = i.id)::int as entries from erp_imports i order by i.id desc`);

export interface Difference { entityId: number; account: string; name: string; erp: number; books: number }
/** The trial balance of the ERP against the books made from its journal, for each company that sent one. */
export async function reconcile(db: Queryable, year: number): Promise<{ entityId: number; accounts: number; differences: Difference[] }[]> {
  const rows = await db.query<Difference>(
    // An account nobody has mapped stands by itself under its own number.
    `with merged as (select b.entity_id, m.account_code, case when m.account_code is null then b.account end as raw, min(m.name) as raw_name, sum(b.closing) as amount
        from erp_balances b join entities e on e.id = b.entity_id left join erp_accounts m on m.chart = e.erp_chart and m.account = b.account where b.fiscal_year = $1 group by 1, 2, 3),
      books as (select j.entity_id, l.account_code, sum(l.amount) as amount from journal_entries j join journal_lines l on l.entry_id = j.id
        where j.fiscal_year = $1 and j.status = 'posted' and (j.import_id is not null or j.source = 'opening' or (j.source = 'pillar2' and j.erp_doc is not null))
          and j.entity_id in (select entity_id from merged) group by 1, 2)
     select coalesce(x.entity_id, b.entity_id) as "entityId", coalesce(x.raw, x.account_code, b.account_code) as account, coalesce(a.name, x.raw_name, '') as name, coalesce(x.amount, 0)::float8 as erp, coalesce(b.amount, 0)::float8 as books
     from merged x full join books b on b.entity_id = x.entity_id and b.account_code = x.account_code left join accounts a on a.code = coalesce(x.account_code, b.account_code) order by 1, 2`, [year]);
  return [...new Set(rows.map((r) => r.entityId))].map((entityId) => {
    const own = rows.filter((r) => r.entityId === entityId);
    return { entityId, accounts: own.length, differences: own.filter((r) => Math.abs(r.erp - r.books) >= 0.005) };
  });
}

export interface Posting { id: number; entityId: number; entity: string; code: string; company: string; currency: string; date: string; description: string; status: string; erpDoc: string | null; reference: string; lines: { account: string | null; name: string; amount: number }[]; problem: string | null }
/** The Pillar Two entries of a year in the accounts of the ERP. */
export async function listPostings(db: Queryable, year: number): Promise<Posting[]> {
  const rows = await db.query<Omit<Posting, "lines" | "problem" | "reference"> & { chart: string }>(
    `select j.id, e.id as "entityId", e.name as entity, e.code, coalesce(e.erp_code, e.code) as company, e.erp_chart as chart, e.currency, j.entry_date::text as date, j.description, j.status, j.erp_doc as "erpDoc"
     from journal_entries j join entities e on e.id = j.entity_id where j.fiscal_year = $1 and j.source = 'pillar2' and not exists (select 1 from journal_entries r where r.reverses_id = j.id) order by j.id`, [year]);
  const map = await db.query<{ chart: string; account: string; target: string }>("select chart, account, account_code as target from erp_accounts where account_code is not null");
  const out: Posting[] = [];
  for (const { chart, ...r } of rows) {
    const lines = await db.query<{ target: string; name: string; amount: number }>("select l.account_code as target, a.name, l.amount::float8 as amount from journal_lines l join accounts a on a.code = l.account_code where entry_id = $1 order by line_no", [r.id]);
    const problems: string[] = [];
    out.push({
      ...r, reference: reference(year, r.id),
      lines: lines.map((l) => {
        const own = map.filter((m) => m.chart === chart && m.target === l.target);
        if (own.length !== 1) problems.push(own.length ? `${l.name}에 연결한 ERP 계정이 둘 이상입니다: ${own.map((m) => m.account).join(", ")}` : `${l.name}에 연결한 ERP 계정이 없습니다`);
        return { account: own.length === 1 ? own[0].account : null, name: l.name, amount: l.amount };
      }),
      problem: problems.join(". ") || null,
    });
  }
  return out;
}
