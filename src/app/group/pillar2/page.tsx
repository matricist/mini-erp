import Link from "next/link";
import { Fragment } from "react";
import { database } from "../../../db/client.ts";
import { listHoldingItems } from "../../../db/holdings.ts";
import { electedIn } from "../../../db/queries.ts";
import { type Treatment, TREATMENTS } from "../../../lib/pillar2/advice.ts";
import type { ElectionKey } from "../../../lib/pillar2/elections.ts";
import type { GlobeResult } from "../../../lib/pillar2/globe.ts";
import { ADJUSTMENTS, type ItemCode, type ItemGroup, type ItemSource } from "../../../lib/pillar2/items.ts";
import { eventType } from "../../../lib/events/rules.ts";
import { draftPillar2 } from "../../actions.ts";
import { companyPath, eventPath, events, carriedData, heldBack, minimumTax, erpAdjusted, taggedEvents, eventNames } from "../../data.ts";
import { ActionForm } from "../../forms.tsx";
import { Head, mm, money, percent, Tabs } from "../../ui.tsx";

const TABS: [string, string][] = [["jurisdictions", "국가별 추가세액"], ["income", "소득과 대상조세"], ["items", "조정 항목"], ["holdings", "주식 배당·손익"], ["allocation", "누가 내는가"]];
const GROUPS: [ItemGroup, string][] = [["income", "분모: 소득 조정"], ["tax", "분자: 당기세금 조정"], ["deferred", "분자: 이연법인세 조정"]];
const SOURCE_NAME: Record<ItemSource, string> = { ledger: "전표에서 계산", event: "거래나 ERP 전표에서 자동", manual: "직접 입력" };

export default async function Pillar2({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const q = await searchParams;
  const tab = TABS.some(([k]) => k === q.tab) ? q.tab! : "jurisdictions";
  const [d, p] = [await carriedData(), await minimumTax()];
  const s = p.structure;
  const country = (code: string) => d.rules.find((r) => r.jurisdiction === code)?.name ?? code;
  const groupName = (key: string) => {
    const [j, top, ie] = key.split("|");
    const head = d.entities.find((e) => e.code === top)?.name;
    return `${j === "none" ? "무국적" : country(j)}${head ? ` · ${head} 그룹` : ""}${ie === "ie" ? " · 투자기업" : ""}`;
  };
  const open = d.entities.flatMap((e) => p.base.get(e.id)!.open.map((o) => ({ ...o, entity: e })));
  const code = (role: string) => d.accounts.find((a) => a.role === role)?.code;
  const names = new Map(tab === "items" ? (await events()).map((e) => [e.id, { name: e.description || eventType(e.type).name, href: eventPath(e) }]) : []);
  const elected = (entityId: number, key: ElectionKey) => electedIn(d, key, { jurisdiction: d.entities.find((e) => e.id === entityId)!.jurisdiction });
  const tagged = tab === "items" ? await taggedEvents() : [];
  const titles = await eventNames();
  const judged = p.holdings.flatMap((h) => {
    const of = (item: ItemCode, on: boolean) => (on ? [{ item, eventId: h.eventId, election: null, entityId: h.entityId }] : []);
    return [...of("GIR2002", h.dividend !== 0 && h.judgement.excluded > 0), ...of("GIR2405", h.tax !== 0 && h.judgement.excluded > 0), ...of("GIR2003", h.gain !== 0 && h.judgement.major)];
  });
  const shares = tab === "holdings" ? await listHoldingItems(await database(), d) : [], judgedBefore = new Set(p.holdings.map((h) => h.eventId));
  const ofErp = tab === "items" ? await erpAdjusted() : [];
  const sources = [
    ...[...d.adjustments.flatMap((x) => (x.eventId === null ? [] : [{ ...x, eventId: x.eventId }])), ...tagged.map((x) => ({ ...x, election: null, entityId: 0 })), ...judged]
      .filter((x, i, all) => all.findIndex((y) => y.eventId === x.eventId && y.item === x.item) === i)
      .map((x) => ({ key: `e${x.eventId}`, item: x.item, ...names.get(x.eventId)!, off: x.election !== null && !elected(x.entityId, x.election) })),
    ...ofErp.map((x) => {
      const own = d.adjustments.filter((a) => a.entryId === x.entryId && a.item === x.item);
      return { key: `j${x.entryId}`, item: x.item, name: x.name, href: `${companyPath(x)}/journals/${x.entryId}`, off: own.length > 0 && own.every((a) => a.election !== null && !elected(a.entityId, a.election)) };
    }),
  ];
  const Section = ({ title }: { title: string }) => <tr className="section"><td>{title}</td><td colSpan={d.entities.length} /></tr>;
  const Row = ({ label, of, role, total }: { label: string; of: (g: GlobeResult) => number; role?: string; total?: boolean }) => (
    <tr className={total ? "sum" : undefined}><td className="name">{label}</td>{d.entities.map((e) => {
      const x = of(p.base.get(e.id)!);
      return <td key={e.id} className="n">{role && Math.abs(x) >= 0.5 ? <Link href={`${companyPath(e)}/journals?account=${code(role)}`}>{mm(x)}</Link> : mm(x)}</td>;
    })}</tr>
  );
  const items = (group: ItemGroup) => ADJUSTMENTS.filter((a) => a.group === group && d.entities.some((e) => Math.abs(p.base.get(e.id)!.items[a.code]) >= 0.5))
    .map((a) => <Row key={a.code} label={a.name} of={(g) => g.items[a.code]} />);
  const roleOf = (i: number) => s.upe[i] ? "최종모기업" : s.pope[i] ? "부분소유 중간모기업" : s.ipe[i] ? "중간모기업" : s.jvmember[i] ? "공동기업" : s.ee[i] ? "제외기업" : "";
  const taxed = d.entities.flatMap((_, j) => (p.topupTax[j] + p.qdmttTax[j] > 0.5 ? [j] : []));
  const held = await heldBack();
  return (
    <>
      <Head title="필라2 (글로벌최저한세)" action={<ActionForm className="" plain action={draftPillar2} submit="추가세액 전표 만들기" />}>전표에서 국가별 실효세율과 추가세액을 계산하고, 어느 회사가 내는지 정합니다. 금액 단위는 백만원입니다.</Head>
      <Tabs current={`/group/pillar2?tab=${tab}`} items={TABS.map(([k, l]) => [`/group/pillar2?tab=${k}`, l])} />
      {held > 0 && <p className="note" style={{ marginBottom: 14 }}>인터페이스에 맞지 않아 장부에 넣지 못한 ERP 전표 {held}건은 이 계산에 없습니다. <Link href="/erp/review">검토 필요</Link></p>}
      {open.length > 0 && <div className="note" style={{ marginBottom: 14 }}>처리를 정하지 않은 금액이 있어 임시로 계산했습니다. <Link href="/group/judgements">판단하러 가기</Link>
        <ul>{open.map((o, i) => <li key={i}>{o.entity.name} · {o.name}{Math.abs(o.amount) >= 0.5 && ` ${mm(o.amount)}백만원`}: {o.assumed}</li>)}</ul></div>}

      {tab === "jurisdictions" && (
        <>
          <div className="scroll"><table>
            <thead><tr><th>국가 그룹</th><th className="n">순글로벌최저한세소득</th><th className="n">조정대상조세</th><th className="n">실효세율</th><th className="n">추가세액 비율</th><th className="n">실질기반제외소득</th><th className="n">초과이익</th><th className="n strong">추가세액</th><th className="n">자국에서 과세 (QDMTT)</th><th className="n">다른 나라로</th></tr></thead>
            <tbody>{p.groups.map((g) => (
              <tr key={g.key}><td className="name">{groupName(g.key)}</td><td className="n">{mm(g.netIncome)}</td><td className="n">{mm(g.tax)}</td><td className="n">{percent(g.etr, 2)}</td><td className="n">{percent(g.rate, 2)}</td><td className="n">{mm(g.sbie)}</td><td className="n">{mm(g.excessProfit)}</td><td className="n strong">{mm(g.gross)}</td><td className="n">{mm(g.qdmtt)}</td><td className="n">{mm(g.topup)}</td></tr>
            ))}</tbody>
          </table></div>
          <p className="soft small">추가세액 = (15% − 실효세율) × (소득 − 실질기반제외소득). 공동기업, 소수지분 하위그룹, 투자기업은 같은 나라에서도 따로 계산합니다.</p>
          {p.tests.some((u) => u.tcsh.applied || u.deMinimis.applied) && <p className="note ok">세이프하버나 소액 제외를 적용해 추가세액이 0인 나라는 표에서 빠집니다: {p.tests.filter((u) => u.tcsh.applied || u.deMinimis.applied).map((u) => country(u.jurisdiction) + (u.jv === null ? "" : ` (${d.entities[u.jv].name})`)).join(", ")}. <Link href="/group/decisions">의사결정 보기</Link></p>}
          {p.groupHarbours.sbs.applied && <p className="note ok">병행체계 세이프하버를 적용해 다른 나라로 넘어가는 추가세액은 걷지 않습니다.</p>}
        </>
      )}

      {tab === "jurisdictions" && <Carried />}

      {tab === "income" && (
        <>
          <div className="scroll"><table className="pin">
            <thead><tr><th>항목</th>{d.entities.map((e) => <th key={e.id} className="n">{e.name}</th>)}</tr></thead>
            <tbody>
              <Section title="분모: 글로벌최저한세소득" />
              <Row label="회계상 순이익" of={(g) => g.fanil} /><Row label="본점과 고정사업장 사이의 소득 배분" of={(g) => g.transferred} />{items("income")}<Row total label="글로벌최저한세소득" of={(g) => g.income} />
              <Section title="이연법인세" />
              <Row label="이연법인세비용" of={(g) => g.deferredExpense} role="deferred_tax" />{items("deferred")}<Row label="15%로 다시 계산한 차이" of={(g) => g.recast} /><Row total label="총이연법인세조정금액" of={(g) => g.deferred} />
              <Section title="분자: 조정대상조세" />
              <Row label="당기법인세비용" of={(g) => g.currentTax} role="current_tax" /><Row label="다른 회사와 주고받은 세금 배분" of={(g) => g.allocated} />{items("tax")}<Row total label="조정대상조세" of={(g) => g.covered} />
              <Section title="실질기반제외" />
              <Row label="적격 인건비" of={(g) => g.payroll} role="payroll" /><Row label="평균 유형자산" of={(g) => g.tangible} role="tangible" /><Row total label="실질기반제외소득" of={(g) => g.sbie} />
            </tbody>
          </table></div>
          <p className="soft small">0이 아닌 조정만 보여 줍니다. 전체 목록과 근거 거래는 <Link href="/group/pillar2?tab=items">조정 항목</Link>에 있습니다.</p>
        </>
      )}

      {tab === "items" && (
        <>
          <p>정보신고서(GIR)가 요구하는 조정 {ADJUSTMENTS.length}개입니다. 거래를 입력하면 자동으로 채워지고, 장부 밖에서 계산해야 하는 항목은 <Link href="/group/adjustments?type=pillar2_adjustment">필라2 조정</Link>으로 입력합니다.</p>
          <div className="scroll"><table>
            <thead><tr><th>코드</th><th>모델규정</th><th>항목</th><th>만드는 방법</th><th className="n">그룹 합계</th><th>근거 거래</th></tr></thead>
            <tbody>{GROUPS.map(([group, title]) => (
              <Fragment key={group}>
                <tr className="section"><td colSpan={6}>{title}</td></tr>
                {ADJUSTMENTS.filter((a) => a.group === group).map((a) => {
                  const from = sources.filter((x) => x.item === a.code);
                  return (
                    <tr key={a.code}><td>{a.code}</td><td className="name">{a.article}</td><td>{a.name}</td><td className="name">{SOURCE_NAME[a.source]}</td>
                      <td className="n">{mm(d.entities.reduce((sum, e) => sum + p.base.get(e.id)!.items[a.code], 0))}</td>
                      <td>{from.slice(0, 5).map((x, k) => <Fragment key={x.key}>{k > 0 && ", "}<Link href={x.href}>{x.name}</Link>{x.off && <span className="soft"> (선택하지 않아 제외)</span>}</Fragment>)}{from.length > 5 && ` 외 ${from.length - 5}건`}</td></tr>
                  );
                })}
              </Fragment>
            ))}</tbody>
          </table></div>
        </>
      )}

      {tab === "holdings" && (
        <>
          <p>투자 모듈에 입력한 그룹 밖 주식의 배당과 손익마다 시스템의 제안과 사람이 고른 처리를 나란히 보여 줍니다. 계산에는 고른 처리를 쓰고, 고르지 않은 것은 소득에 포함한 채로 둡니다. ERP에서 가져온 전표는 붙어 온 태그로 처리하므로 여기에 나오지 않습니다.</p>
          {shares.length === 0 && p.holdings.length === 0 ? <p className="card">해당하는 거래가 없습니다.</p> : <div className="scroll"><table>
            <thead><tr><th>거래</th><th>회사</th><th>날짜</th><th>종목</th><th className="n">배당·손익</th><th>제안</th><th>고른 처리</th><th>근거</th></tr></thead>
            <tbody>{shares.map((x) => {
              const e = d.entities.find((y) => y.id === x.entityId)!, names = TREATMENTS[x.subject];
              const say = (c: { treatment: Treatment; excluded: number }) => `${names[c.treatment]}${c.treatment === "partial" ? ` ${money(c.excluded)}` : ""}`;
              return (
                <tr key={x.eventId}><td><Link href={`${companyPath(e)}/events/${x.eventId}`}>{titles.get(x.eventId)}</Link></td><td className="name">{e.name}</td><td className="name">{x.date}</td>
                  <td className="name">{d.securities.find((s) => s.id === x.securityId)?.name ?? <span className="soft">모름</span>}</td><td className="n">{money(x.amount)} {e.currency}</td>
                  <td>{x.advice.treatment ? say({ ...x.advice, treatment: x.advice.treatment }) : <span className="soft">없음</span>}</td>
                  <td>{judgedBefore.has(x.eventId) ? <span className="soft">자동 판정 (이전 방식)</span> : x.choice ? say(x.choice) : <Link className="tag warn" href="/group/judgements">정하지 않음</Link>}{x.differs && <> <span className="tag warn">제안과 다름</span></>}</td>
                  <td><details><summary>보기</summary><ul className="small" style={{ minWidth: 320, paddingLeft: 18 }}>{x.advice.basis.map((b) => <li key={b}>{b}</li>)}</ul></details></td></tr>
              );
            })}</tbody>
          </table></div>}
          <ul className="small">
            <li>지분율은 그룹 회사가 가진 같은 종류의 주식을 모두 더해 10%와 비교합니다 (주석서 3.2.1(b) 문단 39·40).</li>
            <li>일부를 처분하면 가장 최근에 취득한 주식부터 처분한 것으로 봅니다 (문단 43). 회계의 {d.settings.costMethod === "fifo" ? "선입선출법" : "이동평균법"}과는 따로 계산합니다.</li>
            <li>1년은 배당을 받은 회사가 배당일까지 끊김 없이 보유한 기간입니다 (문단 44). 그룹 회사끼리 주식을 넘기면 다시 셉니다.</li>
          </ul>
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
      <p className="soft small" style={{ marginTop: 24 }}>신고용이 아닙니다. 병합·분할, 국가별 세부 규정은 계산하지 않습니다.</p>
    </>
  );

  /** What came from the year before and what goes on to the next. */
  function Carried() {
    const rows = [
      ...p.groups.map((g) => ({ key: `n${g.key}`, name: groupName(g.key), what: "초과 음의 조세비용", opening: d.carry?.ente[g.key] ?? 0, closing: g.enteNext })),
      ...Object.entries(p.loss).map(([k, x]) => ({ key: `l${k}`, name: groupName(k), what: "결손 이연법인세자산 (4.5)", opening: x.opening, closing: x.closing })),
    ].filter((r) => r.opening || r.closing);
    if (!rows.length) return null;
    return (
      <>
        <h2>이월</h2>
        <div className="scroll"><table><thead><tr><th>국가 그룹</th><th>항목</th><th className="n">전기 이월</th><th className="n">당기 증감</th><th className="n">차기 이월</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.key}><td className="name">{r.name}</td><td>{r.what}</td><td className="n">{mm(r.opening)}</td><td className="n">{mm(r.closing - r.opening)}</td><td className="n">{mm(r.closing)}</td></tr>)}</tbody></table></div>
      </>
    );
  }
}
