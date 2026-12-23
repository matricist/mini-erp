/** The files the interface hands out: the template with the codes, and the entries that go back to the ERP. */
import type { Account } from "../consolidation/engine.ts";
import type { Posting } from "../../db/erp.ts";
import { type Line, type Page, workbook } from "../workbook.ts";
import { P2_CODES } from "./codes.ts";
import { POSTING_COLUMNS, SHEETS } from "./spec.ts";

/** example: with the example rows, so that the file can be read; without, ready to be filled in. */
export function templatePages(accounts: Account[], example = false): Page[] {
  const wide = (label: string) => Math.max(12, Math.min(30, label.length * 2 + 2));
  return [
    { name: "읽어 주세요", widths: [18, 100], lines: [
      { cells: ["필라2 연동 파일 양식"], style: "title" }, { cells: [] },
      ...SHEETS.map((s): Line => ({ cells: [s.name, s.note] })), { cells: [] },
      ...["첫 줄의 열 이름이 회사 파일과 다르면 앱의 이름 연결에서 회사의 열 이름을 연결할 수 있습니다. 열의 순서는 상관없고, 둘째 줄의 설명은 지워도 됩니다.", "쓰지 않는 시트는 비워 두거나 지웁니다. 시트마다 CSV 파일 하나로 나눠 올려도 됩니다.",
        "금액은 회사 통화로, 차변은 양수, 대변은 음수로 적습니다. 천 단위 쉼표와 뒤에 붙은 빼기 부호는 읽습니다. 소수점은 마침표만 씁니다.",
        "태그는 몰라도 됩니다. 비워 두면 필요한 줄만 회계의 검토 필요 목록에 나옵니다.", "인터페이스에 맞지 않는 시산표는 장부에 넣지 않고 이유와 함께 회계의 검토 필요 목록에 올립니다."].map((x): Line => ({ cells: ["", x] })),
    ] },
    ...SHEETS.map((s): Page => ({ name: s.name, raw: true, widths: s.columns.map((c) => wide(c.label)), sticky: 2, lines: [
      { cells: s.columns.map((c) => c.field), style: "head" }, { cells: s.columns.map((c) => c.label), style: "note" }, ...(example ? s.example.map((cells): Line => ({ cells })) : []),
    ] })),
    { name: "열 설명", widths: [12, 16, 24, 10, 8, 80], sticky: 1, lines: [{ cells: ["시트", "열", "이름", "형식", "필수", "설명"], style: "head" },
      ...SHEETS.flatMap((s) => s.columns.map((c): Line => ({ cells: [s.name, c.field, c.label, c.type, c.required ? "필수" : "", c.note] })))] },
    { name: "필라2 태그", widths: [8, 32, 18, 90, 50, 50], sticky: 1, lines: [{ cells: ["태그", "이름", "모델규정", "뜻", "태그 금액", "태그 세율"], style: "head" },
      ...P2_CODES.map((c): Line => ({ cells: [c.code, c.name, c.article, c.meaning, c.base && `${c.base.required ? "필수" : "선택"}. ${c.base.what}`, c.rate && `${c.rate.required ? "필수" : "선택"}. ${c.rate.what}`] }))] },
    { name: "도구 계정", widths: [10, 30, 12], sticky: 1, lines: [{ cells: ["target", "이름", "구분"], style: "head" },
      ...accounts.filter((a) => !["goodwill", "cta", "nci", "equity_income"].includes(a.role ?? "")).map((a): Line => ({ cells: [a.code, a.name, { asset: "자산", liability: "부채", equity: "자본", revenue: "수익", expense: "비용" }[a.category]] }))] },
  ];
}
export const template = (accounts: Account[], example = false) => workbook(templatePages(accounts, example));

/** One row for each line of the entries. */
export function postingRows(list: Posting[]): (string | number)[][] {
  return list.flatMap((p) => p.lines.map((l, i) => [p.company, p.date, p.currency, p.reference, p.description, i + 1, l.account!, l.amount > 0 ? l.amount : "", l.amount < 0 ? -l.amount : ""]));
}
export function postingWorkbook(list: Posting[]) {
  return workbook([
    { name: "전표", raw: true, widths: POSTING_COLUMNS.map(([, l]) => Math.max(12, l.length * 2)), sticky: 2, lines: [
      { cells: POSTING_COLUMNS.map(([f]) => f), style: "head" }, { cells: POSTING_COLUMNS.map(([, l]) => l), style: "note" },
      // Numbers of accounts and companies stay texts, so that zeros in front survive.
      ...postingRows(list).map((cells): Line => ({ cells }))] },
    { name: "읽어 주세요", widths: [110], lines: ["필라2 추가세액 전표입니다. 각 회사가 자기 장부에 올립니다.", "올린 뒤에 뽑은 시산표를 다시 가져와도 됩니다. 필라2 법인세비용이 이 전표와 같으면 알아보고 두 번 세지 않습니다.",
      "ERP의 전표 업로드 양식이나 API에 맞춰 옮겨 주세요."].map((x): Line => ({ cells: [x] })) },
  ]);
}
