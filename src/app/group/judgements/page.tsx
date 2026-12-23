import Link from "next/link";
import { adviceFor, choiceOf, questionOf } from "../../../db/holdings.ts";
import { evaluate, eventType } from "../../../lib/events/rules.ts";
import { answerEvent } from "../../actions.ts";
import { eventPath, events, pending, yearData } from "../../data.ts";
import { AnswerForm } from "../../forms.tsx";
import { HoldingForm } from "../../holding-form.tsx";
import { Head, money } from "../../ui.tsx";

/** Events whose accounting is settled in the company but whose Pillar Two treatment is open. */
export default async function Judgements() {
  const list = await events("and b.pillar2_open and b.status in ('posted', 'awaiting_approval', 'no_entry')");
  const d = await yearData(), ids = new Set(d.entities.map((e) => e.id));
  const lines = [...(await pending()).values()].reduce((s, x) => s + x.review, 0);
  return (
    <>
      <Head title="필라2 판단">회사 장부는 끝났지만 필라2 처리를 정하지 않은 거래입니다. 답해도 전표 금액은 바뀌지 않고 필라2 계산만 바뀝니다.</Head>
      {lines > 0 && <p className="note" style={{ marginBottom: 12 }}>ERP에서 가져온 전표 중 회계가 볼 것이 {lines}건 있습니다. <Link href="/erp/review">ERP 연동의 검토 필요</Link>에서 정합니다.</p>}
      {list.length === 0 && <p className="card">모든 거래의 필라2 처리가 정해졌습니다.</p>}
      <div className="stack">{list.map((e) => {
        const type = eventType(e.type);
        const questions = evaluate(type, e.payload, { isGroupCompany: (x) => ids.has(x) }).pillar2.map(({ when: _, ...f }) => f);
        const asked = questionOf(e, d);
        return (
          <article className="card two" key={`${e.id}-${questions.map((q) => q.key).join()}`}>
            <div>
              <h2 style={{ margin: "0 0 2px" }}><Link href={eventPath(e)}>{e.description || type.name}</Link></h2>
              <p className="soft">{e.entity} · {type.name} · {e.date}</p>
              <p><b>{money(Number(e.payload.amount))} {e.currency}</b></p>
            </div>
            {asked ? <HoldingForm action={answerEvent} id={e.id} type={e.type} subject={asked.subject} advice={adviceFor(d, asked)} currency={e.currency} choice={choiceOf(asked, e.payload)} />
              : <AnswerForm action={answerEvent} id={e.id} type={e.type} questions={questions} submit="답하기" />}
          </article>
        );
      })}</div>
    </>
  );
}
