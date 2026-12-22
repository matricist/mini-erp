import { database } from "../../../db/client.ts";
import { EVENT_TYPES } from "../../../lib/events/rules.ts";
import { MODULES } from "../../../lib/events/types.ts";
import { addEntity, saveHistorical, saveHolding, saveInventoryProfit, saveRate, saveRule, setCostMethod, setPosting } from "../../actions.ts";
import { consolidated, minimumTax, yearData } from "../../data.ts";
import { ActionForm } from "../../forms.tsx";
import { StructureChart } from "../../structure-chart.tsx";
import { Head, mm, money, percent, Tabs } from "../../ui.tsx";

const TABS: [string, string][] = [["structure", "법인·지분"], ["rates", "환율·연결자료"], ["rules", "국가별 제도"], ["posting", "회계 기준"]];
const RULES = [["iir", "소득산입규칙"], ["qiir", "적격 소득산입규칙"], ["domesticIir", "자국 법인에도 적용"], ["selfIir", "모기업 자신에도 적용"], ["qutpr", "소득산입보완규칙"], ["qdmtt", "적격소재국추가세"], ["cbcrSafeHarbour", "전환기 안전항 적용"]] as const;

export default async function Group({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const q = await searchParams;
  const tab = TABS.some(([k]) => k === q.tab) ? q.tab! : "structure";
  const d = await yearData();
  const name = (id: number) => d.entities.find((e) => e.id === id)!.name;
  const companies = <><option value="">선택</option>{d.entities.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</>;
  return (
    <>
      <Head title="기준정보">법인과 지분은 한 번만 등록합니다. 연결의 비지배지분과 필라2의 납부 비율이 모두 여기서 나옵니다.</Head>
      <Tabs current={`/group/settings?tab=${tab}`} items={TABS.map(([k, l]) => [`/group/settings?tab=${k}`, l])} />
      {tab === "structure" && <Structure />}
      {tab === "rates" && (
        <>
          <h2 style={{ marginTop: 0 }}>환율 <span className="soft small">외화 1단위당 {d.settings.currency}</span></h2>
          <div className="scroll"><table><thead><tr><th>통화</th><th className="n">평균환율</th><th className="n">기말환율</th></tr></thead><tbody>{d.rates.map((r) => <tr key={r.currency}><td>{r.currency}</td><td className="n">{r.average}</td><td className="n">{r.closing}</td></tr>)}</tbody></table></div>
          <details style={{ marginTop: 12 }}><summary>환율 입력</summary><ActionForm action={saveRate} submit="환율 저장">
            <label className="field">통화<input name="currency" required maxLength={3} placeholder="USD" /></label><label className="field">평균환율<input name="average" required inputMode="decimal" /></label><label className="field">기말환율<input name="closing" required inputMode="decimal" /></label>
          </ActionForm></details>
          <h2>해외 회사 자본의 환산액 <span className="soft small">백만원, 역사적 환율</span></h2>
          <div className="scroll"><table><thead><tr><th>회사</th><th>계정과목</th><th className="n">환산액</th></tr></thead><tbody>{d.historical.map((h) => <tr key={`${h.id}-${h.account}`}><td>{name(h.id)}</td><td>{d.accounts.find((a) => a.code === h.account)?.name}</td><td className="n">{mm(-h.amount)}</td></tr>)}</tbody></table></div>
          <details style={{ marginTop: 12 }}><summary>자본 환산액 입력</summary><ActionForm action={saveHistorical} submit="환산액 저장">
            <label className="field">회사<select name="entity" required>{companies}</select></label>
            <label className="field">계정과목<select name="account" required>{d.accounts.filter((a) => a.role === "capital" || a.role === "retained_earnings").map((a) => <option key={a.code} value={a.code}>{a.name}</option>)}</select></label>
            <label className="field">환산액, {d.settings.currency}<input name="amount" required inputMode="decimal" /></label>
          </ActionForm></details>
          <h2>재고에 남은 내부이익 <span className="soft small">백만원</span></h2>
          <div className="scroll"><table><thead><tr><th>판매회사</th><th>매입회사</th><th className="n">기초</th><th className="n">기말</th><th className="n">매입회사 세율</th></tr></thead><tbody>{d.inventory.map((v) => <tr key={`${v.sellerId}-${v.buyerId}`}><td>{name(v.sellerId)}</td><td>{name(v.buyerId)}</td><td className="n">{mm(v.opening)}</td><td className="n">{mm(v.closing)}</td><td className="n">{percent(v.taxRate)}</td></tr>)}</tbody></table></div>
          <details style={{ marginTop: 12 }}><summary>내부이익 입력</summary><ActionForm action={saveInventoryProfit} submit="내부이익 저장">
            <label className="field">판매회사<select name="seller" required>{companies}</select></label><label className="field">매입회사<select name="buyer" required>{companies}</select></label>
            <label className="field">기초 미실현이익, {d.settings.currency}<input name="opening" required inputMode="decimal" /></label><label className="field">기말 미실현이익, {d.settings.currency}<input name="closing" required inputMode="decimal" /></label><label className="field">매입회사 세율 (%)<input name="rate" required inputMode="decimal" /></label>
          </ActionForm></details>
        </>
      )}
      {tab === "rules" && (
        <>
          <p className="note">샘플의 제도는 2025년에 시작하는 회계연도 기준입니다. OECD 중앙기록부와 Pillar Two Portal로 확인했고, 두 곳에 없는 필리핀은 제도가 없는 것으로 두었습니다. 다른 연도나 나라는 직접 확인해 주세요.</p>
          <div className="scroll"><table><thead><tr><th>국가</th>{RULES.map(([k, l]) => <th key={k}>{l}</th>)}</tr></thead><tbody>{d.rules.map((r) => <tr key={r.jurisdiction}><td className="name">{r.name} ({r.jurisdiction})</td>{RULES.map(([k]) => <td key={k}>{r[k] ? <span className="tag ok">적용</span> : <span className="soft">–</span>}</td>)}</tr>)}</tbody></table></div>
          <h2>국가별 제도 입력</h2>
          <ActionForm action={saveRule} submit="제도 저장">
            <label className="field">국가 코드<input name="jurisdiction" required maxLength={2} placeholder="KR" /></label><label className="field">국가명<input name="name" /></label>
            <div className="full checks">{RULES.map(([k, l]) => <label key={k}><input type="checkbox" name={k === "cbcrSafeHarbour" ? "cbcr" : k} />{l}</label>)}</div>
          </ActionForm>
        </>
      )}
      {tab === "posting" && <Posting />}
    </>
  );

  async function Structure() {
    const [c, p] = [await consolidated(), await minimumTax()];
    const s = p.structure;
    const labels = new Map(d.entities.map((e, i) => [e.id, s.upe[i] ? "최종모기업" : s.pope[i] ? "부분소유 중간모기업" : s.ipe[i] ? "중간모기업" : e.equityMethod ? "지분법" : s.ee[i] ? "제외기업" : s.ie[i] ? "투자기업" : "종속기업"]));
    return (
      <>
        <StructureChart data={d} result={c} labels={labels} />
        <p className="soft small">선은 직접 지배, 점선 상자는 연결하지 않고 지분법으로 처리하는 회사입니다.</p>
        <h2>지분</h2>
        <div className="scroll"><table>
          <thead><tr><th>투자회사</th><th>피투자회사</th><th className="n">직접 지분율</th><th className="n">취득일 순자산 (현지 통화)</th><th className="n">취득일 환율</th></tr></thead>
          <tbody>{d.holdings.map((h) => <tr key={h.id}><td>{name(h.holderId)}</td><td>{name(h.investeeId)}</td><td className="n">{percent(h.ratio, 2)}</td><td className="n">{money(h.netAssetsAcquired)} {d.entities.find((e) => e.id === h.investeeId)!.currency}</td><td className="n">{h.investeeRate}</td></tr>)}</tbody>
        </table></div>
        <div className="stack" style={{ marginTop: 12 }}>
          <details><summary>지분 입력</summary><ActionForm action={saveHolding} submit="지분 저장">
            <label className="field">투자회사<select name="holder" required>{companies}</select></label><label className="field">피투자회사<select name="investee" required>{companies}</select></label>
            <label className="field">직접 지분율 (%)<input name="ratio" required inputMode="decimal" /></label><label className="field">취득일 순자산, 피투자회사 통화<input name="assets" required inputMode="decimal" /></label>
            <label className="field">취득일 피투자회사 환율<input name="investeeRate" inputMode="decimal" placeholder={`${d.settings.currency}이면 비워 두세요`} /></label><label className="field">취득일 투자회사 환율<input name="holderRate" inputMode="decimal" placeholder={`${d.settings.currency}이면 비워 두세요`} /></label>
          </ActionForm></details>
          <details><summary>법인 추가</summary><ActionForm action={addEntity} submit="법인 추가">
            <label className="field">코드<input name="code" required /></label><label className="field">회사명<input name="name" required /></label><label className="field">소재지국<input name="jurisdiction" required maxLength={2} placeholder="KR" /></label><label className="field">통화<input name="currency" required maxLength={3} placeholder="KRW" /></label>
            <label className="field">구분<select name="kind"><option value="full">종속기업</option><option value="equity">관계·공동기업 (지분법)</option><option value="investment">투자기업 (필라2)</option><option value="excluded">제외기업 (필라2)</option></select></label>
            <label className="field">직접 지배하는 회사<select name="controller"><option value="">없음 (지분법)</option>{d.entities.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label><label className="field">종업원 수<input name="employees" inputMode="decimal" /></label>
          </ActionForm></details>
        </div>
      </>
    );
  }

  async function Posting() {
    const rules = new Map((await (await database()).query<{ event_type: string; auto_post: boolean }>("select event_type, auto_post from posting_rules")).map((r) => [r.event_type, r.auto_post]));
    return (
      <>
        <h2 style={{ marginTop: 0 }}>주식의 원가흐름 가정</h2>
        <p>주식을 일부만 처분할 때 장부금액을 얼마나 뺄지 정합니다. 그룹의 모든 회사에 같은 방법을 씁니다. 필라2의 보유기간은 이 선택과 상관없이 가장 최근에 취득한 주식부터 처분한 것으로 봅니다.</p>
        <ActionForm action={setCostMethod} submit="방법 저장"><label className="field">방법<select name="method" defaultValue={d.settings.costMethod}><option value="average">이동평균법</option><option value="fifo">선입선출법</option></select></label></ActionForm>
        <h2>자동 전표</h2>
        <p>정보가 충분할 때 전표를 바로 확정할지, 회계 승인을 기다릴지 거래 유형마다 정합니다. 정보가 모자라면 이 설정과 상관없이 판단 필요 목록으로 갑니다.</p>
        <ActionForm action={setPosting} submit="설정 저장" className="stack">
          <div className="scroll"><table><thead><tr><th>모듈</th><th>거래</th><th>바로 확정</th></tr></thead><tbody>{EVENT_TYPES.map((t) => <tr key={t.key}><td>{MODULES[t.module].name}</td><td>{t.name}</td><td><input type="checkbox" name={t.key} aria-label={`${t.name} 바로 확정`} defaultChecked={rules.get(t.key) ?? true} /></td></tr>)}</tbody></table></div>
        </ActionForm>
      </>
    );
  }
}
