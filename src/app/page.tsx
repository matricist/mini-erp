import Link from "next/link";
import { eventType } from "../lib/events/rules.ts";
import { INDIVIDUAL_STARTER, MODULES, modulesFor } from "../lib/events/types.ts";
import { startCompany, startSample } from "./actions.ts";
import { alone, companyPath, currentYear, entries, events, modulesOf, pending, started, yearData, years } from "./data.ts";
import { ActionForm } from "./forms.tsx";
import { startSole, startSoleSample } from "./tax-actions.ts";
import { IndustryField, RegimeField } from "./tax-fields.tsx";
import { YearSwitcher } from "./shell-nav.tsx";

/** The first screen: straight into the modules of a company, its closing, or the group. */
export default async function Home({ searchParams }: { searchParams: Promise<{ company?: string }> }) {
  if (!(await started())) return <Start />;
  const [year, d, counts, solo, q] = [await currentYear(), await yearData(), await pending(), await alone(), await searchParams];
  const c = d.entities.find((e) => e.code === q.company) ?? d.entities[0], base = companyPath(c), n = counts.get(c.id)!;
  const waiting = await events("and b.entity_id = $2 and b.status = 'needs_judgement'", [c.id]);
  const on = await modulesOf(c.id);
  const open = [...counts.values()].reduce((s, x) => s + x.pillar2, 0);
  const empty = (await entries("and j.entity_id = $2", [c.id])).length === 0;
  const books: [href: string, name: string, note: string, warn?: string | false][] = [
    ["inbox", "판단 필요", "정보가 모자라 회계가 답할 거래", n.judgement > 0 && `${n.judgement}건`],
    ["journals", "전표", "자동 전표 확인과 직접 입력", n.approval > 0 && `승인 대기 ${n.approval}건`],
    ["trial-balance", "시산표", "계정별 기초, 변동, 잔액"],
    ["statements", "별도재무제표", "재무상태표와 포괄손익계산서"],
  ];
  return (
    <main className="choose">
      <h1>{d.settings.name}</h1>
      <p className="soft">{year}년{solo ? ` · ${c.currency}` : " · 회사를 고르고 모듈로 들어갑니다. 연결과 필라2는 그룹에서 합니다."}</p>
      {(await years()).length > 1 && <div style={{ maxWidth: 160, marginBottom: 12 }}><YearSwitcher years={(await years()).map((y) => y.year)} current={year} /></div>}
      {!solo && <nav className="tabs companies" aria-label="회사">{d.entities.map((e) => {
        const k = counts.get(e.id)!.judgement + counts.get(e.id)!.approval;
        return <Link key={e.id} href={`/?company=${encodeURIComponent(e.code)}`} aria-current={e.id === c.id ? "page" : undefined}>{e.name}{k > 0 && <span className="count" title="판단과 승인을 기다리는 거래">{k}</span>}</Link>;
      })}</nav>}
      {empty && <p className="note ok">처음이라면 <Link href={`${base}/journals/new?opening=1`}>기초잔액</Link>부터 입력하세요. 새로 만든 회사라 잔액이 없으면 바로 거래를 입력해도 됩니다.</p>}
      <h2>모듈 <Link className="small" href={`${base}/modules`}>켜고 끄기</Link></h2>
      {on.length === 0 && <p className="card">켜 둔 모듈이 없습니다. 전표를 직접 입력해 결산할 수 있습니다.</p>}
      <div className="picks">{on.map((m) => {
        const k = waiting.filter((e) => eventType(e.type).module === m).length;
        return (
          <Link className="pick" key={m} href={`${base}/${MODULES[m].path ?? `events?module=${m}`}`}>
            <b>{MODULES[m].name}</b><span>{MODULES[m].note}</span>
            {k > 0 && <span className="tag warn">판단 필요 {k}건</span>}
          </Link>
        );
      })}</div>
      <h2>회계와 결산 <Link className="small" href={solo ? `${base}/settings` : "/group/settings?tab=years"}>연도 마감</Link></h2>
      <div className="picks">{books.map(([href, name, note, warn]) => (
        <Link className="pick" key={href} href={`${base}/${href}`}><b>{name}</b><span>{note}</span>{warn && <span className="tag warn">{warn}</span>}</Link>
      ))}</div>
      {solo ? <p className="small" style={{ marginTop: 24 }}><Link href={`${base}/settings`}>회계 기준과 회사 추가</Link></p> : (
        <>
          <h2>그룹</h2>
          <Link className="pick" href="/group"><b>연결과 필라2</b><span>연결재무제표, 필라2 계산과 판단, 지분·환율·국가별 제도</span>{open > 0 && <span className="tag warn">필라2 판단 {open}건</span>}</Link>
        </>
      )}
      <p className="soft small" style={{ marginTop: 24 }}>학습용입니다. 실제 결산이나 신고에 쓰지 마세요.</p>
    </main>
  );
}

function Start() {
  return (
    <main className="choose">
      <h1>어떻게 시작할까요?</h1>
      <div className="two" style={{ marginTop: 20 }}>
        <section className="card">
          <h2 style={{ marginTop: 0 }}>개인사업자로 시작</h2>
          <p className="soft">매출과 매입, 급여를 입력하면 전표와 재무제표, 부가가치세·원천세·종합소득세 신고 금액까지 나옵니다.</p>
          <ActionForm action={startSole} submit="시작하기">
            <label className="field full">상호<input name="name" required /></label>
            <label className="field">연도<input name="year" required inputMode="numeric" defaultValue={new Date().getFullYear()} /></label>
            <RegimeField /><IndustryField />
            <label className="field">작년 매출 (올해 개업했으면 비움)<input name="priorSales" inputMode="decimal" /></label>
            <div className="full checks"><label><input type="checkbox" name="consumer" />주로 소비자에게 판매 (카드매출 세액공제)</label></div>
            <div className="full"><div className="soft small">쓸 모듈 (나중에 바꿀 수 있습니다)</div><div className="checks" style={{ marginTop: 6 }}>{modulesFor("individual").map((k) => (
              <label key={k}><input type="checkbox" name="module" value={k} defaultChecked={INDIVIDUAL_STARTER.has(k)} />{MODULES[k].name}</label>
            ))}</div></div>
          </ActionForm>
        </section>
        <section className="card">
          <h2 style={{ marginTop: 0 }}>법인 하나로 시작</h2>
          <p className="soft">거래를 입력해 전표, 시산표, 별도재무제표까지 만듭니다. 회사가 늘면 그때 그룹으로 넓힐 수 있습니다.</p>
          <ActionForm action={startCompany} submit="시작하기">
            <label className="field full">회사명<input name="name" required /></label>
            <label className="field">회계연도 (1월~12월)<input name="year" required inputMode="numeric" defaultValue={new Date().getFullYear()} /></label>
            <label className="field">통화<input name="currency" required maxLength={3} defaultValue="KRW" /></label>
            <label className="field">소재지국<input name="jurisdiction" required maxLength={2} defaultValue="KR" /></label>
            <div className="full"><div className="soft small">쓸 모듈 (나중에 바꿀 수 있습니다)</div><div className="checks" style={{ marginTop: 6 }}>{modulesFor("corporation").map((k) => (
              <label key={k}><input type="checkbox" name="module" value={k} defaultChecked={MODULES[k].starter} />{MODULES[k].name}</label>
            ))}</div></div>
          </ActionForm>
        </section>
        <section className="card">
          <h2 style={{ marginTop: 0 }}>샘플 그룹 둘러보기</h2>
          <p className="soft">일곱 회사의 한 해 거래로 연결재무제표와 필라2(글로벌최저한세) 계산까지 봅니다. 회사와 금액은 모두 가정한 값입니다.</p>
          <ActionForm action={startSample} submit="샘플 그룹 불러오기" plain className="" />
        </section>
        <section className="card">
          <h2 style={{ marginTop: 0 }}>샘플 분식집 둘러보기</h2>
          <p className="soft">개인사업자 한 곳의 한 해 거래로 부가가치세, 원천세, 종합소득세 신고 금액까지 봅니다. 상호와 금액은 모두 가정한 값입니다.</p>
          <ActionForm action={startSoleSample} submit="샘플 분식집 불러오기" plain className="" />
        </section>
      </div>
    </main>
  );
}
