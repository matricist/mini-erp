import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { bookFile } from "../lib/erp/files.ts";
import type { Book } from "../lib/erp/read.ts";
import { readFile } from "../lib/erp/read.ts";
import { SHEETS, type SheetKind } from "../lib/erp/spec.ts";
import { run as engine } from "../lib/run.ts";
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
    const go = () => { setRoute(read()); scrollTo(0, 0); };
    addEventListener("hashchange", go);
    return () => removeEventListener("hashchange", go);
  }, []);
  return route;
}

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

  const start = (b: Book, page: string) => { setBook(b); setUnsaved(false); setFailed(null); hide(new Set()); location.hash = href(page); };
  /** Sheets of the new files replace those of the same kind. */
  const open = async (files: FileList | null, onto: Book) => {
    let next = onto;
    try { for (const f of files ?? []) next = { ...next, ...(await readFile(f.name, new Uint8Array(await f.arrayBuffer()), next)) }; } catch (e) { setFailed((e as Error).message); return; }
    if (next === onto) return;
    start(next, "review");
    setUnsaved(onto !== next && Object.keys(onto).length > 0);
  };

  if (!book || !run) return <Start open={(f) => open(f, {})} start={start} failed={failed} />;
  const waiting = run.problems.filter((p) => p.stops).length + run.review.held.length + run.review.open.length;
  const [page, part] = path.split("/");
  const link = (to: string, label: ReactNode, count = 0) => <a key={to} href={href(to)} aria-current={(path || "review") === to ? "page" : undefined}><span>{label}</span>{count > 0 && <span className="count">{count}</span>}</a>;
  const kind = SHEETS.find((s) => s.kind === part)?.kind ?? "settings";
  const pages: Record<string, () => ReactNode> = {
    input: () => <Input key={kind} kind={kind as SheetKind} row={Number(query.get("row")) || null} />,
    structure: () => <StructurePage />, result: () => <Result />, elections: () => <Elections />, return: () => <ReturnPage />, tags: () => <Tags />,
  };
  return (
    <Current.Provider value={{ book, run, edit, hidden, hide }}>
      <div className="shell">
        <aside className="side">
          <strong>{String(run.info.group_name ?? "Unnamed group")}</strong>
          <div className="year soft small">{run.year ?? "No year"} · {String(run.info.currency ?? "no currency")}</div>
          <div className="foot">
            <Download name={`pillar2-input-${run.year ?? "draft"}.xlsx`} make={() => bookFile(book)} plain={!unsaved} done={() => setUnsaved(false)}>Save input</Download>
            <label className="button plain file">Add files<input type="file" multiple accept=".xlsx,.csv,.txt" aria-label="Add files" onChange={(e) => { open(e.target.files, book); e.target.value = ""; }} /></label>
            <button type="button" className="plain" onClick={() => { if (unsaved && !confirm("Changes have not been saved. Close this input?")) return; setBook(null); setUnsaved(false); location.hash = "#/"; }}>Close</button>
            <span className="soft small">Everything stays in this browser tab.{unsaved && " Changes are not saved yet."}</span>
          </div>
          <nav aria-label="Pages">
            <div className="group">Check</div>
            {link("review", "Review", waiting)}
            {link("structure", "Structure")}
            <div className="group">Result</div>
            {link("result", "Calculation")}
            {link("elections", "Effect of elections")}
            {link("return", "Return and files")}
            <div className="group">Input</div>
            {SHEETS.map((s) => link(`input/${s.kind}`, s.name))}
            <div className="group">Reference</div>
            {link("tags", "Tags and items")}
          </nav>
        </aside>
        <main>
          {failed && <div className="note bad" role="alert"><p>{failed}</p></div>}
          {(pages[page] ?? (() => <Review />))()}
          <Footer />
        </main>
      </div>
    </Current.Provider>
  );
}
