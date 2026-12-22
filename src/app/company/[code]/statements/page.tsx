import Link from "next/link";
import { separateStatements, type StatementRow } from "../../../../lib/statements.ts";
import { alone, company, companyPath, yearData } from "../../../data.ts";
import { Head, money } from "../../../ui.tsx";

export default async function Statements({ params }: { params: Promise<{ code: string }> }) {
  const c = await company(params), base = companyPath(c), d = await yearData();
  const s = separateStatements(d.accounts, d.lines.filter((l) => l.entityId === c.id));
  const cell = (x: number) => <td className="n">{money(Math.round(x))}</td>;
  const name = (r: StatementRow) => <td><Link href={`${base}/journals?account=${r.code}`}>{r.name}</Link></td>;
  const position = (title: string, rows: StatementRow[]) => (
    <>
      <tr className="section"><td colSpan={3}>{title}</td></tr>
      {rows.map((r) => <tr key={r.code}>{name(r)}{cell(r.opening)}{cell(r.closing)}</tr>)}
      <tr className="sum"><td>{title} 합계</td>{cell(s.total(rows, "opening"))}{cell(s.total(rows))}</tr>
    </>
  );
  const income = (title: string, rows: StatementRow[]) => (
    <><tr className="section"><td colSpan={2}>{title}</td></tr>{rows.map((r) => <tr key={r.code}>{name(r)}{cell(r.closing)}</tr>)}<tr className="sum"><td>{title} 합계</td>{cell(s.total(rows))}</tr></>
  );
  return (
    <>
      <Head title="별도재무제표">{c.name}의 확정된 전표만으로 만듭니다. {!(await alone()) && "종속·관계기업 투자는 취득원가로 두고, "}금액 단위는 {c.currency}입니다.</Head>
      <div className="two">
        <section><h2 style={{ marginTop: 0 }}>재무상태표</h2><div className="scroll"><table>
          <thead><tr><th>계정과목</th><th className="n">기초</th><th className="n">기말</th></tr></thead>
          <tbody>{position("자산", s.assets)}{position("부채", s.liabilities)}{position("자본", s.equity)}</tbody>
        </table></div>{s.dividends !== 0 && <p className="soft small">이익잉여금은 당기순이익을 더하고 배당금 {money(Math.round(s.dividends))}을 뺀 금액입니다.</p>}</section>
        <section><h2 style={{ marginTop: 0 }}>포괄손익계산서</h2><div className="scroll"><table><tbody>
          {income("수익", s.revenue)}{income("비용", s.expenses)}
          <tr className="sum"><td>당기순이익</td>{cell(s.profit)}</tr>
          {s.oci !== 0 && <><tr><td>기타포괄손익</td>{cell(s.oci)}</tr><tr className="sum"><td>총포괄이익</td>{cell(s.profit + s.oci)}</tr></>}
        </tbody></table></div></section>
      </div>
    </>
  );
}
