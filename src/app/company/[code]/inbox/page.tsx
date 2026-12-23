import Link from "next/link";
import { bookText } from "../../../../lib/events/books.ts";
import { evaluate, eventType } from "../../../../lib/events/rules.ts";
import { answerEvent } from "../../../actions.ts";
import { alone, company, companyPath, events, fromErp, yearData } from "../../../data.ts";
import { ErpReview } from "../../../erp/review.tsx";
import { AnswerForm } from "../../../forms.tsx";
import { Head, money } from "../../../ui.tsx";

export default async function Inbox({ params }: { params: Promise<{ code: string }> }) {
  const c = await company(params), base = companyPath(c);
  const list = await events("and b.entity_id = $2 and b.status = 'needs_judgement'", [c.id]);
  const d = await yearData(), solo = await alone(), erp = await fromErp(), ids = new Set(d.entities.map((e) => e.id));
  return (
    <>
      <Head title="판단 필요">{erp ? "인터페이스에 맞지 않는 ERP 전표와, 정보가 모자란 모듈 거래입니다." : "모듈에서 넘어왔지만 정보가 모자란 거래입니다. 답을 고르면 전표가 만들어집니다."}</Head>
      {list.length === 0 && !erp && <p className="card">모든 거래가 정리되었습니다.</p>}
      {erp && list.length > 0 && <h2>모듈 거래</h2>}
      <div className="stack">{list.map((e) => {
        const type = eventType(e.type);
        const r = evaluate(type, e.payload, { isGroupCompany: (x) => ids.has(x) });
        const questions = r.posting.map(({ when: _, ...f }) => (solo ? { ...f, why: bookText(f.why ?? "") } : f));
        return (
          <article className="card two" key={`${e.id}-${questions.map((q) => q.key).join()}`}>
            <div>
              <h2 style={{ margin: "0 0 2px" }}><Link href={`${base}/events/${e.id}`}>{e.description || type.name}</Link></h2>
              <p className="soft">{type.name} · {e.date}</p>
              <p><b>{money(Number(e.payload.amount))} {e.currency}</b></p>
              <p className="small"><Link href={`${base}/journals/new?event=${e.id}`}>전표 직접 입력</Link></p>
            </div>
            <AnswerForm action={answerEvent} id={e.id} type={e.type} questions={questions} securities={d.securities} submit="답하고 전표 만들기" />
          </article>
        );
      })}</div>
      {erp && <ErpReview entityId={c.id} />}
    </>
  );
}
