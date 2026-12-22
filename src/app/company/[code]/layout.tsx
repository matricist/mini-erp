import type { ReactNode } from "react";
import { MODULES } from "../../../lib/events/types.ts";
import { alone, company, companyPath, modulesOf, pending } from "../../data.ts";
import type { NavItem } from "../../shell-nav.tsx";
import { Shell } from "../../shell.tsx";

/** One company: its transactions, journal and separate financial statements. */
export default async function CompanyLayout({ children, params }: { children: ReactNode; params: Promise<{ code: string }> }) {
  const c = await company(params), base = companyPath(c), counts = (await pending()).get(c.id)!;
  const on = await modulesOf(c.id), own = on.flatMap((k): NavItem[] => (MODULES[k].path ? [[`${base}/${MODULES[k].path}`, MODULES[k].name]] : []));
  const events = on.some((k) => !MODULES[k].path);
  return (
    <Shell title={c.name} note={`${c.jurisdiction} · ${c.currency}`} current={`:${c.code}`} items={[
      [base, "회사 현황"], ...(on.length ? ["입력"] : []), ...(events ? [[`${base}/events`, "모듈 거래"] satisfies NavItem] : []), ...own,
      ...(on.includes("investment") ? [[`${base}/shares`, "보유 주식"] satisfies NavItem] : []),
      "회계", [`${base}/inbox`, "판단 필요", counts.judgement], [`${base}/journals`, "전표", counts.approval],
      "결산", [`${base}/trial-balance`, "시산표"], [`${base}/statements`, "별도재무제표"],
      "설정", [`${base}/modules`, "모듈 관리"], ...(c.legalForm === "individual" ? [[`${base}/tax-settings`, "세무 기준"] satisfies NavItem] : []), ...((await alone()) ? [[`${base}/settings`, "회계 기준"] satisfies NavItem] : []),
    ]}>{children}</Shell>
  );
}
