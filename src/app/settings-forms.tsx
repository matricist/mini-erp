import { database } from "../db/client.ts";
import { EVENT_TYPES } from "../lib/events/rules.ts";
import { MODULES } from "../lib/events/types.ts";
import { addEntity, setCostMethod, setPosting } from "./actions.ts";
import { alone, yearData } from "./data.ts";
import { ActionForm } from "./forms.tsx";

/** Choices of accounting that hold for every company. */
export async function AccountingPolicy() {
  const d = await yearData(), solo = await alone();
  const rules = new Map((await (await database()).query<{ event_type: string; auto_post: boolean }>("select event_type, auto_post from posting_rules")).map((r) => [r.event_type, r.auto_post]));
  // The form saves every type, so those a single company does not see travel along unchanged.
  const shown = EVENT_TYPES.filter((t) => (!solo || !t.offLedger) && d.entities.some((e) => (MODULES[t.module].only ?? e.legalForm) === e.legalForm)), hidden = EVENT_TYPES.filter((t) => !shown.includes(t) && (rules.get(t.key) ?? true));
  return (
    <>
      <h2 style={{ marginTop: 0 }}>주식의 원가흐름 가정</h2>
      <p>주식을 일부만 처분할 때 장부금액을 얼마나 뺄지 정합니다.{!solo && " 그룹의 모든 회사에 같은 방법을 씁니다. 필라2의 보유기간은 이 선택과 상관없이 가장 최근에 취득한 주식부터 처분한 것으로 봅니다."}</p>
      <ActionForm action={setCostMethod} submit="방법 저장"><label className="field">방법<select name="method" defaultValue={d.settings.costMethod}><option value="average">이동평균법</option><option value="fifo">선입선출법</option></select></label></ActionForm>
      <h2>자동 전표</h2>
      <p>정보가 충분할 때 전표를 바로 확정할지, 회계 승인을 기다릴지 거래 유형마다 정합니다. 정보가 모자라면 이 설정과 상관없이 판단 필요 목록으로 갑니다.</p>
      <ActionForm action={setPosting} submit="설정 저장" className="stack">
        {hidden.map((t) => <input key={t.key} type="hidden" name={t.key} value="on" />)}
        <div className="scroll"><table><thead><tr><th>모듈</th><th>거래</th><th>바로 확정</th></tr></thead><tbody>{shown.map((t) => <tr key={t.key}><td>{MODULES[t.module].name}</td><td>{t.name}</td><td><input type="checkbox" name={t.key} aria-label={`${t.name} 바로 확정`} defaultChecked={rules.get(t.key) ?? true} /></td></tr>)}</tbody></table></div>
      </ActionForm>
    </>
  );
}

export async function AddCompany() {
  const d = await yearData();
  return (
    <ActionForm action={addEntity} submit="법인 추가">
      <label className="field">코드<input name="code" required /></label><label className="field">회사명<input name="name" required /></label><label className="field">소재지국<input name="jurisdiction" required maxLength={2} placeholder="KR" /></label><label className="field">통화<input name="currency" required maxLength={3} placeholder="KRW" /></label>
      <label className="field">구분<select name="kind"><option value="full">종속기업</option><option value="equity">관계·공동기업 (지분법)</option><option value="investment">투자기업 (필라2)</option><option value="excluded">제외기업 (필라2)</option></select></label>
      <label className="field">직접 지배하는 회사<select name="controller"><option value="">없음 (지분법)</option>{d.entities.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label><label className="field">종업원 수<input name="employees" inputMode="decimal" /></label>
    </ActionForm>
  );
}
