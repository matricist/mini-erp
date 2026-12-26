/** Draws the group from the sheets Control and Ownership, so that a person can see whether they were entered correctly. */
import { type ReactNode, useMemo, useState, useSyncExternalStore } from "react";
import { layout, select } from "../lib/chart.ts";
import { countryName, Head, href, NotYet, percent, useEngine, useResult } from "./parts.tsx";
import { Viewer } from "./Viewer.tsx";

/** A box and the gaps: beside it, between levels, and in a stack. */
const W = 190, GX = 22, GY = 58, GS = 26;

/** Below this size the names cannot be read. */
export const READABLE = 0.7;
/** Room for the chart in a window of its own, with a trial balance. A phone has none, also when it is held sideways. */
const ROOM = matchMedia("(min-width: 700px) and (min-height: 500px)");
const useRoom = () => useSyncExternalStore((changed) => { ROOM.addEventListener("change", changed); return () => ROOM.removeEventListener("change", changed); }, () => ROOM.matches);

type Shown = NonNullable<ReturnType<typeof useResult>>;
/** What a company is for the rules. */
export function status({ data: d, result: { structure: s } }: Shown, i: number): string[] {
  return [s.groupUpe[i] && "UPE", s.pope[i] && "POPE", s.ipe[i] && "Intermediate Parent Entity", s.mocId[i] >= 0 && "Minority-Owned", s.jv[i] && "Joint Venture", s.jvsub[i] && "JV Subsidiary", s.ee[i] && "Excluded Entity", s.ie[i] && "Investment Entity", s.stateless[i] && "Stateless", d.entities[i].pe && "PE", !s.ce[i] && !s.ee[i] && !s.jvmember[i] && "Outside the group"].filter(Boolean) as string[];
}

/** An interest, and that in the profits where it differs. */
export const interest = (ratio: number, profit: number) => (Math.abs(ratio - profit) > 1e-9 ? `${percent(ratio, 1)}, profits ${percent(profit, 1)}` : percent(ratio, 1));

/** Shorter where the box has no room for the rest. */
const fitting = (t: string) => (t.length > 28 ? t.replace("Intermediate Parent Entity", "IPE") : t);

/** Where everything stands, in pixels at full size. */
function useDrawing(codes: boolean, stack: number) {
  const { data: d } = useResult()!, { hidden } = useEngine();
  return useMemo(() => {
    const H = codes ? 93 : 78, nodes = select(d.entities.map((e) => ({ id: e.id, controllerId: e.controllerId, code: e.code })), (id) => !hidden.has(d.entities.find((e) => e.id === id)!.code));
    const { placed, columns } = layout(nodes, stack), stacks = placed.some((p) => p.row !== null), left = stacks ? GX / 2 + 2 : 0;
    const at = new Map(placed.map((p) => [p.id, { ...p, x: left + p.column * (W + GX), y: p.level * (H + GY) + (p.row ?? 0) * (H + GS) }])), index = new Map(d.entities.map((e, i) => [e.id, i]));
    /** Direct interests of companies in the chart that do not control the company directly, by company held. They are drawn on demand. */
    const extra = new Map<number, { holderId: number; ratio: number; profit: number }[]>(), direct = new Map<string, { ratio: number; profit: number }>();
    for (const h of d.holdings) {
      const key = `${h.holderId}|${h.investeeId}`, had = direct.get(key);
      direct.set(key, { ratio: (had?.ratio ?? 0) + h.ratio, profit: (had?.profit ?? 0) + h.profit });
      if (h.ratio > 0 && at.has(h.holderId) && at.has(h.investeeId) && d.entities[index.get(h.investeeId)!].controllerId !== h.holderId) extra.set(h.investeeId, [...(extra.get(h.investeeId) ?? []), h]);
    }
    const margin = extra.size ? GX : 0, bottom = Math.max(0, ...[...at.values()].map((p) => p.y)) + H;
    return { H, at, index, extra, direct, skipped: new Map(nodes.map((n) => [n.id, n.skipped])), width: left + columns * (W + GX) - GX + 2 + margin, height: bottom + 2 + (bottom === H ? margin : 0) };
  }, [d, hidden, codes, stack]);
}
/** 0 where the chart as the model draws it can be read in the frame. Else the height of the stacks with which it comes out largest. */
export function useStack(width: number, height: number) {
  const { data: d } = useResult()!, { hidden } = useEngine();
  return useMemo(() => {
    const shown = new Set(d.entities.filter((e) => !hidden.has(e.code)).map((e) => e.id)), nodes = select(d.entities, (id) => shown.has(id));
    const size = (stack: number) => { const { placed, columns } = layout(nodes, stack); return Math.min(1, width / (columns * (W + GX)), height / Math.max(1, ...placed.map((p) => p.level * (93 + GY) + (p.row ?? 0) * (93 + GS) + 93))); };
    return size(0) >= READABLE ? 0 : [4, 5, 6, 8, 10, 12, 15, 20, 30].reduce((best, x) => (size(x) > size(best) + 1e-9 ? x : best), 4);
  }, [d, hidden, width, height]);
}

export interface Drawn { codes?: boolean; /** Most companies below each other, 0 for none. */ stack?: number; /** Size of the drawing, or as large as its frame allows. */ scale?: number | "fit"; picked?: number | null; found?: number | null; pick?: (id: number) => void; /** Tells the boxes of two drawings on one page apart. */ prefix?: string }

/** The control chart. Companies left out of it are passed over, not cut off. Codes help to check it against the input, and mean nothing in a case study. With `pick`, a box opens its company. */
export function Drawing({ codes = false, stack = 0, scale = 1, picked = null, found = null, pick, prefix = "company" }: Drawn) {
  const line = codes ? 15 : 0, r = useResult()!, { data: d, result: { structure: s } } = r, { H, at, index, extra, direct, skipped, width, height } = useDrawing(codes, stack), placed = [...at.values()];
  const short = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1)}…` : t), [open, setOpen] = useState<number | null>(null), lines = open ?? picked;
  /** From the side of the holder through the gaps between the boxes, into the top or the bottom of the company held. */
  const route = (holderId: number, heldId: number, k: number) => {
    const a = at.get(holderId)!, b = at.get(heldId)!, below = b.y < a.y || b.y === 0, gutter = a.x + W + GX / 2 - 4 * (k % 3), end = b.x + (b.column > a.column ? W / 4 : (3 * W) / 4) - 16 * (k % 3);
    const edge = b.y + (below ? H : 0), gap = below ? edge + 14 + 5 * (k % 3) : edge - 14 - 5 * (k % 3);
    return { d: `M${a.x + W} ${a.y + H / 2}H${gutter}V${gap}H${end}V${edge + (below ? 7 : -7)}`, head: below ? `M${end - 5} ${edge + 8}L${end} ${edge}L${end + 5} ${edge + 8}Z` : `M${end - 5} ${edge - 8}L${end} ${edge}L${end + 5} ${edge - 8}Z`, x: end + 8, y: gap + (below ? 14 : -5) };
  };
  const told = (i: number) => `${d.entities[i].name}, ${countryName(d, d.entities[i].jurisdiction)}, ${status(r, i).join(", ") || "Constituent Entity"}`;
  return (
    <svg {...(scale === "fit" ? { className: "fit", width } : { width: width * scale, height: height * scale })} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMinYMin" role={extra.size || pick ? "group" : "img"} aria-label={`Control chart. ${placed.map((p) => told(index.get(p.id)!)).join(". ")}.`}>
      <g transform="translate(1 1)">
        {placed.map((p) => {
          const up = p.parent === null ? undefined : at.get(p.parent);
          if (!up) return null;
          const x1 = up.x + W / 2, y1 = up.y + H, x2 = p.x + W / 2, mid = p.level * (H + GY) - 26, left = skipped.get(p.id)!, side = p.x - GX / 2, own = direct.get(`${p.parent}|${p.id}`);
          return <g key={p.id}><path d={p.row === null ? `M${x1} ${y1}V${mid}H${x2}V${p.y}` : `M${x1} ${y1}V${mid}H${side}V${p.y + H / 2}H${p.x}`} fill="none" stroke="var(--rule)" strokeDasharray={left ? "4 4" : undefined} /><text className="s" x={p.row === null ? x2 + 6 : p.x + 2} y={p.y - 8}>{left ? `through ${left} hidden` : interest(own?.ratio ?? 0, own?.profit ?? 0)}</text></g>;
        })}
        {placed.map((p) => {
          const i = index.get(p.id)!, e = d.entities[i], st = status(r, i), associate = e.equityMethod, more = extra.get(p.id);
          const words = more?.map((h) => `${d.entities[index.get(h.holderId)!].name} holds ${interest(h.ratio, h.profit)} of ${e.name}`).join(", ");
          return (
            <g key={p.id} transform={`translate(${p.x} ${p.y})`} {...((more || pick) && {
              id: `${prefix}-${p.id}`, className: [more && "more", more && lines === p.id && "open", pick && "pick", picked === p.id && "on", found === p.id && "found"].filter(Boolean).join(" "), tabIndex: prefix === "glance" ? -1 : 0, role: "button", "aria-pressed": pick ? picked === p.id : open === p.id, "aria-label": [told(i), words].filter(Boolean).join(". "),
              onPointerEnter: (ev) => ev.pointerType === "mouse" && setOpen(p.id), onPointerLeave: (ev) => ev.pointerType === "mouse" && setOpen(null),
              onKeyDown: (ev) => { if (pick && (ev.key === "Enter" || ev.key === " ")) { ev.preventDefault(); pick(p.id); } },
              onClick: (ev) => { if (pick) { ev.stopPropagation(); pick(p.id); } else if ((ev.nativeEvent as PointerEvent).pointerType !== "mouse") setOpen(open === p.id ? null : p.id); },
              onFocus: (ev) => ev.currentTarget.matches(":focus-visible") && setOpen(p.id), onBlur: () => setOpen((now) => (now === p.id ? null : now)),
            })}>
              {!more && <title>{`${told(i)} (${e.code})`}</title>}
              <rect width={W} height={H} rx="6" fill={s.groupUpe[i] ? "var(--accent-soft)" : "var(--card)"} stroke={s.groupUpe[i] ? "var(--accent)" : "var(--rule)"} strokeDasharray={associate ? "5 4" : undefined} />
              {codes && <text className="s code" x="12" y="19">Code {short(e.code, 22)}</text>}<text className="t" x="12" y={23 + line}>{short(e.name, 23)}</text><text className="s" x="12" y={42 + line}>{short(countryName(d, e.jurisdiction), 26)}</text><text className="s" x="12" y={61 + line}>{short(fitting(st.join(", ")) || "Constituent Entity", 28)}</text>
              {more && <g className="plus"><circle cx={W - 16} cy="16" r="8" /><path d={`M${W - 20} 16h8${lines === p.id ? "" : `M${W - 16} 12v8`}`} /></g>}
            </g>
          );
        })}
        {lines !== null && at.has(lines) && <g className="extra">{(extra.get(lines) ?? []).map((h, k) => { const l = route(h.holderId, lines, k); return <g key={k}><path d={l.d} fill="none" /><path className="tip" d={l.head} /><text x={l.x} y={l.y}>{interest(h.ratio, h.profit)}</text></g>; })}</g>}
      </g>
    </svg>
  );
}
/** How to read the chart. */
export function Legend({ children }: { children?: ReactNode }) {
  const { data: d } = useResult()!, { hidden } = useEngine(), { extra, skipped } = useDrawing(false, 0);
  return <p className="soft small">Lines show direct control, with the direct interest of the controlling company. {[...skipped.values()].some(Boolean) && "A dashed line is indirect control, through as many companies left out of the chart as it says. "}{d.entities.some((e) => e.equityMethod && !hidden.has(e.code)) && "A dashed box is accounted for by the equity method. "}{extra.size > 0 && "Point at a box with a plus or tap it to see direct interests held without direct control. "}{children}</p>;
}
export const Chart = ({ codes }: { codes?: boolean }) => <><div className="chart"><Drawing codes={codes} /></div><Legend /></>;

/** Who owns each company, for the page of the input, where the chart can leave companies out. */
export function Interests() {
  const r = useResult()!, { data: d, result: { structure: s } } = r, name = (id: number) => d.entities.find((e) => e.id === id)!.name;
  const outside = (i: number, of: "ratio" | "profit" = "ratio") => Math.max(0, 1 - d.holdings.filter((h) => h.investeeId === d.entities[i].id).reduce((a, h) => a + h[of], 0));
  const reduced = s.alpha.some((a) => a < 1 - 1e-9);
  return <>
    <div className="scroll"><table><thead><tr><th>Company</th><th>Direct owners</th><th className="n">UPE's total interest</th>{reduced && <th className="n">Share in the calculation</th>}</tr></thead><tbody>
      {d.entities.map((e, i) => <tr key={e.id}><td>{e.code} {e.name}<div className="soft small">{status(r, i).join(", ") || "Constituent Entity"}</div></td>
        <td>{s.groupUpe[i] ? "–" : <>{d.holdings.filter((h) => h.investeeId === e.id).map((h, k) => <div key={k}>{name(h.holderId)} {interest(h.ratio, h.profit)}</div>)}{Math.max(outside(i), outside(i, "profit")) > 1e-9 && <div>Outside owners {interest(outside(i), outside(i, "profit"))}</div>}</>}</td>
        <td className="n">{s.groupUpe[i] ? "–" : percent(s.upeOwnership[i], 1)}</td>{reduced && <td className="n">{percent(s.alpha[i], 1)}</td>}</tr>)}
    </tbody></table></div>
    {reduced && <p className="soft small">The share in the calculation is below 100% only for Investment Entities, where the part of outside owners is left out (Article 7.4).</p>}
  </>;
}

/** Which companies the chart shows. */
export function Choose() {
  const { data: d } = useResult()!, { hidden, hide } = useEngine(), shown = d.entities.filter((e) => !hidden.has(e.code)).length;
  const jurisdictions = [...new Set(d.entities.map((e) => e.jurisdiction))].sort().map((j) => ({ code: j, name: countryName(d, j), members: d.entities.filter((e) => e.jurisdiction === j) }));
  const show = (codes: string[], on: boolean) => { const next = new Set(hidden); for (const c of codes) on ? next.delete(c) : next.add(c); hide(next); };
  return (
    <details className="card choose">
      <summary>Choose companies <span className="soft">({shown} of {d.entities.length} shown)</span></summary>
      <div className="choices"><div className="row"><button type="button" className="plain" disabled={shown === d.entities.length} onClick={() => hide(new Set())}>Show all</button><button type="button" className="plain" disabled={!shown} onClick={() => show(d.entities.map((e) => e.code), false)}>Clear</button><span className="soft small">Only the chart changes. The calculation keeps every company.</span></div>
      <div className="places">
        {jurisdictions.map((j) => {
          const codes = j.members.map((e) => e.code), on = codes.filter((c) => !hidden.has(c)).length;
          return <fieldset key={j.code}>
            <legend><label><input type="checkbox" checked={on === codes.length} ref={(el) => { if (el) el.indeterminate = on > 0 && on < codes.length; }} onChange={() => show(codes, on < codes.length)} />{j.name}</label></legend>
            {j.members.map((e) => <label key={e.id}><input type="checkbox" checked={!hidden.has(e.code)} onChange={(ev) => show([e.code], ev.target.checked)} />{e.code} {e.name}</label>)}
          </fieldset>;
        })}
      </div></div>
    </details>
  );
}

/** The chart at a glance. The window has it at a size to read. */
function Preview({ open }: { open: (company: number | null) => void }) {
  const stack = useStack(1100, 380);
  return <>
    <div className="chart glance" onClick={() => open(null)}><Drawing codes stack={stack} scale="fit" pick={open} prefix="glance" /></div>
    <div className="row tools"><button type="button" onClick={() => open(null)}>Open the chart</button><span className="soft small">Select a company to see its trial balance.</span></div>
  </>;
}

export function StructurePage() {
  const r = useResult(), { hidden } = useEngine(), room = useRoom(), [viewer, view] = useState<{ company: number | null } | null>(null);
  if (!r) return <NotYet title="Structure" />;
  const { data: d } = r, shown = d.entities.filter((e) => !hidden.has(e.code)).length, index = new Map(d.entities.map((e, i) => [e.id, i]));
  const dated = d.interests.filter((i) => i.from || i.until), name = (id: number | null) => (id === null ? "Owners outside the group" : d.entities[index.get(id)!].name);
  return <>
    <Head title="Structure"><p className="soft">Drawn from the sheets <a href={href("input/companies")}>Control</a> and <a href={href("input/holdings")}>Ownership</a>. Please check it against your own chart. The calculation uses the interests held on 31 December {d.fiscalYear.year}.</p></Head>
    <Choose />
    {shown === 0 ? <p className="note">No company is chosen.</p> : room ? <Preview open={(company) => view({ company })} /> : <Chart codes />}
    {room && viewer && <Viewer first={viewer.company} close={() => view(null)} />}
    <h2>Interests and status</h2>
    <Interests />
    {dated.length > 0 && <><h2>Changes during the year</h2>
      <p className="soft">They are reported in the return as ownership changes. They do not split the calculation.</p>
      <div className="scroll"><table><thead><tr><th>Holder</th><th>Company held</th><th className="n">Interest</th><th>From</th><th>Until</th></tr></thead><tbody>
        {dated.map((h, k) => <tr key={k}><td>{name(h.holderId)}</td><td>{name(h.investeeId)}</td><td className="n">{percent(h.ratio, 1)}</td><td>{h.from ?? "Before the year"}</td><td>{h.until ?? "Still held"}</td></tr>)}
      </tbody></table></div></>}
  </>;
}
