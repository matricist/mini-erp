import Link from "next/link";
import type { ReactNode } from "react";
import { alone, currentYear, yearData, years } from "./data.ts";
import { Nav, type NavItem, Switcher, YearSwitcher } from "./shell-nav.tsx";

/** The frame of a workspace: one company, or the group. */
export async function Shell({ title, note, current, items, children }: { title: string; note: string; current: string; items: (NavItem | string)[]; children: ReactNode }) {
  const [year, d, solo, all] = [await currentYear(), await yearData(), await alone(), await years()];
  return (
    <div className="shell">
      <aside className="side">
        <Link className="home small" href={!current.startsWith(":") ? "/" : `/?company=${encodeURIComponent(current.slice(1))}`}>{solo ? "첫 화면" : d.settings.name}</Link>
        {!solo && <Switcher current={current} companies={d.entities.map(({ code, name }) => ({ code, name }))} />}
        {all.length > 1 && <YearSwitcher years={all.map((y) => y.year)} current={year} />}
        <strong>{title}</strong>
        <div className="year soft small">{year}년{d.fiscalYear.closed && " (마감)"} · {note}</div>
        <Nav items={items} />
      </aside>
      <main>{children}</main>
    </div>
  );
}
