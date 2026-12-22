"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const ITEMS: ([href: string, label: string, count?: "inbox" | "drafts"] | string)[] = [
  ["/", "전체 흐름"], "입력", ["/events", "모듈 거래"], "회계", ["/inbox", "판단 필요", "inbox"], ["/journals", "전표", "drafts"], ["/trial-balance", "시산표"],
  "결산", ["/consolidation", "연결회계"], ["/pillar2", "필라2"], "설정", ["/group", "그룹·기준정보"],
];

export function Nav({ counts }: { counts: { inbox: number; drafts: number } }) {
  const path = usePathname();
  return (
    <nav>
      {ITEMS.map((item) => {
        if (typeof item === "string") return <div className="group" key={item}>{item}</div>;
        const [href, label, count] = item;
        const active = href === "/" ? path === "/" : path.startsWith(href);
        return (
          <Link key={href} href={href} aria-current={active ? "page" : undefined}>
            {label}{count && counts[count] > 0 && <span className="count">{counts[count]}</span>}
          </Link>
        );
      })}
    </nav>
  );
}
