import Link from "next/link";
import { GROUP_ROLES } from "../../../../lib/events/books.ts";
import { alone, company, companyPath, entries, yearData } from "../../../data.ts";
import { Head, money, SOURCE, Status } from "../../../ui.tsx";

const SHOWN = 500;

export default async function Journals({ params: route, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<{ account?: string; status?: string }> }) {
  const q = await searchParams;
  const d = await yearData(), solo = await alone();
  const c = await company(route), base = companyPath(c);
  const params: (string | number)[] = [];
  let where = "";
  const add = (sql: string, v: string | number) => { params.push(v); where += ` and ${sql.replace("?", `$${params.length + 1}`)}`; };
  const account = d.accounts.find((a) => a.code === q.account);
  add("j.entity_id = ?", c.id);
  if (account) add("exists (select 1 from journal_lines x where x.entry_id = j.id and x.account_code = ?)", account.code);
  if (q.status === "draft" || q.status === "posted") add("j.status = ?", q.status);
  const list = await entries(where, params);
  return (
    <>
      <Head title="전표" action={<Link className="button" href={`${base}/journals/new`}>전표 직접 입력</Link>}>확정된 전표만 {solo ? "시산표와 재무제표" : "시산표, 연결, 필라2"}에 들어갑니다. 확정한 전표는 고치지 않고 역분개합니다.</Head>
      <form className="row" style={{ marginBottom: 14 }}>
        <select name="account" aria-label="계정과목" defaultValue={q.account ?? ""} style={{ width: 220 }}><option value="">모든 계정</option>{d.accounts.filter((a) => !solo || !GROUP_ROLES.has(a.role ?? "")).map((a) => <option key={a.code} value={a.code}>{a.code} {a.name}</option>)}</select>
        <select name="status" aria-label="상태" defaultValue={q.status ?? ""} style={{ width: 130 }}><option value="">모든 상태</option><option value="draft">임시</option><option value="posted">확정</option></select>
        <button className="plain">조회</button>
      </form>
      {list.length === 0 ? <p className="card">조건에 맞는 전표가 없습니다.</p> : (
        <div className="scroll"><table>
          <thead><tr><th>번호</th><th>적요</th><th>전표일</th><th className="n">금액</th><th>통화</th><th>출처</th><th>상태</th></tr></thead>
          <tbody>{list.slice(0, SHOWN).map((e) => (
            <tr key={e.id}><td>{e.id}</td><td><Link href={`${base}/journals/${e.id}`}>{e.description}</Link></td><td className="name">{e.date}</td><td className="n">{money(e.total)}</td><td>{e.currency}</td>
              <td className="name">{SOURCE[e.source]}{e.erpDoc && <span className="soft small"> {e.erpDoc}</span>}</td><td><Status value={e.status} /> {e.reversedBy && <span className="tag">역분개됨</span>}</td></tr>
          ))}</tbody>
        </table></div>
      )}
      {list.length > SHOWN && <p className="soft">최근 {SHOWN}건만 보입니다. 전체는 {list.length}건입니다. 계정과목으로 좁혀 보세요.</p>}
    </>
  );
}
