"use server";
import { database } from "../db/client.ts";
import * as decisions from "../db/decisions.ts";
import { change, type FormState, number, optional, text } from "./change.ts";
import { currentYear } from "./data.ts";

/** An amount that may be left empty. */
const amount = (f: FormData, k: string, label: string) => (text(f, k) ? number(f, k, label) : null);

export async function makeElection(_: FormState, f: FormData) {
  return change(async () => {
    const year = await currentYear();
    await decisions.elect(await database(), {
      election: text(f, "election"), jurisdiction: text(f, "jurisdiction") || null, entityId: optional(f, "entity"), electionYear: optional(f, "year") ?? year,
    }, year);
  });
}
export async function revokeElection(_: FormState, f: FormData) {
  return change(async () => decisions.revoke(await database(), number(f, "id", "선택"), await currentYear()));
}
export async function eraseElection(_: FormState, f: FormData) {
  return change(async () => decisions.erase(await database(), number(f, "id", "선택"), await currentYear()));
}
export async function saveYearInputs(_: FormState, f: FormData) {
  return change(async () => {
    const eurRate = amount(f, "eur", "유로 환율"), rate = amount(f, "rate", "법인세율");
    if (eurRate !== null && eurRate <= 0) throw new Error("유로 환율은 0보다 커야 합니다.");
    if (rate !== null && (rate < 0 || rate > 100)) throw new Error("세율은 0에서 100 사이여야 합니다.");
    await decisions.saveYearInputs(await database(), await currentYear(), { eurRate, upeTaxRate: rate === null ? null : rate / 100, inScope: f.get("outOfScope") !== "on" });
  });
}
export async function saveJurisdictionInputs(_: FormState, f: FormData) {
  return change(async () => decisions.saveJurisdictionInputs(await database(), await currentYear(), {
    jurisdiction: text(f, "jurisdiction"), onceOut: f.get("onceOut") === "on",
    cbcrRevenue: amount(f, "cbcrRevenue", "매출"), cbcrProfit: amount(f, "cbcrProfit", "세전이익"), cbcrTax: amount(f, "cbcrTax", "법인세비용"),
    revenue1: amount(f, "revenue1", "매출"), income1: amount(f, "income1", "소득"), revenue2: amount(f, "revenue2", "매출"), income2: amount(f, "income2", "소득"),
    fanil1: amount(f, "fanil1", "회계상 순이익"), fanil2: amount(f, "fanil2", "회계상 순이익"),
  }));
}
