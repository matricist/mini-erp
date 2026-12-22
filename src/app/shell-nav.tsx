"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTransition } from "react";
import { selectYear } from "./year-actions.ts";

export type NavItem = [href: string, label: string, count?: number];

/** Moves between the group, the ERP and the companies; from company to company it stays on the same screen. */
export function Switcher({ companies, current }: { companies: { code: string; name: string }[]; current: string }) {
  const path = usePathname(), router = useRouter();
  const section = path.startsWith("/company/") ? (path.split("/")[3] ?? "") : "";
  return (
    <select aria-label="회사나 그룹 선택" value={current} onChange={(e) => {
      const to = e.target.value;
      router.push(!to.startsWith(":") ? `/${to}` : `/company/${encodeURIComponent(to.slice(1))}${section && `/${section}`}`);
    }}>
      <option value="group">그룹 전체 (연결·필라2)</option><option value="erp">ERP 연동</option>
      <optgroup label="회사">{companies.map((c) => <option key={c.code} value={`:${c.code}`}>{c.name}</option>)}</optgroup>
    </select>
  );
}

/** Moves the whole app to another year. A single event or entry belongs to its year, so its page gives way to the list. */
export function YearSwitcher({ years, current }: { years: number[]; current: number }) {
  const path = usePathname(), router = useRouter(), [pending, start] = useTransition();
  return (
    <select aria-label="연도 선택" value={current} disabled={pending} onChange={(e) => {
      const year = Number(e.target.value);
      start(async () => {
        await selectYear(year);
        if (/\/\d+$/.test(path)) router.push(path.replace(/\/\d+$/, ""));
        else router.refresh();
      });
    }}>{years.map((y) => <option key={y} value={y}>{y}년</option>)}</select>
  );
}

export function Nav({ items }: { items: (NavItem | string)[] }) {
  const path = usePathname();
  const root = (items[0] as NavItem)[0];
  return (
    <nav>
      {items.map((item) => {
        if (typeof item === "string") return <div className="group" key={item}>{item}</div>;
        const [href, label, count] = item;
        const active = href === root ? path === root : path === href || path.startsWith(`${href}/`);
        return <Link key={href} href={href} aria-current={active ? "page" : undefined}>{label}{Boolean(count) && <span className="count">{count}</span>}</Link>;
      })}
    </nav>
  );
}
