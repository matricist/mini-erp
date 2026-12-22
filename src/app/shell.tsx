import Link from "next/link";
import type { ReactNode } from "react";
import { alone, currentYear, yearData } from "./data.ts";
import { Nav, type NavItem, Switcher } from "./shell-nav.tsx";

/** The frame of a workspace: one company, or the group. */
export async function Shell({ title, note, current, items, children }: { title: string; note: string; current: string; items: (NavItem | string)[]; children: ReactNode }) {
  const [year, d, solo] = [await currentYear(), await yearData(), await alone()];
  return (
    <div className="shell">
      <aside className="side">
        <Link className="home small" href={current === "group" ? "/" : `/?company=${encodeURIComponent(current.slice(1))}`}>{solo ? "첫 화면" : d.settings.name}</Link>
        {!solo && <Switcher current={current} companies={d.entities.map(({ code, name }) => ({ code, name }))} />}
        <strong>{title}</strong>
        <div className="year soft small">{year}년 · {note}</div>
        <Nav items={items} />
      </aside>
      <main>{children}</main>
    </div>
  );
}
