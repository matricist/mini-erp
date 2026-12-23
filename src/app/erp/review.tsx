import Link from "next/link";
import { database } from "../../db/client.ts";
import { listOpenLines, listReviews, listSharedLines, type Reason, type Review } from "../../db/erp.ts";
import { codesOf, P2_CODES } from "../../lib/erp/codes.ts";
import { resolve, told } from "../../lib/erp/overlaps.ts";
import { currentYear } from "../data.ts";
import { excludeDocument, recheck, replaceDocument, restoreDocument, tagLine } from "../erp-actions.ts";
import { ActionForm } from "../forms.tsx";
import { money } from "../ui.tsx";
import { TagForm } from "./tag-form.tsx";

const SHOWN = 50;
const REMEDY: Record<Reason["kind"], [text: string, href?: string]> = {
  account: ["계정 매핑", "/erp/accounts"], company: ["회사코드 연결", "/erp#companies"], year: ["연도 마감", "/group/settings?tab=years"], returned: ["추가세액 전표", "/erp/outbox"],
  form: ["ERP에서 고친 뒤 다시 올려 주세요."], replace: ["ERP에서 고친 것이 맞으면 새 내용으로 바꿔 주세요."],
};
const Reasons = ({ of }: { of: Reason[] }) => <ul style={{ margin: "6px 0", paddingLeft: 18 }}>{of.map((r, i) => {
  const [text, href] = REMEDY[r.kind];
  return <li key={i}>{r.text}. {href ? <Link href={href}>{text}</Link> : <span className="soft">{text}</span>}</li>;
})}</ul>;

function Held({ r }: { r: Review }) {
  const hidden = <input type="hidden" name="id" value={r.id} />;
  return (
    <article className="card">
      <h3 style={{ fontSize: 15 }}>{r.entity ?? `회사코드 ${r.company || "없음"}`} {r.year || ""} {r.doc}</h3>
      <Reasons of={r.reasons} />
      <details><summary>ERP가 보낸 내용</summary><div className="scroll"><table>
        <thead><tr><th>ERP 계정</th><th>상대 그룹사</th><th className="n">차변</th><th className="n">대변</th><th>태그</th></tr></thead>
        <tbody>{r.document.lines.slice(0, 100).map((l, i) => <tr key={i}><td>{l.account || "–"}</td><td>{l.partner || "–"}</td><td className="n">{l.amount > 0 && money(l.amount)}</td><td className="n">{l.amount < 0 && money(-l.amount)}</td><td>{l.code ?? "–"}</td></tr>)}</tbody>
      </table></div><p className="soft small">파일 {r.file}</p></details>
      <div className="row" style={{ marginTop: 10 }}>
        {r.reasons.every((x) => x.kind === "replace") && <ActionForm className="" action={replaceDocument} submit="새 내용으로 바꾸기">{hidden}</ActionForm>}
        <details><summary>장부에 넣지 않기</summary><ActionForm className="" plain action={excludeDocument} submit="제외">{hidden}<label className="field">제외하는 이유<input name="note" required maxLength={500} style={{ marginBottom: 8 }} /></label></ActionForm></details>
      </div>
    </article>
  );
}

/** What accounting has to look at in the books from the ERP: of one company, or of all. */
export async function ErpReview({ entityId }: { entityId?: number }) {
  const db = await database(), all = await listReviews(db, entityId), lines = await listOpenLines(db, await currentYear(), entityId), shared = await listSharedLines(db, await currentYear(), entityId);
  const open = all.filter((r) => r.status === "open"), out = all.filter((r) => r.status === "excluded");
  const alike = new Map<string, number>();
  for (const l of lines) alike.set(`${l.entityId}|${l.erpAccount}`, (alike.get(`${l.entityId}|${l.erpAccount}`) ?? 0) + 1);
  return (
    <>
      <h2>장부에 넣지 못한 시산표 {open.length > 0 && <span className="count">{open.length}</span>}</h2>
      {open.length === 0 ? <p className="card">모든 시산표가 인터페이스에 맞습니다.</p> : <>
        <p className="soft">연결과 필라2 어디에도 아직 들어가지 않았습니다. 매핑이나 회사코드를 고치면 저절로 다시 검사합니다.</p>
        <div className="stack">{open.slice(0, SHOWN).map((r) => <Held key={r.id} r={r} />)}</div>
        {open.length > SHOWN && <p className="soft">외 {open.length - SHOWN}건</p>}
        <div style={{ marginTop: 12 }}><ActionForm className="" plain action={recheck} submit="다시 검사" /></div>
      </>}
      <h2>필라2 태그를 정할 줄 {lines.length > 0 && <span className="count">{lines.length}</span>}</h2>
      {lines.length === 0 ? <p className="card">모든 줄의 필라2 처리가 정해졌습니다.</p> : <>
        <p className="soft">금액은 장부에 들어갔지만 필라2 태그가 없거나 쓸 수 없는 줄입니다. 답해도 금액은 바뀌지 않고 필라2 계산만 바뀝니다.</p>
        <div className="stack">{lines.slice(0, SHOWN).map((l) => (
          <article className="card two" key={`${l.entryId}-${l.lineNo}`}>
            <div>
              <h3><Link href={`/company/${encodeURIComponent(l.code)}/journals/${l.entryId}`}>{l.erpAccount} {l.erpName}</Link></h3>
              <p className="soft small">{l.entity}{l.partner && ` · 상대 ${l.partner}`}</p>
              <p><b>{l.amount > 0 ? "차변" : "대변"} {money(Math.abs(l.amount))} {l.currency}</b></p>
              <p className="small" style={{ color: "var(--warn)" }}>{l.issue}.</p>
            </div>
            <TagForm action={tagLine} role={l.role ?? ""} entry={l.entryId} line={l.lineNo} others={alike.get(`${l.entityId}|${l.erpAccount}`)! - 1} current={l.p2Code} currency={l.currency} credit={l.amount < 0}
              codes={P2_CODES.filter((c) => l.role && c.roles.includes(l.role) && (!c.partner || l.partner)).map(({ code, name, article, meaning, base, rate }) => ({ code, name, article, meaning, base, rate }))} />
          </article>
        ))}</div>
        {lines.length > SHOWN && <p className="soft">외 {lines.length - SHOWN}줄</p>}
      </>}
      {shared.length > 0 && <details style={{ marginTop: 28 }}><summary>태그가 겹친 금액 {shared.length}건을 처리한 방법</summary><div className="scroll"><table>
        <thead><tr><th>회사</th><th>ERP 계정</th><th className="n">금액</th><th>태그</th><th>처리</th></tr></thead>
        <tbody>{shared.map((l, i) => <tr key={i}><td className="name">{l.entity}</td><td><Link href={`/company/${encodeURIComponent(l.code)}/journals/${l.entryId}`}>{l.erpAccount} {l.erpName}</Link></td><td className="n">{money(l.amount)} {l.currency}</td><td className="name">{l.p2Code}</td>
          <td className="small">{resolve(codesOf(l.p2Code), l.role).notes.map((n) => <p key={n.tags.join()} style={{ margin: 0 }}>{told(n)}</p>)}</td></tr>)}</tbody>
      </table></div></details>}
      {out.length > 0 && <details style={{ marginTop: 28 }}><summary>제외한 자료 {out.length}건</summary><div className="scroll"><table>
        <thead><tr><th>자료</th><th>회사</th><th>제외한 이유</th><th /></tr></thead>
        <tbody>{out.map((r) => <tr key={r.id}><td>{r.doc}</td><td>{r.entity ?? r.company}</td><td>{r.note}</td><td><ActionForm className="" plain action={restoreDocument} submit="되돌리기"><input type="hidden" name="id" value={r.id} /></ActionForm></td></tr>)}</tbody>
      </table></div></details>}
    </>
  );
}
