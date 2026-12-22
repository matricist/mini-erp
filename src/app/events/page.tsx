import Link from "next/link";
import { EVENT_TYPES } from "../../lib/events/rules.ts";
import { MODULES, type ModuleKey } from "../../lib/events/types.ts";
import { createEvent } from "../actions.ts";
import { currentYear, events, yearData } from "../data.ts";
import { EventForm } from "../forms.tsx";
import { Head, money, Status, Tabs } from "../ui.tsx";

export default async function Events({ searchParams }: { searchParams: Promise<{ module?: string; type?: string }> }) {
  const q = await searchParams;
  const module = (q.module && q.module in MODULES ? q.module : "investment") as ModuleKey;
  const types = EVENT_TYPES.filter((t) => t.module === module);
  const type = types.find((t) => t.key === q.type) ?? types[0];
  const [d, year] = [await yearData(), await currentYear()];
  const list = await events(`and b.type in (${types.map((_, i) => `$${i + 2}`).join(", ")})`, types.map((t) => t.key));
  const plain = { key: type.key, name: type.name, fields: type.fields.map(({ when: _, ...f }) => f) };
  return (
    <>
      <Head title="모듈 거래">아는 것만 입력하세요. 정보가 충분하면 전표가 만들어지고, 모자라면 회계의 판단 필요 목록으로 갑니다.</Head>
      <Tabs current={`/events?module=${module}`} items={Object.entries(MODULES).map(([k, m]) => [`/events?module=${k}`, m.name])} />
      <section className="card">
        <div className="row" style={{ marginBottom: 16 }}>
          {types.map((t) => <Link key={t.key} className={`button ${t.key === type.key ? "" : "plain"}`} href={`/events?module=${module}&type=${t.key}`}>{t.name}</Link>)}
          <span className="soft small">SAP에서는 {MODULES[module].sap} 모듈의 일입니다.</span>
        </div>
        <EventForm key={type.key} action={createEvent} type={plain} companies={d.entities.map(({ id, name, currency }) => ({ id, name, currency }))} year={year} />
      </section>
      <h2>입력한 거래</h2>
      {list.length === 0 ? <p className="card">아직 거래가 없습니다.</p> : (
        <div className="scroll"><table>
          <thead><tr><th>거래</th><th>유형</th><th>회사</th><th>거래일</th><th className="n">금액</th><th>통화</th><th>상태</th></tr></thead>
          <tbody>{list.map((e) => (
            <tr key={e.id}><td><Link href={`/events/${e.id}`}>{e.description || "적요 없음"}</Link></td><td className="name">{types.find((t) => t.key === e.type)!.name}</td><td className="name">{e.entity}</td><td className="name">{e.date}</td>
              <td className="n">{money(Number(e.payload.amount))}</td><td>{e.currency}</td><td><Status value={e.status} /> {e.pillar2Open && e.status !== "needs_judgement" && <span className="tag warn">필라2 판단 필요</span>}</td></tr>
          ))}</tbody>
        </table></div>
      )}
    </>
  );
}
