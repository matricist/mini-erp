import Link from "next/link";
import { P2_CODES } from "../../../lib/erp/codes.ts";
import { INPUTS, ITEM_INPUTS, type Source } from "../../../lib/erp/coverage.ts";
import { BASIS, OVERLAPS } from "../../../lib/erp/overlaps.ts";
import { SHEETS } from "../../../lib/erp/spec.ts";
import { Head } from "../../ui.tsx";

const SOURCE: Record<Source, [name: string, tone: string]> = { tag: ["시산표와 태그", "ok"], data: ["회사·그룹 자료", ""], none: ["아직 없음", "warn"] };
const need = (x?: { what: string; required: boolean }) => x && `${x.required ? "필수" : "선택"}. ${x.what}`;

export default function Interface() {
  return (
    <>
      <Head title="인터페이스" action={<a className="button" href="/erp/template" download>양식 내려받기</a>}>필라2 계산이 ERP에 요구하는 것은 태그별 시산표입니다. 시산표에서 필라2 조정이 필요한 금액만 태그로 나눕니다. 어느 ERP든 같습니다. 회사의 열 이름과 태그 값이 다르면 <Link href="/erp/connection">이름 연결</Link>에서 이어 줍니다.</Head>
      <h2>필라2 태그 <span className="soft small">{P2_CODES.length}개</span></h2>
      <div className="scroll"><table>
        <thead><tr><th>태그</th><th>이름</th><th>모델규정</th><th>뜻</th><th>태그 금액</th><th>태그 세율</th></tr></thead>
        <tbody>{P2_CODES.map((c) => <tr key={c.code}><td><code>{c.code}</code></td><td>{c.name}</td><td className="name">{c.article}</td><td>{c.meaning}</td><td>{need(c.base)}</td><td>{need(c.rate)}</td></tr>)}</tbody>
      </table></div>
      <h2 id="overlaps">태그가 겹칠 때</h2>
      <p className="soft">한 금액에 태그를 둘 이상 붙일 수 있습니다. 어느 것이 우선하는지는 엔진이 아래 규칙으로 정합니다. 여기에 없는 조합은 추측하지 않고 검토 필요로 보냅니다.</p>
      <div className="scroll"><table>
        <thead><tr><th>태그</th><th>함께 붙은 태그</th><th>처리</th><th>이유</th><th>모델규정</th><th>근거</th></tr></thead>
        <tbody>{OVERLAPS.map((o, i) => <tr key={i}><td>{o.a.join(", ")}</td><td>{o.b.join(", ")}</td><td className="name">{o.result === "both" ? "모두 적용" : "앞의 태그 우선"}</td><td>{o.why}</td><td>{o.article}</td><td><a href={o.source.split(" ")[0]}>{BASIS[o.basis]}</a> <span className="small soft">{o.source.split(" ").slice(1).join(" ")}</span></td></tr>)}</tbody>
      </table></div>
      {SHEETS.map((s) => (
        <section key={s.kind}>
          <h2>{s.name} <span className="soft small">{s.note}</span></h2>
          <div className="scroll"><table>
            <thead><tr><th>열</th><th>이름</th><th>형식</th><th>필수</th><th>설명</th></tr></thead>
            <tbody>{s.columns.map((c) => <tr key={c.key}><td><code>{c.field}</code></td><td className="name">{c.label}</td><td className="name">{c.type}</td><td>{c.required && "필수"}</td><td>{c.note}</td></tr>)}</tbody>
          </table></div>
        </section>
      ))}
      <h2>모델 입력값과의 대응</h2>
      <p className="soft">oecd-pillar2-dx-model의 Taxing Rights 모델과 GIR 모델이 정의한 입력값이 어디서 오는지 정리했습니다.</p>
      <div className="scroll"><table>
        <thead><tr><th>입력값</th><th>내용</th><th>출처</th><th>태그 또는 화면</th></tr></thead>
        <tbody>{[...INPUTS, ...ITEM_INPUTS].map((x) => <tr key={x.input}><td>{x.input}</td><td>{x.what}</td><td className="name"><span className={`tag ${SOURCE[x.source][1]}`}>{SOURCE[x.source][0]}</span></td><td>{x.from}</td></tr>)}</tbody>
      </table></div>
    </>
  );
}
