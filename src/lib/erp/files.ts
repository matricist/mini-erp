/** The files the interface hands out: the template with the codes, and the entries that go back to the ERP. */
import type { Account } from "../consolidation/engine.ts";
import type { Posting } from "../../db/erp.ts";
import { type Line, type Page, workbook } from "../workbook.ts";
import { P2_CODES } from "./codes.ts";
import { type Origin, POSTING_COLUMNS, SHEETS } from "./spec.ts";

export const ORIGIN: Record<Origin, string> = { standard: "SAP 표준", custom: "추가 개발", ours: "이 도구에서만" };

/** example: with the example rows, so that the file can be read; without, ready to be filled in. */
export function templatePages(accounts: Account[], example = false): Page[] {
  const wide = (label: string) => Math.max(12, Math.min(30, label.length * 2 + 2));
  return [
    { name: "읽어 주세요", widths: [18, 100], lines: [
      { cells: ["필라2 연동 파일 양식"], style: "title" }, { cells: [] },
      ...SHEETS.map((s): Line => ({ cells: [s.name, s.note] })), { cells: [] },
      ...["첫 줄의 열 이름(RBUKRS 등)은 바꾸지 마세요. 열의 순서는 상관없고, 둘째 줄의 설명은 지워도 됩니다.", "쓰지 않는 시트는 비워 두거나 지웁니다. 시트마다 CSV 파일 하나로 나눠 올려도 됩니다.",
        "금액은 회사 통화로, 차변은 양수, 대변은 음수로 적습니다. 천 단위 쉼표와 뒤에 붙은 빼기 부호는 읽습니다. 소수점은 마침표만 씁니다.",
        "추가 필드는 SAP이 붙이는 머리말과 꼬리말(YY1_, ZZ, _COB)이 있어도 알아봅니다.", "규격에 맞지 않는 전표는 장부에 넣지 않고 이유와 함께 회계의 검토 필요 목록에 올립니다."].map((x): Line => ({ cells: ["", x] })),
    ] },
    ...SHEETS.map((s): Page => ({ name: s.name, raw: true, widths: s.columns.map((c) => wide(c.label)), sticky: 2, lines: [
      { cells: s.columns.map((c) => c.field), style: "head" }, { cells: s.columns.map((c) => c.label), style: "note" }, ...(example ? s.example.map((cells): Line => ({ cells })) : []),
    ] })),
    { name: "열 설명", widths: [12, 16, 24, 14, 8, 14, 70], sticky: 1, lines: [{ cells: ["시트", "열", "이름", "형식", "필수", "구분", "설명"], style: "head" },
      ...SHEETS.flatMap((s) => s.columns.map((c): Line => ({ cells: [s.name, c.field, c.label, c.type, c.required ? "필수" : "", ORIGIN[c.origin], c.note] })))] },
    { name: "필라2 코드", widths: [8, 32, 18, 90, 50, 50], sticky: 1, lines: [{ cells: ["코드", "이름", "모델규정", "붙이는 때", "P2BASE (기준 금액)", "P2RATE (세율)"], style: "head" },
      ...P2_CODES.map((c): Line => ({ cells: [c.code, c.name, c.article, c.when, c.base && `${c.base.required ? "필수" : "선택"}. ${c.base.what}`, c.rate && `${c.rate.required ? "필수" : "선택"}. ${c.rate.what}`] }))] },
    { name: "도구 계정", widths: [10, 30, 12], sticky: 1, lines: [{ cells: ["TARGET", "이름", "구분"], style: "head" },
      ...accounts.filter((a) => !["goodwill", "cta", "nci", "equity_income"].includes(a.role ?? "")).map((a): Line => ({ cells: [a.code, a.name, { asset: "자산", liability: "부채", equity: "자본", revenue: "수익", expense: "비용" }[a.category]] }))] },
  ];
}
export const template = (accounts: Account[], example = false) => workbook(templatePages(accounts, example));

/** One row for each line of the entries, in the terms of an SAP document. */
export function postingRows(list: Posting[]): (string | number)[][] {
  return list.flatMap((p) => p.lines.map((l, i) => {
    const day = p.date.replaceAll("-", "");
    return [p.company, "SA", day, day, day.slice(4, 6), p.currency, p.reference, p.description.slice(0, 25), i + 1, l.account!, l.amount > 0 ? "S" : "H", Math.abs(l.amount), p.description.slice(0, 50)];
  }));
}
export function postingWorkbook(list: Posting[]) {
  return workbook([
    { name: "전표", raw: true, widths: POSTING_COLUMNS.map(([, l]) => Math.max(12, l.length * 2)), sticky: 2, lines: [
      { cells: POSTING_COLUMNS.map(([f]) => f), style: "head" }, { cells: POSTING_COLUMNS.map(([, l]) => l), style: "note" },
      // Numbers of accounts and documents are texts in SAP; only the amount is a number.
      ...postingRows(list).map((cells): Line => ({ cells }))] },
    { name: "읽어 주세요", widths: [110], lines: ["필라2 추가세액 전표입니다. 각 회사가 자기 장부에 올립니다.", "참조번호(XBLNR)를 그대로 올려 주세요. 다음에 전표를 가져올 때 이 번호로 알아보고 두 번 세지 않습니다.",
      "열 이름은 SAP 전표의 필드 이름입니다. SAP의 전표 업로드 앱이나 API에 넣으려면 회사 시스템에서 내려받은 양식에 옮겨야 합니다."].map((x): Line => ({ cells: [x] })) },
  ]);
}
