import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { alone, pending, yearData } from "../data.ts";
import { Shell } from "../shell.tsx";

/** The group: consolidation and Pillar Two, on the books the companies have posted. */
export default async function GroupLayout({ children }: { children: ReactNode }) {
  if (await alone()) redirect("/");
  const d = await yearData(), open = [...(await pending()).values()].reduce((s, c) => s + c.pillar2, 0);
  return (
    <Shell title="그룹 전체" note={d.settings.currency} current="group" items={[
      ["/group", "그룹 현황"], "연결", ["/group/consolidation", "연결회계"], "필라2", ["/group/judgements", "필라2 판단", open],
      ["/group/adjustments", "필라2 조정 입력"], ["/group/decisions", "필라2 의사결정"], ["/group/pillar2", "필라2 계산"], ["/group/gir", "필라2 신고서"], "설정", ["/group/settings", "기준정보"],
    ]}>{children}</Shell>
  );
}
