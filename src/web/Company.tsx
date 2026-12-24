/** One company of the control chart: what it is, who owns it, and its separate trial balance. */
import { Fragment, useEffect, useMemo, useRef } from "react";
import { CATEGORIES } from "../lib/accounts.ts";
import { type Figures, type Part, trialBalance } from "../lib/balance.ts";
import { p2Code } from "../lib/erp/codes.ts";
import { countryName, href, money, percent, useEngine, useResult } from "./parts.tsx";
import { status } from "./Structure.tsx";

const Numbers = ({ x }: { x: Figures }) => <><td className="n">{money(x.opening)}</td><td className="n">{money(x.movement)}</td><td className="n">{money(x.closing)}</td></>;

export function Company({ id, close }: { id: number; close: () => void }) {
  const { book } = useEngine(), r = useResult()!, { data: d, run, result: { structure: s } } = r, i = d.entities.findIndex((e) => e.id === id), e = d.entities[i];
  const balance = useMemo(() => trialBalance(book, e.code), [book, e.code]), heading = useRef<HTMLHeadingElement>(null), panel = useRef<HTMLElement>(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    panel.current?.scrollTo(0, 0);
    // The panel may have come to lie over the box it belongs to.
    const box = document.getElementById(`company-${id}`), chart = box?.closest(".chart"), edge = panel.current!.getBoundingClientRect();
    if (!box || !chart) return;
    const at = box.getBoundingClientRect(), frame = chart.getBoundingClientRect();
    if (at.right > frame.right) chart.scrollBy({ left: at.right - frame.right + 12 }); else if (at.left < frame.left) chart.scrollBy({ left: at.left - frame.left - 12 });
    if (edge.left < at.right && at.bottom > edge.top && edge.top > 0) scrollBy({ top: at.bottom - edge.top + 16 });
  }, [id]);
  useEffect(() => {
    const key = (ev: KeyboardEvent) => ev.key === "Escape" && close();
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [close]);

  const held = run.review.held.find((h) => h.name === e.name), waiting = new Set(run.review.open.map((a) => a.row));
  const owners = d.holdings.filter((h) => h.investeeId === id), outside = 1 - owners.reduce((a, h) => a + h.ratio, 0);
  const marks = (p: Part) => <>
    {p.tags.map((t) => <span key={t} className="tag ok" title={p2Code(t)?.name}>{t}</span>)}
    {waiting.has(p.row) && <a className="tag warn" href={href("input/balances", { row: p.row })}>To review</a>}
    {p.partner && <span className="soft small">with {p.partner}</span>}
  </>;
  const marked = (p: Part) => p.tags.length > 0 || p.partner !== null || waiting.has(p.row);

  return <aside className="company" ref={panel} aria-labelledby="company">
    <div className="top"><div><div className="soft small">Code {e.code}</div><h2 id="company" ref={heading} tabIndex={-1}>{e.name}</h2></div><button type="button" className="plain" onClick={close}>Close</button></div>
    <dl className="pairs">
      <dt>Jurisdiction</dt><dd>{countryName(d, e.jurisdiction)}</dd>
      <dt>GloBE status</dt><dd>{status(r, i).join(", ") || "Constituent Entity"}</dd>
      {!s.groupUpe[i] && <><dt>Direct owners</dt><dd>{owners.map((h, k) => <div key={k}>{d.entities.find((x) => x.id === h.holderId)!.name} {percent(h.ratio, 1)}</div>)}{outside > 1e-9 && <div>Outside owners {percent(outside, 1)}</div>}</dd>
        <dt>UPE's total interest</dt><dd>{percent(s.upeOwnership[i], 1)}</dd></>}
    </dl>
    <h3>Separate trial balance</h3>
    {held && <div className="note bad"><p>It is not in the calculation. <a href={href("review")}>See why</a></p></div>}
    {!balance ? <p className="soft">The input has no trial balance of this company.</p> : <>
      <p className="soft small">In {e.currency}. Debit is positive, credit negative.</p>
      <table className="fit">
        <thead><tr><th>Code</th><th>Account</th><th className="n">Opening</th><th className="n">Movement</th><th className="n">Closing</th></tr></thead>
        <tbody>
          {balance.sections.map((x) => <Fragment key={x.category ?? "none"}>
            <tr className="section"><td colSpan={2}>{x.category ? CATEGORIES[x.category] : "Not mapped"}</td><Numbers x={x.sum} /></tr>
            {x.accounts.map((a) => {
              const [only] = a.parts, single = a.parts.length === 1;
              return <Fragment key={a.account}>
                <tr><td className="number">{a.account}</td><td>{a.name}{single && marked(only) && <div className="row tags">{marks(only)}</div>}</td><Numbers x={a} /></tr>
                {!single && a.parts.map((p) => <tr key={p.row} className="split"><td /><td><div className="row tags">{marked(p) ? marks(p) : <span className="soft small">No tag</span>}</div></td><Numbers x={p} /></tr>)}
              </Fragment>;
            })}
          </Fragment>)}
          <tr className="sum"><td colSpan={2}>Total debit</td><Numbers x={balance.debit} /></tr>
          <tr className="sum"><td colSpan={2}>Total credit</td><Numbers x={balance.credit} /></tr>
        </tbody>
      </table>
    </>}
  </aside>;
}
