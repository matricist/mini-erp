import Link from "next/link";
import { database } from "../db/client.ts";
import { eventType } from "../lib/events/rules.ts";
import { consolidated, currentYear, events, minimumTax, pendingCounts } from "./data.ts";
import { Head, mm, percent, Status } from "./ui.tsx";

export default async function Home() {
  const [year, counts, c, p] = [await currentYear(), await pendingCounts(), await consolidated(), await minimumTax()];
  const db = await database();
  const [n] = await db.query<{ events: number; entries: number; accounts: number }>(
    `select (select count(*) from business_events where fiscal_year = $1 and status <> 'void')::int as events,
            (select count(*) from journal_entries where fiscal_year = $1 and status = 'posted')::int as entries,
            (select count(distinct (e.entity_id, l.account_code)) from journal_lines l join journal_entries e on e.id = l.entry_id
              where e.fiscal_year = $1 and e.status = 'posted')::int as accounts`, [year]);
  const waiting = await events("and (b.status = 'needs_judgement' or b.pillar2_open)");
  const topup = p.groups.reduce((s, g) => s + g.gross, 0);
  const steps: [href: string, step: string, value: string, note: string, warn?: boolean][] = [
    ["/events", "1. 모듈 거래", `${n.events}건`, "투자·판매·구매·자산·급여·세무에서 입력"],
    ["/inbox", "2. 판단 필요", `${counts.judgement + counts.pillar2}건`, "정보가 모자라 회계가 답할 거래", counts.judgement + counts.pillar2 > 0],
    ["/journals", "3. 전표", `${n.entries}건`, counts.approval ? `승인 대기 ${counts.approval}건` : "자동 전표와 직접 입력한 전표"],
    ["/trial-balance", "4. 시산표", `${n.accounts}개 잔액`, "회사별·계정별 합계"],
    ["/consolidation", "5. 연결", `${mm(c.totals.profit)}백만`, "연결당기순이익, 원"],
    ["/pillar2", "6. 필라2", `${mm(topup)}백만`, "추가세액, 원"],
  ];
  return (
    <>
      <Head title="거래 한 건이 연결과 필라2까지 가는 길">모듈에서 입력한 거래가 전표가 되고, 같은 전표가 시산표, 연결재무제표, 필라2 계산에 함께 쓰입니다.</Head>
      <ol className="flow">
        {steps.map(([href, step, value, note, warn]) => (
          <li key={href} className={warn ? "warn" : undefined}><Link href={href}><span className="step">{step}</span><b>{value}</b><span className="soft small">{note}</span></Link></li>
        ))}
      </ol>

      <h2>회계의 판단을 기다리는 거래</h2>
      {waiting.length === 0 ? <p className="card">기다리는 거래가 없습니다.</p> : (
        <div className="scroll"><table>
          <thead><tr><th>거래</th><th>회사</th><th>거래일</th><th>모자란 정보</th><th>상태</th></tr></thead>
          <tbody>{waiting.map((e) => {
            const open = eventType(e.type).fields.filter((f) => (f.need === "posting" && e.status === "needs_judgement" || f.need === "pillar2" && e.pillar2Open) && e.payload[f.key] == null);
            return (
              <tr key={e.id}><td><Link href={`/events/${e.id}`}>{e.description || eventType(e.type).name}</Link></td><td className="name">{e.entity}</td><td className="name">{e.date}</td>
                <td>{open.map((f) => f.label).join(", ")}</td><td>{e.status === "needs_judgement" ? <Status value={e.status} /> : <span className="tag warn">필라2 판단 필요</span>}</td></tr>
            );
          })}</tbody>
        </table></div>
      )}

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
          <div className="scroll"><table><tbody>{p.groups.map((g) => (
            <tr key={g.key}><td>{g.key.split("|")[0]}{g.key.split("|")[1] !== "main" && ` (${g.key.split("|")[1]})`}</td><td className="n">{percent(g.etr)}</td>
              <td>{g.gross > 0 ? <span className="tag warn">추가세액 {mm(g.gross)}백만원</span> : <span className="tag ok">추가세액 없음</span>}</td></tr>
          ))}</tbody></table></div>
        </section>
      </div>
      <p className="soft small" style={{ marginTop: 24 }}>샘플 그룹의 회사, 금액, 환율, 국가별 제도는 모두 가정한 값입니다. 신고에 쓰지 마세요.</p>
    </>
  );
}
