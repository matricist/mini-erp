import Link from "next/link";
import { notFound } from "next/navigation";
import { evaluate, eventType } from "../../../lib/events/rules.ts";
import { MODULES } from "../../../lib/events/types.ts";
import { answerEvent, voidEvent } from "../../actions.ts";
import { consolidated, entries, events, yearData } from "../../data.ts";
import { EntryTable } from "../../entry-table.tsx";
import { ActionForm, AnswerForm } from "../../forms.tsx";
import { Head, money, percent, SOURCE, Status } from "../../ui.tsx";

export default async function EventPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const [event] = Number.isSafeInteger(id) && id < 2 ** 31 ? await events("and b.id = $2", [id]) : [];
  if (!event) notFound();
  const d = await yearData(), c = await consolidated();
  const type = eventType(event.type);
  const ids = new Set(d.entities.map((e) => e.id));
  const result = evaluate(type, event.payload, { isGroupCompany: (x) => ids.has(x) });
  const waiting = event.status === "needs_judgement";
  const live = event.status !== "void" && event.status !== "no_entry";
  const questions = (waiting ? [...result.posting, ...result.pillar2] : event.pillar2Open ? result.pillar2 : []).map(({ when: _, ...f }) => f);
  const list = await entries("and j.event_id = $2", [id]);
  const byRule = list.some((e) => e.source === "event");
  const company = c.companies.find((x) => x.id === event.entityId)!;
  const show = (key: string) => {
    const f = type.fields.find((x) => x.key === key)!, v = event.payload[key];
    if (v == null) return <span className="soft">입력하지 않음</span>;
    if (f.kind === "select") return f.options!.find(([o]) => o === v)?.[1];
    if (f.kind === "company") return d.entities.find((e) => e.id === Number(v))?.name;
    return f.kind === "percent" ? `${v}%` : `${money(Number(v))} ${event.currency}`;
  };
  return (
    <>
      <Head title={event.description || type.name} action={waiting && (
        <ActionForm action={voidEvent} submit="거래 취소" plain className=""><input type="hidden" name="id" value={id} /></ActionForm>
      )}>{event.entity} · {MODULES[type.module].name} · {type.name} · {event.date} <Status value={event.status} /></Head>
      <ol className="path">
        <li data-n="1">
          <h3>모듈에서 입력한 내용</h3>
          <div className="card"><dl className="pairs">{type.fields.map((f) => [<dt key={f.key}>{f.label}</dt>, <dd key={`${f.key}-v`}>{show(f.key)}</dd>])}</dl></div>
        </li>
        <li data-n="2" className={live && questions.length ? "wait" : undefined}>
          <h3>{live && questions.length ? "회계의 판단이 필요합니다" : "판단"}</h3>
          <div className="card stack">
            {live && questions.length > 0 && <AnswerForm key={questions.map((q) => q.key).join()} action={answerEvent} id={id} type={event.type} questions={questions} submit={waiting ? "답하고 전표 만들기" : "답하기"} />}
            {waiting && <p className="small">규칙으로 처리하기 어려우면 <Link href={`/journals/new?event=${id}`}>전표를 직접 입력</Link>할 수 있습니다.</p>}
            {!waiting && (byRule || event.status === "no_entry" ? result.reasons.map((r) => <p key={r}>{r}</p>) : list.length > 0 && <p>회계에서 전표를 직접 입력했습니다.</p>)}
            {event.status === "void" && <p className="soft">취소한 거래입니다.</p>}
          </div>
        </li>
        <li data-n="3" className={list.length ? undefined : "idle"}>
          <h3>전표와 그다음 쓰임</h3>
          {list.length === 0 ? <p className="soft">{event.status === "no_entry" ? "이 거래에는 전표가 필요하지 않습니다." : "아직 전표가 없습니다."}</p> : (
            <div className="stack">{list.map((e) => (
              <div key={e.id}><p><Link href={`/journals/${e.id}`}>전표 {e.id}</Link> · {SOURCE[e.source]} <Status value={e.status} /></p><EntryTable entry={e} /></div>
            ))}</div>
          )}
        </li>
        <li data-n="4" className={list.some((e) => e.status === "posted") ? undefined : "idle"}>
          <h3>이어지는 결과</h3>
          <p>
            <Link href={`/trial-balance?entity=${event.entityId}`}>{event.entity} 시산표</Link>에 더해지고, {company.consolidated
              ? <><Link href="/consolidation?tab=worksheet">연결정산표</Link>에서 지배기업 몫 {percent(company.effective)}로 이익이 나뉩니다.</>
              : <><Link href="/consolidation?tab=interests">지분법</Link>으로 지배기업 몫 {percent(company.effective)}만 반영됩니다.</>}
            {" "}필라2에서는 <Link href="/pillar2?tab=income">{event.entity}의 소득과 대상조세</Link>에 들어갑니다.
          </p>
        </li>
      </ol>
    </>
  );
}
