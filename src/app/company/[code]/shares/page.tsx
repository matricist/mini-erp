import Link from "next/link";
import { type CostMethod, position } from "../../../../lib/shares.ts";
import { addOpeningLot, addSecurity } from "../../../actions.ts";
import { alone, company, companyPath, currentYear, eventNames, yearData } from "../../../data.ts";
import { ActionForm } from "../../../forms.tsx";
import { Head, money, percent } from "../../../ui.tsx";

const KIND = { acquire: "취득", dispose: "처분", value: "공정가치 평가", return: "자본준비금 배당" };
const METHOD: Record<CostMethod, string> = { average: "이동평균법", fifo: "선입선출법" };

export default async function Shares({ params }: { params: Promise<{ code: string }> }) {
  const c = await company(params), base = companyPath(c), d = await yearData(), year = await currentYear(), names = await eventNames(), solo = await alone();
  const own = d.movements.filter((m) => m.entityId === c.id);
  const held = d.securities.filter((s) => own.some((m) => m.securityId === s.id)).map((s) => ({ ...s, ...position(own.filter((m) => m.securityId === s.id), d.settings.costMethod) }));
  const ledger = d.lines.filter((l) => l.entityId === c.id && l.partnerId === null && d.accounts.find((a) => a.code === l.account)?.role === "investment").reduce((s, l) => s + l.amount, 0);
  const carrying = held.reduce((s, h) => s + h.carrying, 0);
  return (
    <>
      <Head title="보유 주식">{!solo && "그룹 밖 회사의 주식입니다. "}언제 몇 주를 얼마에 사고팔았는지만 기록합니다. 처분원가는 회계의 {METHOD[d.settings.costMethod]}으로 {solo ? "계산합니다." : <>계산하고, 필라2 보유기간은 <Link href="/group/pillar2?tab=holdings">필라2의 순서</Link>로 따로 계산합니다.</>}</Head>
      {Math.abs(carrying - ledger) >= 1 && <p className="note">보유 기록의 장부금액 {money(Math.round(carrying))}과 확정된 전표의 잔액 {money(Math.round(ledger))}이 다릅니다. 판단이나 승인을 기다리는 거래, 기초잔액을 확인해 주세요.</p>}
      {held.length === 0 ? <p className="card">보유한 주식이 없습니다.</p> : (
        <div className="scroll"><table>
          <thead><tr><th>종목</th><th className="n">주식 수</th><th className="n">이 회사 지분율</th><th className="n">장부금액 {c.currency}</th></tr></thead>
          <tbody>{held.map((h) => <tr key={h.id}><td>{h.name}</td><td className="n">{money(h.shares)}</td><td className="n">{percent(h.shares / h.issued)}</td><td className="n">{money(Math.round(h.carrying))}</td></tr>)}</tbody>
        </table></div>
      )}
      <h2>취득과 처분 기록</h2>
      {own.length > 0 && <div className="scroll"><table>
        <thead><tr><th>날짜</th><th>종목</th><th>내용</th><th className="n">주식 수</th><th className="n">취득원가·공정가치·받은 금액</th><th>거래</th></tr></thead>
        <tbody>{own.map((m) => (
          <tr key={m.id}><td className="name">{m.date}</td><td>{d.securities.find((s) => s.id === m.securityId)!.name}</td><td>{KIND[m.kind]}</td><td className="n">{m.shares ? money(m.kind === "dispose" ? -m.shares : m.shares) : "–"}</td><td className="n">{m.kind === "dispose" ? "–" : money(m.amount)}</td>
            <td>{m.eventId && !names.has(m.eventId) ? <span className="soft">{m.date.slice(0, 4)}년 거래</span> : m.eventId ? <Link href={`${base}/events/${m.eventId}`}>{names.get(m.eventId)}</Link> : <span className="soft">기초 보유분</span>}</td></tr>
        ))}</tbody>
      </table></div>}
      <p className="soft small">{year}년의 취득과 처분은 <Link href={`${base}/events?module=investment&type=share_purchase`}>모듈 거래</Link>로 입력합니다.</p>
      <div className="stack" style={{ marginTop: 12 }}>
        <details><summary>종목 등록</summary><ActionForm action={addSecurity} submit="종목 등록">
          <label className="field">종목 이름 (주식 종류마다 따로)<input name="name" required placeholder="대한부품 보통주" /></label>
          <label className="field">발행주식 수<input name="issued" required inputMode="decimal" /></label>
        </ActionForm></details>
        <details><summary>{year}년 전에 취득한 주식 등록</summary><ActionForm action={addOpeningLot} submit="보유분 등록">
          <input type="hidden" name="entity" value={c.id} />
          <label className="field">종목<select name="security" required><option value="">선택</option>{d.securities.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label className="field">취득일<input type="date" name="date" required max={`${year - 1}-12-31`} /></label>
          <label className="field">주식 수<input name="shares" required inputMode="decimal" /></label>
          <label className="field">취득원가, {c.currency}<input name="cost" required inputMode="decimal" /></label>
        </ActionForm></details>
      </div>
    </>
  );
}
