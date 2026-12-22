import Link from "next/link";
import { notFound } from "next/navigation";
import { approveEntry, deleteDraft, reverseEntry } from "../../../../actions.ts";
import { company, companyPath, entries } from "../../../../data.ts";
import { EntryTable } from "../../../../entry-table.tsx";
import { ActionForm } from "../../../../forms.tsx";
import { Head, SOURCE, Status } from "../../../../ui.tsx";

export default async function Entry({ params }: { params: Promise<{ code: string; id: string }> }) {
  const c = await company(params), base = companyPath(c);
  const id = Number((await params).id);
  const [e] = Number.isSafeInteger(id) && id < 2 ** 31 ? await entries("and j.id = $2 and j.entity_id = $3", [id, c.id]) : [];
  if (!e) notFound();
  const hidden = <input type="hidden" name="id" value={id} />;
  return (
    <>
      <Head title={`전표 ${id}: ${e.description}`} action={
        <div className="row">
          {e.status === "draft" && <><ActionForm className="" action={approveEntry} submit="승인하고 확정">{hidden}</ActionForm><ActionForm className="" plain action={deleteDraft} submit="임시 전표 삭제">{hidden}</ActionForm></>}
          {e.status === "posted" && !e.reversedBy && e.source !== "reversal" && !e.importId && !e.erpDoc && <ActionForm className="" plain action={reverseEntry} submit="역분개">{hidden}</ActionForm>}
        </div>
      }>{e.date} · {SOURCE[e.source]}{e.erpDoc && ` · ERP 전표 ${e.erpDoc}`} <Status value={e.status} /></Head>
      <EntryTable entry={e} />
      {e.importId && <p className="soft">ERP에서 가져온 전표입니다. 고치거나 역분개하려면 ERP에서 처리한 뒤 다시 가져옵니다.</p>}
      <p>
        {e.eventId && <><Link href={`${base}/events/${e.eventId}`}>이 전표를 만든 거래 보기</Link>{" "}</>}
        {e.reversedBy && <Link href={`${base}/journals/${e.reversedBy}`}>역분개 전표 {e.reversedBy}</Link>}
        {e.reversesId && <Link href={`${base}/journals/${e.reversesId}`}>원래 전표 {e.reversesId}</Link>}
      </p>
    </>
  );
}
