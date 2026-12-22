import Link from "next/link";
import { minimumTax, yearData } from "../../data.ts";
import { ActionForm } from "../../forms.tsx";
import { saveFiling, saveIdentities } from "../../gir-actions.ts";
import { Head, mm, percent } from "../../ui.tsx";
import { makeReturn } from "./make.ts";

const ROLES = [["GIR401", "최종모기업"], ["GIR402", "지정신고기업"], ["GIR403", "지정국내기업"], ["GIR404", "구성기업"], ["GIR405", "그 밖"]];
const STATEMENTS = [["GIR501", "(a) 최종모기업이 만든 연결재무제표"], ["GIR502", "(b) 본점과 고정사업장만 있는 그룹의 재무제표"], ["GIR503", "(c) 중요한 왜곡을 조정한 연결재무제표"], ["GIR504", "(d) 만들었다면 작성했을 연결재무제표"]];
const NUMBERS = [["GIR3001", "납세자번호"], ["GIR3002", "사업자·법인등록번호"], ["GIR3003", "합의한 신고용 번호"]];
const EXCLUDED = [["GIR1001", "정부기관"], ["GIR1002", "국제기구"], ["GIR1003", "비영리기구"], ["GIR1004", "연금펀드"], ["GIR1005", "최종모기업인 투자펀드"], ["GIR1006", "최종모기업인 부동산투자기구"], ["GIR1007", "제외기업이 소유한 회사 (1.5.2(a))"], ["GIR1008", "제외기업이 소유한 회사 (1.5.2(b))"]];
const options = (list: string[][]) => list.map(([k, l]) => <option key={k} value={k}>{l}</option>);

export default async function InformationReturn() {
  const [d, p, made] = [await yearData(), await minimumTax(), await makeReturn()];
  const { year, filing, errors } = made, stops = made.problems.filter((x) => x.stops), notes = made.problems.filter((x) => !x.stops);
  const country = (code: string) => (code === "X5" ? "무국적" : d.rules.find((r) => r.jurisdiction === code)?.name ?? code);
  const upe = d.entities.find((e) => e.isUpe), key = JSON.stringify([filing, d.entities.map((e) => [e.tin, e.tinType, e.excludedType])]);
  const List = ({ of }: { of: typeof stops }) => <ul>{of.map((x) => <li key={x.text}>{x.text}{x.href && <> <Link href={x.href}>해당 화면</Link></>}</li>)}</ul>;
  return (
    <>
      <Head title="필라2 신고서 (GIR)">필라2 계산과 의사결정 기록을 OECD 글로벌최저한세 정보신고서 XML로 만듭니다. 세액은 새로 계산하지 않고 필라2 화면의 숫자를 옮깁니다.</Head>
      {stops.length > 0 ? <div className="note"><b>아직 만들 수 없습니다.</b><List of={stops} /></div>
        : errors.length > 0 ? <div className="note"><b>OECD 스키마 검사를 통과하지 못했습니다.</b><ul>{errors.map((x) => <li key={x}>{x}</li>)}</ul></div>
        : <div className="note ok"><b>{year}년 신고서를 만들었고 OECD 스키마 1.0 검사를 통과했습니다.</b> <a href="/group/gir/download" download>XML 내려받기</a> · <a href="/group/gir/excel" download>엑셀 신고서 내려받기</a><br /><span className="small">엑셀은 XML과 같은 내용을 항목 이름과 함께 표로 옮긴 것입니다.</span></div>}
      {notes.length > 0 && <div className="note" style={{ marginTop: 12 }}><b>확인할 점</b><List of={notes} /></div>}

      <h2>나라별로 담기는 내용</h2>
      <div className="scroll"><table>
        <thead><tr><th>국가</th><th>하위그룹</th><th className="n">실효세율</th><th className="n">자국 추가세 (백만원)</th><th className="n">추가세액 (백만원)</th><th>과세할 수 있는 나라</th><th>나라별 부분을 받는 나라</th></tr></thead>
        <tbody>{made.units.map((u, i) => (
          <tr key={i}><td className="name">{country(u.jurisdiction)}</td><td>{u.subgroup === null ? "–" : u.subgroup || "투자기업"}</td><td className="n">{u.safeHarbour ? "세이프하버" : u.etr === null ? "소득 없음" : percent(u.etr, 2)}</td><td className="n">{mm(u.qdmtt)}</td><td className="n">{mm(u.topup)}</td>
            <td>{u.taxedBy.map(country).join(", ") || "없음"}</td><td>{u.receivers.map(country).join(", ")}</td></tr>
        ))}</tbody>
      </table></div>
      <p className="soft small">요약은 소득산입규칙이나 소득산입보완규칙을 시행하는 나라가, 그룹 구조는 자국 추가세만 시행하는 나라까지 받습니다. 나라별 부분은 그 나라에 과세할 수 있는 나라와 최종모기업 나라가 받습니다 (GloBE 정보 교환 다자간 협정 1조 (f)).</p>

      <h2>신고 정보</h2>
      <ActionForm key={key} action={saveFiling} submit="신고 정보 저장">
        <label className="field">신고하는 회사<select name="filer" defaultValue={filing.filerId ?? ""}><option value="">{upe ? `${upe.name} (최종모기업)` : "선택"}</option>{d.entities.filter((e) => !e.isUpe && !e.equityMethod).map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
        <label className="field">신고 자격<select name="role" defaultValue={filing.role}>{options(ROLES)}</select></label>
        <label className="field">연결재무제표 회계기준<input name="standard" defaultValue={filing.accountingStandard} maxLength={200} placeholder="K-IFRS" /></label>
        <label className="field">연결재무제표 종류<select name="statements" defaultValue={filing.statements}>{options(STATEMENTS)}</select></label>
        <label className="field">담당자 연락처 (선택)<input name="contact" defaultValue={filing.contact} maxLength={4000} /></label>
        <label className="field">추가 설명 (선택)<input name="note" defaultValue={filing.note} maxLength={4000} /></label>
        <label className="field">국제적 활동 초기 단계의 시작일 (9.3에 해당할 때만)<input type="date" name="phase" defaultValue={filing.phaseStart ?? undefined} /></label>
        <div className="full checks"><label><input type="checkbox" name="test" defaultChecked={filing.testData} />시험용 자료로 표시 (OECD11)</label></div>
      </ActionForm>

      <h2>회사별 번호</h2>
      <ActionForm key={`i${key}`} action={saveIdentities} submit="번호 저장" className="stack">
        <div className="scroll"><table><thead><tr><th>회사</th><th>소재지국</th><th>번호</th><th>번호 종류</th><th>제외기업 종류</th></tr></thead><tbody>{d.entities.map((e, i) => (
          <tr key={e.id}><td className="name">{e.name}</td><td>{country(e.jurisdiction)}</td>
            <td><input name={`tin.${e.id}`} aria-label={`${e.name} 번호`} defaultValue={e.tin ?? ""} maxLength={200} /></td>
            <td><select name={`type.${e.id}`} aria-label={`${e.name} 번호 종류`} defaultValue={e.tinType}>{options(NUMBERS)}</select></td>
            <td>{p.structure.ee[i] || e.excluded ? <select name={`excluded.${e.id}`} aria-label={`${e.name} 제외기업 종류`} defaultValue={e.excludedType ?? ""}><option value="">선택</option>{options(EXCLUDED)}</select> : "–"}</td></tr>
        ))}</tbody></table></div>
      </ActionForm>

      <h2>서식과 가정</h2>
      <ul className="small">
        <li>2025년 1월에 나온 XML 스키마 1.0으로 만듭니다. 세무당국끼리는 2028년 6월 15일까지 1.0으로 교환하고, 6월 25일부터 2026년 10월에 나온 2.0을 씁니다. 나라마다 신고 방법이 다르니 제출 전에 그 나라 안내를 확인해 주세요.</li>
        <li>새로 내는 신고서만 만듭니다. 이미 낸 신고서의 정정과 삭제는 만들지 않습니다.</li>
        <li>자국 추가세(QDMTT)는 모델규정과 똑같이 계산하고, 실질기반제외와 소액 제외를 쓸 수 있으며, 그룹 통화로 낸다고 봅니다. 나라별 법에 따른 계산 차이는 넣지 않습니다.</li>
        <li>이연법인세부채 환입(4.4.4) 계정은 관리하지 않아 0으로 씁니다. 고정사업장과 투과기업의 소득 배분(3.4, 3.5), 투자기업의 7.5와 7.6 배분, 국제해운소득 명세는 넣지 않습니다.</li>
        <li>소득산입보완규칙으로 배분한 세액은 그해에 모두 걷는다고 보고 이월액을 0으로 씁니다.</li>
      </ul>
    </>
  );
}
