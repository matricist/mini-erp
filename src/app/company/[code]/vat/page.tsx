import Link from "next/link";
import { listCounterparties, vatYear } from "../../../../db/tax.ts";
import { DENIED_LABEL } from "../../../../lib/events/tax-rules.ts";
import { dueDay, PERIODS, vatOf } from "../../../../lib/tax/vat.ts";
import { ActionForm } from "../../../forms.tsx";
import { fileVat, unfileVat } from "../../../tax-actions.ts";
import { chosen, EntryPanel, listsFor, ProfileFirst, recorded, ReturnTable, taxCompany } from "../../../tax-panels.tsx";
import { Head, money, Status, Tabs } from "../../../ui.tsx";

const TYPES = ["vat_sale", "vat_purchase", "vat_payment"];

export default async function Vat({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<{ tab?: string; type?: string }> }) {
  const { c, base, year, db, profile } = await taxCompany(params, "vat"), q = await searchParams;
  const tab = q.tab === "return" ? "return" : "input", href = `${base}/vat?tab=`;
  const head = (
    <>
      <Head title="부가가치세">매출과 매입을 증빙과 함께 입력하면 전표가 만들어지고, 신고서 금액이 바로 바뀝니다.</Head>
      <Tabs current={href + tab} items={[[`${href}input`, "매출·매입 입력"], [`${href}return`, "신고서"]]} />
    </>
  );
  const y = await vatYear(db, c.id, year);
  if (!profile || !y) return <>{head}<ProfileFirst base={base} /></>;
  if (tab === "input") {
    const type = TYPES.find((t) => t === q.type) ?? TYPES[0], counterparties = await listCounterparties(db, c.id), list = await recorded(c.id, TYPES);
    const names = new Map(counterparties.map((x) => [x.id, x.name]));
    return (
      <>
        {head}
        <EntryPanel types={TYPES} current={type} href={`${href}input`} entityId={c.id} year={year} lists={listsFor(type, counterparties, [])}><Link className="small" href={`${base}/tax-settings`}>거래처 등록</Link></EntryPanel>
        <h2>입력한 매출과 매입</h2>
        {list.length === 0 ? <p className="card">아직 입력한 것이 없습니다.</p> : (
          <div className="scroll"><table>
            <thead><tr><th>내용</th><th>구분</th><th>날짜</th><th>거래처</th><th>증빙</th><th className="n">공급가액</th><th className="n">세액</th><th>매입세액</th><th>상태</th></tr></thead>
            <tbody>{list.map((e) => {
              const v = e.payload, kind = e.type === "vat_sale" ? "sale" as const : "purchase" as const, payment = e.type === "vat_payment", tax = payment ? 0 : vatOf(kind, v);
              return (
                <tr key={e.id}><td><Link href={`${base}/events/${e.id}`}>{e.description || "적요 없음"}</Link></td><td className="name">{payment ? "납부·환급" : kind === "sale" ? "매출" : "매입"}</td><td className="name">{e.date}</td>
                  <td>{names.get(Number(v.counterparty))}</td><td>{chosen(e.type, payment ? "kind" : "evidence", v)}</td><td className="n">{money(Number(v.amount))}</td><td className="n">{money(tax)}</td>
                  <td>{v.deduct ? DENIED_LABEL.get(String(v.deduct))?.split(":")[0] : tax && v.item === "entertainment" ? "불공제" : ""}</td><td><Status value={e.status} /></td></tr>
              );
            })}</tbody>
          </table></div>
        )}
      </>
    );
  }
  const outside = await recorded(c.id, ["sale", "purchase"]);
  return (
    <>
      {head}
      {y.periods.length === 0 && <p className="card">면세사업자는 부가가치세를 신고하지 않습니다. 대신 다음 해 2월 10일까지 사업장 현황신고를 합니다.</p>}
      {outside.some((e) => e.status !== "void") && <p className="note">판매·구매 모듈에서 입력한 거래는 증빙 정보가 없어 신고서에 들어가지 않습니다. 부가가치세가 있는 거래는 여기서 입력해 주세요.</p>}
      {y.periods.map(({ period, result, extras, filed, waiting }) => (
        <section key={period} style={{ marginBottom: 36 }}>
          <h2 style={{ marginTop: 0 }}>{year}년 {PERIODS[period]} {filed && <span className="tag ok">신고 금액 확정</span>}</h2>
          <p><b>{result.due >= 0 ? "납부할 세액" : "환급받을 세액"} {money(Math.abs(Math.round(result.due))).replace("–", "0")}원</b> <span className="soft">· 신고와 납부 기한 {dueDay(year, period)}</span></p>
          {waiting > 0 && <p className="note">전표가 확정되지 않은 증빙 {waiting}건은 아직 빠져 있습니다. <Link href={`${base}/inbox`}>판단 필요</Link>와 <Link href={`${base}/journals`}>전표 승인</Link>을 확인해 주세요.</p>}
          {result.notes.map((n) => <p className="soft small" key={n}>{n}</p>)}
          <ReturnTable lines={result.lines} numbered={profile.regime === "general"} />
          <div style={{ marginTop: 14 }}>
            {filed ? (
              <div className="row">
                {filed.entryId && <Link href={`${base}/journals/${filed.entryId}`}>신고 전표 보기</Link>}
                <ActionForm action={unfileVat} submit="확정 취소" plain className=""><input type="hidden" name="entity" value={c.id} /><input type="hidden" name="period" value={period} /><input type="hidden" name="entry" value={filed.entryId ?? ""} /></ActionForm>
              </div>
            ) : (
              <details><summary>신고 금액 확정</summary>
                <p>확정하면 부가세예수금과 부가세대급금을 정리하고 낼 세액을 기록하는 전표가 만들어지고, 이 기간의 증빙은 바꿀 수 없습니다. 홈택스에 제출되지는 않습니다.</p>
                <ActionForm action={fileVat} submit="확정하고 전표 만들기">
                  <input type="hidden" name="entity" value={c.id} /><input type="hidden" name="period" value={period} />
                  {profile.regime === "general" && <label className="field">대손세액 (못 받은 금액 × 10/110)<input name="badDebt" inputMode="decimal" defaultValue={extras.badDebt || ""} /></label>}
                  <label className="field">그 밖의 경감·공제세액<input name="otherCredit" inputMode="decimal" defaultValue={extras.otherCredit || ""} /></label>
                  <label className="field">가산세<input name="penalty" inputMode="decimal" defaultValue={extras.penalty || ""} /></label>
                </ActionForm>
              </details>
            )}
          </div>
        </section>
      ))}
      {y.periods.length > 0 && <p className="soft small">신고서에 적을 금액만 계산합니다. 실제로 신고하기 전에 홈택스의 미리채움 자료와 비교해 주세요.</p>}
    </>
  );
}
