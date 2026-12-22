import { redirect } from "next/navigation";
import { alone, company } from "../../../data.ts";
import { ActionForm } from "../../../forms.tsx";
import { AccountingPolicy, AddCompany } from "../../../settings-forms.tsx";
import { setLegalForm } from "../../../tax-actions.ts";
import { FiscalYears } from "../../../years.tsx";
import { Head } from "../../../ui.tsx";

/** Settings of a company on its own. In a group they are kept once, at the group. */
export default async function Settings({ params }: { params: Promise<{ code: string }> }) {
  const c = await company(params);
  if (!(await alone())) redirect("/group/settings?tab=posting");
  return (
    <>
      <Head title="회계 기준">{c.name}의 회계처리 방법입니다.</Head>
      <FiscalYears />
      <AccountingPolicy />
      <h2>사업 형태</h2>
      <p>개인사업자를 고르면 부가가치세, 원천세, 종합소득세 모듈이 나오고 법인세 모듈은 빠집니다.</p>
      <ActionForm action={setLegalForm} submit="형태 저장"><input type="hidden" name="entity" value={c.id} /><label className="field">형태<select name="form" defaultValue={c.legalForm}><option value="individual">개인사업자</option><option value="corporation">법인</option></select></label></ActionForm>
      <h2>다른 회사가 생기면</h2>
      <p>종속기업이나 관계기업을 추가하면 그룹 화면이 열리고 연결재무제표와 필라2(글로벌최저한세)를 계산할 수 있습니다. 지금까지 입력한 거래와 전표는 그대로 씁니다.</p>
      <details><summary>회사 추가</summary><AddCompany /></details>
    </>
  );
}
