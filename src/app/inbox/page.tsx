import Link from "next/link";
import { evaluate, eventType } from "../../lib/events/rules.ts";
import { answerEvent } from "../actions.ts";
import { events, yearData } from "../data.ts";
import { AnswerForm } from "../forms.tsx";
import { Head, money } from "../ui.tsx";

export default async function Inbox() {
  const list = await events("and (b.status = 'needs_judgement' or (b.pillar2_open and b.status in ('posted', 'awaiting_approval', 'no_entry')))");
  const ids = new Set((await yearData()).entities.map((e) => e.id));
  return (
    <>
      <Head title="판단 필요">모듈에서 넘어왔지만 정보가 모자란 거래입니다. 답을 고르면 전표가 만들어지고 필라2 계산에도 반영됩니다.</Head>
      {list.length === 0 && <p className="card">모든 거래가 정리되었습니다.</p>}
      <div className="stack">{list.map((e) => {
        const type = eventType(e.type);
        const r = evaluate(type, e.payload, { isGroupCompany: (x) => ids.has(x) });
        const waiting = e.status === "needs_judgement";
        const questions = (waiting ? [...r.posting, ...r.pillar2] : r.pillar2).map(({ when: _, ...f }) => f);
        return (
          <article className="card two" key={`${e.id}-${questions.map((q) => q.key).join()}`}>
            <div>
              <span className="tag warn">{waiting ? "전표 보류" : e.status === "no_entry" ? "필라2 보류" : "전표 확정, 필라2 보류"}</span>
              <h2 style={{ margin: "8px 0 2px" }}><Link href={`/events/${e.id}`}>{e.description || type.name}</Link></h2>
              <p className="soft">{e.entity} · {type.name} · {e.date}</p>
              <p><b>{money(Number(e.payload.amount))} {e.currency}</b></p>
              {waiting && <p className="small"><Link href={`/journals/new?event=${e.id}`}>전표 직접 입력</Link></p>}
            </div>
            <AnswerForm action={answerEvent} id={e.id} type={e.type} questions={questions} submit={waiting ? "답하고 전표 만들기" : "답하기"} />
          </article>
        );
      })}</div>
    </>
  );
}
