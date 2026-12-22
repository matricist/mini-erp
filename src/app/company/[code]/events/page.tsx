import Link from "next/link";
import { bookFields } from "../../../../lib/events/books.ts";
import { EVENT_TYPES } from "../../../../lib/events/rules.ts";
import { MODULES } from "../../../../lib/events/types.ts";
import { createEvent } from "../../../actions.ts";
import { alone, company, companyPath, currentYear, events, modulesOf, yearData } from "../../../data.ts";
import { EventForm } from "../../../forms.tsx";
import { Head, money, Status, Tabs } from "../../../ui.tsx";

export default async function Events({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<{ module?: string; type?: string }> }) {
  const c = await company(params), base = companyPath(c);
  const q = await searchParams;
  const on = (await modulesOf(c.id)).filter((k) => !MODULES[k].path);
  if (!on.length) return <Head title="모듈 거래">켜 둔 모듈이 없습니다. <Link href={`${base}/modules`}>모듈 관리</Link>에서 쓸 모듈을 켜거나 <Link href={`${base}/journals/new`}>전표를 직접 입력</Link>하세요.</Head>;
  const module = on.find((k) => k === q.module) ?? on[0];
  const types = EVENT_TYPES.filter((t) => t.module === module && !t.offLedger);
  const type = types.find((t) => t.key === q.type) ?? types[0];
  const [d, year, solo] = [await yearData(), await currentYear(), await alone()];
  const list = await events(`and b.entity_id = $2 and b.type in (${types.map((_, i) => `$${i + 3}`).join(", ")})`, [c.id, ...types.map((t) => t.key)]);
  const plain = { key: type.key, name: type.name, fields: (solo ? bookFields(type) : type.fields).map(({ when: _, ...f }) => f) };
  return (
    <>
      <Head title="모듈 거래">아는 것만 입력하세요. 정보가 충분하면 전표가 만들어지고, 모자라면 이 회사의 판단 필요 목록으로 갑니다.{!solo && " 필라2에만 필요한 정보는 그룹에서 나중에 답해도 됩니다."}</Head>
      <Tabs current={`${base}/events?module=${module}`} items={on.map((k) => [`${base}/events?module=${k}`, MODULES[k].name])} />
      <section className="card">
        <div className="row" style={{ marginBottom: 16 }}>
          {types.map((t) => <Link key={t.key} className={`button ${t.key === type.key ? "" : "plain"}`} href={`${base}/events?module=${module}&type=${t.key}`}>{t.name}</Link>)}
          {module === "investment" && <Link className="small" href={`${base}/shares`}>보유 주식과 종목 등록</Link>}
          <span className="soft small">SAP에서는 {MODULES[module].sap} 모듈의 일입니다.</span>
        </div>
        <EventForm key={type.key} action={createEvent} type={plain} entityId={c.id} companies={d.entities.map(({ id, name, currency }) => ({ id, name, currency }))} year={year} securities={d.securities} />
      </section>
      <h2>입력한 거래</h2>
      {list.length === 0 ? <p className="card">아직 거래가 없습니다.</p> : (
        <div className="scroll"><table>
          <thead><tr><th>거래</th><th>유형</th><th>거래일</th><th className="n">금액</th><th>통화</th><th>상태</th></tr></thead>
          <tbody>{list.map((e) => (
            <tr key={e.id}><td><Link href={`${base}/events/${e.id}`}>{e.description || "적요 없음"}</Link></td><td className="name">{types.find((t) => t.key === e.type)!.name}</td><td className="name">{e.date}</td>
              <td className="n">{money(Number(e.payload.amount ?? 0))}</td><td>{e.currency}</td><td><Status value={e.status} /> {!solo && e.pillar2Open && e.status !== "needs_judgement" && <Link className="tag warn" href="/group/judgements">필라2 판단 필요</Link>}</td></tr>
          ))}</tbody>
        </table></div>
      )}
    </>
  );
}
