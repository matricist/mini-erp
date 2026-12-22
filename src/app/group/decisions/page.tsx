import Link from "next/link";
import { effect, type Entity, taxDue } from "../../../db/queries.ts";
import { definition, ELECTION_KEYS, type ElectionKey, type ElectionRecord, inForce, refusal, revocableFrom, sameTarget, type Target } from "../../../lib/pillar2/elections.ts";
import type { UnitTest } from "../../../lib/pillar2/safe-harbours.ts";
import { carriedData, minimumTax } from "../../data.ts";
import { ActionForm } from "../../forms.tsx";
import { eraseElection, makeElection, revokeElection, saveJurisdictionInputs, saveYearInputs } from "../../pillar2-actions.ts";
import { Head, mm, percent, Tabs } from "../../ui.tsx";

const TABS: [string, string][] = [["harbours", "세이프하버"], ["elections", "선택 규정"]];
const HARBOURS: ElectionKey[] = ["tcsh", "5.5.1", "utprsh", "sbs"];
const TERM = { five: "5년 유지", annual: "해마다 선택", once: "첫 신고 때 한 번" };

/** A change of the tax the group pays, in words. */
const change = (x: number) => (Math.abs(x) < 500_000 ? "추가세액 변화 없음" : `추가세액 ${mm(Math.abs(x))} ${x < 0 ? "감소" : "증가"}`);
const Test = ({ ok }: { ok: boolean | null }) => (ok === null ? <span className="tag warn">환율 필요</span> : ok ? <span className="tag ok">통과</span> : <span className="soft">미달</span>);

export default async function Decisions({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const q = await searchParams;
  const tab = TABS.some(([k]) => k === q.tab) ? q.tab! : "harbours";
  const [d, p] = [await carriedData(), await minimumTax()];
  const year = d.fiscalYear.year;
  const country = (code: string) => d.rules.find((r) => r.jurisdiction === code)?.name ?? code;
  const countries = [...new Set(d.entities.map((e) => e.jurisdiction))];
  const upe = d.entities.find((e) => e.isUpe);
  return (
    <>
      <Head title="필라2 의사결정">장부로 정할 수 없고 신고기업이 골라야 하는 것만 모았습니다. 고르면 추가세액이 바로 다시 계산됩니다. 금액 단위는 백만원입니다.</Head>
      <p>{year}년에 그룹이 내는 추가세액은 지금 선택으로 <b>{mm(taxDue(p))}</b>입니다. <Link href="/group/pillar2">계산 보기</Link></p>
      {!d.yearInputs.inScope && <p className="note">{year}년은 필라2 적용 대상이 아닌 해로 표시해 추가세액을 걷지 않습니다.</p>}
      {d.unknownYear !== null && <p className="note">{d.unknownYear}년 환율이 없어 그해까지의 필라2 이월을 계산하지 못했습니다.</p>}
      <Tabs current={`/group/decisions?tab=${tab}`} items={TABS.map(([k, l]) => [`/group/decisions?tab=${k}`, l])} />
      {tab === "harbours" ? <Harbours /> : <Elections />}
    </>
  );

  function current(key: ElectionKey, target: Target) {
    return d.elections.find((r) => r.election === key && sameTarget(r, target) && inForce(r, year));
  }
  /** One button that makes an annual election or takes it back, with what it does to the tax. */
  function Choice({ election, target, available }: { election: ElectionKey; target: Target; available: boolean }) {
    const record = current(election, target);
    if (!record && !available) return <span className="soft">고를 수 없음</span>;
    return (
      <div className="choice">
        {record ? <span className="tag ok">선택함</span> : null}
        <span className="soft small">{record ? "지우면" : "고르면"} {change(effect(d, p, election, target))}</span>
        <ActionForm key={record?.id ?? "new"} className="" plain={Boolean(record)} action={record ? eraseElection : makeElection} submit={record ? "선택 지우기" : "고르기"}>
          {record ? <input type="hidden" name="id" value={record.id} /> : <><input type="hidden" name="election" value={election} /><input type="hidden" name="jurisdiction" value={target.jurisdiction ?? ""} /></>}
        </ActionForm>
      </div>
    );
  }

  function Harbours() {
    const unit = (u: UnitTest) => `${country(u.jurisdiction)}${u.jv === null ? "" : ` · ${d.entities[u.jv].name}`}`;
    // A country is chosen once, for the main group and a JV Group in it together.
    const rows = [...p.tests].sort((a, b) => countries.indexOf(a.jurisdiction) - countries.indexOf(b.jurisdiction) || Number(a.jv !== null) - Number(b.jv !== null));
    const first = (u: UnitTest) => rows.find((x) => x.jurisdiction === u.jurisdiction) === u;
    const span = (u: UnitTest) => rows.filter((x) => x.jurisdiction === u.jurisdiction).length;
    const any = (u: UnitTest, ok: (x: UnitTest) => boolean) => rows.some((x) => x.jurisdiction === u.jurisdiction && ok(x));
    const input = (j: string) => d.jurisdictionInputs.find((x) => x.jurisdiction === j);
    const typed = (x: number | null | undefined) => (x == null ? undefined : String(x));
    return (
      <>
        {d.yearInputs.eurRate === null && <p className="note">유로 환율이 없어 1천만 유로 같은 기준 금액을 비교하지 못합니다. 아래 기준 자료에 넣어 주세요.</p>}
        <h2 style={{ marginTop: 0 }}>전환기 국가별보고서 세이프하버</h2>
        <p>세 시험 중 하나만 통과하면 그 나라의 추가세액이 0이 되고 정식 계산을 하지 않아도 됩니다. 한 해라도 적용하지 않으면 다음 해부터 그 나라에는 다시 쓸 수 없습니다. 이전 연도에 적용했다면 왼쪽에서 그 연도로 바꿔 먼저 골라 주세요.</p>
        <div className="scroll"><table>
          <thead><tr><th>국가</th><th className="n">매출</th><th className="n">세전이익</th><th className="n">법인세비용</th><th className="n">실질기반제외소득</th><th>소액 시험</th><th>간이 실효세율 시험</th><th>통상이익 시험</th><th>결정</th></tr></thead>
          <tbody>{rows.map((u) => (
            <tr key={u.key}>
              <td className="name">{unit(u)}</td><td className="n">{mm(u.tcsh.revenue)}</td><td className="n">{mm(u.tcsh.profit)}</td><td className="n">{mm(u.tcsh.tax)}</td><td className="n">{mm(u.tcsh.sbie)}</td>
              <td><Test ok={u.tcsh.deMinimis} /></td>
              <td className="name"><Test ok={u.tcsh.simplifiedEtr} /> <span className="soft small">{u.tcsh.etr === null ? "이익 없음" : percent(u.tcsh.etr, 1)}{u.tcsh.rate !== null && `, 기준 ${percent(u.tcsh.rate, 0)}`}</span></td>
              <td><Test ok={u.tcsh.routine} /></td>
              {first(u) && <td rowSpan={span(u)}>
                {u.tcsh.blocked && <p className="soft small">{u.tcsh.blocked}</p>}
                {u.tcsh.elected && !any(u, (x) => x.tcsh.applied) && <p className="message bad">골랐지만 요건에 맞지 않아 적용하지 않았습니다.</p>}
                <Choice election="tcsh" target={{ jurisdiction: u.jurisdiction, entityId: null }} available={any(u, (x) => x.tcsh.passes && !x.tcsh.blocked)} />
              </td>}
            </tr>
          ))}</tbody>
        </table></div>
        <ul className="small">
          <li>소액 시험은 매출 1천만 유로 미만이면서 세전이익 100만 유로 미만, 통상이익 시험은 세전이익이 실질기반제외소득 이하이면 통과합니다.</li>
          <li>매출과 세전이익은 장부에서 그룹 회사의 배당을 뺀 금액입니다. 실제 판정은 적격 국가별보고서 숫자로 하므로, 보고서와 다르면 아래에 보고서 숫자를 넣어 주세요.</li>
          <li>공동기업은 같은 나라에서도 따로 시험하고, 투자기업과 무국적 회사는 시험에서 뺍니다.</li>
        </ul>

        <h2>소액 제외 (5.5.1)</h2>
        <p>올해와 앞선 두 해의 평균 매출이 1천만 유로 미만이고 평균 소득이 100만 유로 미만이면 추가세액을 0으로 합니다. 위의 세이프하버를 적용한 나라에는 필요 없습니다.</p>
        <div className="scroll"><table>
          <thead><tr><th>국가</th><th className="n">평균 매출</th><th className="n">평균 소득</th><th className="n">평균 낸 햇수</th><th>판정</th><th>결정</th></tr></thead>
          <tbody>{rows.map((u) => (
            <tr key={u.key}><td className="name">{unit(u)}</td><td className="n">{mm(u.deMinimis.revenue)}</td><td className="n">{mm(u.deMinimis.income)}</td><td className="n">{u.deMinimis.years}년</td><td><Test ok={u.deMinimis.passes} /></td>
              {first(u) && <td rowSpan={span(u)}><Choice election="5.5.1" target={{ jurisdiction: u.jurisdiction, entityId: null }} available={any(u, (x) => x.deMinimis.passes === true)} /></td>}</tr>
          ))}</tbody>
        </table></div>

        <h2>그룹 전체에 적용하는 세이프하버</h2>
        <div className="stack">{(["utprsh", "sbs"] as const).map((key) => {
          const h = p.groupHarbours[key];
          return (
            <article className="card two" key={key}>
              <div><h3 style={{ marginTop: 0 }}>{definition(key).name}</h3><p>{definition(key).note}</p></div>
              <div>{h.blocked && <p className="soft">{h.blocked}</p>}<Choice election={key} target={{ jurisdiction: null, entityId: null }} available={!h.blocked} /></div>
            </article>
          );
        })}</div>

        <h2>기준 자료</h2>
        <ActionForm action={saveYearInputs} submit="기준 자료 저장">
          <label className="field">1유로당 {d.settings.currency} ({year - 1}년 12월 평균환율)<input name="eur" inputMode="decimal" defaultValue={typed(d.yearInputs.eurRate)} /></label>
          <label className="field">{upe ? country(upe.jurisdiction) : "최종모기업 나라"}의 명목 법인세율 (%)<input name="rate" inputMode="decimal" defaultValue={d.yearInputs.upeTaxRate === null ? undefined : String(Math.round(d.yearInputs.upeTaxRate * 1e6) / 1e4)} /></label>
          <div className="full checks"><label><input type="checkbox" name="outOfScope" defaultChecked={!d.yearInputs.inScope} />{year}년은 필라2 적용 대상이 아님 (직전 4년 중 2년 이상 연결매출 7억 5천만 유로 미달)</label></div>
        </ActionForm>
        <h2>나라별 자료</h2>
        <p className="soft">비워 두면 장부 금액을 씁니다. 금액은 {d.settings.currency}로 입력하고, 이전 연도는 이 프로그램에서 계산한 해라면 비워 두어도 자동으로 가져옵니다. 공동기업에는 쓰지 않습니다.</p>
        <div className="stack">{countries.map((j) => {
          const x = input(j);
          const field = (name: string, label: string, value: number | null | undefined) => <label className="field">{label}<input name={name} inputMode="decimal" defaultValue={typed(value)} /></label>;
          return (
            <details key={j}><summary>{country(j)}{x && " (입력함)"}</summary>
              <ActionForm action={saveJurisdictionInputs} submit={`${country(j)} 저장`}>
                <input type="hidden" name="jurisdiction" value={j} />
                {field("cbcrRevenue", "국가별보고서 매출", x?.cbcrRevenue)}{field("cbcrProfit", "국가별보고서 세전이익", x?.cbcrProfit)}{field("cbcrTax", "간이 대상조세", x?.cbcrTax)}
                {field("revenue1", `${year - 1}년 글로벌최저한세 매출`, x?.revenue1)}{field("income1", `${year - 1}년 글로벌최저한세소득`, x?.income1)}{field("fanil1", `${year - 1}년 회계상 순이익 (신고서용)`, x?.fanil1)}
                {field("revenue2", `${year - 2}년 글로벌최저한세 매출`, x?.revenue2)}{field("income2", `${year - 2}년 글로벌최저한세소득`, x?.income2)}{field("fanil2", `${year - 2}년 회계상 순이익 (신고서용)`, x?.fanil2)}
                <div className="full checks"><label><input type="checkbox" name="onceOut" defaultChecked={x?.onceOut} />전환기 세이프하버를 적용하지 않은 해가 이미 있음</label></div>
              </ActionForm>
            </details>
          );
        })}</div>
      </>
    );
  }

  function targetsOf(key: ElectionKey): { target: Target; name: string }[] {
    if (definition(key).scope === "jurisdiction") return countries.map((j) => ({ target: { jurisdiction: j, entityId: null }, name: country(j) }));
    const fits = (e: Entity) => (key === "1.5.3" ? e.excluded : key === "7.5" || key === "7.6" ? e.investment : true);
    return d.entities.filter(fits).map((e) => ({ target: { jurisdiction: null, entityId: e.id }, name: e.name }));
  }
  function Card({ election }: { election: ElectionKey }) {
    const def = definition(election), targets = targetsOf(election);
    const records = d.elections.filter((r) => r.election === election && (def.term !== "annual" || r.electionYear === year));
    const nameOf = (r: ElectionRecord) => targets.find((t) => sameTarget(t.target, r))?.name ?? (r.jurisdiction ? country(r.jurisdiction) : d.entities.find((e) => e.id === r.entityId)?.name);
    const open = targets.filter((t) => !current(election, t.target)).map((t) => {
      const why = refusal(election, d.elections.filter((r) => r.election === election && sameTarget(r, t.target)), year);
      return { ...t, why, text: why ?? (def.calculated ? change(effect(d, p, election, t.target)) : null) };
    });
    return (
      <article className="card two">
        <div>
          <h3 style={{ marginTop: 0 }}>{def.article} {def.name}</h3>
          <p>{def.note}</p>
          <p className="soft small">{def.scope === "entity" ? "회사마다" : "나라마다"} 고름 · {TERM[def.term]}</p>
        </div>
        <div className="stack">
          {records.map((r) => (
            <div key={`${r.id}-${r.revocationYear}`} className="choice">
              <b>{nameOf(r)}</b>
              <span className="soft small">{r.electionYear}년 선택{r.revocationYear ? `, ${r.revocationYear}년 취소` : def.term === "five" && year < revocableFrom(r) ? `, ${revocableFrom(r)}년부터 취소 가능` : ""}{inForce(r, year) && def.calculated && ` · 없으면 ${change(effect(d, p, election, r))}`}</span>
              {def.term !== "annual" && !r.revocationYear && year >= revocableFrom(r) && <ActionForm className="" plain action={revokeElection} submit={`${year}년부터 취소`}><input type="hidden" name="id" value={r.id} /></ActionForm>}
              <ActionForm className="" plain action={eraseElection} submit={r.revocationYear === year ? "취소 되돌리기" : "기록 지우기"}><input type="hidden" name="id" value={r.id} /></ActionForm>
            </div>
          ))}
          {targets.length === 0 ? <p className="soft">해당하는 회사가 없습니다.</p> : open.length > 0 && (
            <ActionForm key={records.length} action={makeElection} submit="고르기" plain>
              <input type="hidden" name="election" value={election} />
              <label className="field">{def.scope === "entity" ? "회사" : "국가"}
                <select name={def.scope === "entity" ? "entity" : "jurisdiction"} required defaultValue=""><option value="">선택</option>
                  {open.map((t) => <option key={t.name} value={t.target.jurisdiction ?? t.target.entityId!} disabled={t.why !== null}>{t.name}{t.text && ` (${t.text})`}</option>)}</select></label>
              {def.term !== "annual" && <label className="field">선택한 해<input name="year" inputMode="numeric" required defaultValue={year} /></label>}
            </ActionForm>
          )}
        </div>
      </article>
    );
  }
  function Elections() {
    const keys = ELECTION_KEYS.filter((k) => !HARBOURS.includes(k));
    return (
      <>
        <p>5년 유지하는 규정은 고른 해와 그다음 네 해 동안 취소할 수 없고, 취소하면 그해와 그다음 네 해 동안 다시 고를 수 없습니다. 이전 신고서에서 고른 규정은 그때의 연도로 입력합니다. 기록 지우기는 잘못 입력했을 때만 씁니다.</p>
        <h2>계산에 바로 반영하는 규정</h2>
        <div className="stack">{keys.filter((k) => definition(k).calculated).map((k) => <Card key={k} election={k} />)}</div>
        <h2>신고서에 쓸 기록만 남기는 규정</h2>
        <p>선택 여부와 연도만 기록합니다. 금액은 설명에 적힌 필라2 조정으로 <Link href="/group/adjustments?type=pillar2_adjustment">직접 입력</Link>해야 계산에 들어갑니다.</p>
        <div className="stack">{keys.filter((k) => !definition(k).calculated).map((k) => <Card key={k} election={k} />)}</div>
      </>
    );
  }
}
