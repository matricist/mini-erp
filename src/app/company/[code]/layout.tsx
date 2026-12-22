import type { ReactNode } from "react";
import { alone, company, companyPath, pending } from "../../data.ts";
import type { NavItem } from "../../shell-nav.tsx";
import { Shell } from "../../shell.tsx";

/** One company: its transactions, journal and separate financial statements. */
export default async function CompanyLayout({ children, params }: { children: ReactNode; params: Promise<{ code: string }> }) {
  const c = await company(params), base = companyPath(c), counts = (await pending()).get(c.id)!;
  return (
    <Shell title={c.name} note={`${c.jurisdiction} · ${c.currency}`} current={`:${c.code}`} items={[
      [base, "회사 현황"], "입력", [`${base}/events`, "모듈 거래"], [`${base}/shares`, "보유 주식"], "회계", [`${base}/inbox`, "판단 필요", counts.judgement],
      [`${base}/journals`, "전표", counts.approval], "결산", [`${base}/trial-balance`, "시산표"], [`${base}/statements`, "별도재무제표"],
      ...((await alone()) ? ["설정", [`${base}/settings`, "회계 기준"] satisfies NavItem] : []),
    ]}>{children}</Shell>
  );
}
