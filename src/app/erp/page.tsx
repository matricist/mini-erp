import Link from "next/link";
import { database } from "../../db/client.ts";
import { listImports } from "../../db/erp.ts";
import { fromErp, missingRates, reviewCount, yearData } from "../data.ts";
import { cancelImport, importErp, nameCompany } from "../erp-actions.ts";
import { ActionForm } from "../forms.tsx";
import { Head } from "../ui.tsx";

export default async function Import() {
  const db = await database(), d = await yearData(), year = d.fiscalYear.year, [list, rates, waiting, used] = [await listImports(db), await missingRates(), await reviewCount(), await fromErp()];
  const names = await db.query<{ id: number; name: string; own: string; code: string | null; partner: string | null; chart: string }>("select id, name, code as own, erp_code as code, erp_partner as partner, erp_chart as chart from entities order by id");
  // A file brings the country but not its law; a row nobody has filled in carries the code for a name.
  const laws = d.rules.filter((r) => r.name === r.jurisdiction && !r.iir && !r.qdmtt && !r.qutpr);
  const at = (s: string) => new Date(s).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "short", timeStyle: "short" });
  return (
    <>
      <Head title="ERP 자료 가져오기" action={<a className="button plain" href="/erp/template" download>양식 내려받기</a>}>전표와 시산표를 엑셀이나 CSV로 올립니다. 규격에 맞는 전표만 장부에 들어가고, 나머지는 이유와 함께 회계의 검토 필요 목록으로 갑니다.</Head>
      <section className="card">
        <ActionForm action={importErp} submit="가져오기">
          <label className="field">파일 (.xlsx, .csv)<input type="file" name="file" accept=".xlsx,.csv,.txt" required /></label>
          <label className="field">원장 (RLDNR)<input name="ledger" defaultValue="0L" maxLength={2} /></label>
        </ActionForm>
        <p className="soft small">같은 파일을 다시 올려도 두 번 들어가지 않습니다. 이미 가져온 전표의 내용이 바뀌었으면 검토 필요로 보내 확인을 받습니다.</p>
      </section>
      {used && (waiting > 0 || rates.length > 0 || laws.length > 0) && <div className="note" style={{ marginTop: 14 }}><b>계산 전에 확인할 것</b><ul>
        {waiting > 0 && <li>회계가 볼 전표와 줄이 {waiting}건 있습니다. <Link href="/erp/review">검토 필요</Link></li>}
        {rates.length > 0 && <li>{rates.join(", ")} {year}년 환율이 없어 연결과 필라2를 계산할 수 없습니다. <Link href="/group/settings?tab=rates">환율 입력</Link></li>}
        {laws.length > 0 && <li>{laws.map((r) => r.jurisdiction).join(", ")}의 필라2 제도를 아직 입력하지 않아 제도가 없는 나라로 계산합니다. <Link href="/group/settings?tab=rules">국가별 제도</Link></li>}
      </ul></div>}
      <h2>가져온 파일</h2>
      {list.length === 0 ? <p className="card">아직 가져온 파일이 없습니다. <Link href="/erp/spec">연동 규격</Link>을 먼저 보세요.</p> : (
        <div className="scroll"><table>
          <thead><tr><th>파일</th><th>올린 때 (한국 시각)</th><th className="n">장부에 넣음</th><th className="n">이미 있음</th><th className="n">검토로 보냄</th><th className="n">코드 확인 줄</th><th className="n">지금 장부에 있는 전표</th><th /></tr></thead>
          <tbody>{list.map((i) => (
            <tr key={i.id}><td>{i.file}</td><td className="name">{at(i.at)}</td>{[i.summary.loaded, i.summary.same, i.summary.review, i.summary.tagging].map((n, k) => <td className="n" key={k}>{n || "–"}</td>)}<td className="n">{i.entries}</td>
              <td><details><summary>가져오기 취소</summary><p className="small">이 파일로 넣은 전표와 검토 목록, 거기에 정한 필라2 코드가 사라집니다. 파일을 다시 올리면 전표는 돌아옵니다.</p>
                <ActionForm className="" plain action={cancelImport} submit="취소하고 장부에서 빼기"><input type="hidden" name="id" value={i.id} /></ActionForm></details></td></tr>
          ))}</tbody>
        </table></div>
      )}
      <h2 id="companies">회사코드 연결</h2>
      <p className="soft">전표의 회사코드(RBUKRS)와 상대 그룹사(RASSC)로 회사를 찾습니다. 회사 시트를 올리면 저절로 채워집니다. 새 회사는 회사 시트나 <Link href="/group/settings">법인·지분</Link>에서 추가합니다.</p>
      <div className="scroll"><table>
        <thead><tr><th>회사</th><th>회사코드</th><th>회사 ID (상대 그룹사)</th><th>계정과목표</th><th /></tr></thead>
        <tbody>{names.map((e) => {
          const form = `company-${e.id}`;
          return <tr key={`${e.id}${e.code}${e.partner}${e.chart}`}><td className="name">{e.name}</td>
            <td><input form={form} name="code" aria-label={`${e.name} 회사코드`} defaultValue={e.code ?? ""} placeholder={e.own} maxLength={20} /></td>
            <td><input form={form} name="partner" aria-label={`${e.name} 회사 ID`} defaultValue={e.partner ?? ""} placeholder={e.code ?? e.own} maxLength={20} /></td>
            <td><input form={form} name="chart" aria-label={`${e.name} 계정과목표`} defaultValue={e.chart} placeholder="하나면 비움" maxLength={10} /></td>
            <td><ActionForm id={form} className="" plain action={nameCompany} submit="저장"><input type="hidden" name="id" value={e.id} /></ActionForm></td></tr>;
        })}</tbody>
      </table></div>
    </>
  );
}
