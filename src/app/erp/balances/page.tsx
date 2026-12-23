import Link from "next/link";
import { database } from "../../../db/client.ts";
import { reconcile } from "../../../db/erp.ts";
import { pending, yearData } from "../../data.ts";
import { Head, money } from "../../ui.tsx";

export default async function Balances() {
  const d = await yearData(), list = await reconcile(await database(), d.fiscalYear.year), counts = await pending();
  return (
    <>
      <Head title="시산표 대사">ERP가 원래 만드는 시산표와 태그별 시산표를 계정마다 비교합니다. 태그로 나누면서 빠지거나 두 번 들어간 금액이 있으면 여기에서 드러납니다.</Head>
      {list.length === 0 ? <p className="card">맞춰 볼 시산표가 없습니다. <Link href="/erp">시산표 시트를 올리면</Link> 비교합니다. 올리지 않아도 계산은 합니다.</p> : (
        <div className="stack">{d.entities.map((e) => {
          const r = list.find((x) => x.entityId === e.id), held = counts.get(e.id)!.review;
          return (
            <section className="card" key={e.id}>
              <div className="row"><b>{e.name}</b>{!r ? <span className="tag">시산표 없음</span> : r.differences.length ? <span className="tag warn">{r.differences.length}개 계정이 다름</span> : <span className="tag ok">{r.accounts}개 계정 일치</span>}
                {r && r.differences.length > 0 && held > 0 && <Link className="small" href="/erp/review">이 회사의 검토 필요 {held}건 보기</Link>}</div>
              {r && r.differences.length > 0 && <div className="scroll" style={{ marginTop: 10 }}><table>
                <thead><tr><th>계정</th><th className="n">ERP 시산표</th><th className="n">태그별 시산표</th><th className="n">차이 ({e.currency})</th></tr></thead>
                <tbody>{r.differences.map((x) => <tr key={x.account}><td>{x.account} {x.name}</td><td className="n">{money(x.erp)}</td><td className="n">{money(x.books)}</td><td className="n">{money(x.erp - x.books)}</td></tr>)}</tbody>
              </table></div>}
            </section>
          );
        })}</div>
      )}
      <p className="soft small">대변 잔액은 음수입니다. 매핑하지 않은 계정은 ERP 계정 번호로 나옵니다. 이 도구에서 직접 입력한 전표는 ERP에 없으므로 비교에서 뺍니다.</p>
    </>
  );
}
