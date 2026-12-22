import Link from "next/link";
import { listPayees, withholdingYear } from "../../../../db/tax.ts";
import { localTax } from "../../../../lib/tax/withholding.ts";
import { yearData } from "../../../data.ts";
import { ActionForm } from "../../../forms.tsx";
import { addPayee } from "../../../tax-actions.ts";
import { chosen, EntryPanel, listsFor, ProfileFirst, recorded, taxCompany } from "../../../tax-panels.tsx";
import { Head, money, Status, Tabs } from "../../../ui.tsx";

const TYPES = ["salary_payment", "daily_wage", "fee_payment", "withholding_payment"];
const KIND = { employee: "직원", daily: "일용직", service: "프리랜서·강사" };

export default async function Withholding({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<{ tab?: string; type?: string }> }) {
  const { c, base, year, db, profile } = await taxCompany(params, "withholding"), q = await searchParams, href = `${base}/withholding?tab=`;
  const tab = ["people", "return"].find((t) => t === q.tab) ?? "input";
  const head = (
    <>
      <Head title="원천세">급여와 용역비를 줄 때 뗄 세금과 4대보험료를 계산하고, 다음 달에 신고할 금액을 모읍니다.</Head>
      <Tabs current={href + tab} items={[[`${href}input`, "지급 입력"], [`${href}people`, "받는 사람"], [`${href}return`, "신고 금액"]]} />
    </>
  );
  if (!profile) return <>{head}<ProfileFirst base={base} /></>;
  const payees = await listPayees(db, c.id);
  if (tab === "input") {
    const type = TYPES.find((t) => t === q.type) ?? TYPES[0], list = await recorded(c.id, TYPES), names = new Map(payees.map((p) => [p.id, p.name]));
    const lists = listsFor(type, [], payees);
    return (
      <>
        {head}
        {type !== "withholding_payment" && !lists.payee!.length && <p className="note">이 지급을 받을 사람이 없습니다. <Link href={`${href}people`}>받는 사람</Link>을 먼저 등록해 주세요.</p>}
        <EntryPanel types={TYPES} current={type} href={`${href}input`} entityId={c.id} year={year} lists={lists} />
        <h2>입력한 지급</h2>
        {list.length === 0 ? <p className="card">아직 입력한 것이 없습니다.</p> : (
          <div className="scroll"><table>
            <thead><tr><th>내용</th><th>구분</th><th>지급일</th><th>받는 사람</th><th className="n">지급액</th><th className="n">소득세</th><th className="n">지방소득세</th><th>상태</th></tr></thead>
            <tbody>{list.map((e) => {
              const v = e.payload, tax = Number(v.incomeTax ?? 0), paid = Number(v.amount) * Number(v.days ?? 1) + Number(v.nontaxable ?? 0);
              return <tr key={e.id}><td><Link href={`${base}/events/${e.id}`}>{e.description || "적요 없음"}</Link></td><td>{e.type === "withholding_payment" ? chosen(e.type, "kind", v) : KIND[({ salary_payment: "employee", daily_wage: "daily", fee_payment: "service" } as const)[e.type as "daily_wage"]]}</td><td className="name">{e.date}</td>
                <td>{names.get(Number(v.payee))}</td><td className="n">{money(paid)}</td><td className="n">{money(tax)}</td><td className="n">{money(localTax(tax))}</td><td><Status value={e.status} /></td></tr>;
            })}</tbody>
          </table></div>
        )}
      </>
    );
  }
  const y = await withholdingYear(db, c.id, year);
  if (tab === "people") {
    return (
      <>
        {head}
        <p>세금을 계산하는 데 필요한 것만 적습니다. 주민등록번호는 저장하지 않으니 지급명세서를 낼 때 홈택스에서 직접 입력해 주세요.</p>
        {y.people.length > 0 && <div className="scroll"><table>
          <thead><tr><th>이름</th><th>구분</th><th className="n">공제대상가족</th><th className="n">8~20세 자녀</th><th>보험</th><th className="n">{year}년 지급액</th><th className="n">소득세</th><th className="n">지방소득세</th></tr></thead>
          <tbody>{y.people.map((p) => (
            <tr key={p.id}><td>{p.name}</td><td>{KIND[p.kind]}</td><td className="n">{p.kind === "employee" ? p.family : ""}</td><td className="n">{p.kind === "employee" ? p.children : ""}</td>
              <td>{[p.pension && "국민연금", p.health && "건강보험", p.employment && "고용보험"].filter(Boolean).join(", ")}</td><td className="n">{money(p.paid)}</td><td className="n">{money(p.tax)}</td><td className="n">{money(p.local)}</td></tr>
          ))}</tbody>
        </table></div>}
        <p className="soft small">한 해 합계는 지급명세서에 적을 금액입니다. 직원의 연말정산은 아직 계산하지 않습니다.</p>
        <h2>등록</h2>
        {([["employee", "직원"], ["daily", "일용직"], ["service", "프리랜서·강사"]] as const).map(([kind, label]) => (
          <details key={kind} style={{ marginBottom: 12 }}><summary>{label} 등록</summary>
            <ActionForm action={addPayee} submit={`${label} 등록`}>
              <input type="hidden" name="entity" value={c.id} /><input type="hidden" name="kind" value={kind} />
              <label className="field">이름<input name="name" required /></label>
              {kind === "employee" && <>
                <label className="field">공제대상가족 (본인 포함)<input name="family" inputMode="numeric" defaultValue={1} /></label><label className="field">그중 8세 이상 20세 이하 자녀<input name="children" inputMode="numeric" defaultValue={0} /></label>
                <label className="field">원천징수 비율<select name="ratio" defaultValue="100"><option value="80">80%</option><option value="100">100%</option><option value="120">120%</option></select></label>
              </>}
              {kind !== "service" && <div className="full checks">
                {kind === "employee" && <><label><input type="checkbox" name="pension" defaultChecked />국민연금</label><label><input type="checkbox" name="health" defaultChecked />건강보험</label></>}
                <label><input type="checkbox" name="employment" defaultChecked />고용보험</label>
              </div>}
              {kind === "service" && <div className="full checks"><label><input type="checkbox" name="keepsRate" />의료·보건, 보험·방문판매, 음료품 배달 (2027년에도 3%)</label></div>}
            </ActionForm>
          </details>
        ))}
      </>
    );
  }
  // What is still owed, straight from the ledger.
  const d = await yearData(), owed = (role: string) => -d.lines.filter((l) => l.entityId === c.id && d.accounts.find((a) => a.code === l.account)?.role === role).reduce((s, l) => s + l.amount, 0);
  return (
    <>
      {head}
      {y.waiting > 0 && <p className="note">전표가 확정되지 않은 지급 {y.waiting}건은 아직 빠져 있습니다. <Link href={`${base}/inbox`}>판단 필요</Link>와 <Link href={`${base}/journals`}>전표 승인</Link>을 확인해 주세요.</p>}
      <p>아직 내지 않은 원천세 {money(owed("withheld_tax")).replace("–", "0")}원, 4대보험료 {money(owed("insurance_payable")).replace("–", "0")}원입니다. {y.half ? "반기마다 신고합니다." : "매달 신고합니다."}</p>
      {y.periods.length === 0 && <p className="card">신고할 지급이 없습니다.</p>}
      {y.periods.toReversed().map((p) => (
        <section key={p.from}>
          <h2>{p.from === p.to ? `${p.from}월` : `${p.from}월~${p.to}월`} 지급분 <span className="soft small">기한 {p.due}</span></h2>
          <div className="scroll"><table>
            <thead><tr><th>코드</th><th>소득 구분</th><th className="n">인원</th><th className="n">총지급액</th><th className="n">징수 소득세</th></tr></thead>
            <tbody>{p.lines.filter((l) => l.people || l.code === "A99").map((l) => <tr key={l.code} className={l.total ? "sum" : undefined}><td className="name">{l.code}</td><td>{l.label}</td><td className="n">{l.people}</td><td className="n">{money(l.paid)}</td><td className="n">{money(l.tax)}</td></tr>)}</tbody>
          </table></div>
          <p className="small">소득세 {money(p.tax).replace("–", "0")}원은 홈택스에, 지방소득세 {money(p.local).replace("–", "0")}원은 위택스에 냅니다.</p>
        </section>
      ))}
    </>
  );
}
