import Link from "next/link";
import { companyPath, consolidated, fromErp, minimumTax, type Pending, pending, yearData } from "../data.ts";
import { Head, mm, percent } from "../ui.tsx";

export default async function GroupHome() {
  const [d, c, p, counts] = [await yearData(), await consolidated(), await minimumTax(), await pending()];
  const erp = await fromErp(), left = (n: Pending) => n.judgement + n.approval + n.review;
  const open = [...counts.values()].reduce((s, x) => s + x.pillar2, 0);
  const topup = p.groups.reduce((s, g) => s + g.gross, 0);
  const ready = d.entities.filter((e) => left(counts.get(e.id)!) === 0).length;
  const steps: [href: string, step: string, value: string, note: string, warn?: boolean][] = [
    ["#companies", "1. 회사별 결산", `${ready} / ${d.entities.length}`, "남은 판단과 승인이 없는 회사", ready < d.entities.length],
    ["/group/consolidation", "2. 연결", `${mm(c.totals.profit)}백만`, `연결당기순이익, ${d.settings.currency}`],
    ["/group/judgements", "3. 필라2 판단", `${open}건`, "필라2 처리를 정하지 않은 거래", open > 0],
    ["/group/pillar2", "4. 필라2", `${mm(topup)}백만`, `추가세액, ${d.settings.currency}`],
  ];
  return (
    <>
      <Head title="그룹 현황">회사들이 확정한 전표를 모아 연결재무제표와 필라2를 계산합니다. {erp ? "ERP 전표를 가져오고 계정을 연결하는 일은 ERP 연동에서 합니다." : "거래와 전표는 각 회사에 들어가서 고칩니다."}</Head>
      <ol className="flow four">
        {steps.map(([href, step, value, note, warn]) => (
          <li key={href} className={warn ? "warn" : undefined}><Link href={href}><span className="step">{step}</span><b>{value}</b><span className="soft small">{note}</span></Link></li>
        ))}
      </ol>
      <h2 id="companies">회사별 결산 <span className="soft small">순이익은 백만원, 연결 조정 전</span></h2>
      <div className="scroll"><table>
        <thead><tr><th>회사</th><th>연결 방법</th><th className="n">별도 순이익</th><th className="n">판단 필요</th><th className="n">승인 대기</th><th className="n">필라2 판단</th></tr></thead>
        <tbody>{d.entities.map((e) => {
          const n = counts.get(e.id)!, x = c.companies.find((y) => y.id === e.id)!, base = companyPath(e);
          const count = (k: number, href: string) => <td className="n">{k ? <Link href={href}>{k}</Link> : "–"}</td>;
          return <tr key={e.id}><td className="name"><Link href={base}>{e.name}</Link></td><td>{x.consolidated ? "연결" : "지분법"}</td><td className="n">{mm(x.reportedProfit)}</td>{count(n.judgement + n.review, `${base}/inbox`)}{count(n.approval, `${base}/journals?status=draft`)}{count(n.pillar2, "/group/judgements")}</tr>;
        })}</tbody>
      </table></div>
      <div className="two">
        <section>
          <h2>연결 요약 <span className="soft small">백만원</span></h2>
          <div className="scroll"><table><tbody>
            <tr><td>매출</td><td className="n">{mm(c.totals.revenue)}</td></tr>
            <tr><td>당기순이익</td><td className="n">{mm(c.totals.profit)}</td></tr>
            <tr><td>지배기업 몫 / 비지배지분 몫</td><td className="n">{mm(c.totals.ownersProfit)} / {mm(c.totals.nciProfit)}</td></tr>
            <tr><td>자산</td><td className="n">{mm(c.totals.assets)}</td></tr>
            <tr><td>자본 (비지배지분 포함)</td><td className="n">{mm(c.totals.ownersEquity + c.totals.nci)}</td></tr>
          </tbody></table></div>
        </section>
        <section>
          <h2>국가별 실효세율</h2>
          <div className="scroll"><table><tbody>{p.groups.map((g) => {
            const [j, top] = g.key.split("|"), head = d.entities.find((e) => e.code === top)?.name;
            return <tr key={g.key}><td>{d.rules.find((r) => r.jurisdiction === j)?.name ?? j}{head && ` · ${head} 그룹`}</td><td className="n">{percent(g.etr)}</td>
              <td>{g.gross > 0 ? <span className="tag warn">추가세액 {mm(g.gross)}백만원</span> : <span className="tag ok">추가세액 없음</span>}</td></tr>;
          })}</tbody></table></div>
        </section>
      </div>
    </>
  );
}
