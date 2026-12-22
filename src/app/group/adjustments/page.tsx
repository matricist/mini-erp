import Link from "next/link";
import { EVENT_TYPES } from "../../../lib/events/rules.ts";
import { createEvent } from "../../actions.ts";
import { currentYear, eventPath, events, yearData } from "../../data.ts";
import { EventForm } from "../../forms.tsx";
import { Head, money } from "../../ui.tsx";

/** Adjustments that change only the Pillar Two calculation, not the books of a company. */
export default async function Adjustments({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  const q = await searchParams, types = EVENT_TYPES.filter((t) => t.offLedger);
  const type = types.find((t) => t.key === q.type) ?? types[0];
  const [d, year] = [await yearData(), await currentYear()];
  const list = await events(`and b.type in (${types.map((_, i) => `$${i + 2}`).join(", ")})`, types.map((t) => t.key));
  return (
    <>
      <Head title="필라2 조정 입력">회사 장부는 그대로 두고 필라2 계산만 바꾸는 조정입니다. 장부에서 나오는 조정은 <Link href="/group/pillar2?tab=items">조정 항목</Link>에 자동으로 들어갑니다.</Head>
      <section className="card">
        <div className="row" style={{ marginBottom: 16 }}>{types.map((t) => <Link key={t.key} className={`button ${t.key === type.key ? "" : "plain"}`} href={`/group/adjustments?type=${t.key}`}>{t.name}</Link>)}</div>
        <EventForm key={type.key} action={createEvent} submit="조정 저장" type={{ key: type.key, name: type.name, fields: type.fields.map(({ when: _, ...f }) => f) }} companies={d.entities.map(({ id, name, currency }) => ({ id, name, currency }))} year={year} />
      </section>
      <h2>입력한 조정</h2>
      {list.length === 0 ? <p className="card">아직 조정이 없습니다.</p> : (
        <div className="scroll"><table>
          <thead><tr><th>적요</th><th>유형</th><th>회사</th><th>날짜</th><th className="n">금액</th><th>통화</th><th>상태</th></tr></thead>
          <tbody>{list.map((e) => (
            <tr key={e.id}><td><Link href={eventPath(e)}>{e.description || "적요 없음"}</Link></td><td className="name">{types.find((t) => t.key === e.type)!.name}</td><td className="name">{e.entity}</td><td className="name">{e.date}</td>
              <td className="n">{money(Number(e.payload.amount))}</td><td>{e.currency}</td><td>{e.status === "void" ? <span className="tag">취소</span> : e.pillar2Open ? <span className="tag warn">필라2 판단 필요</span> : <span className="tag ok">반영</span>}</td></tr>
          ))}</tbody>
        </table></div>
      )}
    </>
  );
}
