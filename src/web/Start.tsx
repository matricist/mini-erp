import { template } from "../lib/erp/files.ts";
import type { Book } from "../lib/erp/read.ts";
import { sample } from "../lib/sample.ts";
import { Download } from "./parts.tsx";

const SOURCE = "https://github.com/matricist/mini-erp";

export function Start({ open, start, failed }: { open: (files: FileList | null) => void; start: (b: Book, page: string) => void; failed: string | null }) {
  return (
    <main className="start">
      <h1>Pillar Two engine</h1>
      <p className="lead">Turns the trial balance and group structure of one fiscal year into the Top-up Tax of an MNE Group and its GloBE Information Return, as the XML file of the OECD schema.</p>
      <div className="row">
        <button type="button" onClick={() => start(sample(), "result")}>Try it with a sample group</button>
        <label className="button plain file">Open your files<input type="file" multiple accept=".xlsx,.csv,.txt" aria-label="Open your files" onChange={(e) => { open(e.target.files); e.target.value = ""; }} /></label>
        <Download plain name="pillar2-input-template.xlsx" make={() => template()}>Download the template</Download>
      </div>
      {failed && <p className="message bad" role="alert">{failed}</p>}
      <p className="soft">Your figures stay on this computer. There is no server and no account: the calculation runs in this browser tab.</p>
      <ol className="steps">
        <li><b>1. Give it one year</b>A trial balance whose amounts carry Pillar Two tags, who owns and controls whom, and the balances your ERP keeps from earlier years.</li>
        <li><b>2. See what needs a decision</b>Amounts without a tag, tags that contradict each other and trial balances that do not add up are listed with the reason.</li>
        <li><b>3. Take the results</b>The return as XML and as a workbook, the Top-up Tax entries for each company, and the balances to keep for next year.</li>
      </ol>
      <p className="soft small">The sample is an invented group of seven companies in five jurisdictions. A few points are left open on purpose.</p>
      <p className="soft small">
        Rather type it in? <button type="button" className="link" onClick={() => start({ settings: [] }, "input/settings")}>Start with an empty input</button>.
        {" "}How to prepare the files: <a href={`${SOURCE}/blob/main/docs/interface.md`}>input and output</a>. <a href={SOURCE}>Source code</a>, free for non-commercial use with attribution.
      </p>
      <p className="soft small">This is a model for study and review. It is not tax advice and has not been tested by a tax administration.</p>
    </main>
  );
}
