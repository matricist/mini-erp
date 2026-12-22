import { listCounterparties } from "../../../../db/tax.ts";
import { ActionForm } from "../../../forms.tsx";
import { addCounterparty, saveProfile } from "../../../tax-actions.ts";
import { IndustryField, RegimeField } from "../../../tax-fields.tsx";
import { taxCompany } from "../../../tax-panels.tsx";
import { Head } from "../../../ui.tsx";

export default async function TaxSettings({ params }: { params: Promise<{ code: string }> }) {
  const { c, year, db, profile: p } = await taxCompany(params), counterparties = await listCounterparties(db, c.id);
  return (
    <>
      <Head title="세무 기준">{c.name}의 {year}년 세금 계산에 쓰는 정보입니다.</Head>
      <ActionForm action={saveProfile} submit="기준 저장">
        <input type="hidden" name="entity" value={c.id} />
        <RegimeField value={p?.regime} /><IndustryField value={p?.industry} />
        <label className="field">작년 매출 (올해 개업했으면 비움)<input name="priorSales" inputMode="decimal" defaultValue={p?.priorSales || ""} /></label>
        <div className="full checks">
          <label><input type="checkbox" name="consumer" defaultChecked={p?.consumer} />주로 소비자에게 판매 (카드매출 세액공제)</label>
          <label><input type="checkbox" name="efile" defaultChecked={p?.efile ?? true} />홈택스로 직접 전자신고</label>
          <label><input type="checkbox" name="licensed" defaultChecked={p?.licensed} />의사, 변호사, 세무사 등 전문직</label>
          <label><input type="checkbox" name="halfYearly" defaultChecked={p?.halfYearly} />원천세를 반기마다 신고 (승인받은 경우)</label>
        </div>
      </ActionForm>
      <p className="soft small">작년 매출은 카드매출 세액공제(10억원 이하)와 기장 의무를 판단하는 데 씁니다.</p>
      <h2>거래처</h2>
      {counterparties.length > 0 && <div className="scroll" style={{ marginBottom: 14 }}><table><thead><tr><th>이름</th><th>사업자등록번호</th></tr></thead><tbody>{counterparties.map((x) => <tr key={x.id}><td>{x.name}</td><td>{x.businessNo?.replace(/^(...)(..)/, "$1-$2-")}</td></tr>)}</tbody></table></div>}
      <ActionForm action={addCounterparty} submit="거래처 등록"><input type="hidden" name="entity" value={c.id} /><label className="field">이름<input name="name" required /></label><label className="field">사업자등록번호 (선택)<input name="businessNo" placeholder="000-00-00000" /></label></ActionForm>
    </>
  );
}
