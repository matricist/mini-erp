import Link from "next/link";
import { eventType } from "../../../lib/events/rules.ts";
import { separateStatements } from "../../../lib/statements.ts";
import { alone, company, companyPath, entries, events, fromErp, pending, yearData } from "../../data.ts";
import { Head, money, Status } from "../../ui.tsx";

export default async function CompanyHome({ params }: { params: Promise<{ code: string }> }) {
  const c = await company(params), base = companyPath(c), d = await yearData(), counts = (await pending()).get(c.id)!, erp = await fromErp();
  const lines = d.lines.filter((l) => l.entityId === c.id), s = separateStatements(d.accounts, lines);
  const recorded = (await events("and b.entity_id = $2 and b.status <> 'void'", [c.id])).filter((e) => !eventType(e.type).offLedger);
  const waiting = recorded.filter((e) => e.status === "needs_judgement");
  const posted = await entries("and j.entity_id = $2 and j.status = 'posted'", [c.id]);
  const steps: [href: string, step: string, value: string, note: string, warn?: boolean][] = [
    erp ? ["/erp", "1. ERP에서 가져옴", `${posted.filter((e) => e.importId).length}건`, "장부에 들어온 ERP 전표"] : ["events", "1. 모듈 거래", `${recorded.length}건`, "켜 둔 모듈에서 입력한 거래"],
    ["inbox", "2. 판단 필요", `${counts.judgement + counts.review}건`, erp ? "인터페이스에 맞지 않거나 태그가 없는 전표" : "정보가 모자라 회계가 답할 거래", counts.judgement + counts.review > 0],
    ["journals", "3. 전표", `${posted.length}건`, counts.approval ? `승인 대기 ${counts.approval}건` : "자동 전표와 직접 입력한 전표"],
    ["trial-balance", "4. 시산표", `${new Set(lines.map((l) => l.account)).size}개 계정`, "계정별 합계"],
    ["statements", "5. 별도재무제표", "순이익", `${money(Math.round(s.profit))} ${c.currency}`],
  ];
  return (
    <>
      <Head title={c.name}>이 회사의 거래를 전표와 별도재무제표로 만듭니다.{!(await alone()) && <> 확정된 전표는 <Link href="/group">그룹의 연결과 필라2</Link>에서 그대로 씁니다.</>}</Head>
      <ol className="flow five">
        {steps.map(([href, step, value, note, warn]) => (
          <li key={step} className={warn ? "warn" : undefined}><Link href={href.startsWith("/") ? href : `${base}/${href}`}><span className="step">{step}</span><b>{value}</b><span className="soft small">{note}</span></Link></li>
        ))}
      </ol>
      {(!erp || waiting.length > 0) && <h2>회계의 판단을 기다리는 거래</h2>}
      {erp && !waiting.length ? null : waiting.length === 0 ? <p className="card">기다리는 거래가 없습니다.</p> : (
        <div className="scroll"><table>
          <thead><tr><th>거래</th><th>거래일</th><th>모자란 정보</th><th>상태</th></tr></thead>
          <tbody>{waiting.map((e) => (
            <tr key={e.id}><td><Link href={`${base}/events/${e.id}`}>{e.description || eventType(e.type).name}</Link></td><td className="name">{e.date}</td>
              <td>{eventType(e.type).fields.filter((f) => f.need === "posting" && e.payload[f.key] == null).map((f) => f.label).join(", ")}</td><td><Status value={e.status} /></td></tr>
          ))}</tbody>
        </table></div>
      )}
    </>
  );
}
