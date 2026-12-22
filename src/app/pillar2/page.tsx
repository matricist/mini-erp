import Link from "next/link";
import { type Item, ITEMS } from "../../lib/pillar2/globe.ts";
import { draftPillar2 } from "../actions.ts";
import { minimumTax, yearData } from "../data.ts";
import { ActionForm } from "../forms.tsx";
import { Head, mm, percent, Tabs } from "../ui.tsx";

const TABS: [string, string][] = [["jurisdictions", "국가별 추가세액"], ["income", "소득과 대상조세"], ["allocation", "누가 내는가"]];
const TOTALS = new Set<Item>(["income", "covered", "sbie"]);
const SOURCE_ROLE: Partial<Record<Item, string>> = { taxes: "current_tax", dividends: "dividend_income", currentTax: "current_tax", deferredTax: "deferred_tax", payroll: "payroll", tangible: "tangible" };

export default async function Pillar2({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const q = await searchParams;
  const tab = TABS.some(([k]) => k === q.tab) ? q.tab! : "jurisdictions";
  const [d, p] = [await yearData(), await minimumTax()];
  const s = p.structure;
  const country = (code: string) => d.rules.find((r) => r.jurisdiction === code)?.name ?? code;
  const groupName = (key: string) => {
    const [j, top, ie] = key.split("|");
    const head = d.entities.find((e) => e.code === top)?.name;
    return `${j === "none" ? "무국적" : country(j)}${head ? ` · ${head} 그룹` : ""}${ie === "ie" ? " · 투자기업" : ""}`;
  };
  const open = d.entities.flatMap((e) => p.base.get(e.id)!.open.map((o) => ({ ...o, entity: e })));
  const roleOf = (i: number) => s.upe[i] ? "최종모기업" : s.pope[i] ? "부분소유 중간모기업" : s.ipe[i] ? "중간모기업" : s.jvmember[i] ? "공동기업" : s.ee[i] ? "제외기업" : "";
  const taxed = d.entities.flatMap((_, j) => (p.topupTax[j] + p.qdmttTax[j] > 0.5 ? [j] : []));
  return (
    <>
      <Head title="필라2 (글로벌최저한세)" action={<ActionForm className="" plain action={draftPillar2} submit="추가세액 전표 만들기" />}>전표에서 국가별 실효세율과 추가세액을 계산하고, 어느 회사가 내는지 정합니다. 금액 단위는 백만원입니다.</Head>
      <Tabs current={`/pillar2?tab=${tab}`} items={TABS.map(([k, l]) => [`/pillar2?tab=${k}`, l])} />
      {open.length > 0 && <div className="note" style={{ marginBottom: 14 }}>처리를 정하지 않은 금액이 있어 임시로 계산했습니다. <Link href="/inbox">판단하러 가기</Link>
        <ul>{open.map((o, i) => <li key={i}>{o.entity.name} · {o.account} {mm(o.amount)}백만원: {o.assumed}</li>)}</ul></div>}

      {tab === "jurisdictions" && (
        <>
          <div className="scroll"><table>
            <thead><tr><th>국가 그룹</th><th className="n">순글로벌최저한세소득</th><th className="n">조정대상조세</th><th className="n">실효세율</th><th className="n">추가세액 비율</th><th className="n">실질기반제외소득</th><th className="n">초과이익</th><th className="n strong">추가세액</th><th className="n">자국에서 과세 (QDMTT)</th><th className="n">다른 나라로</th></tr></thead>
            <tbody>{p.groups.map((g) => (
              <tr key={g.key}><td className="name">{groupName(g.key)}</td><td className="n">{mm(g.netIncome)}</td><td className="n">{mm(g.tax)}</td><td className="n">{percent(g.etr, 2)}</td><td className="n">{percent(g.rate, 2)}</td><td className="n">{mm(g.sbie)}</td><td className="n">{mm(g.excessProfit)}</td><td className="n strong">{mm(g.gross)}</td><td className="n">{mm(g.qdmtt)}</td><td className="n">{mm(g.topup)}</td></tr>
            ))}</tbody>
          </table></div>
          <p className="soft small">추가세액 = (15% − 실효세율) × (소득 − 실질기반제외소득). 공동기업, 소수지분 하위그룹, 투자기업은 같은 나라에서도 따로 계산합니다.</p>
        </>
      )}

      {tab === "income" && (
        <>
          <div className="scroll"><table className="pin">
            <thead><tr><th>항목</th>{d.entities.map((e) => <th key={e.id} className="n">{e.name}</th>)}</tr></thead>
            <tbody>{(Object.keys(ITEMS) as Item[]).map((k) => {
              const role = SOURCE_ROLE[k], account = role && d.accounts.find((a) => a.role === role)?.code;
              return <tr key={k} className={TOTALS.has(k) ? "sum" : undefined}><td className="name">{ITEMS[k]}</td>{d.entities.map((e) => {
                const x = p.base.get(e.id)!.items[k];
                return <td key={e.id} className="n">{account && Math.abs(x) >= 0.5 ? <Link href={`/journals?entity=${e.id}&account=${account}`}>{mm(x)}</Link> : mm(x)}</td>;
              })}</tr>;
            })}</tbody>
          </table></div>
          <p className="soft small">회계상 순이익은 내부거래를 제거하기 전 금액입니다. 금액을 누르면 그 금액을 만든 전표가 나옵니다. 해외 회사는 평균환율로 환산했습니다.</p>
        </>
      )}

      {tab === "allocation" && (
        <>
          <div className="scroll"><table>
            <thead><tr><th>저율과세 회사</th><th className="n">추가세액</th><th>내는 방법</th><th>내는 회사</th><th className="n">차감 전 비율</th><th className="n">차감 후 비율</th><th className="n">내는 금액</th></tr></thead>
            <tbody>{taxed.flatMap((j) => {
              const total = p.topupTax[j] + p.qdmttTax[j], rows: [string, string, number | null, number | null, number][] = [];
              if (p.qdmttTax[j] > 0.5) rows.push(["적격소재국추가세 (QDMTT)", d.entities[j].name, null, null, p.qdmttTax[j]]);
              d.entities.forEach((e, i) => { if (p.topupTax[j] > 0.5 && s.Payable[i][j]) rows.push([`소득산입규칙, ${roleOf(i)}`, e.name, s.Gross[i][j], s.Net[i][j], p.iir[i][j]]); });
              if (p.utpr.byEntity[j] > 0.5) rows.push(["소득산입보완규칙", "아래 국가에 배분", null, null, p.utpr.byEntity[j]]);
              if (!rows.length) rows.push(["걷는 나라 없음", "–", null, null, 0]);
              return rows.map((r, k) => <tr key={`${j}-${k}`}>{k === 0 && <><td rowSpan={rows.length} className="name">{d.entities[j].name}</td><td rowSpan={rows.length} className="n">{mm(total)}</td></>}<td>{r[0]}</td><td className="name">{r[1]}</td><td className="n">{percent(r[2])}</td><td className="n">{percent(r[3])}</td><td className="n">{mm(r[4])}</td></tr>);
            })}{taxed.length === 0 && <tr><td colSpan={7}>추가세액이 없습니다.</td></tr>}</tbody>
          </table></div>
          <p className="soft small">아래 회사가 적격 소득산입규칙으로 먼저 내면 그만큼 위 회사의 비율이 줄어듭니다. 외부 지분이 20%를 넘는 중간모기업은 최종모기업보다 먼저 냅니다.</p>
          {p.utpr.total > 0.5 && <><h2>소득산입보완규칙 배분</h2><div className="scroll"><table><thead><tr><th>국가</th><th className="n">배분액</th></tr></thead><tbody>{Object.entries(p.utpr.byJurisdiction).map(([j, x]) => <tr key={j}><td>{country(j)}</td><td className="n">{mm(x)}</td></tr>)}</tbody></table></div><p className="soft small">종업원 수와 유형자산으로 반씩 나눕니다. 나라 안에서 어느 회사가 낼지는 각국 법에 따르므로 전표는 직접 입력해 주세요.</p></>}
        </>
      )}
      <p className="soft small" style={{ marginTop: 24 }}>신고용이 아닙니다. 소액 제외, 전환기 안전항 판정, 전기 이월, 병합·분할, 국가별 세부 규정은 계산하지 않습니다.</p>
    </>
  );
}
