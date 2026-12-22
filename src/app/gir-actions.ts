"use server";
import { database } from "../db/client.ts";
import * as filing from "../db/filing.ts";
import { change, type FormState, optional, text } from "./change.ts";
import { currentYear, yearData } from "./data.ts";

export async function saveFiling(_: FormState, f: FormData) {
  return change(async () => filing.saveFiling(await database(), await currentYear(), {
    filerId: optional(f, "filer"), role: text(f, "role"), accountingStandard: text(f, "standard"), statements: text(f, "statements"),
    contact: text(f, "contact"), note: text(f, "note"), testData: f.get("test") === "on", phaseStart: text(f, "phase") || null,
  }));
}
export async function saveIdentities(_: FormState, f: FormData) {
  return change(async () => filing.saveIdentities(await database(), (await yearData()).entities.map((e) => ({
    entityId: e.id, tin: text(f, `tin.${e.id}`) || null, tinType: text(f, `type.${e.id}`) || "GIR3001", excludedType: text(f, `excluded.${e.id}`) || null,
  }))));
}
