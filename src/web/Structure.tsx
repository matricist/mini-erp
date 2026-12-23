/** Draws the group from the sheets Control and Ownership, so that a person can see whether they were entered correctly. */
import { layout } from "../lib/chart.ts";
import { Head, href, NotYet, percent, useResult } from "./parts.tsx";

const W = 190, H = 78, GX = 22, GY = 58;

export function StructurePage() {
  const r = useResult();
  if (!r) return <NotYet title="Structure" />;
  const { data: d, result: { structure: s } } = r, { placed, columns, levels } = layout(d.entities), at = new Map(placed.map((p) => [p.id, p])), index = new Map(d.entities.map((e, i) => [e.id, i]));
  const status = (i: number) => [s.groupUpe[i] && "UPE", s.pope[i] && "POPE", s.ipe[i] && "Intermediate Parent Entity", s.mocId[i] >= 0 && "Minority-Owned", s.jv[i] && "Joint Venture", s.jvsub[i] && "JV Subsidiary", s.ee[i] && "Excluded Entity", s.ie[i] && "Investment Entity", s.stateless[i] && "Stateless", d.entities[i].pe && "PE", !s.ce[i] && !s.ee[i] && !s.jvmember[i] && "Outside the group"].filter(Boolean) as string[];
  const ratio = (holder: number, investee: number) => d.holdings.filter((h) => h.holderId === holder && h.investeeId === investee).reduce((a, h) => a + h.ratio, 0);
  const x = (c: number) => c * (W + GX), y = (l: number) => l * (H + GY), short = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);
  const outside = (i: number) => Math.max(0, 1 - d.holdings.filter((h) => h.investeeId === d.entities[i].id).reduce((a, h) => a + h.ratio, 0));
  const dated = d.interests.filter((i) => i.from || i.until), name = (id: number | null) => (id === null ? "Owners outside the group" : d.entities[index.get(id)!].name);
  return <>
    <Head title="Structure"><p className="soft">Drawn from the sheets <a href={href("input/companies")}>Control</a> and <a href={href("input/holdings")}>Ownership</a>. Please check it against your own chart. The calculation uses the interests held on 31 December {d.fiscalYear.year}.</p></Head>
    <div className="chart">
      <svg width={x(columns) - GX + 2} height={y(levels) - GY + 2} role="img" aria-label="Control chart. The same information is in the table below.">
        <g transform="translate(1 1)">
          {placed.map((p) => {
            const up = p.parent === null ? undefined : at.get(p.parent);
            if (!up) return null;
            const x1 = x(up.column) + W / 2, y1 = y(up.level) + H, x2 = x(p.column) + W / 2, y2 = y(p.level), mid = y2 - 26;
            return <g key={p.id}><path d={`M${x1} ${y1}V${mid}H${x2}V${y2}`} fill="none" stroke="var(--rule)" /><text className="s" x={x2 + 6} y={y2 - 8}>{percent(ratio(p.parent!, p.id), 1)}</text></g>;
          })}
          {placed.map((p) => {
            const i = index.get(p.id)!, e = d.entities[i], st = status(i), associate = e.equityMethod;
            return (
              <g key={p.id} transform={`translate(${x(p.column)} ${y(p.level)})`}>
                <title>{`${e.name} (${e.code}), ${e.jurisdiction}${st.length ? `, ${st.join(", ")}` : ""}`}</title>
                <rect width={W} height={H} rx="6" fill={s.groupUpe[i] ? "var(--accent-soft)" : "var(--card)"} stroke={s.groupUpe[i] ? "var(--accent)" : "var(--rule)"} strokeDasharray={associate ? "5 4" : undefined} />
                <text className="t" x="12" y="23">{short(e.name, 23)}</text><text className="s" x="12" y="42">{e.code} · {e.jurisdiction} · {e.currency}</text><text className="s" x="12" y="61">{short(st.join(", ") || "Constituent Entity", 28)}</text>
              </g>
            );
          })}
        </g>
      </svg>
    </div>
    <p className="soft small">Lines show direct control, and the percentage is the direct interest of the controlling company. A dashed box is accounted for by the equity method.</p>
    <h2>Interests and status</h2>
    <div className="scroll"><table><thead><tr><th>Company</th><th>Jurisdiction</th><th>Status</th><th>Direct owners</th><th className="n">Outside owners, direct</th><th className="n">Held by the UPE in total</th><th className="n">Share in the calculation</th></tr></thead><tbody>
      {d.entities.map((e, i) => <tr key={e.id}><td className="name">{e.code} {e.name}</td><td>{e.jurisdiction}</td><td>{status(i).join(", ") || "Constituent Entity"}</td>
        <td>{d.holdings.filter((h) => h.investeeId === e.id).map((h, k) => <div key={k}>{name(h.holderId)} {percent(h.ratio, 1)}</div>)}</td>
        <td className="n">{s.groupUpe[i] ? "–" : percent(outside(i), 1)}</td><td className="n">{s.groupUpe[i] ? "–" : percent(s.upeOwnership[i], 1)}</td><td className="n">{percent(s.alpha[i], 1)}</td></tr>)}
    </tbody></table></div>
    <p className="soft small">The share in the calculation is below 100% only for Investment Entities, where the part of outside owners is left out (Article 7.4).</p>
    {dated.length > 0 && <><h2>Changes during the year</h2>
      <p className="soft">They are reported in the return as ownership changes. They do not split the calculation.</p>
      <div className="scroll"><table><thead><tr><th>Holder</th><th>Company held</th><th className="n">Interest</th><th>From</th><th>Until</th></tr></thead><tbody>
        {dated.map((h, k) => <tr key={k}><td>{name(h.holderId)}</td><td>{name(h.investeeId)}</td><td className="n">{percent(h.ratio, 1)}</td><td>{h.from ?? "Before the year"}</td><td>{h.until ?? "Still held"}</td></tr>)}
      </tbody></table></div></>}
  </>;
}
