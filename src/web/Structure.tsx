/** Draws the group from the sheets Control and Ownership, so that a person can see whether they were entered correctly. */
import { useCallback, useState, useSyncExternalStore } from "react";
import { layout, select } from "../lib/chart.ts";
import { Company } from "./Company.tsx";
import { countryName, Head, href, NotYet, percent, useEngine, useResult } from "./parts.tsx";

const W = 190, GX = 22, GY = 58;

/** Room for a trial balance beside the chart. A phone has none, also when it is held sideways. */
const ROOM = matchMedia("(min-width: 700px) and (min-height: 500px)");
const useRoom = () => useSyncExternalStore((changed) => { ROOM.addEventListener("change", changed); return () => ROOM.removeEventListener("change", changed); }, () => ROOM.matches);

type Shown = NonNullable<ReturnType<typeof useResult>>;
/** What a company is for the rules. */
export function status({ data: d, result: { structure: s } }: Shown, i: number): string[] {
  return [s.groupUpe[i] && "UPE", s.pope[i] && "POPE", s.ipe[i] && "Intermediate Parent Entity", s.mocId[i] >= 0 && "Minority-Owned", s.jv[i] && "Joint Venture", s.jvsub[i] && "JV Subsidiary", s.ee[i] && "Excluded Entity", s.ie[i] && "Investment Entity", s.stateless[i] && "Stateless", d.entities[i].pe && "PE", !s.ce[i] && !s.ee[i] && !s.jvmember[i] && "Outside the group"].filter(Boolean) as string[];
}

/** The control chart. Companies left out of it are passed over, not cut off. Codes help to check it against the input, and mean nothing in a case study. With `pick`, a box opens its company. */
export function Chart({ codes = false, picked = null, pick }: { codes?: boolean; picked?: number | null; pick?: (id: number) => void }) {
  const H = codes ? 93 : 78, line = codes ? 15 : 0;
  const r = useResult()!, { hidden } = useEngine(), { data: d, result: { structure: s } } = r, code = new Map(d.entities.map((e) => [e.id, e.code]));
  const nodes = select(d.entities, (id) => !hidden.has(code.get(id)!)), skipped = new Map(nodes.map((n) => [n.id, n.skipped])), { placed, columns, levels } = layout(nodes), at = new Map(placed.map((p) => [p.id, p])), index = new Map(d.entities.map((e, i) => [e.id, i]));
  const ratio = (holder: number, investee: number) => d.holdings.filter((h) => h.holderId === holder && h.investeeId === investee).reduce((a, h) => a + h.ratio, 0);
  const x = (c: number) => c * (W + GX), y = (l: number) => l * (H + GY), short = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);
  /** Direct interests of companies in the chart that do not control the company directly, by company held. They are drawn on demand. */
  const [open, setOpen] = useState<number | null>(null), extra = new Map<number, { holderId: number; ratio: number }[]>();
  for (const h of d.holdings) if (h.ratio > 0 && at.has(h.holderId) && at.has(h.investeeId) && d.entities[index.get(h.investeeId)!].controllerId !== h.holderId) extra.set(h.investeeId, [...(extra.get(h.investeeId) ?? []), h]);
  const lines = open ?? picked;
  const margin = extra.size ? GX : 0;
  /** From the side of the holder through the gaps between the boxes, into the top or the bottom of the company held. */
  const route = (holderId: number, heldId: number, k: number) => {
    const a = at.get(holderId)!, b = at.get(heldId)!, below = b.level < a.level || b.level === 0, gutter = x(a.column) + W + GX / 2 - 4 * (k % 3), end = x(b.column) + (b.column > a.column ? W / 4 : (3 * W) / 4) - 16 * (k % 3);
    const edge = y(b.level) + (below ? H : 0), gap = below ? edge + 14 + 5 * (k % 3) : edge - 14 - 5 * (k % 3);
    return { d: `M${x(a.column) + W} ${y(a.level) + H / 2}H${gutter}V${gap}H${end}V${edge + (below ? 7 : -7)}`, head: below ? `M${end - 5} ${edge + 8}L${end} ${edge}L${end + 5} ${edge + 8}Z` : `M${end - 5} ${edge - 8}L${end} ${edge}L${end + 5} ${edge - 8}Z`, x: end + 8, y: gap + (below ? 14 : -5) };
  };
  const told = (i: number) => `${d.entities[i].name}, ${countryName(d, d.entities[i].jurisdiction)}, ${status(r, i).join(", ") || "Constituent Entity"}`;
  return <>
    <div className="chart">
      <svg width={x(columns) - GX + 2 + margin} height={y(levels) - GY + 2 + (levels === 1 ? margin : 0)} role={extra.size ? "group" : "img"} aria-label={`Control chart. ${placed.map((p) => told(index.get(p.id)!)).join(". ")}.`}>
        <g transform="translate(1 1)">
          {placed.map((p) => {
            const up = p.parent === null ? undefined : at.get(p.parent);
            if (!up) return null;
            const x1 = x(up.column) + W / 2, y1 = y(up.level) + H, x2 = x(p.column) + W / 2, y2 = y(p.level), mid = y2 - 26, left = skipped.get(p.id)!;
            return <g key={p.id}><path d={`M${x1} ${y1}V${mid}H${x2}V${y2}`} fill="none" stroke="var(--rule)" strokeDasharray={left ? "4 4" : undefined} /><text className="s" x={x2 + 6} y={y2 - 8}>{left ? `through ${left} hidden` : percent(ratio(p.parent!, p.id), 1)}</text></g>;
          })}
          {placed.map((p) => {
            const i = index.get(p.id)!, e = d.entities[i], st = status(r, i), associate = e.equityMethod, more = extra.get(p.id);
            const words = more?.map((h) => `${d.entities[index.get(h.holderId)!].name} holds ${percent(h.ratio, 1)} of ${e.name}`).join(", ");
            return (
              <g key={p.id} transform={`translate(${x(p.column)} ${y(p.level)})`} {...((more || pick) && {
                id: `company-${p.id}`, className: [more && "more", pick && "pick", picked === p.id && "on"].filter(Boolean).join(" "), tabIndex: 0, role: "button", "aria-pressed": pick ? picked === p.id : open === p.id, "aria-label": [told(i), words].filter(Boolean).join(". "),
                onPointerEnter: (ev) => ev.pointerType === "mouse" && setOpen(p.id), onPointerLeave: (ev) => ev.pointerType === "mouse" && setOpen(null),
                onKeyDown: (ev) => { if (pick && (ev.key === "Enter" || ev.key === " ")) { ev.preventDefault(); pick(p.id); } },
                onClick: (ev) => pick ? pick(p.id) : (ev.nativeEvent as PointerEvent).pointerType !== "mouse" && setOpen(open === p.id ? null : p.id),
                onFocus: (ev) => ev.currentTarget.matches(":focus-visible") && setOpen(p.id), onBlur: () => setOpen((now) => (now === p.id ? null : now)),
              })}>
                {!more && <title>{`${told(i)} (${e.code})`}</title>}
                <rect width={W} height={H} rx="6" fill={s.groupUpe[i] ? "var(--accent-soft)" : "var(--card)"} stroke={s.groupUpe[i] ? "var(--accent)" : "var(--rule)"} strokeDasharray={associate ? "5 4" : undefined} />
                {codes && <text className="s code" x="12" y="19">Code {short(e.code, 22)}</text>}<text className="t" x="12" y={23 + line}>{short(e.name, 23)}</text><text className="s" x="12" y={42 + line}>{short(countryName(d, e.jurisdiction), 20)} · {e.currency}</text><text className="s" x="12" y={61 + line}>{short(st.join(", ") || "Constituent Entity", 28)}</text>
                {more && <g className="plus"><circle cx={W - 16} cy="16" r="8" /><path d={`M${W - 20} 16h8M${W - 16} 12v8`} /></g>}
              </g>
            );
          })}
          {lines !== null && <g className="extra">{(extra.get(lines) ?? []).map((h, k) => { const l = route(h.holderId, lines, k); return <g key={k}><path d={l.d} fill="none" /><path className="tip" d={l.head} /><text x={l.x} y={l.y}>{percent(h.ratio, 1)}</text></g>; })}</g>}
        </g>
      </svg>
    </div>
    <p className="soft small">Lines show direct control, with the direct interest of the controlling company. {nodes.some((n) => n.skipped) && "A dashed line is indirect control, through as many companies left out of the chart as it says. "}{placed.some((p) => d.entities[index.get(p.id)!].equityMethod) && "A dashed box is accounted for by the equity method."}{extra.size > 0 && " Point at a box with a plus or tap it to see direct interests held without direct control."}{pick && " Select a company to open its trial balance."}</p>
  </>;
}

/** Who owns each company, for the page of the input, where the chart can leave companies out. */
export function Interests() {
  const r = useResult()!, { data: d, result: { structure: s } } = r, name = (id: number) => d.entities.find((e) => e.id === id)!.name;
  const outside = (i: number) => Math.max(0, 1 - d.holdings.filter((h) => h.investeeId === d.entities[i].id).reduce((a, h) => a + h.ratio, 0));
  const reduced = s.alpha.some((a) => a < 1 - 1e-9);
  return <>
    <div className="scroll"><table><thead><tr><th>Company</th><th>Direct owners</th><th className="n">UPE's total interest</th>{reduced && <th className="n">Share in the calculation</th>}</tr></thead><tbody>
      {d.entities.map((e, i) => <tr key={e.id}><td>{e.code} {e.name}<div className="soft small">{status(r, i).join(", ") || "Constituent Entity"}</div></td>
        <td>{s.groupUpe[i] ? "–" : <>{d.holdings.filter((h) => h.investeeId === e.id).map((h, k) => <div key={k}>{name(h.holderId)} {percent(h.ratio, 1)}</div>)}{outside(i) > 1e-9 && <div>Outside owners {percent(outside(i), 1)}</div>}</>}</td>
        <td className="n">{s.groupUpe[i] ? "–" : percent(s.upeOwnership[i], 1)}</td>{reduced && <td className="n">{percent(s.alpha[i], 1)}</td>}</tr>)}
    </tbody></table></div>
    {reduced && <p className="soft small">The share in the calculation is below 100% only for Investment Entities, where the part of outside owners is left out (Article 7.4).</p>}
  </>;
}

export function StructurePage() {
  const r = useResult(), { hidden, hide } = useEngine();
  const room = useRoom(), [chosen, choose] = useState<number | null>(null);
  const close = useCallback(() => choose((id) => { document.getElementById(`company-${id}`)?.focus({ preventScroll: true }); return null; }), []);
  if (!r) return <NotYet title="Structure" />;
  const { data: d } = r, code = new Map(d.entities.map((e) => [e.id, e.code])), nodes = d.entities.filter((e) => !hidden.has(e.code)), index = new Map(d.entities.map((e, i) => [e.id, i]));
  const dated = d.interests.filter((i) => i.from || i.until), name = (id: number | null) => (id === null ? "Owners outside the group" : d.entities[index.get(id)!].name);
  const jurisdictions = [...new Set(d.entities.map((e) => e.jurisdiction))].sort().map((j) => ({ code: j, name: countryName(d, j), members: d.entities.filter((e) => e.jurisdiction === j) }));
  const show = (codes: string[], on: boolean) => { const next = new Set(hidden); for (const c of codes) on ? next.delete(c) : next.add(c); hide(next); };
  const picked = room && nodes.some((e) => e.id === chosen) ? chosen : null;
  return <div className={picked === null ? undefined : "beside"}>
    <Head title="Structure"><p className="soft">Drawn from the sheets <a href={href("input/companies")}>Control</a> and <a href={href("input/holdings")}>Ownership</a>. Please check it against your own chart. The calculation uses the interests held on 31 December {d.fiscalYear.year}.</p></Head>
    <details className="card choose">
      <summary>Choose companies <span className="soft">({nodes.length} of {d.entities.length} shown)</span></summary>
      <div className="row"><button type="button" className="plain" disabled={nodes.length === d.entities.length} onClick={() => hide(new Set())}>Show all</button><button type="button" className="plain" disabled={!nodes.length} onClick={() => show([...code.values()], false)}>Clear</button><span className="soft small">Only the chart changes. The calculation keeps every company.</span></div>
      <div className="places">
        {jurisdictions.map((j) => {
          const codes = j.members.map((e) => e.code), on = codes.filter((c) => !hidden.has(c)).length;
          return <fieldset key={j.code}>
            <legend><label><input type="checkbox" checked={on === codes.length} ref={(el) => { if (el) el.indeterminate = on > 0 && on < codes.length; }} onChange={() => show(codes, on < codes.length)} />{j.name}</label></legend>
            {j.members.map((e) => <label key={e.id}><input type="checkbox" checked={!hidden.has(e.code)} onChange={(ev) => show([e.code], ev.target.checked)} />{e.code} {e.name}</label>)}
          </fieldset>;
        })}
      </div>
    </details>
    {nodes.length === 0 ? <p className="note">No company is chosen.</p> : <Chart codes picked={picked} pick={room ? choose : undefined} />}
    {picked !== null && <Company id={picked} close={close} />}
    <h2>Interests and status</h2>
    <Interests />
    {dated.length > 0 && <><h2>Changes during the year</h2>
      <p className="soft">They are reported in the return as ownership changes. They do not split the calculation.</p>
      <div className="scroll"><table><thead><tr><th>Holder</th><th>Company held</th><th className="n">Interest</th><th>From</th><th>Until</th></tr></thead><tbody>
        {dated.map((h, k) => <tr key={k}><td>{name(h.holderId)}</td><td>{name(h.investeeId)}</td><td className="n">{percent(h.ratio, 1)}</td><td>{h.from ?? "Before the year"}</td><td>{h.until ?? "Still held"}</td></tr>)}
      </tbody></table></div></>}
  </div>;
}
