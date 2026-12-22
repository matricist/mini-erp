"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

export type NavItem = [href: string, label: string, count?: number];

/** Moves between the group and the companies; from company to company it stays on the same screen. */
export function Switcher({ companies, current }: { companies: { code: string; name: string }[]; current: string }) {
  const path = usePathname(), router = useRouter();
  const section = path.startsWith("/company/") ? (path.split("/")[3] ?? "") : "";
  return (
    <select aria-label="회사나 그룹 선택" value={current} onChange={(e) => {
      const to = e.target.value;
      router.push(to === "group" ? "/group" : `/company/${encodeURIComponent(to.slice(1))}${section && `/${section}`}`);
    }}>
      <option value="group">그룹 전체 (연결·필라2)</option>
      <optgroup label="회사">{companies.map((c) => <option key={c.code} value={`:${c.code}`}>{c.name}</option>)}</optgroup>
    </select>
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
