import type { Metadata } from "next";
import type { ReactNode } from "react";
import { currentYear, pendingCounts, yearData } from "./data.ts";
import "./globals.css";
import { Nav } from "./nav.tsx";

export const metadata: Metadata = { title: "연결회계·필라2 ERP" };
export const dynamic = "force-dynamic";

export default async function Layout({ children }: { children: ReactNode }) {
  const [year, counts, data] = [await currentYear(), await pendingCounts(), await yearData()];
  return (
    <html lang="ko">
      <body>
        <div className="shell">
          <aside className="side">
            <strong>{data.settings.name}</strong>
            <div className="year soft small">{year}년 · {data.settings.currency}</div>
            <Nav counts={{ inbox: counts.judgement + counts.pillar2, drafts: counts.approval }} />
          </aside>
          <main>{children}</main>
        </div>
      </body>
    </html>
  );
}
