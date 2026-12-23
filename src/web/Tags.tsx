/** The tags of the trial balance and the items typed in, to look things up. */
import { useState } from "react";
import { P2_CODES } from "../lib/erp/codes.ts";
import { ENTRIES } from "../lib/erp/entries.ts";
import { BASIS, OVERLAPS } from "../lib/erp/overlaps.ts";
import { Head } from "./parts.tsx";

export function Tags() {
  const [find, setFind] = useState(""), t = find.trim().toLowerCase(), hit = (...xs: (string | undefined)[]) => !t || xs.some((x) => x?.toLowerCase().includes(t));
  const items = (effect: "tax" | "return") => ENTRIES.filter((e) => e.effect === effect && hit(e.code, e.name, e.article));
  const tags = P2_CODES.filter((c) => hit(c.code, c.name, c.article, c.meaning));
  return <>
    <Head title="Tags and items"><p className="soft">Tags stand on amounts of the trial balance. Items are typed in as one value. Articles are those of the OECD Model Rules.</p></Head>
    <input type="search" aria-label="Search tags and items" placeholder="Search by code, name or article" value={find} onChange={(e) => setFind(e.target.value)} style={{ maxWidth: 340 }} />
    <h2>Tags of the trial balance</h2>
    <div className="scroll"><table><thead><tr><th>Tag</th><th>Name</th><th>Article</th><th>Meaning</th><th>Tag amount and rate</th></tr></thead><tbody>
      {tags.map((c) => <tr key={c.code}><td><b>{c.code}</b></td><td>{c.name}</td><td>{c.article}</td><td>{c.meaning}</td><td>{c.base && <div>Amount{c.base.required ? " (required)" : ""}: {c.base.what}</div>}{c.rate && <div>Rate{c.rate.required ? " (required)" : ""}: {c.rate.what}</div>}</td></tr>)}
    </tbody></table></div>
    {!t && <><h2>Several tags on one amount</h2>
      <p className="soft">A pair that is not here goes to review.</p>
      <div className="scroll"><table><thead><tr><th>Tags</th><th>With</th><th>Result</th><th>Why</th><th>Source</th></tr></thead><tbody>
        {OVERLAPS.map((o, i) => <tr key={i}><td>{o.a.join(", ")}</td><td>{o.b.join(", ")}</td><td>{o.result === "both" ? "Both count" : "The first prevails"}</td><td>{o.why}</td><td>{o.article}. {BASIS[o.basis]}{o.source.match(/\((.+)\)$/) && `: ${o.source.match(/\((.+)\)$/)![1]}`}</td></tr>)}
      </tbody></table></div></>}
    {([["tax", "Items that change the tax", "Balances brought forward and adjustments without a tag."], ["return", "Managed items", "They go into the XML and do not change the calculation."]] as const).map(([effect, title, what]) => <section key={effect}>
      <h2>{title}</h2><p className="soft">{what}</p>
      <div className="scroll"><table><thead><tr><th>Item</th><th>Name</th><th>Article</th><th>Given for</th><th>Place in the XML</th></tr></thead><tbody>
        {items(effect).map((e) => <tr key={e.code}><td><b>{e.code}</b></td><td>{e.name}{e.note && <div className="soft small">{e.note}</div>}</td><td>{e.article}</td><td>{e.of === "company" ? "Company" : "Jurisdiction"}{e.year && <div className="soft small">Year: {e.year}</div>}{e.partner && <div className="soft small">Counterparty: {e.partner}</div>}</td><td className="element">{e.element}</td></tr>)}
      </tbody></table></div></section>)}
  </>;
}
