import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { bookFile } from "../lib/erp/files.ts";
import type { Book } from "../lib/erp/read.ts";
import { readFile } from "../lib/erp/read.ts";
import { SHEETS, type SheetKind } from "../lib/erp/spec.ts";
import { run as engine } from "../lib/run.ts";
import { Cases } from "./Cases.tsx";
import { Elections } from "./Elections.tsx";
import { Input } from "./Input.tsx";
import { Current, Download, Footer, href, type State } from "./parts.tsx";
import { Result } from "./Result.tsx";
import { ReturnPage } from "./Return.tsx";
import { Review } from "./Review.tsx";
import { Start } from "./Start.tsx";
import { StructurePage } from "./Structure.tsx";
import { Tags } from "./Tags.tsx";

/** The page and its options, from the part of the address behind #. Nothing after # is ever sent to a server. */
function useRoute() {
  const read = () => { const [path, query] = location.hash.replace(/^#\/?/, "").split("?"); return { path, query: new URLSearchParams(query) }; };
  const [route, setRoute] = useState(read);
  useEffect(() => {
    let last = read().path;
    // Another variant of the same case keeps its place on the page.
    const go = () => { const next = read(); setRoute(next); if (next.path !== last || !last.startsWith("cases/")) scrollTo(0, 0); last = next.path; };
    addEventListener("hashchange", go);
    return () => removeEventListener("hashchange", go);
  }, []);
  return route;
}

/** The pages in the order of the work. Each one leads to the next. */
const STEPS = [["review", "Review"], ["structure", "Structure"], ["result", "Calculation"], ["elections", "Effect of elections"], ["return", "Return and files"]];
const HOME = "#/";

export function App() {
  const [book, setBook] = useState<Book | null>(null), [unsaved, setUnsaved] = useState(false), [failed, setFailed] = useState<string | null>(null), [hidden, hide] = useState<ReadonlySet<string>>(new Set());
  const { path, query } = useRoute();
  const run = useMemo(() => (book ? engine(book, { now: new Date() }) : null), [book]);
  const edit = useCallback<State["edit"]>((kind, change) => { setBook((b) => ({ ...b, [kind]: change(b?.[kind] ?? []) })); setUnsaved(true); }, []);

  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [unsaved]);

  useEffect(() => setFailed(null), [path]);

  /** Whether the open input may go. Asks only when something would be lost. */
  const mayGo = () => !unsaved || confirm("Changes to the open input have not been saved. Discard them?");
  const start = (b: Book, page: string) => { setBook(b); setUnsaved(false); setFailed(null); hide(new Set()); location.hash = href(page); };
  /** Sheets of the new files replace those of the same kind. */
  const open = async (files: FileList | null, onto: Book) => {
    let next = onto;
    try { for (const f of files ?? []) next = { ...next, ...(await readFile(f.name, new Uint8Array(await f.arrayBuffer()), next)) }; } catch (e) { setFailed((e as Error).message); return; }
    if (next === onto || (!Object.keys(onto).length && !mayGo())) return;
    start(next, "review");
    setUnsaved(onto !== next && Object.keys(onto).length > 0);
  };

  if (path === "cases" || path.startsWith("cases/")) return <Cases id={path.split("/")[1]} variant={Number(query.get("variant")) || 1} back={book !== null} open={(b) => { if (mayGo()) start(b, "structure"); }} />;
  if (!book || !run || !path) return (
    <Start open={(f) => open(f, {})} start={(b, page) => mayGo() && start(b, page)} failed={failed} lost={!book && Boolean(path)}>
      {book && run && <section className="card current" aria-label="Open input">
        <p><b>{String(run.info.group_name ?? "Unnamed group")}, {run.year ?? "no year"}</b> is open{unsaved && ", with changes that are not saved yet"}. Opening other files here replaces it.</p>
        <div className="row">
          <a className="button" href={href("review")}>Go back to it</a>
          <Download plain name={`pillar2-input-${run.year ?? "draft"}.xlsx`} make={() => bookFile(book)} done={() => setUnsaved(false)}>Save input</Download>
          <button type="button" className="plain" onClick={() => { if (mayGo()) { setBook(null); setUnsaved(false); } }}>Close it</button>
        </div>
      </section>}
    </Start>
  );
  const waiting = run.problems.filter((p) => p.stops).length + run.review.held.length + run.review.open.length;
  const [page, part] = path.split("/");
  const link = (to: string, label: ReactNode, count = 0) => <a key={to} href={href(to)} aria-current={path === to ? "page" : undefined}><span>{label}</span>{count > 0 && <span className="count">{count}</span>}</a>;
  const kind = SHEETS.find((s) => s.kind === part)?.kind ?? "settings";
  const pages: Record<string, () => ReactNode> = {
    input: () => <Input key={kind} kind={kind as SheetKind} row={Number(query.get("row")) || null} />,
    structure: () => <StructurePage />, result: () => <Result />, elections: () => <Elections />, return: () => <ReturnPage />, tags: () => <Tags />,
  };
  const known = page === "input" ? `input/${kind}` : page in pages ? page : "review", at = STEPS.findIndex(([to]) => to === known);
  return (
    <Current.Provider value={{ book, run, edit, hidden, hide }}>
      <div className="shell">
        <aside className="side">
          <a className="home" href={HOME}><span aria-hidden="true">← </span>Home</a>
          <strong>{String(run.info.group_name ?? "Unnamed group")}</strong>
          <div className="year soft small">{run.year ?? "No year"} · {String(run.info.currency ?? "no currency")}</div>
          <div className="foot">
            <Download name={`pillar2-input-${run.year ?? "draft"}.xlsx`} make={() => bookFile(book)} plain={!unsaved} done={() => setUnsaved(false)}>Save input</Download>
            <label className="button plain file">Add files<input type="file" multiple accept=".xlsx,.csv,.txt" aria-label="Add files" onChange={(e) => { open(e.target.files, book); e.target.value = ""; }} /></label>
            <a className="button plain" href={HOME}>New input</a>
            <span className="soft small"><span className="wide-only">Everything stays in this browser tab.</span>{unsaved && " Changes are not saved yet."}</span>
          </div>
          <label className="jump">Page
            <select aria-label="Page" value={known} onChange={(e) => { location.hash = href(e.target.value); }}>
              <optgroup label="Check and result">{STEPS.map(([to, label]) => <option key={to} value={to}>{label}{to === "review" && waiting > 0 && ` (${waiting})`}</option>)}</optgroup>
              <optgroup label="Input">{SHEETS.map((x) => <option key={x.kind} value={`input/${x.kind}`}>{x.name}</option>)}</optgroup>
              <optgroup label="Reference"><option value="tags">Tags and items</option><option value="cases">Case studies</option></optgroup>
            </select>
          </label>
          <nav aria-label="Pages">
            <div className="group">Check</div>
            {link("review", "Review", waiting)}
            {link("structure", "Structure")}
            <div className="group">Result</div>
            {STEPS.slice(2).map(([to, label]) => link(to, label))}
            <div className="group">Input</div>
            {SHEETS.map((s) => link(`input/${s.kind}`, s.name))}
            <div className="group">Reference</div>
            {link("tags", "Tags and items")}
            {link("cases", "Case studies")}
          </nav>
        </aside>
        <main>
          {failed && <div className="note bad" role="alert"><p>{failed}</p></div>}
          {(pages[page] ?? (() => <Review />))()}
          <nav className="next" aria-label="Next page">
            {at > 0 ? <a href={href(STEPS[at - 1][0])}>← {STEPS[at - 1][1]}</a> : at < 0 ? <a href={href("review")}>← Review</a> : <a href={HOME}>← Home</a>}
            {at < 0 ? <a href={href("result")}>Calculation →</a> : at < STEPS.length - 1 ? <a href={href(STEPS[at + 1][0])}>{STEPS[at + 1][1]} →</a> : <a href={HOME}>New input →</a>}
          </nav>
          <Footer />
        </main>
      </div>
    </Current.Provider>
  );
}
