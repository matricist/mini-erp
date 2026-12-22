import Link from "next/link";
import { database } from "../../../db/client.ts";
import { type ErpAccount, listAccounts } from "../../../db/erp.ts";
import { P2_CODES } from "../../../lib/erp/codes.ts";
import { yearData } from "../../data.ts";
import { addAccount, saveMapping } from "../../erp-actions.ts";
import { ActionForm } from "../../forms.tsx";
import { Head } from "../../ui.tsx";

const ALONE = ["goodwill", "cta", "nci", "equity_income"]; // made by the consolidation, never posted by a company
const words = (s: string) => s.replace(/[\s()·,/-]/g, "");

export default async function Accounts({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const all = await listAccounts(await database()), open = all.filter((a) => a.target === null), show = (await searchParams).show ?? (open.length ? "open" : "all");
  const accounts = (await yearData()).accounts.filter((a) => !ALONE.includes(a.role ?? "")), list = show === "open" ? open : all, charts = all.some((a) => a.chart);
  const codes = P2_CODES.filter((c) => c.code !== "N00" && !c.base?.required && !c.rate?.required);
  /** An account of the same or a similar name. Only a proposal: nothing is mapped before it is saved. */
  const guess = (a: ErpAccount) => (a.name ? accounts.find((x) => words(x.name) === words(a.name)) ?? accounts.find((x) => words(x.name).includes(words(a.name)) || words(a.name).includes(words(x.name))) : undefined);
  return (
    <>
      <Head title="계정 매핑">ERP의 G/L 계정을 이 도구의 계정에 연결합니다. 여러 계정을 한 계정에 모아도 됩니다. 저장하면 이 계정 때문에 기다리던 전표를 다시 검사합니다.</Head>
      <nav className="tabs"><Link href="/erp/accounts?show=open" aria-current={show === "open" ? "page" : undefined}>연결할 계정 {open.length}</Link><Link href="/erp/accounts?show=all" aria-current={show === "all" ? "page" : undefined}>전체 {all.length}</Link></nav>
      {list.length === 0 ? <p className="card">{all.length ? "모든 계정을 연결했습니다." : "아직 계정이 없습니다. 전표나 시산표를 올리면 여기에 나옵니다."}</p> : (
        <ActionForm key={JSON.stringify(list)} action={saveMapping} submit="매핑 저장" className="stack">
          <div className="scroll"><table>
            <thead><tr>{charts && <th>계정과목표</th>}<th>G/L 계정</th><th>이름</th><th className="n">가져온 줄</th><th>이 도구의 계정</th><th>기본 필라2 코드</th></tr></thead>
            <tbody>{list.map((a) => {
              const key = `${a.chart}|${a.account}`, proposal = a.target === null ? guess(a) : undefined;
              return (
                <tr key={key}>{charts && <td>{a.chart || "–"}</td>}<td>{a.account}</td><td>{a.name || <span className="soft">–</span>}</td><td className="n">{a.lines || "–"}</td>
                  <td style={{ minWidth: 230 }}><select name={`target.${key}`} aria-label={`${a.account} 계정`} defaultValue={a.target ?? proposal?.code ?? ""}><option value="">나중에</option>{accounts.map((x) => <option key={x.code} value={x.code}>{x.code} {x.name}</option>)}</select>{proposal && <span className="small soft">이름이 비슷해 고른 추천입니다</span>}</td>
                  <td style={{ minWidth: 200 }}><select name={`code.${key}`} aria-label={`${a.account} 기본 코드`} defaultValue={a.code ?? ""}><option value="">없음</option>{codes.map((c) => <option key={c.code} value={c.code}>{c.code} {c.name}</option>)}</select></td></tr>
              );
            })}</tbody>
          </table></div>
        </ActionForm>
      )}
      <p className="soft small">기본 코드는 전표에 코드가 없는 줄에만 씁니다. 이미 코드가 붙은 줄은 바꾸지 않습니다.</p>
      <details style={{ marginTop: 20 }}><summary>계정 추가</summary><ActionForm action={addAccount} submit="계정 추가">
        <label className="field">G/L 계정<input name="account" required maxLength={20} /></label><label className="field">이름<input name="name" maxLength={100} /></label>
        <label className="field">이 도구의 계정<select name="target" required><option value="">선택</option>{accounts.map((x) => <option key={x.code} value={x.code}>{x.code} {x.name}</option>)}</select></label>
        <label className="field">계정과목표<input name="chart" placeholder="하나면 비움" maxLength={10} /></label>
      </ActionForm></details>
    </>
  );
}
