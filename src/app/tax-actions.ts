"use server";
import { database } from "../db/client.ts";
import { fileVatReturn, reverseEntry } from "../db/ledger.ts";
import { seedSole } from "../db/seed-sole.ts";
import * as start from "../db/start.ts";
import * as tax from "../db/tax.ts";
import { modulesFor } from "../lib/events/types.ts";
import { INCOME_INPUTS, type IncomeAnswers } from "../lib/tax/income.ts";
import type { IndustryKey, Profile, Regime } from "../lib/tax/profile.ts";
import type { Period } from "../lib/tax/vat.ts";
import { change, type FormState, number, optional, text } from "./change.ts";
import { currentYear } from "./data.ts";

const entityOf = (f: FormData) => number(f, "entity", "회사");
const positive = (f: FormData, k: string, label: string) => {
  const n = optional(f, k) ?? 0;
  if (!Number.isFinite(n) || n < 0) throw new Error(`${label}은(는) 0 이상의 숫자로 입력해 주세요.`);
  return n;
};
function profile(f: FormData): Profile {
  return {
    regime: text(f, "regime") as Regime, industry: text(f, "industry") as IndustryKey, consumer: f.get("consumer") === "on", priorSales: positive(f, "priorSales", "직전 연도 수입금액"),
    efile: f.get("efile") === "on", licensed: f.get("licensed") === "on", halfYearly: f.get("halfYearly") === "on",
  };
}

export async function startSole(_: FormState, f: FormData) {
  return change(async () => {
    const name = text(f, "name"), year = number(f, "year", "연도"), on = f.getAll("module");
    if (!name) throw new Error("상호를 입력해 주세요.");
    if (!Number.isInteger(year) || year < 2025 || year > 2100) throw new Error("연도는 2026처럼 네 자리로 입력해 주세요. 세금 규정은 2025년부터 있습니다.");
    const db = await database();
    await start.startCompany(db, { name, currency: "KRW", jurisdiction: "KR", year, legalForm: "individual", modules: modulesFor("individual").filter((k) => on.includes(k)) }, async (tx, id) => {
      await tax.writeProfile(tx, id, year, { ...profile(f), efile: true });
    });
  });
}
export async function startSoleSample(_: FormState, _f: FormData) {
  return change(async () => void (await seedSole(await database())));
}
export async function setLegalForm(_: FormState, f: FormData) {
  return change(async () => start.setLegalForm(await database(), entityOf(f), text(f, "form") === "individual" ? "individual" : "corporation"));
}

export async function saveProfile(_: FormState, f: FormData) {
  return change(async () => tax.saveProfile(await database(), entityOf(f), await currentYear(), profile(f)));
}
export async function addCounterparty(_: FormState, f: FormData) {
  return change(async () => {
    await tax.addCounterparty(await database(), entityOf(f), text(f, "name"), text(f, "businessNo"));
    return `${text(f, "name")}을(를) 등록했습니다.`;
  });
}
export async function addPayee(_: FormState, f: FormData) {
  return change(async () => {
    const kind = text(f, "kind") as tax.PayeeKind, on = (k: string) => f.get(k) === "on";
    await tax.addPayee(await database(), entityOf(f), {
      name: text(f, "name"), kind, family: optional(f, "family") ?? 1, children: optional(f, "children") ?? 0, ratio: optional(f, "ratio") ?? 100,
      pension: on("pension"), health: on("health"), employment: on("employment"), keepsRate: on("keepsRate"),
    });
    return `${text(f, "name")}을(를) 등록했습니다.`;
  });
}

export async function fileVat(_: FormState, f: FormData) {
  return change(async () => {
    await fileVatReturn(await database(), entityOf(f), await currentYear(), number(f, "period", "신고 기간") as Period,
      { badDebt: positive(f, "badDebt", "대손세액"), otherCredit: positive(f, "otherCredit", "그 밖의 공제세액"), penalty: positive(f, "penalty", "가산세") });
    return "신고 금액을 확정하고 전표를 만들었습니다.";
  });
}
export async function unfileVat(_: FormState, f: FormData) {
  return change(async () => {
    const db = await database(), entry = optional(f, "entry");
    if (entry) await reverseEntry(db, entry);
    else await db.query("delete from vat_returns where entity_id = $1 and fiscal_year = $2 and period = $3 and entry_id is null", [entityOf(f), await currentYear(), number(f, "period", "신고 기간")]);
    return "확정을 취소했습니다. 증빙을 고칠 수 있습니다.";
  });
}

export async function saveIncomeInputs(_: FormState, f: FormData) {
  return change(async () => {
    const answers: IncomeAnswers = {};
    for (const i of INCOME_INPUTS) {
      const n = i.kind === "check" ? Number(f.get(i.key) === "on") : positive(f, i.key, i.label);
      if (i.kind === "count" && !Number.isInteger(n)) throw new Error(`${i.label}은(는) 사람 수로 입력해 주세요.`);
      if (n) answers[i.key] = n;
    }
    const family = Math.max(1, answers.family ?? 1);
    for (const k of ["elderly", "disabled"] as const) if ((answers[k] ?? 0) > family) throw new Error("70세 이상과 장애인은 기본공제 인원보다 많을 수 없습니다.");
    if ((answers.children ?? 0) >= family) throw new Error("자녀는 본인을 뺀 기본공제 인원 안에 있어야 합니다.");
    await (await database()).query(
      `insert into income_tax_inputs (entity_id, fiscal_year, answers) values ($1, $2, $3::text::jsonb) on conflict (entity_id, fiscal_year) do update set answers = excluded.answers`,
      [entityOf(f), await currentYear(), JSON.stringify(answers)]);
  });
}
export async function addAdjustment(_: FormState, f: FormData) {
  return change(async () => {
    const label = text(f, "label"), amount = positive(f, "amount", "금액");
    if (!label) throw new Error("내용을 입력해 주세요.");
    if (!amount) throw new Error("금액은 0보다 커야 합니다.");
    await (await database()).query("insert into income_tax_adjustments (entity_id, fiscal_year, label, amount) values ($1, $2, $3, $4)",
      [entityOf(f), await currentYear(), label, text(f, "direction") === "less" ? -amount : amount]);
    return "세무조정을 더했습니다.";
  });
}
export async function removeAdjustment(_: FormState, f: FormData) {
  return change(async () => {
    await (await database()).query("delete from income_tax_adjustments where id = $1 and entity_id = $2", [number(f, "id", "세무조정"), entityOf(f)]);
    return "지웠습니다.";
  });
}
