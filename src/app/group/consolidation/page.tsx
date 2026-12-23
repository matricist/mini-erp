import Link from "next/link";
import type { Account } from "../../../lib/consolidation/engine.ts";
import { companyPath, consolidated, heldBack, yearData } from "../../data.ts";
import { Head, mm, percent, Tabs } from "../../ui.tsx";

const TABS: [string, string][] = [["statements", "재무제표"], ["worksheet", "연결정산표"], ["entries", "연결조정분개"], ["interests", "지분·영업권"], ["matching", "내부거래 대사"]];

export default async function ConsolidationPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const q = await searchParams;
  const tab = TABS.some(([k]) => k === q.tab) ? q.tab! : "statements";
  const [d, c] = [await yearData(), await consolidated()];
  const name = (id: number) => d.entities.find((e) => e.id === id)!.name;
  const accountName = (code: string) => d.accounts.find((a) => a.code === code)!.name;
  const errors = c.issues.filter((i) => i.level === "error"), warnings = c.issues.filter((i) => i.level === "warning");
  const list = (category: Account["category"], sign: number) => c.rows.filter((r) => r.account.category === category).map((r) => (
    <tr key={r.account.code}><td>{r.account.name}</td><td className="n">{mm(sign * r.consolidated)}</td></tr>
  ));
  const line = (label: string, amount: number, sum = false) => <tr className={sum ? "sum" : undefined}><td>{label}</td><td className="n">{mm(amount)}</td></tr>;
  const section = (label: string) => <tr className="section"><td colSpan={2}>{label}</td></tr>;
  const t = c.totals;
  const held = await heldBack();
  return (
    <>
      <Head title="연결회계">각 회사가 확정한 전표에서 바로 계산합니다. 금액 단위는 백만원입니다.</Head>
      {held > 0 && <p className="note" style={{ marginBottom: 14 }}>인터페이스에 맞지 않아 장부에 넣지 못한 ERP 전표 {held}건은 이 계산에 없습니다. <Link href="/erp/review">검토 필요</Link></p>}
      <Tabs current={`/group/consolidation?tab=${tab}`} items={TABS.map(([k, l]) => [`/group/consolidation?tab=${k}`, l])} />
      {errors.length > 0 && <div className="note bad" style={{ marginBottom: 14 }}>계산을 믿을 수 없는 문제가 있습니다.<ul>{errors.map((e) => <li key={e.message}>{e.message}</li>)}</ul></div>}
      {warnings.length > 0 && tab !== "interests" && <div className="note" style={{ marginBottom: 14 }}>확인할 점<ul>{warnings.map((e) => <li key={e.message}>{e.message}</li>)}</ul></div>}

      {tab === "statements" && (
        <div className="two">
          <section><h2 style={{ marginTop: 0 }}>연결재무상태표</h2><div className="scroll"><table><tbody>
            {section("자산")}{list("asset", 1)}{line("자산 합계", t.assets, true)}
            {section("부채")}{list("liability", -1)}{line("부채 합계", t.liabilities, true)}
            {section("자본")}{line("자본금", t.capital)}{line("이익잉여금", t.retainedEarnings)}{line("해외사업환산차이", t.cta)}{Math.abs(t.oci) >= 0.5 && line("기타포괄손익누계액", t.oci)}{line("비지배지분", t.nci)}{line("자본 합계", t.ownersEquity + t.nci, true)}
          </tbody></table></div></section>
          <section><h2 style={{ marginTop: 0 }}>연결손익계산서</h2><div className="scroll"><table><tbody>
            {section("수익")}{list("revenue", -1)}{section("비용")}{list("expense", 1)}
            {line("당기순이익", t.profit, true)}{line("지배기업 소유주 몫", t.ownersProfit)}{line("비지배지분 몫", t.nciProfit)}
          </tbody></table></div></section>
        </div>
      )}

      {tab === "worksheet" && (
        <>
          <div className="scroll"><table className="pin pin-last">
            <thead><tr><th>계정과목</th>{c.scope.map((id) => <th key={id} className="n"><Link href={`${companyPath(d.entities.find((e) => e.id === id)!)}/trial-balance`}>{name(id)}</Link></th>)}<th className="n">단순 합계</th>
              {c.eliminations.map((e) => <th key={e.key} className="n">{e.title.replace(" 제거", "")}</th>)}<th className="n strong">연결</th></tr></thead>
            <tbody>{c.rows.map((r) => (
              <tr key={r.account.code}><td className="name">{r.account.name}</td>{r.byCompany.map((x, i) => <td key={c.scope[i]} className="n">{mm(x)}</td>)}<td className="n">{mm(r.simple)}</td>
                {c.eliminations.map((e) => <td key={e.key} className="n">{mm(e.lines.filter((l) => l.account === r.account.code).reduce((s, l) => s + l.amount, 0))}</td>)}<td className="n strong">{mm(r.consolidated)}</td></tr>
            ))}</tbody>
          </table></div>
          <p className="soft small">차변이 양수, 대변이 음수입니다. 해외 회사는 자산·부채를 기말환율, 손익을 평균환율, 자본을 역사적 환율로 환산했습니다. 자본은 당기순이익을 배분하기 전 금액입니다.</p>
        </>
      )}

      {tab === "entries" && <div className="stack">{c.eliminations.map((e) => (
        <section key={e.key}><h2>{e.title}</h2><div className="scroll"><table>
          <thead><tr><th>계정과목</th><th>내용</th><th className="n">차변</th><th className="n">대변</th></tr></thead>
          <tbody>{e.lines.map((l, i) => <tr key={i}><td className="name">{accountName(l.account)}</td><td>{l.note}</td><td className="n">{l.amount > 0 && mm(l.amount)}</td><td className="n">{l.amount < 0 && mm(-l.amount)}</td></tr>)}
            <tr className="sum"><td colSpan={2}>합계</td><td className="n">{mm(e.lines.reduce((s, l) => s + Math.max(l.amount, 0), 0))}</td><td className="n">{mm(e.lines.reduce((s, l) => s + Math.max(-l.amount, 0), 0))}</td></tr></tbody>
        </table></div></section>
      ))}</div>}

      {tab === "interests" && (
        <>
          <h2 style={{ marginTop: 0 }}>이익과 자본의 배분</h2>
          <div className="scroll"><table>
            <thead><tr><th>회사</th><th>방법</th><th className="n">지배기업 몫</th><th className="n">직접 비지배지분율</th><th className="n">내부거래 조정 후 순이익</th><th className="n">비지배지분 순이익</th><th className="n">비지배지분 잔액</th></tr></thead>
            <tbody>{c.companies.map((x) => <tr key={x.id}><td className="name">{name(x.id)}</td><td>{x.consolidated ? "연결" : "지분법"}</td><td className="n">{percent(x.effective)}</td><td className="n">{x.consolidated ? percent(x.outsideShare) : "–"}</td><td className="n">{mm(x.ownProfit)}</td><td className="n">{mm(x.nciProfit)}</td><td className="n">{mm(x.nci)}</td></tr>)}
              <tr className="sum"><td colSpan={5}>합계</td><td className="n">{mm(t.nciProfit)}</td><td className="n">{mm(t.nci)}</td></tr></tbody>
          </table></div>
          <p className="soft small">지배기업 몫은 모든 지분 경로를 더한 비율입니다. 필라2의 소득산입비율도 같은 지분 자료에서 나옵니다.</p>
          <h2>영업권</h2>
          <div className="scroll"><table>
            <thead><tr><th>종속기업</th><th>취득한 회사</th><th className="n">지분율</th><th className="n">취득원가</th><th className="n">취득일 영업권</th><th className="n">기말 영업권</th></tr></thead>
            <tbody>{c.goodwill.map((g) => <tr key={`${g.holderId}-${g.investeeId}`}><td>{name(g.investeeId)}</td><td>{name(g.holderId)}</td><td className="n">{percent(g.share)}</td><td className="n">{mm(g.costAtAcquisition)}</td><td className="n">{mm(g.atAcquisition)}</td><td className="n">{mm(g.closing)}</td></tr>)}</tbody>
          </table></div>
          <h2>지분법</h2>
          {c.associates.length === 0 ? <p>지분법 회사가 없습니다.</p> : <div className="scroll"><table>
            <thead><tr><th>회사</th><th>투자한 회사</th><th className="n">지분율</th><th className="n">지분법이익</th><th className="n">기말 장부금액</th></tr></thead>
            <tbody>{c.associates.map((a) => <tr key={`${a.holderId}-${a.investeeId}`}><td>{name(a.investeeId)}</td><td>{name(a.holderId)}</td><td className="n">{percent(a.share)}</td><td className="n">{mm(a.profit)}</td><td className="n">{mm(a.carrying)}</td></tr>)}</tbody>
          </table></div>}
        </>
      )}

      {tab === "matching" && (
        <>
          <div className="scroll"><table>
            <thead><tr><th>회사</th><th>상대 회사</th><th>구분</th><th className="n">차변</th><th className="n">대변</th><th className="n">차이</th><th>결과</th></tr></thead>
            <tbody>{c.reconciliation.map((r) => { const ok = Math.abs(r.difference) <= Math.max(1, 1e-5 * r.debit); return (
              <tr key={`${r.a}-${r.b}-${r.kind}`}><td>{name(r.a)}</td><td>{name(r.b)}</td><td>{r.kind}</td><td className="n">{mm(r.debit)}</td><td className="n">{mm(r.credit)}</td><td className="n">{ok ? "–" : mm(r.difference)}</td><td>{ok ? <span className="tag ok">일치</span> : <span className="tag warn">차이</span>}</td></tr>
            ); })}</tbody>
          </table></div>
          <p className="soft small">그룹사 간 매출은 판매한 회사의 금액으로 매출과 매출원가를 함께 제거하므로 이 표에 나오지 않습니다.</p>
        </>
      )}
    </>
  );
}
