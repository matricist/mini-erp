/** The files that go out, and what only the XML asks for. */
import { useEffect, useState } from "react";
import { nextFile, postingPage } from "../lib/erp/files.ts";
import { sheetOf } from "../lib/erp/spec.ts";
import { returnWorkbook } from "../lib/gir/excel.ts";
import { versionOf } from "../lib/gir/build.ts";
import { type Version, VERSIONS } from "../lib/gir/schema.ts";
import { schemaErrors } from "../lib/gir/validate.ts";
import { workbook } from "../lib/workbook.ts";
import { Settings } from "./Input.tsx";
import { added, changed, countryName, Download, exact, Head, href, money, percent, useEngine } from "./parts.tsx";

/** From the user guides of both versions. */
const PERIOD: Record<Version, string> = { "1.0": "Exchanges between tax administrations until 15 June 2028", "2.0": "Exchanges from 25 June 2028, corrections of earlier returns included" };

export function ReturnPage() {
  const { run, book, edit } = useEngine(), xml = run.gir?.xml ?? null, tree = run.gir?.tree ?? null, stops = run.problems.filter((p) => p.stops), notes = run.problems.filter((p) => !p.stops);
  const [checked, setChecked] = useState<{ xml: string; errors: string[] } | { failed: string } | null>(null);
  useEffect(() => {
    let live = true;
    setChecked(null);
    if (xml) schemaErrors(xml).then((errors) => live && setChecked({ xml, errors }), (e) => live && setChecked({ failed: (e as Error).message }));
    return () => { live = false; };
  }, [xml]);
  const country = (code: string) => (run.data ? countryName(run.data, code) : code), year = run.year, corrections = run.info.message_type_indic === "GIR102" || (book.corrections?.length ?? 0) > 0;
  const version = versionOf(run.info), choose = (v: Version) => edit("settings", (rows) => {
    const row = rows.find((r) => String(r.cells.field).trim() === "schema_version");
    return row ? changed(rows, row.row, { value: v }) : added(rows, { field: "schema_version", value: v });
  });
  return <>
    <Head title="Return and files"><p className="soft">GloBE Information Return for {year ?? "the year"}.</p></Head>
    <fieldset className="versions"><legend>Version of the OECD schema</legend>
      {VERSIONS.map((v) => <label key={v}><input type="radio" name="schema" checked={v === version} onChange={() => choose(v)} /><span><b>{v}</b><span className="soft small">{PERIOD[v]}</span></span></label>)}
    </fieldset>
    {!xml ? <div className="note bad"><p>The return cannot be made yet.</p><ul>{stops.map((p, i) => <li key={i}>{p.text}{p.sheet && <> <a href={href(`input/${p.sheet}`)}>{sheetOf(p.sheet).name}</a></>}</li>)}</ul></div>
      : !checked ? <div className="note"><p>Checking the file against the OECD schema…</p></div>
      : "failed" in checked ? <div className="note bad"><p>The schema check could not run: {checked.failed}</p></div>
      : checked.errors.length ? <div className="note bad"><p>The file does not follow the OECD schema.</p><ul>{checked.errors.slice(0, 20).map((e) => <li key={e}>{e}</li>)}</ul></div>
      : <div className="note ok"><p>The file follows version {version} of the OECD schema. This checks its form, not whether the figures are right.</p></div>}

    <h2>Files</h2>
    <div className="card files">
      <div><span><b>Return as XML, version {version}</b><br /><span className="soft small">{run.gir?.messageRefId ? `Message reference ID ${run.gir.messageRefId}` : "For the tax administration"}</span></span><span><Download name={`gir-${year}-v${version}.xml`} disabled={!xml} make={() => xml!}>Download XML</Download></span></div>
      <div><span><b>Return as a workbook</b><br /><span className="soft small">The content of the XML, to be read by people</span></span><span><Download plain name={`gir-${year}-v${version}.xlsx`} disabled={!tree} make={() => returnWorkbook(tree!, { country })}>Download Excel</Download></span></div>
      <div><span><b>Top-up Tax entries</b><br /><span className="soft small">{run.entries.length ? `${run.entries.length} ${run.entries.length === 1 ? "entry" : "entries"} in the accounts and currency of the companies` : "No entry has to be made"}</span></span><span><Download plain name={`top-up-tax-entries-${year}.xlsx`} disabled={!run.entries.length} make={() => workbook([postingPage(run.entries)])}>Download Excel</Download></span></div>
      <div><span><b>Figures for next year</b><br /><span className="soft small">Balances to keep, figures for later tests, and the reference ID of every record sent</span></span><span><Download plain name={`next-year-${year}.xlsx`} disabled={!run.next} make={() => nextFile(run.next!)}>Download Excel</Download></span></div>
    </div>

    {notes.length > 0 && <><h2>Before you file</h2><div className="note"><ul>{notes.map((p, i) => <li key={i}>{p.text}{p.sheet && <> <a href={href(`input/${p.sheet}`)}>{sheetOf(p.sheet).name}</a></>}</li>)}</ul></div></>}

    {run.gir && run.gir.units.length > 0 && <><h2>What it reports</h2>
      <div className="scroll"><table><thead><tr><th>Jurisdiction</th><th>Part</th><th className="n">ETR</th><th className="n">QDMTT</th><th className="n">Top-up Tax</th><th>Taxing rights</th><th>Goes to</th></tr></thead><tbody>
        {run.gir.units.map((u, i) => <tr key={i}><td>{country(u.jurisdiction)}</td><td>{u.subgroup ?? "Main calculation"}</td><td className="n">{u.safeHarbour ? "Safe harbour" : percent(u.etr)}</td><td className="n">{money(u.qdmtt)}</td><td className="n">{money(u.topup)}</td><td>{u.taxedBy.map(country).join(", ") || "–"}</td><td>{u.receivers.map(country).join(", ")}</td></tr>)}
      </tbody></table></div></>}
    {run.entries.length > 0 && <><h2>Top-up Tax entries</h2>
      <div className="scroll"><table><thead><tr><th>Company</th><th>Date</th><th>Description</th><th>Account</th><th className="n">Debit</th><th className="n">Credit</th></tr></thead><tbody>
        {run.entries.flatMap((e, i) => e.lines.map((l, k) => <tr key={`${i}.${k}`}><td>{k ? "" : e.company}</td><td className="name">{k ? "" : e.date}</td><td>{k ? "" : `${e.description} (${e.currency})`}</td><td>{l.account || "No account mapped"}</td><td className="n">{l.amount > 0 ? exact(l.amount) : ""}</td><td className="n">{l.amount < 0 ? exact(-l.amount) : ""}</td></tr>))}
      </tbody></table></div></>}

    <Settings parts={["XML message", "XML records"]} />
    <p>To correct or delete records sent before, set the message type to GIR102 and list them in <a href={href("input/corrections")}>Corrections</a>{corrections && `, which now holds ${book.corrections?.length ?? 0}`}.</p>
    {run.gir && run.gir.records.length > 0 && xml && <details className="part"><summary>Reference IDs of the {run.gir.records.length} records</summary>
      <div className="scroll"><table><thead><tr><th>Section</th><th>Jurisdiction</th><th>Part</th><th>Type</th><th>Document reference ID</th><th>Corrects</th></tr></thead><tbody>
        {run.gir.records.map((x) => <tr key={x.docRefId}><td>{x.section}</td><td>{x.jurisdiction ?? ""}</td><td>{x.subgroup ?? ""}</td><td>{x.type}</td><td className="element">{x.docRefId}</td><td className="element">{x.corrDocRefId ?? ""}</td></tr>)}
      </tbody></table></div></details>}
  </>;
}
