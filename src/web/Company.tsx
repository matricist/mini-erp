/** One company of the control chart: what it is, who owns it, and its separate trial balance. */
import { Fragment, type PointerEvent as Press, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { CATEGORIES } from "../lib/accounts.ts";
import { type Figures, type Part, trialBalance } from "../lib/balance.ts";
import { p2Code } from "../lib/erp/codes.ts";
import { countryName, href, money, percent, useEngine, useResult } from "./parts.tsx";
import { interest, status } from "./Structure.tsx";

const Numbers = ({ x }: { x: Figures }) => <><td className="n">{money(x.opening)}</td><td className="n">{money(x.movement)}</td><td className="n">{money(x.closing)}</td></>;

/** A panel beside the chart, or a window above it that can be moved and resized. `beside` is the box it belongs to, which it leaves free where it opens. */
export function Company({ id, docked, beside, close }: { id: number; docked: boolean; beside: () => DOMRect | null; close: () => void }) {
  const { book } = useEngine(), r = useResult()!, { data: d, run, result: { structure: s } } = r, i = d.entities.findIndex((e) => e.id === id), e = d.entities[i];
  const balance = useMemo(() => trialBalance(book, e.code), [book, e.code]), heading = useRef<HTMLHeadingElement>(null), panel = useRef<HTMLElement>(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    panel.current?.scrollTo(0, 0);
  }, [id]);

  const [at, put] = useState<{ x: number; y: number } | null>(null), hold = useRef<{ x: number; y: number } | null>(null);
  const within = (x: number, y: number) => { const p = panel.current!, f = p.parentElement!; return { x: Math.min(Math.max(x, 80 - p.offsetWidth), f.clientWidth - 80), y: Math.min(Math.max(y, 0), f.clientHeight - 48) }; };
  // Once, where it opens. Afterwards it stays where the person put it.
  useLayoutEffect(() => {
    if (docked) return put(null);
    const p = panel.current!, f = p.parentElement!, box = beside(), left = f.getBoundingClientRect().left, middle = box && box.left + box.width / 2 - left < f.clientWidth / 2;
    put({ x: middle ? f.clientWidth - p.offsetWidth - 28 : 16, y: 16 });
  }, [docked]);
  const grab = (e: Press) => { if (docked || (e.target as Element).closest("button")) return; hold.current = { x: e.clientX - at!.x, y: e.clientY - at!.y }; e.currentTarget.setPointerCapture(e.pointerId); };
  const move = (e: Press) => { if (hold.current) put(within(e.clientX - hold.current.x, e.clientY - hold.current.y)); };
  const drop = () => { hold.current = null; };

  const held = run.review.held.find((h) => h.name === e.name), waiting = new Set(run.review.open.map((a) => a.row));
  const owners = d.holdings.filter((h) => h.investeeId === id), outside = 1 - owners.reduce((a, h) => a + h.ratio, 0), outsideProfit = 1 - owners.reduce((a, h) => a + h.profit, 0);
  const marks = (p: Part) => <>
    {p.tags.map((t) => <span key={t} className="tag ok" title={p2Code(t)?.name}>{t}</span>)}
    {waiting.has(p.row) && <a className="tag warn" href={href("input/balances", { row: p.row })}>To review</a>}
    {p.partner && <span className="soft small">with {p.partner}</span>}
  </>;
  const marked = (p: Part) => p.tags.length > 0 || p.partner !== null || waiting.has(p.row);

  return <aside className={docked ? "company docked" : "company window"} ref={panel} aria-labelledby="company-name" style={at ? { left: at.x, top: at.y } : undefined}>
    <div className="top" onPointerDown={grab} onPointerMove={move} onPointerUp={drop} onPointerCancel={drop}><div><div className="soft small">Code {e.code}</div><h2 id="company-name" ref={heading} tabIndex={-1}>{e.name}</h2></div><button type="button" className="plain" onClick={close}>Close</button></div>
    <dl className="pairs">
      <dt>Jurisdiction</dt><dd>{countryName(d, e.jurisdiction)}</dd>
      <dt>GloBE status</dt><dd>{status(r, i).join(", ") || "Constituent Entity"}</dd>
      {!s.groupUpe[i] && <><dt>Direct owners</dt><dd>{owners.map((h, k) => <div key={k}>{d.entities.find((x) => x.id === h.holderId)!.name} {interest(h.ratio, h.profit)}</div>)}{Math.max(outside, outsideProfit) > 1e-9 && <div>Outside owners {interest(outside, outsideProfit)}</div>}</dd>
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
