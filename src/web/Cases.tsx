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
import { countryName, Current, Download, Footer, Head, href, money, percent, unitName } from "./parts.tsx";
import { ByCompany, ByJurisdiction, WhoPays } from "./Result.tsx";
import { Chart, Interests } from "./Structure.tsx";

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
    <Head title="Case studies"><p>Small invented groups that show how the rules behave at their edges. Each case compares a few variants that differ in one fact. The engine calculates the figures in the tables when a page opens. None of them are stored.</p></Head>
    {PARTS.map(([part, title, what]) => <section key={part}>
      <h2>{title}</h2><p className="soft">{what}</p>
      <ul className="card list">{CASES.filter((c) => c.part === part).map((c) => <li key={c.id}><a href={href(`cases/${c.id}`)}>{c.title}</a><p>{c.question}</p></li>)}</ul>
    </section>)}
    <p className="soft small part">The companies are invented. The rules of each jurisdiction are those of 2025 as this engine knows them, unless a variant says otherwise. This is not tax advice.</p>
  </>;
}

/** What the variants are compared by. */
function figures(run: Run) {
  const r = { data: run.data!, result: run.result!, run }, p = r.result, sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  const qdmtt = sum(p.qdmttTax), iir = sum(p.iir.flat()), utpr = sum(p.utpr.attribution.map((a) => a.tax)), topup = sum(p.topupTax) + qdmtt;
  return { topup, qdmtt, iir, utpr, free: topup - qdmtt - iir - utpr, units: new Map(p.groups.filter((g) => Math.round(g.netIncome)).map((g) => [unitName(r, g.key), g.etr])) };
}

function CasePage({ c, at, open }: { c: Case; at: number; open: (b: Book) => void }) {
  const runs = useMemo(() => c.variants.map((v) => engine(v.book, { now: new Date() })), [c]), compared = useMemo(() => runs.map(figures), [runs]);
  const run = runs[at], book = c.variants[at].book, units = [...new Set(compared.flatMap((x) => [...x.units.keys()]))], place = CASES.indexOf(c), to = (i: number) => href(`cases/${c.id}`, { variant: i + 1 });
  const some = (k: "qdmtt" | "utpr" | "free") => compared.some((x) => Math.round(x[k]));
  return <>
    <Head title={c.title}><p className="lead">{c.question}</p><p>{c.facts}</p></Head>

    <h2>What changes</h2>
    <p className="soft">Amounts in EUR. Choose a variant to see it below.</p>
    <div className="scroll"><table className="variants"><thead><tr><th>Variant</th>{units.map((u) => <th key={u} className="n">ETR {u}</th>)}<th className="n">Top-up Tax</th>{some("qdmtt") && <th className="n">QDMTT</th>}<th className="n">IIR</th>{some("utpr") && <th className="n">UTPR</th>}{some("free") && <th className="n">Charged to nobody</th>}</tr></thead><tbody>
      {compared.map((x, i) => <tr key={i} className={i === at ? "on" : undefined}><td><a href={to(i)} aria-current={i === at ? "true" : undefined}>{c.variants[i].label}</a></td>
        {units.map((u) => <td key={u} className="n">{!x.units.has(u) ? "–" : x.units.get(u) === null ? "Loss" : percent(x.units.get(u))}</td>)}
        <td className="n">{money(x.topup)}</td>{some("qdmtt") && <td className="n">{money(x.qdmtt)}</td>}<td className="n">{money(x.iir)}</td>{some("utpr") && <td className="n">{money(x.utpr)}</td>}{some("free") && <td className="n">{money(x.free)}</td>}</tr>)}
    </tbody></table></div>

    <div className="two part">
      <section><h2>Why</h2>{c.why.map((t) => <p key={t}>{t}</p>)}</section>
      <section><h2>Worth a second look</h2>{c.look.map((t) => <p key={t}>{t}</p>)}{c.engine && <><h3 className="limit">What the engine leaves to you</h3><p>{c.engine}</p></>}</section>
    </div>

    <Current.Provider value={{ book, run, edit: nothing, hidden: new Set(), hide: nothing }}>
      <section className="chosen part" aria-labelledby="chosen">
        <div className="head"><div><p className="soft">Variant {at + 1} of {c.variants.length}</p><h2 id="chosen">{c.variants[at].label}</h2></div>
          <div className="row"><button type="button" onClick={() => open(book)}>Open in the engine</button><Download plain name={`pillar2-case-${c.id}-${at + 1}.xlsx`} make={() => bookFile(book)}>Download as input</Download></div></div>
        {c.part === "Tags" && <Tagged run={run} book={book} />}
        <h3>Structure</h3>
        <Chart />
        <Interests />
        <Rules run={run} book={book} />
        {c.part === "Tags" && <ByJurisdiction />}
        <WhoPays />
        {c.part === "Tags" && <details className="part"><summary>From the accounts to income and taxes, by company</summary><ByCompany /></details>}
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

/** The amounts that carry tags or miss one, and what the engine made of them. */
function Tagged({ run, book }: { run: Run; book: Book }) {
  const { open, settled } = run.review, names = new Map(run.data!.entities.map((e) => [e.code, e.name]));
  const rows = (book.balances ?? []).filter((r) => r.cells.code || open.some((o) => o.row === r.row));
  if (!rows.length) return <p className="note">No amount carries a tag in this variant.</p>;
  return <>
    <h3>Tags</h3>
    <div className="scroll"><table className="tagged"><thead><tr><th>Company</th><th>Account</th><th className="n">Amount</th><th>Tags</th><th className="n">Tag amount or rate</th><th>What the engine does</th></tr></thead><tbody>
      {rows.map((r) => {
        const x = r.cells, codes = codesOf(x.code as string | null), issue = open.find((o) => o.row === r.row)?.issue, notes = settled.find((o) => o.row === r.row)?.notes ?? [];
        const { apply, clash } = resolve(codes, accountOf(String(x.account))!.role), partner = x.partner ? names.get(String(x.partner)) : null;
        const chips: ReactNode = codes.map((t) => <span key={t} className={`tag ${clash ? "warn" : apply.includes(t) ? "ok" : "off"}`} title={p2Code(t)?.name}>{t}</span>);
        return <tr key={r.row}><td>{names.get(String(x.company))}</td><td>{x.name}{partner && <div className="soft small">with {partner}</div>}</td><td className="n">{money(Number(x.closing) - Number(x.opening ?? 0))}</td>
          <td><div className="row tags">{codes.length ? chips : <span className="soft">None</span>}</div></td><td className="n">{x.base !== null ? money(Number(x.base)) : x.rate !== null ? `${x.rate}%` : "–"}</td>
          <td>{issue ? <><b>To review.</b> {issue}</> : notes.length ? notes.map((n) => <div key={n}>{n}</div>) : apply.map((t) => <div key={t}>{t} {p2Code(t)?.name} counts</div>)}</td></tr>;
      })}
    </tbody></table></div>
    <p className="soft small">Debit is positive. A tag crossed out gives way to another one on the same amount.</p>
  </>;
}

function Rules({ run, book }: { run: Run; book: Book }) {
  const d = run.data!, here = [...new Set(d.entities.map((e) => e.jurisdiction))];
  return <dl className="pairs rules">
    {here.map((j) => { const r = d.rules.find((x) => x.jurisdiction === j), on = [r?.iir && "IIR", r?.qutpr && "UTPR", r?.qdmtt && "QDMTT"].filter(Boolean); return <Fragment key={j}><dt>Rules in {countryName(d, j)}</dt><dd>{on.join(", ") || "None"}</dd></Fragment>; })}
    {(book.elections ?? []).map((e) => <Fragment key={e.row}><dt>Election{e.cells.country && `, ${countryName(d, String(e.cells.country))}`}</dt><dd>{definition(e.cells.election as ElectionKey).name} ({definition(e.cells.election as ElectionKey).article})</dd></Fragment>)}
  </dl>;
}
