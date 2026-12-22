"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { database } from "../db/client.ts";
import * as ledger from "../db/ledger.ts";
import { draftPillar2Entries } from "../db/queries.ts";
import { seed } from "../db/seed.ts";
import * as start from "../db/start.ts";
import { EVENT_TYPES, eventType } from "../lib/events/rules.ts";
import { MODULE_KEYS, P2_TAGS, type Values } from "../lib/events/types.ts";
import { companyPath, currentYear, eventPath } from "./data.ts";

export interface FormState { error?: string; done?: string }

/** Runs a change and turns a failure into a message on the form. */
async function change(run: () => Promise<string | void>): Promise<FormState> {
  if (process.env.DEMO_READONLY === "1") return { error: "공개 데모에서는 바꿀 수 없습니다. 내려받아 실행하면 모두 써 볼 수 있습니다." };
  try {
    const done = await run();
    revalidatePath("/", "layout");
    return { done: done ?? "저장했습니다." };
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === "23505") return { error: "이미 등록된 값입니다." };
    if (code === "23503") return { error: "연결된 자료가 없습니다. 회계연도와 회사를 확인해 주세요." };
    if (code === "23514") return { error: "입력한 값의 조합이 허용되지 않습니다." };
    if (code === "22003") return { error: "숫자가 너무 큽니다." };
    return { error: e instanceof Error ? e.message : "저장하지 못했습니다." };
  }
}
/** The page of an event or an entry. */
async function pathOf(table: "business_events" | "journal_entries", id: number): Promise<string> {
  const type = table === "business_events" ? "x.type" : "null::text";
  const [row] = await (await database()).query<{ code: string; type: string | null }>(
    `select e.code, ${type} as type from ${table} x join entities e on e.id = x.entity_id where x.id = $1`, [id]);
  if (!row) throw new Error("자료를 찾을 수 없습니다.");
  return row.type ? eventPath({ id, type: row.type, code: row.code }) : `${companyPath(row)}/journals/${id}`;
}
const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const optional = (f: FormData, k: string) => (text(f, k) ? Number(text(f, k).replaceAll(",", "")) : null);
const number = (f: FormData, k: string, label: string) => {
  const n = optional(f, k);
  if (n === null || !Number.isFinite(n)) throw new Error(`${label}을(를) 숫자로 입력해 주세요.`);
  return n;
};

function checkPlace(jurisdiction: string, currency: string) {
  if (!/^[A-Z]{2}$/.test(jurisdiction)) throw new Error("소재지국은 KR처럼 두 글자로 입력해 주세요.");
  if (!/^[A-Z]{3}$/.test(currency)) throw new Error("통화는 KRW처럼 세 글자로 입력해 주세요.");
}

function eventValues(type: string, f: FormData): Values {
  return Object.fromEntries(eventType(type).fields.map((field) => {
    const raw = text(f, `v.${field.key}`);
    if (!raw) return [field.key, null];
    return [field.key, field.kind === "select" ? raw : Number(raw.replaceAll(",", ""))];
  }));
}

export async function createEvent(_: FormState, f: FormData): Promise<FormState> {
  let id = 0;
  const state = await change(async () => {
    const type = text(f, "type");
    id = (await ledger.recordEvent(await database(), {
      type, entityId: number(f, "entity", "회사"), date: text(f, "date"), description: text(f, "description"), values: eventValues(type, f),
    })).id;
  });
  if (state.error) return state;
  redirect(await pathOf("business_events", id));
}

export async function answerEvent(_: FormState, f: FormData): Promise<FormState> {
  return change(async () => {
    const status = await ledger.answerEvent(await database(), number(f, "id", "거래"), eventValues(text(f, "type"), f));
    return { posted: "전표에 반영했습니다.", awaiting_approval: "전표를 만들었습니다. 승인하면 확정됩니다.", needs_judgement: "저장했습니다. 아직 답하지 않은 항목이 있습니다.", no_entry: "전표가 필요 없는 거래로 정리했습니다.", void: "" }[status];
  });
}
export async function voidEvent(_: FormState, f: FormData) {
  return change(async () => {
    await ledger.voidEvent(await database(), number(f, "id", "거래"));
    return "거래를 취소했습니다.";
  });
}

export async function createEntry(_: FormState, f: FormData): Promise<FormState> {
  let id = 0;
  const state = await change(async () => {
    const lines = f.getAll("account").flatMap((account, i) => {
      const at = (k: string) => String(f.getAll(k)[i] ?? "").trim().replaceAll(",", "");
      const debit = Number(at("debit") || 0), credit = Number(at("credit") || 0);
      if (!Number.isFinite(debit) || !Number.isFinite(credit) || debit < 0 || credit < 0) throw new Error("차변과 대변에는 0 이상의 숫자를 입력해 주세요.");
      if (debit && credit) throw new Error("한 줄에는 차변이나 대변 중 하나만 입력해 주세요.");
      if (!debit && !credit) return [];
      if (!account) throw new Error("계정과목을 골라 주세요.");
      const tag = at("tag");
      return [{ account: String(account), amount: debit - credit, partnerId: at("partner") ? Number(at("partner")) : null, p2Tag: tag in P2_TAGS ? tag : null }];
    });
    const date = text(f, "date");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("전표일을 입력해 주세요.");
    if (!text(f, "description")) throw new Error("적요를 입력해 주세요.");
    id = await ledger.recordManual(await database(), {
      entityId: number(f, "entity", "회사"), year: Number(date.slice(0, 4)), date, description: text(f, "description"), eventId: optional(f, "event"), lines,
      opening: f.get("opening") === "on",
    }, text(f, "intent") !== "draft");
  });
  if (state.error) return state;
  redirect(await pathOf("journal_entries", id));
}
export async function approveEntry(_: FormState, f: FormData) {
  return change(async () => {
    await ledger.approveEntry(await database(), number(f, "id", "전표"));
    return "전표를 확정했습니다.";
  });
}
export async function deleteDraft(_: FormState, f: FormData): Promise<FormState> {
  let to = "";
  const state = await change(async () => {
    const id = number(f, "id", "전표");
    to = await pathOf("journal_entries", id);
    await ledger.deleteDraft(await database(), id);
  });
  if (state.error) return state;
  redirect(to.slice(0, to.lastIndexOf("/")));
}
export async function reverseEntry(_: FormState, f: FormData): Promise<FormState> {
  let id = 0;
  const state = await change(async () => void (id = await ledger.reverseEntry(await database(), number(f, "id", "전표"))));
  if (state.error) return state;
  redirect(await pathOf("journal_entries", id));
}
export async function draftPillar2(_: FormState, _f: FormData): Promise<FormState> {
  return change(async () => {
    const n = await draftPillar2Entries(await database(), await currentYear());
    return n ? `임시 전표 ${n}건을 만들었습니다. 각 회사의 전표 화면에서 승인하면 확정됩니다.` : "추가세액이 없어 만들 전표가 없습니다.";
  });
}

export async function addSecurity(_: FormState, f: FormData) {
  return change(async () => {
    const name = text(f, "name"), issued = number(f, "issued", "발행주식 수");
    if (!name) throw new Error("종목 이름을 입력해 주세요.");
    if (issued <= 0) throw new Error("발행주식 수는 0보다 커야 합니다.");
    await (await database()).query("insert into securities (name, issued_shares) values ($1, $2)", [name, issued]);
    return `${name}을(를) 등록했습니다.`;
  });
}
export async function addOpeningLot(_: FormState, f: FormData) {
  return change(async () => ledger.addOpeningLot(await database(), {
    entityId: number(f, "entity", "회사"), securityId: number(f, "security", "종목"), date: text(f, "date"), shares: number(f, "shares", "주식 수"), cost: number(f, "cost", "취득원가"),
  }));
}
export async function setCostMethod(_: FormState, f: FormData) {
  return change(async () => ledger.setCostMethod(await database(), text(f, "method") === "fifo" ? "fifo" : "average"));
}
export async function saveElections(_: FormState, f: FormData) {
  return change(async () => {
    const year = await currentYear();
    await (await database()).transaction(async (tx) => {
      await tx.query("delete from p2_elections where fiscal_year = $1", [year]);
      await tx.query("delete from p2_portfolio_elections where fiscal_year = $1", [year]);
      for (const x of f.getAll("portfolio")) await tx.query("insert into p2_portfolio_elections (fiscal_year, entity_id) values ($1, $2)", [year, Number(x)]);
      for (const x of f.getAll("election")) {
        const [jurisdiction, article] = String(x).split("|");
        await tx.query("insert into p2_elections (fiscal_year, jurisdiction, article) values ($1, $2, $3)", [year, jurisdiction, article]);
      }
    });
  });
}

export async function saveModules(_: FormState, f: FormData) {
  return change(async () => {
    const entity = number(f, "entity", "회사"), on = f.getAll("module");
    await (await database()).transaction((tx) => start.setModules(tx, entity, MODULE_KEYS.filter((k) => on.includes(k))));
    return "모듈을 저장했습니다.";
  });
}

// ---- The first screen
export async function startCompany(_: FormState, f: FormData) {
  return change(async () => {
    const [name, currency, jurisdiction, year] = [text(f, "name"), text(f, "currency").toUpperCase(), text(f, "jurisdiction").toUpperCase(), number(f, "year", "회계연도")];
    if (!name) throw new Error("회사명을 입력해 주세요.");
    checkPlace(jurisdiction, currency);
    const on = f.getAll("module");
    if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new Error("회계연도는 2026처럼 네 자리로 입력해 주세요.");
    await start.startCompany(await database(), { name, currency, jurisdiction, year, modules: MODULE_KEYS.filter((k) => on.includes(k)) });
  });
}
export async function startSample(_: FormState, _f: FormData) {
  return change(async () => void (await seed(await database())));
}

// ---- Master data
export async function setPosting(_: FormState, f: FormData) {
  return change(async () => {
    const db = await database();
    for (const t of EVENT_TYPES) {
      await db.query(`insert into posting_rules (event_type, auto_post) values ($1, $2) on conflict (event_type) do update set auto_post = excluded.auto_post`,
        [t.key, f.get(t.key) === "on"]);
    }
  });
}
export async function addEntity(_: FormState, f: FormData) {
  return change(async () => {
    const kind = text(f, "kind");
    const [code, name, jurisdiction, currency] = [text(f, "code"), text(f, "name"), text(f, "jurisdiction").toUpperCase(), text(f, "currency").toUpperCase()];
    if (!code || !name) throw new Error("코드와 회사명을 입력해 주세요.");
    checkPlace(jurisdiction, currency);
    const controller = kind === "equity" ? null : optional(f, "controller");
    if (kind !== "equity" && controller === null) throw new Error("직접 지배하는 회사를 골라 주세요.");
    const db = await database();
    // With its second company a single company becomes a group, and the first screen needs a name for it.
    await db.query("update settings set group_name = group_name || ' 그룹' where (select count(*) from entities) = 1 and right(group_name, 2) <> '그룹'");
    await db.query(
      `insert into entities (code, name, jurisdiction, currency, controller_id, employees, equity_method, is_investment, is_excluded)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [code, name, jurisdiction, currency, controller, optional(f, "employees") ?? 0, kind === "equity", kind === "investment", kind === "excluded"]);
    return `${name}을(를) 추가했습니다. 지분도 등록해 주세요.`;
  });
}
export async function saveHolding(_: FormState, f: FormData) {
  return change(async () => {
    const ratio = number(f, "ratio", "지분율") / 100;
    if (ratio <= 0 || ratio > 1) throw new Error("지분율은 0보다 크고 100 이하여야 합니다.");
    const db = await database();
    const investee = number(f, "investee", "피투자회사"), holder = number(f, "holder", "투자회사");
    const [{ others }] = await db.query<{ others: number }>(
      "select coalesce(sum(ratio), 0)::float8 as others from holdings where investee_id = $1 and holder_id <> $2", [investee, holder]);
    if (others + ratio > 1 + 1e-9) throw new Error(`다른 회사가 이미 ${(others * 100).toFixed(2)}%를 보유하고 있어 합계가 100%를 넘습니다.`);
    await db.query(
      `insert into holdings (holder_id, investee_id, ratio, net_assets_acquired, investee_rate, holder_rate) values ($1, $2, $3, $4, $5, $6)
       on conflict (holder_id, investee_id) do update set ratio = excluded.ratio, net_assets_acquired = excluded.net_assets_acquired,
         investee_rate = excluded.investee_rate, holder_rate = excluded.holder_rate`,
      [holder, investee, ratio, number(f, "assets", "취득일 순자산"), optional(f, "investeeRate") ?? 1, optional(f, "holderRate") ?? 1]);
  });
}
export async function saveRate(_: FormState, f: FormData) {
  return change(async () => {
    const currency = text(f, "currency").toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) throw new Error("통화는 USD처럼 세 글자로 입력해 주세요.");
    await (await database()).query(
      `insert into fx_rates (fiscal_year, currency, average, closing) values ($1, $2, $3, $4)
       on conflict (fiscal_year, currency) do update set average = excluded.average, closing = excluded.closing`,
      [await currentYear(), currency, number(f, "average", "평균환율"), number(f, "closing", "기말환율")]);
  });
}
export async function saveRule(_: FormState, f: FormData) {
  return change(async () => {
    const j = text(f, "jurisdiction").toUpperCase();
    if (!/^[A-Z]{2}$/.test(j)) throw new Error("국가는 KR처럼 두 글자로 입력해 주세요.");
    const on = (k: string) => f.get(k) === "on";
    await (await database()).query(
      `insert into jurisdiction_rules (fiscal_year, jurisdiction, name, iir, qiir, domestic_iir, self_iir, qutpr, qdmtt, cbcr_safe_harbour)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       on conflict (fiscal_year, jurisdiction) do update set name = excluded.name, iir = excluded.iir, qiir = excluded.qiir, domestic_iir = excluded.domestic_iir,
         self_iir = excluded.self_iir, qutpr = excluded.qutpr, qdmtt = excluded.qdmtt, cbcr_safe_harbour = excluded.cbcr_safe_harbour`,
      [await currentYear(), j, text(f, "name") || j, on("iir"), on("qiir"), on("domesticIir"), on("selfIir"), on("qutpr"), on("qdmtt"), on("cbcr")]);
  });
}
export async function saveHistorical(_: FormState, f: FormData) {
  return change(async () => {
    // Entered credit positive, the way equity is read; stored debit positive.
    await (await database()).query(
      `insert into historical_equity (fiscal_year, entity_id, account_code, amount) values ($1, $2, $3, $4)
       on conflict (fiscal_year, entity_id, account_code) do update set amount = excluded.amount`,
      [await currentYear(), number(f, "entity", "회사"), text(f, "account"), -number(f, "amount", "환산액")]);
  });
}
export async function saveInventoryProfit(_: FormState, f: FormData) {
  return change(async () => {
    const seller = number(f, "seller", "판매회사"), buyer = number(f, "buyer", "매입회사");
    if (seller === buyer) throw new Error("판매회사와 매입회사가 같습니다.");
    const rate = number(f, "rate", "세율");
    if (rate < 0 || rate > 100) throw new Error("세율은 0에서 100 사이여야 합니다.");
    await (await database()).query(
      `insert into inventory_profits (fiscal_year, seller_id, buyer_id, opening, closing, tax_rate) values ($1, $2, $3, $4, $5, $6)
       on conflict (fiscal_year, seller_id, buyer_id) do update set opening = excluded.opening, closing = excluded.closing, tax_rate = excluded.tax_rate`,
      [await currentYear(), seller, buyer, number(f, "opening", "기초 미실현이익"), number(f, "closing", "기말 미실현이익"), rate / 100]);
  });
}
