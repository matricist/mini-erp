import Link from "next/link";
import { incomeYear } from "../../../../db/tax.ts";
import { INCOME_INPUTS, type InputField, type Step } from "../../../../lib/tax/income.ts";
import { deadline, INDUSTRIES } from "../../../../lib/tax/profile.ts";
import { ActionForm } from "../../../forms.tsx";
import { addAdjustment, removeAdjustment, saveIncomeInputs } from "../../../tax-actions.ts";
import { chosen, EntryPanel, ProfileFirst, recorded, taxCompany } from "../../../tax-panels.tsx";
import { Head, money, percent, Status, Tabs } from "../../../ui.tsx";

const TYPES = ["inventory_count", "owner_transfer"];
const GROUPS = ["소득", "소득공제", "세액감면·공제", "이미 낸 세금"] as const;
const show = (x: number) => (Math.round(x) === 0 ? "0" : money(Math.round(x)));

function Steps({ rows }: { rows: Step[] }) {
  return <div className="scroll"><table><tbody>{rows.map((r) => <tr key={r.label} className={r.total ? "sum" : undefined}><td>{r.label}{r.note && <span className="soft small"> {r.note}</span>}</td><td className="n">{show(r.amount)}</td></tr>)}</tbody></table></div>;
}

export default async function IncomeTax({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<{ tab?: string; type?: string }> }) {
  const { c, base, year, db } = await taxCompany(params, "income"), q = await searchParams, href = `${base}/income-tax?tab=`;
  const tab = ["adjust", "inputs", "owner"].find((t) => t === q.tab) ?? "result";
  const head = (
    <>
      <Head title="종합소득세">장부의 이익에서 출발해 세무조정, 소득공제, 세액공제를 거쳐 신고 금액까지 계산합니다. 신고 기한은 {deadline(year + 1, 5, 31)}이고, 성실신고확인 대상이면 {deadline(year + 1, 6, 30)}입니다.</Head>
      <Tabs current={href + tab} items={[[`${href}result`, "신고 금액"], [`${href}adjust`, "세무조정"], [`${href}inputs`, "공제와 다른 소득"], [`${href}owner`, "기말재고·인출"]]} />
    </>
  );
  const y = await incomeYear(db, c.id, year);
  if (!y) return <>{head}<ProfileFirst base={base} /></>;
  const { result: r, answers } = y;

  if (tab === "owner") {
    const type = TYPES.find((t) => t === q.type) ?? TYPES[0], list = await recorded(c.id, TYPES);
    return (
      <>
        {head}
        <EntryPanel types={TYPES} current={type} href={`${href}owner`} entityId={c.id} year={year} />
        <p className="soft small">매입할 때 재고로 둔 상품과 원재료는 연말에 남은 재고를 세어 입력해야 매출원가가 됩니다. 기말재고 정리는 매입을 모두 입력한 뒤에 하세요.</p>
        {list.length > 0 && <div className="scroll" style={{ marginTop: 16 }}><table>
          <thead><tr><th>내용</th><th>구분</th><th>날짜</th><th className="n">금액</th><th>상태</th></tr></thead>
          <tbody>{list.map((e) => <tr key={e.id}><td><Link href={`${base}/events/${e.id}`}>{e.description || "적요 없음"}</Link></td><td>{e.type === "inventory_count" ? "매출원가로 옮김" : chosen(e.type, "kind", e.payload)?.split(":")[0]}</td><td className="name">{e.date}</td><td className="n">{money(Number(e.payload.amount ?? e.payload.cost ?? 0))}</td><td><Status value={e.status} /></td></tr>)}</tbody>
        </table></div>}
      </>
    );
  }
  if (tab === "adjust") {
    return (
      <>
        {head}
        <p>장부의 이익과 세법의 사업소득이 다른 부분입니다. 양수는 소득을 늘리고 음수는 줄입니다.</p>
        <div className="scroll"><table>
          <thead><tr><th>세무조정</th><th>이유</th><th className="n">금액</th><th /></tr></thead>
          <tbody>
            <tr><td>장부의 당기순이익</td><td /><td className="n">{show(r.profit)}</td><td /></tr>
            {y.automatic.map((a) => <tr key={a.label}><td>{a.label} <span className="tag">자동</span></td><td className="small">{a.why}</td><td className="n">{show(a.amount)}</td><td /></tr>)}
            {y.manual.map((a) => <tr key={a.id}><td>{a.label}</td><td className="small soft">직접 입력</td><td className="n">{show(a.amount)}</td><td><ActionForm action={removeAdjustment} submit="지우기" plain className=""><input type="hidden" name="entity" value={c.id} /><input type="hidden" name="id" value={a.id} /></ActionForm></td></tr>)}
            <tr className="sum"><td>사업소득금액</td><td /><td className="n">{show(r.business)}</td><td /></tr>
          </tbody>
        </table></div>
        <h2>세무조정 더하기</h2>
        <p className="small">자동으로 찾지 못하는 것을 적습니다. 예: 가사 관련 비용, 벌금과 과태료, 업무용 승용차 한도 초과, 감가상각비 한도 초과, 초과인출금 이자, 다음 해 몫의 선급비용.</p>
        <ActionForm action={addAdjustment} submit="더하기">
          <input type="hidden" name="entity" value={c.id} />
          <label className="field">내용<input name="label" required /></label><label className="field">금액<input name="amount" required inputMode="decimal" /></label>
          <label className="field">방향<select name="direction"><option value="more">소득을 늘림 (비용 불인정, 수입 추가)</option><option value="less">소득을 줄임 (비용 추가, 수입 제외)</option></select></label>
        </ActionForm>
      </>
    );
  }
  if (tab === "inputs") {
    const input = (i: InputField & { key: keyof typeof answers }) => i.kind === "check"
      ? <label className="field" key={i.key}>{i.label}<span className="checks" style={{ marginTop: 8 }}><label><input type="checkbox" name={i.key} defaultChecked={Boolean(answers[i.key])} />해당</label></span>{i.hint && <span className="small">{i.hint}</span>}</label>
      : <label className="field" key={i.key}>{i.label}{i.kind === "select" ? <select name={i.key} defaultValue={String(answers[i.key] ?? 0)}>{i.options!.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select> : <input name={i.key} inputMode="decimal" defaultValue={answers[i.key] ?? (i.key === "family" ? 1 : "")} />}{i.hint && <span className="small">{i.hint}</span>}</label>;
    return (
      <>
        {head}
        <p>장부에 없는 사업주 본인의 정보입니다. 해당하지 않으면 비워 두세요.</p>
        <ActionForm action={saveIncomeInputs} submit="저장" className="stack">
          <input type="hidden" name="entity" value={c.id} />
          {GROUPS.map((g) => <fieldset className="card" key={g}><legend>{g}</legend><div className="inputs">{INCOME_INPUTS.filter((i) => i.group === g).map(input)}</div></fieldset>)}
        </ActionForm>
      </>
    );
  }
  const adjusted = r.business - r.profit;
  const todo = [
    y.todo.open > 0 && <li key="open">판단이나 승인을 기다리는 거래가 {y.todo.open}건 있습니다. <Link href={`${base}/inbox`}>판단 필요</Link></li>,
    y.todo.inventory && <li key="stock">기말재고를 입력하지 않아 매출원가가 빠져 있습니다. <Link href={`${href}owner`}>기말재고 정리</Link></li>,
    y.todo.vat.length > 0 && <li key="vat">부가가치세 신고를 확정하지 않아 세액공제와 부가가치세 정리가 빠져 있습니다. <Link href={`${base}/vat?tab=return`}>부가가치세 신고서</Link></li>,
  ].filter(Boolean);
  return (
    <>
      {head}
      {todo.length > 0 && <div className="note" style={{ marginBottom: 18 }}>아직 끝나지 않은 결산이 있어 금액이 바뀔 수 있습니다.<ul>{todo}</ul></div>}
      <p style={{ fontSize: 16 }}><b>{r.due >= 0 ? "납부할 소득세" : "환급받을 소득세"} {show(Math.abs(r.due))}원</b> <span className="soft">· 지방소득세는 따로 약 {show(r.local)}원 (결정세액의 10%)</span></p>
      <div className="two">
        <section><h2>소득과 과세표준</h2><Steps rows={[
          { label: "총수입금액 (장부의 수익)", amount: y.revenue }, { label: "필요경비 (장부의 비용)", amount: -y.expenses }, { label: "세무조정", amount: adjusted },
          { label: "사업소득금액", amount: r.business, total: true }, ...(r.carried ? [{ label: "이월결손금", amount: -r.carried }] : []), ...(answers.otherIncome ? [{ label: "다른 소득금액", amount: answers.otherIncome }] : []),
          { label: "종합소득금액", amount: r.total, total: true }, ...r.deductions.map((d) => ({ ...d, amount: -d.amount })), { label: "과세표준", amount: r.base, total: true },
        ]} /></section>
        <section><h2>세액</h2><Steps rows={[
          { label: "산출세액", amount: r.tax, note: `최고 세율 ${percent(r.rate, 0)}`, total: true }, ...(r.reduction ? [{ label: "중소기업 특별세액감면", amount: -r.reduction }] : []),
          ...r.credits.map((x) => ({ ...x, amount: -x.amount })), { label: "결정세액", amount: r.decided, note: r.credited < r.credits.reduce((s, x) => s + x.amount, 0) ? "공제는 산출세액까지만" : undefined, total: true },
          ...(answers.penalty ? [{ label: "가산세", amount: answers.penalty }] : []), { label: "중간예납세액", amount: -(answers.interim ?? 0) }, { label: "원천징수된 세액", amount: -(answers.withheld ?? 0) },
          { label: r.due >= 0 ? "납부할 세액" : "환급받을 세액", amount: r.due, total: true },
        ]} /></section>
      </div>
      {r.loss > 0 && <p className="note">올해 결손금 {show(r.loss)}원은 다음 해부터 15년 동안 사업소득에서 뺄 수 있습니다.</p>}
      {r.installment > 0 && <p>납부할 세액이 1,000만원을 넘어 {show(r.installment)}원까지 두 달 안에 나누어 낼 수 있습니다.</p>}
      <p>{r.duty ? "복식부기의무자입니다. 기장세액공제는 받을 수 없습니다." : `간편장부대상자입니다. 이 ERP처럼 복식부기로 장부를 써서 신고하면 기장세액공제를 받습니다.`} <span className="soft">{INDUSTRIES[y.profile.industry].name}, 작년 매출 기준{y.profile.licensed ? ", 전문직" : ""}</span></p>
      {r.verified && <p className="note">올해 수입금액이 성실신고확인 기준을 넘었습니다. 세무사 등의 확인서를 붙여 {deadline(year + 1, 6, 30)}까지 신고합니다.</p>}
      <p className="soft small">종합소득세는 사업의 비용이 아니라 사업주 개인의 세금입니다. 사업 계좌에서 내면 <Link href={`${href}owner&type=owner_transfer`}>사업주 인출</Link>로 입력합니다.</p>
    </>
  );
}
