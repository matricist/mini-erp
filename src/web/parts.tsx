/** What the screens share: the state, how figures are written, and small pieces of the page. */
import { createContext, type ReactNode, useContext, useState } from "react";
import type { Book, Cell, Row } from "../lib/erp/read.ts";
import type { SheetKind } from "../lib/erp/spec.ts";
import type { Run } from "../lib/run.ts";
import { XLSX } from "../lib/workbook.ts";

export interface State {
  book: Book;
  run: Run;
  edit: (kind: SheetKind, change: (rows: Row[]) => Row[]) => void;
  /** Codes of the companies left out of the chart. A view only: the calculation always has all of them. */
  hidden: ReadonlySet<string>;
  hide: (codes: ReadonlySet<string>) => void;
}
export const Current = createContext<State | null>(null);
export const useEngine = () => useContext(Current)!;
/** A run whose group could be made out and calculated. */
export function useResult() {
  const { run } = useEngine();
  return run.data && run.result ? { data: run.data, result: run.result, run } : null;
}

export const money = (x: number | null | undefined) => (x === null || x === undefined ? "–" : (Math.round(x) || 0).toLocaleString("en-US"));
/** With the cents an entry has. */
export const exact = (x: number) => x.toLocaleString("en-US", { maximumFractionDigits: 2 });
export const percent = (x: number | null | undefined, digits = 2) => (x === null || x === undefined ? "–" : `${(x * 100).toFixed(digits)}%`);
export const href = (page: string, query?: Record<string, string | number>) => `#/${page}${query ? `?${new URLSearchParams(Object.entries(query).map(([k, v]) => [k, String(v)]))}` : ""}`;

/** Adds a row, numbered after the last one. */
export const added = (rows: Row[], cells: Record<string, Cell>): Row[] => [...rows, { row: Math.max(1, ...rows.map((r) => r.row)) + 1, cells }];
/** Changes some cells of one row. */
export const changed = (rows: Row[], row: number, cells: Record<string, Cell>): Row[] => rows.map((r) => (r.row === row ? { ...r, cells: { ...r.cells, ...cells } } : r));

/** Hands a file to the person. It is made here and goes nowhere else. */
function save(name: string, content: Uint8Array | string) {
  const type = typeof content === "string" ? "application/xml" : XLSX, url = URL.createObjectURL(new Blob([content as BlobPart], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
export function Download({ name, make, children, plain, done, disabled }: { name: string; make: () => Promise<Uint8Array> | string; children: ReactNode; plain?: boolean; done?: () => void; disabled?: boolean }) {
  const [state, setState] = useState<"idle" | "busy" | string>("idle");
  const go = async () => {
    setState("busy");
    try { save(name, await make()); setState("idle"); done?.(); } catch (e) { setState(`The file could not be made: ${(e as Error).message}`); }
  };
  return <>
    <button type="button" className={plain ? "plain" : undefined} disabled={disabled || state === "busy"} onClick={go}>{children}</button>
    {state !== "idle" && state !== "busy" && <p className="message bad" role="alert">{state}</p>}
  </>;
}

export const Head = ({ title, children, actions }: { title: string; children?: ReactNode; actions?: ReactNode }) => (
  <div className="head"><div><h1>{title}</h1>{children}</div>{actions && <div className="row">{actions}</div>}</div>
);
export const NotYet = ({ title }: { title: string }) => <>
  <Head title={title} />
  <div className="note bad"><p>There is no calculation yet, because the input is incomplete. <a href={href("review")}>See what is missing</a></p></div>
</>;

/** The calculation a company belongs to, by its key: the main one of the jurisdiction, or a subgroup. */
export function unitName({ data, result }: NonNullable<ReturnType<typeof useResult>>, key: string) {
  const s = result.structure, jurisdiction = key.split("|")[0], i = s.groupKey.indexOf(key), name = countryName(data, jurisdiction);
  if (key.endsWith("|main|-") || i < 0) return name;
  const kind = s.jvmember[i] ? "JV Group" : s.ie[i] ? "Investment Entity" : s.stateless[i] ? "Stateless Entity" : "Minority-Owned";
  return `${name}, ${kind}: ${data.entities[i].name}`;
}
export const countryName = (d: { rules: { jurisdiction: string; name: string }[] }, code: string) => d.rules.find((r) => r.jurisdiction === code)?.name || code;

export const SOURCE = "https://github.com/matricist/mini-erp";
/** Where the calculation comes from. Plain links: nothing is loaded from these places. */
export const Footer = () => (
  <footer className="origin">
    <a className="model" href="https://github.com/matricist/oecd-pillar2-dx-model">
      <svg viewBox="0 0 16 16" width="28" height="28" aria-hidden="true"><path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" /></svg>
      <span><b>OECD Pillar Two DX model</b><span>The model behind this calculation, on GitHub</span></span>
    </a>
    <span className="small"><a href={SOURCE}>Source code of this engine</a>, free for non-commercial use with attribution · <a href="https://www.pillartwoportal.com">Pillar Two Portal</a></span>
  </footer>
);
