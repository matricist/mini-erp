import Link from "next/link";
import { yearData } from "../data.ts";
import { Head, money, Tabs } from "../ui.tsx";

export default async function TrialBalance({ searchParams }: { searchParams: Promise<{ entity?: string }> }) {
  const q = await searchParams;
  const d = await yearData();
  const entity = d.entities.find((e) => String(e.id) === q.entity) ?? d.entities[0];
  const lines = d.lines.filter((l) => l.entityId === entity.id);
  const rows = d.accounts.map((a) => {
    const of = (opening: boolean) => lines.filter((l) => l.account === a.code && l.opening === opening).reduce((s, l) => s + l.amount, 0);
    return { a, opening: of(true), movement: of(false) };
  }).filter((r) => r.opening || r.movement);
  const total = (f: (r: (typeof rows)[number]) => number) => rows.reduce((s, r) => s + f(r), 0);
  const signed = (x: number) => <td className="n">{money(Math.round(x * 100) / 100)}</td>;
  return (
    <>
      <Head title="시산표">확정된 전표를 계정별로 더한 결과입니다. 계정 이름을 누르면 그 잔액을 만든 전표가 나옵니다.</Head>
      <Tabs current={`/trial-balance?entity=${entity.id}`} items={d.entities.map((e) => [`/trial-balance?entity=${e.id}`, e.name])} />
      <div className="scroll"><table>
        <thead><tr><th>계정과목</th><th className="n">기초 {entity.currency}</th><th className="n">당기 변동</th><th className="n">차변 잔액</th><th className="n">대변 잔액</th></tr></thead>
        <tbody>
          {rows.map(({ a, opening, movement }) => {
            const balance = opening + movement;
            return <tr key={a.code}><td><Link href={`/journals?entity=${entity.id}&account=${a.code}`}>{a.code} {a.name}</Link></td>{signed(opening)}{signed(movement)}<td className="n">{balance > 0 && money(balance)}</td><td className="n">{balance < 0 && money(-balance)}</td></tr>;
          })}
          <tr className="sum"><td>합계</td>{signed(total((r) => r.opening))}{signed(total((r) => r.movement))}<td className="n">{money(total((r) => Math.max(r.opening + r.movement, 0)))}</td><td className="n">{money(total((r) => Math.max(-r.opening - r.movement, 0)))}</td></tr>
        </tbody>
      </table></div>
      <p className="soft small">기초와 당기 변동은 차변이 양수, 대변이 음수입니다.</p>
    </>
  );
}
