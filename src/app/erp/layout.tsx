import type { ReactNode } from "react";
import { database } from "../../db/client.ts";
import { reviewCount, yearData } from "../data.ts";
import { Shell } from "../shell.tsx";

/** The way in from the ERP and back to it. */
export default async function ErpLayout({ children }: { children: ReactNode }) {
  const [{ n }] = await (await database()).query<{ n: number }>("select count(*)::int as n from erp_accounts where account_code is null");
  return (
    <Shell title="ERP 연동" note={(await yearData()).settings.currency} current="erp" items={[
      ["/erp", "가져오기"], "확인", ["/erp/review", "검토 필요", await reviewCount()], ["/erp/accounts", "계정 매핑", n], ["/erp/connection", "이름 연결"], ["/erp/balances", "시산표 대사"],
      "내보내기", ["/erp/outbox", "추가세액 전표"], "안내", ["/erp/spec", "인터페이스"],
    ]}>{children}</Shell>
  );
}
