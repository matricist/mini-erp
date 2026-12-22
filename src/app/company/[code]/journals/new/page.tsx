import { GROUP_ROLES } from "../../../../../lib/events/books.ts";
import { P2_TAGS } from "../../../../../lib/events/types.ts";
import { createEntry } from "../../../../actions.ts";
import { alone, company, currentYear, events, yearData } from "../../../../data.ts";
import { EntryForm } from "../../../../forms.tsx";
import { Head } from "../../../../ui.tsx";

export default async function NewEntry({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<{ event?: string; opening?: string }> }) {
  const c = await company(params);
  const q = await searchParams, id = Number(q.event);
  const [event] = Number.isSafeInteger(id) && id > 0 && id < 2 ** 31 ? await events("and b.id = $2 and b.entity_id = $3 and b.status = 'needs_judgement'", [id, c.id]) : [];
  const [d, year, solo] = [await yearData(), await currentYear(), await alone()];
  return (
    <>
      <Head title="전표 직접 입력">{event ? `판단이 필요한 거래 "${event.description}"를 이 전표로 정리합니다.` : solo ? "차변과 대변을 맞춰 입력해 주세요." : "그룹사와의 거래면 상대 그룹사를 골라 주세요. 연결할 때 이 값으로 내부거래를 제거합니다."}</Head>
      <EntryForm action={createEntry} year={year} entityId={c.id} companies={d.entities.map(({ id, name, currency }) => ({ id, name, currency }))}
        solo={solo} opening={q.opening === "1" && !event} accounts={d.accounts.filter((a) => !solo || !GROUP_ROLES.has(a.role ?? "")).map(({ code, name }) => ({ code, name }))} tags={Object.entries(P2_TAGS).filter(([k]) => k !== "by_holding")} event={event && { id: event.id, date: event.date, description: event.description }} />
    </>
  );
}
