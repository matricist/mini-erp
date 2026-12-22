import { P2_CODES } from "../../../lib/erp/codes.ts";
import { ORIGIN } from "../../../lib/erp/files.ts";
import { SHEETS } from "../../../lib/erp/spec.ts";
import { Head } from "../../ui.tsx";

const TONE = { standard: "", custom: "warn", ours: "ok" };

export default function Spec() {
  return (
    <>
      <Head title="연동 규격" action={<a className="button" href="/erp/template" download>양식 내려받기</a>}>ERP에서 어떤 필드를 뽑고, 전표 줄에 어떤 코드를 붙여야 하는지 정한 표입니다. 개발과 업무 절차까지 담은 문서는 저장소의 docs/sap-interface.md에 있습니다.</Head>
      <p className="note">SAP 표준이 아닌 필드는 <b>P2CODE, P2BASE, P2RATE</b> 셋뿐입니다. 전표 입력 화면에 이 세 필드를 추가하는 개발이 필요하다고 가정했습니다.</p>
      {SHEETS.map((s) => (
        <section key={s.kind}>
          <h2>{s.name} <span className="soft small">{s.note}</span></h2>
          <div className="scroll"><table>
            <thead><tr><th>열</th><th>이름</th><th>형식</th><th>필수</th><th>구분</th><th>설명</th></tr></thead>
            <tbody>{s.columns.map((c) => <tr key={c.key}><td><code>{c.field}</code></td><td className="name">{c.label}</td><td className="name">{c.type}</td><td>{c.required && "필수"}</td><td><span className={`tag ${TONE[c.origin]}`}>{ORIGIN[c.origin]}</span></td><td>{c.note}</td></tr>)}</tbody>
          </table></div>
        </section>
      ))}
      <h2>필라2 코드 <span className="soft small">P2CODE에 넣는 값 {P2_CODES.length}개</span></h2>
      <div className="scroll"><table>
        <thead><tr><th>코드</th><th>이름</th><th>모델규정</th><th>붙이는 때</th><th>P2BASE</th><th>P2RATE</th></tr></thead>
        <tbody>{P2_CODES.map((c) => <tr key={c.code}><td><code>{c.code}</code></td><td>{c.name}</td><td className="name">{c.article}</td><td>{c.when}</td><td>{c.base && `${c.base.required ? "필수" : "선택"}. ${c.base.what}`}</td><td>{c.rate && `${c.rate.required ? "필수" : "선택"}. ${c.rate.what}`}</td></tr>)}</tbody>
      </table></div>
    </>
  );
}
