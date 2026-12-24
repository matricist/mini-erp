/** Case studies: what the engine makes of a structure or a set of tags, and what changes with one fact. */
import { Fragment, type ReactNode, useMemo } from "react";
import { type Case, CASES, caseOf } from "../lib/cases.ts";
import { accountOf } from "../lib/accounts.ts";
import { codesOf, p2Code } from "../lib/erp/codes.ts";
import { bookFile } from "../lib/erp/files.ts";
import { resolve } from "../lib/erp/overlaps.ts";
import type { Book } from "../lib/erp/read.ts";
import { definition, type ElectionKey } from "../lib/pillar2/elections.ts";
import { type Run, run as engine } from "../lib/run.ts";
import { countryName, Current, Download, Footer, Head, href, money, percent, unitName, useResult } from "./parts.tsx";
import { ByCompany, ByJurisdiction } from "./Result.tsx";
import { Chart } from "./Structure.tsx";

const PARTS: [Case["part"], string, string][] = [["Structure", "Who owns whom", "Interests, control and rules that decide who pays."], ["Tags", "What an amount is", "Tags of the trial balance that change the income or the taxes, and which of them prevails."]];
const nothing = () => {};

export function Cases({ id, variant, back, open }: { id: string | undefined; variant: number; back: boolean; open: (b: Book) => void }) {
  const c = caseOf(id);
  return <main className="cases">
    <nav className="row trail" aria-label="Way back"><a href="#/">← Home</a>{c && <a href={href("cases")}>All cases</a>}{back && <a href={href("review")}>Open input</a>}</nav>
    {c ? <CasePage key={c.id} c={c} at={Math.min(Math.max(variant, 1), c.variants.length) - 1} open={open} /> : <List />}
    <Footer />
  </main>;
}

function List() {
  return <>
    <Head title="Case studies"><p>Small invented groups at the edges of the rules. Each case compares variants that differ in one fact. The engine calculates the figures when a page opens.</p></Head>
    {PARTS.map(([part, title, what]) => <section key={part}>
      <h2>{title}</h2><p className="soft">{what}</p>
      <ul className="card list">{CASES.filter((c) => c.part === part).map((c) => <li key={c.id}><a href={href(`cases/${c.id}`)}>{c.title}</a><p>{c.question}</p></li>)}</ul>
    </section>)}
    <p className="soft small part">The companies are invented. The rules of each jurisdiction are those of 2025 as this engine knows them, unless a variant says otherwise. This is not tax advice.</p>
  </>;
}

const million = (x: number) => ((Math.round(x) || 0) / 1e6).toLocaleString("en-US", { maximumFractionDigits: 4 });

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
/** What the variants are compared by. */
function figures(run: Run) {
  const r = { data: run.data!, result: run.result!, run }, p = r.result;
  const qdmtt = sum(p.qdmttTax), iir = sum(p.iir.flat()), utpr = sum(p.utpr.attribution.map((a) => a.tax)), topup = sum(p.topupTax) + qdmtt;
  const loss = p.groups.find((g) => g.netIncome < 0);
  return { topup, qdmtt, iir, utpr, free: topup - qdmtt - iir - utpr, loss, groups: p.groups, units: new Map(p.groups.filter((g) => Math.round(g.netIncome)).map((g) => [unitName(r, g.key), g.etr])) };
}

function CasePage({ c, at, open }: { c: Case; at: number; open: (b: Book) => void }) {
  const runs = useMemo(() => c.variants.map((v) => engine(v.book, { now: new Date() })), [c]), compared = useMemo(() => runs.map(figures), [runs]);
  const run = runs[at], book = c.variants[at].book, units = [...new Set(compared.flatMap((x) => [...x.units.keys()]))], place = CASES.indexOf(c), to = (i: number) => href(`cases/${c.id}`, { variant: i + 1 });
  /** Without income there is no ETR. What counts is the tax that the loss explains against the tax in the books (Article 4.1.5). */
  const losses = compared.some((x) => x.loss) ? compared.map((x) => ({ expected: x.loss && -x.loss.expected, booked: sum(x.groups.map((g) => g.enteAdded - g.tax)), later: sum(x.groups.map((g) => g.enteGenerated)) })) : null;
  const rate = (x: (typeof compared)[number], u: string) => (!x.units.has(u) ? "–" : x.units.get(u) === null ? "Loss" : percent(x.units.get(u)));
  const differs = !losses && units.some((u) => new Set(compared.map((x) => rate(x, u))).size > 1), moves = new Set(compared.map((x) => Math.round(x.topup))).size > 1;
  const charges: [string, (x: (typeof compared)[number]) => number][] = [["QDMTT", (x) => x.qdmtt], ["IIR", (x) => x.iir], ["UTPR", (x) => x.utpr], ["Nobody", (x) => x.free]];
  /** Tags change the income or the taxes. Who then pays the Top-up Tax is a matter of the structure. */
  const tags = c.part === "Tags", used = tags ? [] : charges.filter(([, of]) => compared.some((x) => Math.round(of(x))));
  /** One rule that charges all of it says the same as the Top-up Tax. */
  const total = tags || (moves && !(used.length === 1 && compared.every((x) => Math.round(used[0][1](x)) === Math.round(x.topup))));
  return <>
    <Head title={c.title}><p className="lead">{c.question}</p></Head>

    <h2>The situation</h2>
    <p className="facts">{c.facts}</p>

    <h2>What changes</h2>
    <p className="soft">{tags || moves ? "In million EUR." : `Assumed Top-up Tax: EUR ${million(compared[0].topup)} million.`}</p>
    <div className="scroll"><table className="variants"><thead><tr><th>Variant</th>{differs && <th className="n">ETR{units.length === 1 && ` ${units[0]}`}</th>}{losses && <><th className="n">15% of the GloBE Loss</th><th className="n">Deferred tax asset</th></>}{total && <th className="n">Top{"\u2011"}up Tax</th>}{losses && <th className="n">Carried forward</th>}{used.map(([k]) => <th key={k} className="n">{k}</th>)}</tr></thead><tbody>
      {compared.map((x, i) => <tr key={i} className={i === at ? "on" : undefined}><td><a href={to(i)} aria-current={i === at ? "true" : undefined}>{c.variants[i].label}</a></td>
        {differs && <td className="n">{units.filter((u) => units.length === 1 || x.units.has(u)).map((u) => <div key={u}>{units.length > 1 && <span className="soft">{u.split(": ").pop()} </span>}{rate(x, u)}</div>)}</td>}
        {losses && <><td className="n">{losses[i].expected === undefined ? "–" : million(losses[i].expected)}</td><td className="n">{million(losses[i].booked)}</td></>}{total && <td className="n">{million(x.topup)}</td>}{losses && <td className="n">{million(losses[i].later)}</td>}{used.map(([k, of]) => <td key={k} className="n">{Math.round(of(x)) ? million(of(x)) : "–"}</td>)}</tr>)}
    </tbody></table></div>

    <div className="two part">
      <section><h2>Why</h2>{c.why.map((t) => <p key={t}>{t}</p>)}</section>
      <section><h2>Worth a second look</h2>{c.look.map((t) => <p key={t}>{t}</p>)}{c.engine && <><h3 className="limit">What the engine leaves to you</h3><p>{c.engine}</p></>}</section>
    </div>

    <Current.Provider value={{ book, run, edit: nothing, hidden: new Set(), hide: nothing }}>
      <section className="chosen part" aria-labelledby="chosen">
        <div className="head"><div><p className="soft">Variant {at + 1} of {c.variants.length}</p><h2 id="chosen">{c.variants[at].label}</h2></div>
          <div className="row"><button type="button" onClick={() => open(book)}>Open in the engine</button><Download plain name={`pillar2-case-${c.id}-${at + 1}.xlsx`} make={() => bookFile(book)}>Download as input</Download></div></div>
        {tags && <Tagged run={run} book={book} />}
        {c.between && <><h3>Structure</h3><Chart /></>}
        {!tags && <><h3>Structure</h3><Chart /><Rules run={run} book={book} /><Payers /></>}
        {tags && !losses && <><ByJurisdiction /><p className="soft small">This table is in full EUR.</p></>}
        {tags && <details className="part"><summary>From the accounts to income and taxes, by company</summary><ByCompany /></details>}
      </section>
    </Current.Provider>

    <h2>Sources</h2>
    <ul>{c.sources.map((s) => <li key={s}>{s}</li>)}</ul>
    <nav className="next" aria-label="Other cases">
      {place > 0 ? <a href={href(`cases/${CASES[place - 1].id}`)}>← {CASES[place - 1].title}</a> : <a href={href("cases")}>← All cases</a>}
      {place < CASES.length - 1 ? <a href={href(`cases/${CASES[place + 1].id}`)}>{CASES[place + 1].title} →</a> : <a href={href("cases")}>All cases →</a>}
    </nav>
  </>;
}

/** Who pays, one charge in a row. The page of the result has the rest: what is brought forward, collected and carried forward. */
function Payers() {
  const { data: d, result: p } = useResult()!, place = (code: string) => countryName(d, code), shares = p.utpr.attribution.filter((a) => a.tax >= 0.5);
  const rows = p.payable.flatMap((x, i) => [...(x.qdmtt >= 0.5 ? [{ i, rule: "QDMTT", on: place(d.entities[i].jurisdiction), tax: x.qdmtt }] : []), ...p.iir[i].flatMap((v, j) => (v >= 0.5 ? [{ i, rule: "IIR", on: d.entities[j].name, tax: v }] : []))]);
  return <>
    <h2>Who pays</h2>
    {!rows.length && !shares.length && <p className="soft">Nobody pays Top-up Tax in this variant.</p>}
    {rows.length > 0 && <div className="scroll"><table className="variants"><thead><tr><th>Company</th><th>Rule</th><th>For the income of</th><th className="n">Million EUR</th></tr></thead><tbody>
      {rows.map((x, k) => <tr key={k}><td>{d.entities[x.i].name}<div className="soft small">{place(d.entities[x.i].jurisdiction)}</div></td><td>{x.rule}</td><td>{x.on}</td><td className="n">{million(x.tax)}</td></tr>)}
    </tbody></table></div>}
    {shares.length > 0 && <><h3>UTPR by jurisdiction</h3><div className="scroll"><table><thead><tr><th>Jurisdiction</th><th className="n">Share</th><th className="n">Million EUR</th></tr></thead><tbody>
      {shares.map((a) => <tr key={a.jurisdiction}><td>{place(a.jurisdiction)}<div className="soft small">{money(a.employees)} employees, tangible assets of {million(a.tangible)} million</div></td><td className="n">{percent(a.share)}</td><td className="n">{million(a.tax)}</td></tr>)}
    </tbody></table></div></>}
  </>;
}

/** The amounts that carry tags or miss one, and what the engine made of them. */
function Tagged({ run, book }: { run: Run; book: Book }) {
  const { open, settled } = run.review, names = new Map(run.data!.entities.map((e) => [e.code, e.name]));
  const rows = (book.balances ?? []).filter((r) => r.cells.code || open.some((o) => o.row === r.row));
  const rates = rows.some((r) => r.cells.rate !== null) && rows.every((r) => r.cells.base === null);
  const crossed = rows.some((r) => { const codes = codesOf(r.cells.code as string | null), { apply, clash } = resolve(codes, accountOf(String(r.cells.account))!.role); return !clash && apply.length < codes.length; });
  if (!rows.length) return <p className="note">No amount carries a tag in this variant.</p>;
  return <>
    <h3>Tags</h3>
    <div className="scroll"><table className="tagged"><thead><tr><th>Company</th><th>Account</th><th className="n">Amount</th><th>Tags</th><th className="n">{rates ? "Recorded at" : "Tag amount or rate"}</th><th>What the engine does</th></tr></thead><tbody>
      {rows.map((r) => {
        const x = r.cells, codes = codesOf(x.code as string | null), issue = open.find((o) => o.row === r.row)?.issue, notes = settled.find((o) => o.row === r.row)?.notes ?? [];
        const { apply, clash } = resolve(codes, accountOf(String(x.account))!.role), partner = x.partner ? names.get(String(x.partner)) : null;
        const chips: ReactNode = codes.map((t) => <span key={t} className={`tag ${clash ? "warn" : apply.includes(t) ? "ok" : "off"}`} title={p2Code(t)?.name}>{t}</span>);
        return <tr key={r.row}><td>{names.get(String(x.company))}</td><td>{x.name}{partner && <div className="soft small">with {partner}</div>}</td><td className="n">{money(Number(x.closing) - Number(x.opening ?? 0))}</td>
          <td><div className="row tags">{codes.length ? chips : <span className="soft">None</span>}</div></td><td className="n">{x.base !== null ? money(Number(x.base)) : x.rate !== null ? `${x.rate}%` : "–"}</td>
          <td>{issue ? <><b>To review.</b> {issue}</> : notes.length ? notes.map((n) => <div key={n}>{n}</div>) : apply.map((t) => <div key={t}>{t} {p2Code(t)?.name} counts</div>)}</td></tr>;
      })}
    </tbody></table></div>
    <p className="soft small">Amounts are in full EUR, debit is positive.{rates && " The rate is the one the deferred tax was recorded at, so that the engine can bring the amount to 15%."}{crossed && " A tag crossed out gives way to another one on the same amount."}</p>
  </>;
}

function Rules({ run, book }: { run: Run; book: Book }) {
  const d = run.data!, here = [...new Set(d.entities.map((e) => e.jurisdiction))];
  return <dl className="pairs rules">
    {here.map((j) => { const r = d.rules.find((x) => x.jurisdiction === j), on = [r?.iir && (r.domesticIir ? "IIR (also for domestic companies)" : "IIR"), r?.qutpr && "UTPR", r?.qdmtt && "QDMTT"].filter(Boolean); return <Fragment key={j}><dt>Rules in {countryName(d, j)}</dt><dd>{on.join(", ") || "None"}</dd></Fragment>; })}
    {(book.elections ?? []).map((e) => <Fragment key={e.row}><dt>Election{e.cells.country && `, ${countryName(d, String(e.cells.country))}`}</dt><dd>{definition(e.cells.election as ElectionKey).name} ({definition(e.cells.election as ElectionKey).article})</dd></Fragment>)}
  </dl>;
}
