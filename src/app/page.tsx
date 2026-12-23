import Link from "next/link";
import { eventType } from "../lib/events/rules.ts";
import { PRESETS } from "../lib/erp/presets.ts";
import { MODULE_KEYS, MODULES } from "../lib/events/types.ts";
import { startCompany, startSample } from "./actions.ts";
import { alone, companyPath, currentYear, entries, events, fromErp, modulesOf, pending, reviewCount, started, yearData, years } from "./data.ts";
import { startErp, startErpSample } from "./erp-actions.ts";
import { ActionForm } from "./forms.tsx";
import { YearSwitcher } from "./shell-nav.tsx";

/** The first screen: straight into the modules of a company, its closing, or the group. */
export default async function Home({ searchParams }: { searchParams: Promise<{ company?: string }> }) {
  if (!(await started())) return <Start />;
  const [year, d, counts, solo, q] = [await currentYear(), await yearData(), await pending(), await alone(), await searchParams];
  const c = d.entities.find((e) => e.code === q.company) ?? d.entities[0], base = companyPath(c), n = counts.get(c.id)!;
  const waiting = await events("and b.entity_id = $2 and b.status = 'needs_judgement'", [c.id]);
  const on = await modulesOf(c.id);
  const erp = await fromErp(), review = await reviewCount();
  const open = [...counts.values()].reduce((s, x) => s + x.pillar2, 0);
  const empty = (await entries("and j.entity_id = $2", [c.id])).length === 0;
  const books: [href: string, name: string, note: string, warn?: string | false][] = [
    ["inbox", "판단 필요", erp ? "인터페이스에 맞지 않는 전표와 답할 거래" : "정보가 모자라 회계가 답할 거래", n.judgement + n.review > 0 && `${n.judgement + n.review}건`],
    ["journals", "전표", "자동 전표 확인과 직접 입력", n.approval > 0 && `승인 대기 ${n.approval}건`],
    ["trial-balance", "시산표", "계정별 기초, 변동, 잔액"],
    ["statements", "별도재무제표", "재무상태표와 포괄손익계산서"],
  ];
  return (
    <main className="choose">
      <h1>{d.settings.name}</h1>
      <p className="soft">{year}년{solo ? ` · ${c.currency}` : " · 회사 장부는 회사를 골라 보고, 연결과 필라2는 그룹에서 합니다."}</p>
      {(await years()).length > 1 && <div style={{ maxWidth: 160, marginBottom: 12 }}><YearSwitcher years={(await years()).map((y) => y.year)} current={year} /></div>}
      <div className="picks" style={{ marginBottom: 28 }}>
        <Link className="pick" href="/erp"><b>ERP 연동</b><span>전표 가져오기, 계정 매핑, 추가세액 전표 돌려보내기</span>{review > 0 && <span className="tag warn">검토 필요 {review}건</span>}</Link>
        {!solo && <Link className="pick" href="/group"><b>연결과 필라2</b><span>연결재무제표, 필라2 계산과 판단, 신고서</span>{open > 0 && <span className="tag warn">필라2 판단 {open}건</span>}</Link>}
      </div>
      {!solo && <nav className="tabs companies" aria-label="회사">{d.entities.map((e) => {
        const k = counts.get(e.id)!.judgement + counts.get(e.id)!.approval + counts.get(e.id)!.review;
        return <Link key={e.id} href={`/?company=${encodeURIComponent(e.code)}`} aria-current={e.id === c.id ? "page" : undefined}>{e.name}{k > 0 && <span className="count" title="판단과 승인을 기다리는 거래">{k}</span>}</Link>;
      })}</nav>}
      {empty && !erp && <p className="note ok">처음이라면 <Link href={`${base}/journals/new?opening=1`}>기초잔액</Link>부터 입력하세요. 새로 만든 회사라 잔액이 없으면 바로 거래를 입력해도 됩니다.</p>}
      {(on.length > 0 || !erp) && <h2>모듈 <Link className="small" href={`${base}/modules`}>켜고 끄기</Link></h2>}
      {on.length === 0 && !erp && <p className="card">켜 둔 모듈이 없습니다. 전표를 직접 입력해 결산할 수 있습니다.</p>}
      <div className="picks">{on.map((m) => {
        const k = waiting.filter((e) => eventType(e.type).module === m).length;
        return (
          <Link className="pick" key={m} href={`${base}/${`events?module=${m}`}`}>
            <b>{MODULES[m].name}</b><span>{MODULES[m].note}</span>
            {k > 0 && <span className="tag warn">판단 필요 {k}건</span>}
          </Link>
        );
      })}</div>
      <h2>회계와 결산 <Link className="small" href={solo ? `${base}/settings` : "/group/settings?tab=years"}>연도 마감</Link></h2>
      <div className="picks">{books.map(([href, name, note, warn]) => (
        <Link className="pick" key={href} href={`${base}/${href}`}><b>{name}</b><span>{note}</span>{warn && <span className="tag warn">{warn}</span>}</Link>
      ))}</div>
      {solo && <p className="small" style={{ marginTop: 24 }}><Link href={`${base}/settings`}>회계 기준과 회사 추가</Link></p>}
      <p className="soft small" style={{ marginTop: 24 }}>학습용입니다. 실제 결산이나 신고에 쓰지 마세요.</p>
    </main>
  );
}

function Start() {
  const year = new Date().getFullYear();
  return (
    <main className="choose">
      <h1>필라2 계산을 어떻게 시작할까요?</h1>
      <p className="soft">쓰고 있는 ERP의 전표를 가져와 글로벌최저한세를 계산하고, 추가세액 전표와 신고서를 내보냅니다.</p>
      <div className="two" style={{ marginTop: 20 }}>
        <section className="card">
          <h2 style={{ marginTop: 0 }}>연동 샘플 둘러보기</h2>
          <p className="soft">일곱 회사의 2025년 전표를 SAP에서 뽑은 것처럼 만든 파일로 시작합니다. 인터페이스에 맞지 않는 전표도 일부러 섞어 두었습니다. 회사와 금액은 모두 가정한 값입니다.</p>
          <ActionForm action={startErpSample} submit="연동 샘플 불러오기" className="" />
        </section>
        <section className="card">
          <h2 style={{ marginTop: 0 }}>내 ERP 자료로 시작</h2>
          <p className="soft">회사 시트가 든 파일을 올립니다. 원장과 시산표는 나중에 올려도 되고, 열 이름과 태그 값이 회사마다 다르면 시작한 뒤 이름 연결에서 이어 줍니다. <a href="/erp/template" download>양식 내려받기</a></p>
          <ActionForm action={startErp} submit="파일로 시작">
            <label className="field full">파일 (.xlsx, .csv)<input type="file" name="file" accept=".xlsx,.csv,.txt" required /></label>
            <label className="field full">그룹 이름<input name="name" required /></label>
            <label className="field">회계연도 (1월~12월)<input name="year" required inputMode="numeric" defaultValue={year - 1} /></label>
            <label className="field">연결재무제표 통화<input name="currency" required maxLength={3} defaultValue="KRW" /></label>
            <label className="field">파일의 열 이름<select name="preset" defaultValue=""><option value="">인터페이스 이름 (양식)</option>{Object.entries(PRESETS).map(([k, p]) => <option key={k} value={k}>{p.name}</option>)}</select></label>
            <label className="field">원장 구분 (여럿일 때만)<input name="ledger" maxLength={20} /></label>
          </ActionForm>
        </section>
      </div>
      <details style={{ marginTop: 24 }}><summary>ERP 없이 시작</summary>
        <div className="two">
          <section className="card">
            <h2 style={{ marginTop: 0 }}>거래를 직접 입력하는 샘플 그룹</h2>
            <p className="soft">같은 일곱 회사의 거래를 이 도구의 모듈에 입력한 샘플입니다. 거래 한 건이 전표와 필라2로 이어지는 과정을 봅니다.</p>
            <ActionForm action={startSample} submit="샘플 그룹 불러오기" plain className="" />
          </section>
          <section className="card">
            <h2 style={{ marginTop: 0 }}>회사 하나로 시작</h2>
            <p className="soft">거래를 입력해 전표, 시산표, 별도재무제표까지 만듭니다. 회사가 늘면 그때 그룹으로 넓힐 수 있습니다.</p>
            <ActionForm action={startCompany} submit="시작하기" plain>
              <label className="field full">회사명<input name="name" required /></label>
              <label className="field">회계연도 (1월~12월)<input name="year" required inputMode="numeric" defaultValue={year} /></label>
              <label className="field">통화<input name="currency" required maxLength={3} defaultValue="KRW" /></label>
              <label className="field">소재지국<input name="jurisdiction" required maxLength={2} defaultValue="KR" /></label>
              <div className="full"><div className="soft small">쓸 모듈 (나중에 바꿀 수 있습니다)</div><div className="checks" style={{ marginTop: 6 }}>{MODULE_KEYS.map((k) => (
                <label key={k}><input type="checkbox" name="module" value={k} defaultChecked={MODULES[k].starter} />{MODULES[k].name}</label>
              ))}</div></div>
            </ActionForm>
          </section>
        </div>
      </details>
      <p className="soft small" style={{ marginTop: 24 }}>학습용입니다. 실제 결산이나 신고에 쓰지 마세요.</p>
    </main>
  );
}
