import { returnWorkbook } from "../../../../lib/gir/excel.ts";
import { download } from "../../../../lib/workbook.ts";
import { yearData } from "../../../data.ts";
import { makeReturn } from "../make.ts";

export const dynamic = "force-dynamic";

export async function GET() {
  const { tree, errors, reference, problems } = await makeReturn();
  const plain = { "content-type": "text/plain; charset=utf-8" };
  if (tree === null) return new Response(problems.filter((x) => x.stops).map((x) => x.text).join("\n"), { status: 409, headers: plain });
  if (errors.length) return new Response(`OECD 스키마 검사를 통과하지 못했습니다.\n${errors.join("\n")}`, { status: 500, headers: plain });
  const rules = (await yearData()).rules;
  return download(await returnWorkbook(tree, { country: (code) => (code === "X5" ? "무국적" : rules.find((r) => r.jurisdiction === code)?.name ?? code) }), `GIR-${reference}.xlsx`);
}
