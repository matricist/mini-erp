import { ACCOUNTS } from "../../../db/accounts.ts";
import { template } from "../../../lib/erp/files.ts";
import { download } from "../../../lib/workbook.ts";

export async function GET() {
  return download(await template(ACCOUNTS), "필라2-연동-양식.xlsx");
}
