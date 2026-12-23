/** Everything somebody has to look at, with the place where it is settled. */
import { useState } from "react";
import { ACCOUNTS } from "../lib/accounts.ts";
import { type Amount, namesOf, tagsFor } from "../lib/book.ts";
import { codesOf, P2_CODES, p2Code } from "../lib/erp/codes.ts";
import { sheetOf } from "../lib/erp/spec.ts";
import { added, changed, Head, href, money, useEngine } from "./parts.tsx";

export function Review() {
  const { run, edit } = useEngine(), { held, open, settled, differences } = run.review;
  const stops = run.problems.filter((p) => p.stops), notes = run.problems.filter((p) => !p.stops);
  const unmapped = [...new Map(held.flatMap((h) => h.unmapped).map((u) => [`${u.chart}|${u.account}`, u])).values()];
  const nothing = !stops.length && !held.length && !open.length && !differences.length;
  return <>
    <Head title="Review"><p className="soft">What does not fit, and what somebody has to decide. Every change is calculated at once.</p></Head>
    {nothing && <div className="note ok"><p>Nothing is waiting. <a href={href("result")}>See the calculation</a></p></div>}
    {stops.length > 0 && <section><h2>To settle before a return can be made <span className="count">{stops.length}</span></h2>
      <div className="note bad"><ul>{stops.map((p, i) => <li key={i}>{p.text}{p.sheet && <> <a href={href(`input/${p.sheet}`)}>{sheetOf(p.sheet).name}</a></>}</li>)}</ul></div></section>}

    {held.length > 0 && <section><h2>Trial balances left out of the calculation <span className="count">{held.length}</span></h2>
      <div className="card">{held.map((h) => <div key={h.company} className="item"><h3>{h.company} {h.name}</h3><ul>{h.reasons.map((r) => <li key={r}>{r}</li>)}</ul></div>)}</div></section>}
    {unmapped.length > 0 && <section><h2>Accounts without a mapping <span className="count">{unmapped.length}</span></h2>
      <div className="card">{unmapped.map((u) => (
        <div key={`${u.chart}|${u.account}`} className="item row">
          <b>{u.account}</b><span>{u.name}{u.chart && ` (chart ${u.chart})`}</span>
          <select aria-label={`Account of the engine for ${u.account}`} style={{ width: "auto" }} defaultValue="" onChange={(e) => { const target = e.target.value; edit("accounts", (rs) => { const r = rs.find((x) => String(x.cells.account) === u.account && String(x.cells.chart ?? "") === u.chart); return r ? changed(rs, r.row, { target }) : added(rs, { chart: u.chart || null, account: u.account, name: u.name, target }); }); }}>
            <option value="" disabled>Choose the account of the engine</option>
            {ACCOUNTS.map((a) => <option key={a.code} value={a.code}>{a.code} {a.name}</option>)}
          </select>
        </div>))}</div></section>}

    {open.length > 0 && <section><h2>Amounts to decide <span className="count">{open.length}</span></h2>
      <p className="soft">These are in the calculation on the assumption stated. Tag the amount here, or correct it in the ERP and add the file again.</p>
      <div className="card">{open.map((a) => <Decide key={`${a.row}|${a.code}`} a={a} />)}</div></section>}

    {differences.length > 0 && <section><h2>Differences from the plain trial balance <span className="count">{differences.length}</span></h2>
      <p className="soft">The tagged trial balance is used. An account that differs may have lost an amount, or counted one twice.</p>
      <div className="scroll"><table><thead><tr><th>Company</th><th>Account</th><th className="n">Tagged</th><th className="n">Plain</th><th className="n">Difference</th></tr></thead><tbody>
        {differences.map((d) => <tr key={`${d.company}|${d.account}`}><td>{d.company}</td><td>{d.account} {d.name}</td><td className="n">{money(d.tagged)}</td><td className="n">{money(d.plain)}</td><td className="n">{money(d.tagged - d.plain)}</td></tr>)}
      </tbody></table></div></section>}

    {settled.length > 0 && <section><h2>Several tags on one amount</h2>
      <p className="soft">Settled by a rule. Check whether that is what was meant.</p>
      <div className="scroll"><table><thead><tr><th>Row</th><th>Company</th><th>Account</th><th className="n">Amount</th><th>Tags</th><th>How they were settled</th></tr></thead><tbody>
        {settled.map((a) => <tr key={a.row}><td><a href={href("input/balances", { row: a.row })}>{a.row}</a></td><td>{a.name}</td><td>{a.account} {a.accountName}</td><td className="n">{money(a.amount)} {a.currency}</td><td className="name">{a.code}</td><td>{a.notes.map((n) => <div key={n}>{n}</div>)}</td></tr>)}
      </tbody></table></div></section>}

    {notes.length > 0 && <section><h2>Worth knowing</h2><div className="note"><ul>{notes.map((p, i) => <li key={i}>{p.text}{p.sheet && <> <a href={href(`input/${p.sheet}`)}>{sheetOf(p.sheet).name}</a></>}</li>)}</ul></div></section>}
  </>;
}

function Decide({ a }: { a: Amount }) {
  const { book, edit } = useEngine(), cells = book.balances?.find((r) => r.row === a.row)?.cells ?? {};
  const [tags, setTags] = useState<string[]>(codesOf(a.code).filter((c) => p2Code(c))), [base, setBase] = useState(String(cells.base ?? "")), [rate, setRate] = useState(String(cells.rate ?? ""));
  const choices = tagsFor(a.target, P2_CODES), chosen = tags.flatMap((t) => p2Code(t) ?? []), asks = (k: "base" | "rate") => chosen.find((c) => c[k])?.[k];
  const number = (x: string) => { const n = Number(x.replaceAll(",", "")); return x.trim() === "" ? null : Number.isFinite(n) ? n : x; };
  return (
    <div className="item">
      <h3>{a.name}: {a.accountName}, {money(a.amount)} {a.currency}</h3>
      <div>{a.issue}</div>
      <div className="soft small"><a href={href("input/balances", { row: a.row })}>Row {a.row}</a> · account {a.account}{a.partner && ` · counterparty ${a.partner}`}{a.code && ` · tag now: ${a.code}`}</div>
      <form className="set" onSubmit={(e) => { e.preventDefault(); edit("balances", (rs) => changed(rs, a.row, { code: tags.join(" ") || null, base: number(base), rate: number(rate) })); }}>
        <label className="field">Tag<select value="" onChange={(e) => setTags([...new Set([...tags, e.target.value])])}>
          <option value="" disabled>{tags.length ? "Add another tag" : "Choose a tag"}</option>
          {choices.map((c) => <option key={c.code} value={c.code}>{c.code} {c.name}</option>)}
        </select></label>
        <div>{tags.length ? tags.map((t) => <button key={t} type="button" className="danger" title="Take this tag away" onClick={() => setTags(tags.filter((x) => x !== t))}>{t} {namesOf(t)} ×</button>) : <span className="soft small">No tag chosen</span>}</div>
        <label className="field" title={asks("base")?.what}>Tag amount{asks("base")?.required && " *"}<input value={base} inputMode="decimal" onChange={(e) => setBase(e.target.value)} /></label>
        <label className="field" title={asks("rate")?.what}>Tag rate (%){asks("rate")?.required && " *"}<input value={rate} inputMode="decimal" onChange={(e) => setRate(e.target.value)} /></label>
        <button type="submit" disabled={!tags.length}>Apply</button>
      </form>
      {chosen.map((c) => <p key={c.code} className="soft small">{c.code}: {c.meaning}.{c.base && ` Tag amount: ${c.base.what}.`}{c.rate && ` Tag rate: ${c.rate.what}.`}</p>)}
    </div>
  );
}
