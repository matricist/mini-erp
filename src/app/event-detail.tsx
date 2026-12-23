import Link from "next/link";
import { notFound } from "next/navigation";
import { bookFields, bookText } from "../lib/events/books.ts";
import { evaluate, eventType } from "../lib/events/rules.ts";
import { MODULES } from "../lib/events/types.ts";
import { ADJUSTMENTS, itemName } from "../lib/pillar2/items.ts";
import { adviceFor, choiceOf, questionOf } from "../db/holdings.ts";
import { electedIn, judgeHoldings } from "../db/queries.ts";
import { differs } from "../lib/pillar2/advice.ts";
import { answerEvent, voidEvent } from "./actions.ts";
import { companyPath, consolidated, entries, events, yearData, inGroup } from "./data.ts";
import { EntryTable } from "./entry-table.tsx";
import { ActionForm, AnswerForm } from "./forms.tsx";
import { HoldingForm } from "./holding-form.tsx";
import { Head, money, percent, SOURCE, Status } from "./ui.tsx";

/** The path of one event: input, judgement, entry, and what follows. Shown in its company, or in the group without one. */
export async function EventDetail({ id: raw, entityId }: { id: string; entityId?: number }) {
  const id = Number(raw);
  const [event] = Number.isSafeInteger(id) && id < 2 ** 31 ? await events("and b.id = $2", [id]) : [];
  if (!event || (entityId === undefined ? !eventType(event.type).offLedger : event.entityId !== entityId || eventType(event.type).offLedger)) notFound();
  const base = companyPath({ code: event.code });
  const d = await yearData(), solo = !(await inGroup());
  const type = eventType(event.type), fields = solo ? bookFields(type) : type.fields;
  const ids = new Set(d.entities.map((e) => e.id));
  const result = evaluate(type, event.payload, { isGroupCompany: (x) => ids.has(x) });
  const waiting = event.status === "needs_judgement";
  // The company settles the entry; what only Pillar Two needs is answered in the group.
  const later = !solo && event.pillar2Open && !waiting && !type.offLedger;
  const questions = (waiting ? result.posting : event.pillar2Open && type.offLedger ? result.pillar2 : []).map(({ when: _, ...f }) => (solo ? { ...f, why: bookText(f.why ?? "") } : f));
  const reasons = solo ? result.reasons.map(bookText).filter(Boolean) : result.reasons;
  const list = await entries("and j.event_id = $2", [id]);
  const byRule = list.some((e) => e.source === "event");
  const company = solo ? null : (await consolidated()).companies.find((x) => x.id === event.entityId)!;
  // What the event changes in Pillar Two beyond the lines of its entry.
  const adjustments = solo || event.status === "void" || (waiting || !(byRule || event.status === "no_entry")) ? [] : result.adjustments.map((a) => {
    const owner = d.entities.find((e) => e.id === (a.entityId ?? event.entityId))!;
    return { ...a, owner: owner.name, off: a.election !== undefined && !electedIn(d, a.election, { jurisdiction: owner.jurisdiction }) };
  });
  const Adjustments = ({ rows }: { rows: typeof adjustments }) => (
    <div className="scroll" style={{ marginBottom: 12 }}><table>
      <thead><tr><th>필라2 조정</th><th>모델규정</th><th>회사</th><th className="n">증감 {event.currency}</th><th>상태</th></tr></thead>
      <tbody>{rows.map((a, i) => (
        <tr key={i}><td>{itemName(a.item)}</td><td className="name">{ADJUSTMENTS.find((x) => x.code === a.item)!.article}</td><td className="name">{a.owner}</td><td className="n">{money(a.amount)}</td>
          <td>{a.off ? <>선택하지 않아 제외 (<Link href="/group/decisions?tab=elections">선택 바꾸기</Link>)</> : a.assumed ?? "반영"}</td></tr>
      ))}</tbody>
    </table></div>
  );
  // How the group judged a holding of shares; the event itself carries only facts.
  const judged = solo ? undefined : judgeHoldings(d).find((h) => h.eventId === id); // by the system, in a closed year
  // A dividend or a gain of shares: the suggestion, and what the person who entered it chooses.
  const asked = solo || judged || waiting || event.status === "void" || !byRule ? null : questionOf(event, d);
  const advice = asked && adviceFor(d, asked), choice = asked && choiceOf(asked, event.payload);
  const show = (key: string) => {
    const f = fields.find((x) => x.key === key)!, v = event.payload[key];
    if (v == null && f.advised) return <span className="soft">{key === "excluded" ? "해당 없음" : "정하지 않음"}</span>;
    if (v == null) return <span className="soft">입력하지 않음</span>;
    if (f.kind === "select") return f.options!.find(([o]) => o === v)?.[1];
    if (f.kind === "security") return d.securities.find((x) => x.id === Number(v))?.name;
    if (f.kind === "number") return money(Number(v));
    if (f.kind === "company") return d.entities.find((e) => e.id === Number(v))?.name;
    return f.kind === "percent" ? `${v}%` : `${money(Number(v))} ${event.currency}`;
  };
  return (
    <>
      <Head title={event.description || type.name} action={(waiting || (type.offLedger && event.status === "no_entry")) && (
        <ActionForm action={voidEvent} submit="거래 취소" plain className=""><input type="hidden" name="id" value={id} /></ActionForm>
      )}>{event.entity} · {MODULES[type.module].name} · {type.name} · {event.date} <Status value={event.status} /></Head>
      <ol className="path">
        <li data-n="1">
          <h3>모듈에서 입력한 내용</h3>
          <div className="card"><dl className="pairs">{fields.map((f) => [<dt key={f.key}>{f.label}{f.need === "derived" && " (자동 계산)"}</dt>, <dd key={`${f.key}-v`}>{show(f.key)}</dd>])}</dl></div>
        </li>
        <li data-n="2" className={questions.length > 0 ? "wait" : undefined}>
          <h3>{questions.length > 0 ? "회계의 판단이 필요합니다" : "판단"}</h3>
          <div className="card stack">
            {questions.length > 0 && <AnswerForm key={questions.map((q) => q.key).join()} action={answerEvent} id={id} type={event.type} questions={questions} securities={d.securities} submit={waiting ? "답하고 전표 만들기" : "답하기"} />}
            {waiting && <p className="small">규칙으로 처리하기 어려우면 <Link href={`${base}/journals/new?event=${id}`}>전표를 직접 입력</Link>할 수 있습니다.</p>}
            {!waiting && (byRule || event.status === "no_entry" ? reasons.map((r) => <p key={r}>{r}</p>) : list.length > 0 && <p>회계에서 전표를 직접 입력했습니다.</p>)}
            {later && !asked && <p className="small">필라2 처리는 아직 정하지 않았습니다. <Link href="/group/judgements">그룹의 필라2 판단</Link>에서 답합니다.</p>}
            {judged && <p>필라2 자동 판정(이전 방식): 그룹 지분율 {percent(judged.judgement.groupShare)}{judged.dividend ? `, 배당 중 ${percent(judged.judgement.excluded)}가 제외배당입니다.` : judged.judgement.major ? "이므로 손익을 필라2 소득에서 뺍니다." : "이므로 손익을 필라2 소득에 그대로 둡니다."} <Link href="/group/pillar2?tab=holdings">근거 보기</Link></p>}
            {asked && advice && choice && differs(advice, choice) && <p style={{ color: "var(--warn)" }}>고른 처리가 제안과 다릅니다. 계산에는 고른 것을 씁니다.</p>}
            {asked && advice && (choice
              ? <details><summary>필라2 처리의 근거 보기, 다시 정하기</summary><HoldingForm action={answerEvent} id={id} type={event.type} subject={asked.subject} advice={advice} currency={event.currency} choice={choice} /></details>
              : <HoldingForm action={answerEvent} id={id} type={event.type} subject={asked.subject} advice={advice} currency={event.currency} choice={null} />)}
            {event.status === "void" && <p className="soft">취소한 거래입니다.</p>}
          </div>
        </li>
        <li data-n="3" className={list.length || adjustments.length ? undefined : "idle"}>
          <h3>전표와 그다음 쓰임</h3>
          {adjustments.length > 0 && <Adjustments rows={adjustments} />}
          {list.length === 0 ? <p className="soft">{event.status === "no_entry" ? "장부는 바뀌지 않아 전표가 없습니다." : "아직 전표가 없습니다."}</p> : (
            <div className="stack">{list.map((e) => (
              <div key={e.id}><p><Link href={`${base}/journals/${e.id}`}>전표 {e.id}</Link> · {SOURCE[e.source]} <Status value={e.status} /></p><EntryTable entry={e} /></div>
            ))}</div>
          )}
        </li>
        <li data-n="4" className={list.some((e) => e.status === "posted") || event.status === "no_entry" ? undefined : "idle"}>
          <h3>이어지는 결과</h3>
{type.offLedger ? <p><Link href="/group/pillar2?tab=items">필라2 조정 항목</Link>에만 들어가고 시산표와 연결에는 영향이 없습니다.</p> : <p>
            <Link href={`${base}/trial-balance`}>{event.entity} 시산표</Link>와 <Link href={`${base}/statements`}>별도재무제표</Link>에 들어갑니다.{company && <> 그룹에서는, {company.consolidated
              ? <><Link href="/group/consolidation?tab=worksheet">연결정산표</Link>에서 지배기업 몫 {percent(company.effective)}로 이익이 나뉩니다.</>
              : <><Link href="/group/consolidation?tab=interests">지분법</Link>으로 지배기업 몫 {percent(company.effective)}만 반영됩니다.</>}
            {" "}필라2에서는 <Link href="/group/pillar2?tab=income">{event.entity}의 소득과 대상조세</Link>에 들어갑니다.</>}
          </p>}
        </li>
      </ol>
    </>
  );
}
