/** What each election would do to the tax, and whether a safe harbour is open. */
import { useMemo } from "react";
import { effect } from "../lib/pillar2/calculate.ts";
import { definition, ELECTION_KEYS, type ElectionKey, isElected, type Target } from "../lib/pillar2/elections.ts";
import { added, countryName, Head, href, money, NotYet, percent, useEngine, useResult } from "./parts.tsx";

export function Elections() {
  const r = useResult(), { edit } = useEngine();
  const rows = useMemo(() => {
    if (!r) return [];
    const { data: d, result: p } = r, located = [...new Set(d.entities.flatMap((e, i) => (p.structure.groupKey[i] ? [e.jurisdiction] : [])))];
    const targets = (k: ElectionKey): Target[] => {
      const scope = definition(k).scope;
      if (scope === "group") return [{ jurisdiction: null, entityId: null }];
      if (scope === "jurisdiction") return located.map((jurisdiction) => ({ jurisdiction, entityId: null }));
      return d.entities.filter((e) => k !== "1.5.3" || e.excluded).map((e) => ({ jurisdiction: null, entityId: e.id }));
    };
    return ELECTION_KEYS.filter((k) => definition(k).calculated).flatMap((key) => targets(key).map((target) => ({ key, target, on: isElected(d.elections, d.fiscalYear.year, key, target), change: effect(d, p, key, target) })));
  }, [r?.result]);
  if (!r) return <NotYet title="Effect of elections" />;
  const { data: d, result: p } = r, year = d.fiscalYear.year;
  const where = (t: Target) => (t.jurisdiction ? countryName(d, t.jurisdiction) : t.entityId ? d.entities.find((e) => e.id === t.entityId)!.name : "Group");
  const matter = rows.filter((x) => x.on || Math.abs(x.change) >= 0.5), answer = (x: boolean | null) => (x === null ? "Not tested" : x ? "Passed" : "Not passed");
  const elect = (key: ElectionKey, t: Target) => edit("elections", (rs) => added(rs, { election: key, country: t.jurisdiction, company: d.entities.find((e) => e.id === t.entityId)?.code ?? null, from: year, until: null }));
  return <>
    <Head title="Effect of elections"><p className="soft">How much more or less Top-up Tax the group would pay in {year}, in {d.settings.currency}, with one election changed and everything else as it is. Later years are not considered. Elections in force are kept in the sheet <a href={href("input/elections")}>Elections</a>.</p></Head>
    <div className="scroll"><table><thead><tr><th>Election</th><th>For</th><th>Term</th><th>Now</th><th className="n">Effect of changing it</th><th /></tr></thead><tbody>
      {matter.map(({ key, target, on, change }) => { const e = definition(key); return (
        <tr key={`${key}${target.jurisdiction}${target.entityId}`}><td>{e.name} <span className="soft small">{e.article}</span><div className="soft small">{e.note}</div></td><td>{where(target)}</td><td className="name">{{ five: "Five years", annual: "One year", once: "First return" }[e.term]}</td>
          <td><span className={on ? "tag ok" : "tag"}>{on ? "Elected" : "Not elected"}</span></td><td className="n">{change > 0 ? "+" : ""}{money(change)}</td>
          <td>{!on && <button type="button" className="plain" onClick={() => elect(key, target)}>Elect</button>}</td></tr>); })}
      {!matter.length && <tr><td colSpan={6}>No election changes the tax of this year.</td></tr>}
    </tbody></table></div>
    <p className="soft small">{rows.length - matter.length} further combinations of election and jurisdiction or company make no difference this year. Elections that the engine only reports, or that need amounts entered by hand, are not in this table.</p>

    <h2>Transitional CbCR Safe Harbour and de minimis exclusion</h2>
    <div className="scroll"><table className="fit pin"><thead><tr><th>Jurisdiction</th><th className="n">CbCR revenue</th><th className="n">CbCR profit</th><th className="n">Simplified ETR</th><th>De minimis test</th><th>Simplified ETR test</th><th>Routine profits test</th><th>Safe harbour</th><th>De minimis exclusion (5.5)</th></tr></thead><tbody>
      {p.tests.map((t) => <tr key={t.key}><td>{countryName(d, t.jurisdiction)}{t.jv !== null && `, JV Group: ${d.entities[t.jv].name}`}</td><td className="n">{money(t.tcsh.revenue)}</td><td className="n">{money(t.tcsh.profit)}</td><td className="n">{percent(t.tcsh.etr)}</td>
        <td>{answer(t.tcsh.deMinimis)}</td><td>{answer(t.tcsh.simplifiedEtr)}</td><td>{answer(t.tcsh.routine)}</td><td>{t.tcsh.blocked ?? (t.tcsh.applied ? "Applied" : t.tcsh.passes ? "Available, not elected" : "Not available")}</td>
        <td>{t.deMinimis.applied ? "Applied" : t.deMinimis.passes === null ? "Not tested: euro rate missing" : t.deMinimis.passes ? "Available, not elected" : "Not available"}</td></tr>)}
    </tbody></table></div>
    <p className="soft small">Whether an earlier year went by without the safe harbour is taken from the sheet <a href={href("input/countries")}>Jurisdictions</a>, because earlier returns are not in the input.</p>
    {(["utprsh", "sbs"] as const).map((k) => p.groupHarbours[k].blocked && <p key={k} className="soft small">{definition(k).name}: {p.groupHarbours[k].blocked}</p>)}
  </>;
}
