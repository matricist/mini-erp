import type { ReactNode } from "react";

const whole = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 0 });
const two = new Intl.NumberFormat("ko-KR", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
/** Group amounts, in millions. */
export const mm = (x: number) => (Math.abs(x) < 500_000 ? (Math.abs(x) < 0.5 ? "–" : "0") : whole.format(x / 1e6).replace("-", "−"));
/** Amounts in the currency of a company. */
export const money = (x: number) => (x === 0 ? "–" : two.format(x).replace("-", "−"));
export const percent = (x: number | null, digits = 1) => (x === null ? "–" : `${(x * 100).toFixed(digits)}%`);

export const STATUS: Record<string, [label: string, tone: string]> = {
  needs_judgement: ["판단 필요", "warn"], awaiting_approval: ["승인 대기", "warn"], posted: ["전표 확정", "ok"],
  no_entry: ["전표 없음", ""], void: ["취소", ""], draft: ["임시", "warn"],
};
export const SOURCE: Record<string, string> = { manual: "회계 직접 입력", event: "모듈 거래", opening: "기초잔액", pillar2: "필라2", reversal: "역분개", import: "ERP에서 가져옴" };

export function Status({ value }: { value: string }) {
  const [label, tone] = STATUS[value] ?? [value, ""];
  return <span className={`tag ${tone}`}>{label}</span>;
}
export function Head({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <header className="head">
      <div><h1>{title}</h1>{children && <p className="soft">{children}</p>}</div>
      {action}
    </header>
  );
}
export function Tabs({ items, current }: { items: [href: string, label: string][]; current: string }) {
  return <nav className="tabs">{items.map(([href, label]) => <a key={href} href={href} aria-current={href === current ? "page" : undefined}>{label}</a>)}</nav>;
}
