import Link from "next/link";
import { companyPath, consolidated, currentYear, pending, yearData } from "./data.ts";
import { percent } from "./ui.tsx";

/** Where to work: in one company, or on the group. */
export default async function Home() {
  const [year, d, c, counts] = [await currentYear(), await yearData(), await consolidated(), await pending()];
  const open = [...counts.values()].reduce((s, x) => s + x.pillar2, 0);
  const country = (j: string) => d.rules.find((r) => r.jurisdiction === j)?.name ?? j;
  return (
    <main className="choose">
      <h1>{d.settings.name}</h1>
      <p className="soft">{year}년 · 별도 회계는 회사마다 들어가서 하고, 연결과 필라2는 그룹에서 합니다.</p>
      <h2>그룹</h2>
      <Link className="pick" href="/group"><b>그룹 전체</b><span>연결재무제표, 필라2 계산과 판단, 지분·환율·국가별 제도</span>{open > 0 && <span className="tag warn">필라2 판단 {open}건</span>}</Link>
      <h2>회사</h2>
      <div className="picks">{d.entities.map((e) => {
        const n = counts.get(e.id)!, x = c.companies.find((y) => y.id === e.id)!;
        return (
          <Link className="pick" key={e.id} href={companyPath(e)}>
            <b>{e.name}</b>
            <span>{country(e.jurisdiction)} · {e.currency} · {e.isUpe ? "최종모기업" : `${x.consolidated ? "종속기업" : "지분법"}, 지배기업 몫 ${percent(x.effective)}`}</span>
            {n.judgement + n.approval > 0 && <span className="row" style={{ gap: 6 }}>{n.judgement > 0 && <span className="tag warn">판단 필요 {n.judgement}건</span>}{n.approval > 0 && <span className="tag warn">승인 대기 {n.approval}건</span>}</span>}
          </Link>
        );
      })}</div>
      <p className="soft small" style={{ marginTop: 24 }}>샘플 그룹의 회사, 금액, 환율은 모두 가정한 값입니다. 신고에 쓰지 마세요.</p>
    </main>
  );
}
