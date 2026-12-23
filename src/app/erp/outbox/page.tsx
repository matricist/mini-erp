import Link from "next/link";
import { database } from "../../../db/client.ts";
import { listPostings } from "../../../db/erp.ts";
import { draftPillar2 } from "../../actions.ts";
import { currentYear } from "../../data.ts";
import { ActionForm } from "../../forms.tsx";
import { Head, money, Status } from "../../ui.tsx";

export default async function Outbox() {
  const list = await listPostings(await database(), await currentYear()), ready = list.filter((p) => p.status === "posted" && !p.erpDoc && !p.problem);
  return (
    <>
      <Head title="추가세액 전표 돌려보내기" action={ready.length > 0 && <a className="button" href="/erp/outbox/download" download>전표 {ready.length}건 엑셀로 내려받기</a>}>필라2 추가세액을 부담하는 회사의 전표를 ERP 계정으로 바꿔 내보냅니다. ERP에 올린 뒤 전표를 다시 가져오면 참조번호로 알아보고 두 번 세지 않습니다.</Head>
      {list.length === 0 ? <div className="card"><p>아직 만든 전표가 없습니다. 계산한 추가세액으로 회사마다 임시 전표를 만들고, 승인하면 내보낼 수 있습니다.</p><ActionForm className="" action={draftPillar2} submit="추가세액 전표 만들기" /></div> : (
        <div className="scroll"><table>
          <thead><tr><th>참조번호</th><th>회사</th><th>전표</th><th>계정</th><th className="n">차변</th><th className="n">대변</th><th>상태</th></tr></thead>
          <tbody>{list.flatMap((p) => p.lines.map((l, i) => (
            <tr key={`${p.id}-${i}`}>{i === 0 && <><td className="name" rowSpan={p.lines.length}>{p.reference}</td><td className="name" rowSpan={p.lines.length}>{p.entity} ({p.company})</td><td rowSpan={p.lines.length}><Link href={`/company/${encodeURIComponent(p.code)}/journals/${p.id}`}>{p.description}</Link><br /><span className="soft small">{p.date}</span></td></>}
              <td>{l.account ?? <span className="tag warn">연결 안 됨</span>} {l.name}</td><td className="n">{l.amount > 0 && `${money(l.amount)} ${p.currency}`}</td><td className="n">{l.amount < 0 && `${money(-l.amount)} ${p.currency}`}</td>
              {i === 0 && <td rowSpan={p.lines.length}>{p.erpDoc ? <span className="tag ok">ERP 전표 {p.erpDoc}</span> : p.status === "draft" ? <><Status value="draft" /><br /><span className="small soft">전표를 열어 승인해 주세요</span></> : p.problem ? <span className="small" style={{ color: "var(--warn)" }}>{p.problem}. <Link href="/erp/accounts?show=all">계정 매핑</Link></span> : <span className="tag">내보낼 수 있음</span>}</td>}</tr>
          )))}</tbody>
        </table></div>
      )}
      <p className="soft small">ERP에 올릴 때는 회사 시스템의 전표 업로드 양식이나 API에 맞춰 옮깁니다. 참조번호는 그대로 두어야 다음에 가져올 때 알아봅니다.</p>
      <h2>신고서</h2>
      <p>추가세액의 계산 근거인 GloBE 정보신고서는 <Link href="/group/gir">필라2 신고서</Link>에서 XML과 엑셀로 내려받습니다.</p>
    </>
  );
}
