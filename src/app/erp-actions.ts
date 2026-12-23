"use server";
import { database } from "../db/client.ts";
import * as erp from "../db/erp.ts";
import { seedErp } from "../db/sample-erp.ts";
import { type Connection, plain } from "../lib/erp/connection.ts";
import { SHEETS } from "../lib/erp/spec.ts";
import { change, type FormState, number, optional, text } from "./change.ts";
import { currentYear } from "./data.ts";

async function upload(f: FormData): Promise<[name: string, bytes: Uint8Array]> {
  const file = f.get("file");
  if (!(file instanceof File) || !file.size) throw new Error("파일을 골라 주세요.");
  return [file.name, new Uint8Array(await file.arrayBuffer())];
}
/** What a change did to the list of accounting, in one sentence. */
const settled = (s: erp.Summary) => (s.loaded ? `기다리던 전표 ${s.loaded}건을 장부에 넣었습니다.` : "");
const report = (s: erp.Summary) => [
  `전표 ${s.loaded}건을 장부에 넣었습니다.`, s.same && `${s.same}건은 이미 있어 그대로 두었습니다.`, s.returned && `돌려보낸 필라2 전표 ${s.returned}건을 확인했습니다.`,
  s.review && `인터페이스에 맞지 않는 ${s.review}건은 검토 필요로 보냈습니다.`, s.tagging && `넣은 전표 중 ${s.tagging}줄은 필라2 태그를 정해야 합니다.`,
  s.excluded && `제외한 ${s.excluded}건은 건너뛰었습니다.`, s.otherLedger && `다른 원장의 ${s.otherLedger}줄은 읽지 않았습니다.`,
].filter(Boolean).join(" ");

/** The fields of the connection screen: column.<sheet>.<key>, and value.<n> with tag.<n>. */
export async function saveConnection(_: FormState, f: FormData) {
  return change(async () => {
    const columns: Connection["columns"] = {}, tags: Connection["tags"] = {};
    for (const s of SHEETS) for (const c of s.columns) { const name = text(f, `column.${s.kind}.${c.key}`); if (name) (columns[s.kind] ??= {})[c.key] = name; }
    for (let i = 0; f.has(`value.${i}`); i++) {
      const value = plain(text(f, `value.${i}`)), code = text(f, `tag.${i}`);
      if (!value && code) throw new Error("연결할 회사의 태그 값을 적어 주세요.");
      if (!value || !code) continue;
      if (tags[value]) throw new Error(`${value}을(를) 두 번 연결했습니다.`);
      tags[value] = code;
    }
    const { lines } = await erp.saveConnection(await database(), { preset: text(f, "preset") || null, columns, tags });
    return `저장했습니다.${lines ? ` 이미 가져온 ${lines}줄의 태그도 바꿨습니다.` : ""}`;
  });
}

export async function importErp(_: FormState, f: FormData) {
  return change(async () => {
    const [name, bytes] = await upload(f);
    return report(await erp.importFile(await database(), name, bytes, { year: await currentYear(), ledger: text(f, "ledger") }));
  });
}
export async function startErp(_: FormState, f: FormData) {
  return change(async () => {
    const [name, currency, year] = [text(f, "name"), text(f, "currency").toUpperCase(), number(f, "year", "회계연도")];
    if (!name) throw new Error("그룹 이름을 입력해 주세요.");
    if (!/^[A-Z]{3}$/.test(currency)) throw new Error("통화는 KRW처럼 세 글자로 입력해 주세요.");
    if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new Error("회계연도는 2026처럼 네 자리로 입력해 주세요.");
    await erp.startFromErp(await database(), ...await upload(f), { name, currency, year, ledger: text(f, "ledger"), preset: text(f, "preset") });
  });
}
export async function startErpSample(_: FormState, _f: FormData) {
  return change(async () => void (await seedErp(await database())));
}
export async function cancelImport(_: FormState, f: FormData) {
  return change(async () => {
    await erp.cancelImport(await database(), number(f, "id", "가져오기"));
    return "이 파일로 넣은 전표를 장부에서 뺐습니다.";
  });
}

export async function recheck(_: FormState, _f: FormData) {
  return change(async () => {
    const done = await erp.recheck(await database());
    return settled(done) || "기준이 바뀐 것이 없어 그대로입니다.";
  });
}
export async function replaceDocument(_: FormState, f: FormData) {
  return change(async () => {
    await erp.replaceDocument(await database(), number(f, "id", "전표"));
    return "새 내용으로 바꿨습니다.";
  });
}
export async function excludeDocument(_: FormState, f: FormData) {
  return change(async () => {
    await erp.excludeDocument(await database(), number(f, "id", "전표"), text(f, "note"));
    return "제외했습니다.";
  });
}
export async function restoreDocument(_: FormState, f: FormData) {
  return change(async () => {
    await erp.excludeDocument(await database(), number(f, "id", "전표"), null);
    return "검토 필요로 되돌렸습니다.";
  });
}
export async function tagLine(_: FormState, f: FormData) {
  return change(async () => {
    const read = (k: string, label: string) => (text(f, k) ? number(f, k, label) : null);
    const n = await erp.decide(await database(), {
      entryId: number(f, "entry", "전표"), lineNo: number(f, "line", "줄"), alike: f.get("alike") === "on", always: f.get("always") === "on",
      tagging: { code: text(f, "code") || null, base: read("base", "태그 금액"), rate: read("rate", "태그 세율") },
    });
    return `${n}줄에 붙였습니다.`;
  });
}

export async function saveMapping(_: FormState, f: FormData) {
  return change(async () => {
    const db = await database();
    const rows = (await erp.listAccounts(db)).flatMap((a) => {
      const key = `${a.chart}|${a.account}`;
      if (!f.has(`target.${key}`)) return [];
      const next = { chart: a.chart, account: a.account, target: text(f, `target.${key}`) || null, code: text(f, `code.${key}`) || null };
      return next.target === a.target && next.code === a.code ? [] : [next];
    });
    const done = await erp.mapAccounts(db, rows);
    return `계정 ${rows.length}개를 저장했습니다. ${settled(done)}`;
  });
}
export async function addAccount(_: FormState, f: FormData) {
  return change(async () => settled(await erp.mapAccounts(await database(), [{ chart: text(f, "chart").toUpperCase(), account: text(f, "account"), name: text(f, "name"), target: text(f, "target") || null, code: null }])) || undefined);
}
export async function nameCompany(_: FormState, f: FormData) {
  return change(async () => settled(await erp.nameCompany(await database(), { id: optional(f, "id") ?? 0, code: text(f, "code"), partner: text(f, "partner"), chart: text(f, "chart") })) || undefined);
}
