import { database } from "../../../../db/client.ts";
import { listPostings } from "../../../../db/erp.ts";
import { postingWorkbook } from "../../../../lib/erp/files.ts";
import { download } from "../../../../lib/workbook.ts";
import { currentYear } from "../../../data.ts";

export const dynamic = "force-dynamic";

export async function GET() {
  const year = await currentYear(), ready = (await listPostings(await database(), year)).filter((p) => p.status === "posted" && !p.erpDoc && !p.problem);
  if (!ready.length) return new Response("내보낼 전표가 없습니다.", { status: 409, headers: { "content-type": "text/plain; charset=utf-8" } });
  return download(await postingWorkbook(ready), `필라2-추가세액-전표-${year}.xlsx`);
}
