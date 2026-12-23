/** The calculation, from the accounts of each company to who pays. */
import { Fragment, type ReactNode } from "react";
import { ADJUSTMENTS } from "../lib/pillar2/items.ts";
import { taxDue } from "../lib/pillar2/calculate.ts";
import { countryName, Head, href, money, NotYet, percent, unitName, useResult } from "./parts.tsx";

export function Result() {
  const r = useResult();
  if (!r) return <NotYet title="Calculation" />;
  const { data: d, result: p, run } = r, sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0), out = run.review.held;
  return <>
    <Head title="Calculation"><p className="soft">{d.settings.name}, {d.fiscalYear.year}. Amounts in {d.settings.currency}.</p></Head>
    {out.length > 0 && <div className="note bad"><p>The trial balance of {out.map((h) => h.name ?? h.company).join(", ")} is not in these figures. <a href={href("review")}>See why</a></p></div>}
    {run.review.open.length > 0 && <div className="note"><p>{run.review.open.length} {run.review.open.length === 1 ? "amount is" : "amounts are"} included on an assumption. <a href={href("review")}>Decide on them</a></p></div>}
    {!d.yearInputs.inScope && <div className="note"><p>The settings say that the GloBE Rules do not apply to this year, so no tax is due.</p></div>}
    <dl className="figures part">
      <div><dt>Top-up Tax of the group</dt><dd>{money(taxDue(p))}</dd></div>
      <div><dt>QDMTT</dt><dd>{money(sum(p.qdmttTax))}</dd></div>
      <div><dt>IIR</dt><dd>{money(sum(p.iir.flat()))}</dd></div>
      <div><dt>UTPR</dt><dd>{money(p.utpr.total)}</dd></div>
    </dl>

    <ByJurisdiction />
    <WhoPays />
    <ByCompany />
    <NextYear />
  </>;
}

/** From income and taxes to the Top-up Tax, for each calculation. */
export function ByJurisdiction() {
  const r = useResult()!, { data: d, result: p } = r, safe = p.tests.filter((t) => t.tcsh.applied || t.deMinimis.applied);
  return <>
    <h2>By jurisdiction</h2>
    <div className="scroll"><table className="pin fit"><thead><tr><th>Jurisdiction</th><th className="n">Net GloBE Income</th><th className="n">Adjusted Covered Taxes</th><th className="n">ETR</th><th className="n">Substance exclusion</th><th className="n">Excess Profit</th><th className="n">Top-up Tax Percentage</th><th className="n">Additional Current Top-up Tax</th><th className="n">QDMTT</th><th className="n">Top-up Tax</th></tr></thead><tbody>
      {p.groups.map((g) => <tr key={g.key}><td>{unitName(r, g.key)}</td><td className="n">{money(g.netIncome)}</td><td className="n">{money(g.tax)}</td><td className="n strong">{percent(g.etr)}</td><td className="n">{money(g.sbie)}</td><td className="n">{money(g.excessProfit)}</td><td className="n">{percent(g.rate)}</td><td className="n">{money(g.actt)}</td><td className="n">{money(g.qdmtt)}</td><td className="n strong">{money(g.topup)}</td></tr>)}
      {safe.map((t) => <tr key={t.key}><td>{countryName(d, t.jurisdiction)}{t.jv !== null && `, JV Group: ${d.entities[t.jv].name}`}</td><td colSpan={9} className="soft">{t.tcsh.applied ? "Transitional CbCR Safe Harbour" : "De minimis exclusion"} applied, so the Top-up Tax is zero</td></tr>)}
    </tbody></table></div>
  </>;
}

/** Who is charged under which rule. */
export function WhoPays() {
  const { data: d, result: p } = useResult()!, jurisdictions = p.utpr.attribution;
  return <>
    <h2>Who pays</h2>
    {p.payable.some((x) => x.qdmtt + x.iir >= 0.5) ? <div className="scroll"><table><thead><tr><th>Company</th><th>Jurisdiction</th><th className="n">QDMTT</th><th className="n">IIR</th><th>IIR on the income of</th></tr></thead><tbody>
      {p.payable.map((x, i) => (x.qdmtt + x.iir >= 0.5 ? <tr key={x.entityId}><td>{d.entities[i].name}</td><td>{d.entities[i].jurisdiction}</td><td className="n">{money(x.qdmtt)}</td><td className="n">{money(x.iir)}</td><td>{p.iir[i].map((v, j) => (v >= 0.5 ? <div key={j}>{d.entities[j].name} {money(v)}</div> : null))}</td></tr> : null))}
    </tbody></table></div> : <p className="soft">No company pays under a QDMTT or an IIR.</p>}
    {jurisdictions.some((a) => a.tax || a.before) && <><h2>UTPR by jurisdiction</h2>
      <div className="scroll"><table><thead><tr><th>Jurisdiction</th><th className="n">Employees</th><th className="n">Tangible assets</th><th className="n">UTPR Percentage</th><th className="n">Attributed</th><th className="n">Brought forward</th><th className="n">Collected</th><th className="n">Carried forward</th></tr></thead><tbody>
        {jurisdictions.map((a) => <tr key={a.jurisdiction}><td>{countryName(d, a.jurisdiction)}</td><td className="n">{money(a.employees)}</td><td className="n">{money(a.tangible)}</td><td className="n">{percent(a.share)}</td><td className="n">{money(a.tax)}</td><td className="n">{money(a.before)}</td><td className="n">{money(a.cash)}</td><td className="n">{money(a.after)}</td></tr>)}
      </tbody></table></div></>}
  </>;
}

export function ByCompany() {
  const { data: d, result: p } = useResult()!, of = (i: number) => p.base.get(d.entities[i].id)!;
  const shown = d.entities.flatMap((_, i) => (p.structure.groupKey[i] ? [i] : []));
  const row = (label: ReactNode, value: (i: number) => number, sum = false) => <tr className={sum ? "sum" : undefined}><td>{label}</td>{shown.map((i) => <td key={i} className="n">{value(i) ? money(value(i)) : "–"}</td>)}</tr>;
  const items = (group: string) => ADJUSTMENTS.filter((a) => a.group === group && shown.some((i) => Math.round(of(i).items[a.code]))).map((a) => <Fragment key={a.code}>{row(<>{a.name} <span className="soft small">{a.article} · {a.code}</span></>, (i) => of(i).items[a.code])}</Fragment>);
  const section = (t: string) => <tr className="section"><td>{t}</td><td colSpan={shown.length} /></tr>;
  return <>
    <h2>By company</h2>
    <p className="soft">From the accounts to GloBE Income and Covered Taxes, item by item as in the return.</p>
    <div className="scroll"><table className="pin long"><thead><tr><th>{d.settings.currency}</th>{shown.map((i) => <th key={i} className="n">{d.entities[i].name}</th>)}</tr></thead><tbody>
      {section("GloBE Income or Loss")}
      {row("Financial Accounting Net Income or Loss", (i) => of(i).fanil)}{items("income")}
      {row("Income of a Permanent Establishment moved (3.4)", (i) => of(i).transferred)}
      {row("GloBE Income or Loss", (i) => of(i).income, true)}
      {section("Total Deferred Tax Adjustment Amount")}
      {row("Deferred tax expense", (i) => of(i).deferredExpense)}{items("deferred")}{row("Recast at the Minimum Rate (4.4.1)", (i) => of(i).recast)}
      {row("Total Deferred Tax Adjustment Amount", (i) => of(i).deferred, true)}
      {section("Adjusted Covered Taxes")}
      {row("Current tax expense", (i) => of(i).currentTax)}{row("Covered Taxes allocated between companies (4.3)", (i) => of(i).allocated)}{items("tax")}
      {row("Adjusted Covered Taxes", (i) => of(i).covered, true)}
      {section("Substance-based Income Exclusion")}
      {row("Eligible Payroll Costs", (i) => of(i).payroll)}{row("Eligible Tangible Assets", (i) => of(i).tangible)}{row("Exclusion", (i) => of(i).sbie, true)}
    </tbody></table></div>
  </>;
}

function NextYear() {
  const { data: d, run } = useResult()!, n = run.next;
  if (!n) return null;
  const movements = n.movements.filter((m) => m.item !== "–");
  return <>
    <h2>For next year</h2>
    <p className="soft">The engine does not remember anything. The ERP has to keep these balances and give them back as next year's input. The file is under <a href={href("return")}>Return and files</a>.</p>
    {n.balances.length + movements.length ? <div className="scroll"><table><thead><tr><th>Item</th><th>Jurisdiction</th><th className="n">{d.settings.currency}</th></tr></thead><tbody>
      {movements.map((m, k) => <tr key={k}><td>{m.name}</td><td>{countryName(d, m.jurisdiction)}{m.company && `, ${m.company}`}</td><td className="n">{money(m.amount)}</td></tr>)}
      {n.balances.map((m, k) => <tr key={`b${k}`} className="sum"><td>{m.item} {m.name}, at the end of the year</td><td>{countryName(d, m.jurisdiction)}{m.company && `, ${m.company}`}</td><td className="n">{money(m.amount)}</td></tr>)}
    </tbody></table></div> : <p>No balance is carried forward from this year.</p>}
  </>;
}
