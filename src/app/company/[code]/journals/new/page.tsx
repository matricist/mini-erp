import { P2_TAGS } from "../../../../../lib/events/types.ts";
import { createEntry } from "../../../../actions.ts";
import { company, currentYear, events, yearData } from "../../../../data.ts";
import { EntryForm } from "../../../../forms.tsx";
import { Head } from "../../../../ui.tsx";

export default async function NewEntry({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<{ event?: string }> }) {
  const c = await company(params);
  const id = Number((await searchParams).event);
  const [event] = Number.isSafeInteger(id) && id > 0 && id < 2 ** 31 ? await events("and b.id = $2 and b.entity_id = $3 and b.status = 'needs_judgement'", [id, c.id]) : [];
  const [d, year] = [await yearData(), await currentYear()];
  return (
    <>
      <Head title="전표 직접 입력">{event ? `판단이 필요한 거래 "${event.description}"를 이 전표로 정리합니다.` : "그룹사와의 거래면 상대 그룹사를 골라 주세요. 연결할 때 이 값으로 내부거래를 제거합니다."}</Head>
      <EntryForm action={createEntry} year={year} entityId={c.id} companies={d.entities.map(({ id, name, currency }) => ({ id, name, currency }))}
        accounts={d.accounts.map(({ code, name }) => ({ code, name }))} tags={Object.entries(P2_TAGS).filter(([k]) => k !== "by_holding")} event={event && { id: event.id, date: event.date, description: event.description }} />
    </>
  );
}
