import { type ReactNode, useState } from "react";
import sampleFile from "../../samples/sample-2025.xlsx?url";
import { template } from "../lib/erp/files.ts";
import type { Book } from "../lib/erp/read.ts";
import { CASES } from "../lib/cases.ts";
import { Download, Footer, href, SOURCE } from "./parts.tsx";

const SAMPLE = "pillar2-sample-2025.xlsx";
/** What the sample file holds, by sheet. */
const HOLDS = [
  ["Settings", "Group, year, currency and the header of the XML file"],
  ["Tagged trial balance", "The books of seven companies, split by Pillar Two tag"],
  ["Trial balance", "The plain one for comparison"],
  ["Control, Ownership", "Who controls whom, and who holds what percentage. A quarter of one company is sold in July"],
  ["Exchange rates, Account mapping", "Four currencies, and the accounts of the group connected with those of the engine"],
  ["Brought forward and managed", "A transfer pricing adjustment, and values that only go into the XML"],
  ["Jurisdictions", "The rules in force in five jurisdictions"],
];

/** The home page. `children` tells about the input that is open; `lost` says that the address asks for a page of an input that is not. */
export function Start({ open, start, failed, lost, children }: { children?: ReactNode; lost: boolean; open: (files: FileList | null) => void; start: (b: Book, page: string) => void; failed: string | null }) {
  const [taken, setTaken] = useState(false), [over, setOver] = useState(false);
  const pick = (label: string, plain: boolean) => <label className={`button file${plain ? " plain" : ""}`}>{label}<input type="file" multiple accept=".xlsx,.csv,.txt" aria-label={label} onChange={(e) => { open(e.target.files); e.target.value = ""; }} /></label>;
  return (
    <main className={over ? "start over" : "start"} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as globalThis.Node | null)) setOver(false); }} onDrop={(e) => { e.preventDefault(); setOver(false); open(e.dataTransfer.files); }}>
      <h1>Pillar Two engine</h1>
      <p className="lead">Turns the trial balance and group structure of one fiscal year into the Top-up Tax of an MNE Group and its GloBE Information Return, as the XML file of the OECD schema.</p>
      {children}
      {lost && <p className="note">No input is open. This page keeps nothing once it is closed or loaded again, so open the file you saved.</p>}
      <div className="row">
        {pick("Open your files", false)}
        <Download plain name="pillar2-input-template.xlsx" make={() => template()}>Download the template</Download>
      </div>
      {failed && <p className="message bad" role="alert">{failed}</p>}
      <p className="soft">You can also drop files on this page. Your figures stay on this computer: there is no server and no account, and the calculation runs in this browser tab.</p>

      <section className="card try" aria-labelledby="try">
        <h2 id="try">No data at hand? Use the sample file</h2>
        <p>An invented group, in the same form as your own input. Everything on screen comes from the file, so change it in Excel and open it again to see what happens.</p>
        <ol>
          <li><b>Download the sample.</b><br /><a className={taken ? "button plain" : "button"} href={sampleFile} download={SAMPLE} onClick={() => setTaken(true)}>Download {SAMPLE}</a></li>
          <li><b>Open the file you downloaded.</b> It is usually in your Downloads folder.<br />{pick("Open the sample file", !taken)}</li>
          <li><b>Settle the open points</b> on the Review page, or go on to the calculation and the XML.</li>
        </ol>
        <details><summary>What is in the file</summary>
          <dl>{HOLDS.map(([sheet, what]) => <div key={sheet} style={{ display: "contents" }}><dt>{sheet}</dt><dd>{what}</dd></div>)}</dl>
          <p>Left open on purpose: a dividend without a tag, deferred tax without its rate, an unknown tag on wages, and two accounts that differ from the plain trial balance. The other sheets are empty, because this group does not need them.</p>
        </details>
      </section>

      <section className="card try" aria-labelledby="cases">
        <h2 id="cases">Case studies</h2>
        <p>Small groups that show how the rules behave at their edges: one percent that moves the whole tax, tags that beat each other in turn, a loss that is taxed. Each case is calculated by this engine and opens in it.</p>
        <p><a className="button plain" href={href("cases")}>Look at the {CASES.length} cases</a></p>
      </section>

      <ol className="steps">
        <li><b>1. Give it one year</b>A trial balance whose amounts carry Pillar Two tags, who owns and controls whom, and the balances your ERP keeps from earlier years.</li>
        <li><b>2. See what needs a decision</b>Amounts without a tag, tags that contradict each other and trial balances that do not add up are listed with the reason.</li>
        <li><b>3. Take the results</b>The return as XML and as a workbook, the Top-up Tax entries for each company, and the balances to keep for next year.</li>
      </ol>
      <p className="soft small">
        Rather type it in? <button type="button" className="link" onClick={() => start({ settings: [] }, "input/settings")}>Start with an empty input</button>.
        {" "}How to prepare the files: <a href={`${SOURCE}/blob/main/docs/interface.md`}>input and output</a>.
      </p>
      <p className="soft small">This is a model for study and review. It is not tax advice and has not been tested by a tax administration.</p>
      <Footer />
    </main>
  );
}
