/** The input, sheet by sheet, as it would stand in the file. */
import { useEffect, useMemo, useRef, useState } from "react";
import { ACCOUNTS } from "../lib/accounts.ts";
import { ENTRIES } from "../lib/erp/entries.ts";
import { type Part, SETTINGS } from "../lib/erp/info.ts";
import type { Cell, Row } from "../lib/erp/read.ts";
import { type Column, type SheetKind, sheetOf } from "../lib/erp/spec.ts";
import { ELECTION_KEYS, ELECTIONS } from "../lib/pillar2/elections.ts";
import { added, changed, Head, useEngine } from "./parts.tsx";

const PAGE = 100;
/** Columns whose values come from a list of the engine. */
const LISTS: Partial<Record<string, [string, string][]>> = {
  "settings.field": SETTINGS.map((s) => [s.field, s.label]),
  "accounts.target": ACCOUNTS.map((a) => [a.code, a.name]),
  "entries.item": ENTRIES.map((e) => [e.code, e.name]),
  "elections.election": ELECTION_KEYS.map((k) => [k, ELECTIONS[k].name]),
};
const parsed = (text: string, type: Column["type"]): Cell => {
  const t = text.trim(), n = Number(t.replaceAll(",", ""));
  return t === "" ? null : (type === "number" || type === "amount") && Number.isFinite(n) ? n : t;
};
const shown = (x: Cell | undefined, type: Column["type"]) => (x === null || x === undefined ? "" : type === "amount" && typeof x === "number" ? x.toLocaleString("en-US", { maximumFractionDigits: 2 }) : String(x));

export function Input({ kind, row }: { kind: SheetKind; row: number | null }) {
  if (kind === "settings") return <><Head title="Settings"><p className="soft">{sheetOf("settings").what}. An empty field takes the value shown in grey.</p></Head><Settings /></>;
  return <Table kind={kind} row={row} />;
}

export function Settings({ parts }: { parts?: Part[] }) {
  const { book, edit, run } = useEngine(), rows = book.settings ?? [];
  const value = (field: string) => { const v = rows.find((r) => String(r.cells.field).trim() === field)?.cells.value; return v === null || v === undefined ? "" : String(v); };
  const set = (field: string, v: Cell) => edit("settings", (rs) => { const r = rs.find((x) => String(x.cells.field).trim() === field); return r ? changed(rs, r.row, { value: v }) : added(rs, { field, value: v }); });
  const companies = book.companies ?? [];
  return <>
    {(parts ?? [...new Set(SETTINGS.map((s) => s.part))]).map((part) => (
      <section key={part} className="part">
        <h2>{part}</h2>
        <form className="fields card" onSubmit={(e) => e.preventDefault()}>
          {SETTINGS.filter((s) => s.part === part).map((s) => {
            const v = value(s.field), wrong = run.review.faults.some((f) => f.sheet === "settings" && f.text.includes(s.label));
            const options = s.type === "choice" ? s.options! : s.type === "yes" ? [["yes", "Yes"], ["no", "No"]] : s.type === "company" ? companies.map((c) => [String(c.cells.company ?? ""), `${c.cells.company} ${c.cells.name ?? ""}`]) : null;
            return (
              <label key={s.field} className="field">{s.label}{s.required && " (required)"}
                {options ? (
                  <select value={v} aria-invalid={wrong} onChange={(e) => set(s.field, e.target.value || null)}>
                    <option value="">{s.otherwise ? `Empty: ${s.otherwise}` : "Empty"}</option>
                    {options.map(([code, label]) => <option key={code} value={code}>{s.type === "choice" ? `${code} ${label}` : label}</option>)}
                    {v && !options.some(([code]) => code === v) && <option value={v}>{v} (unknown)</option>}
                  </select>
                ) : <input key={v} defaultValue={v} aria-invalid={wrong} placeholder={s.otherwise} onBlur={(e) => e.target.value !== v && set(s.field, parsed(e.target.value, s.type === "number" || s.type === "percent" ? "number" : "text"))} />}
                {s.note && <span className="small">{s.note}</span>}
                {s.element && <span className="small element">{s.element}</span>}
              </label>
            );
          })}
        </form>
      </section>
    ))}
  </>;
}

function Table({ kind, row }: { kind: SheetKind; row: number | null }) {
  const { book, edit, run } = useEngine(), sheet = sheetOf(kind), rows = useMemo(() => book[kind] ?? [], [book, kind]);
  const [find, setFind] = useState(""), [page, setPage] = useState(() => Math.max(0, Math.floor(rows.findIndex((r) => r.row === row) / PAGE)));
  const wanted = useRef<HTMLTableRowElement>(null);
  useEffect(() => { wanted.current?.scrollIntoView({ block: "center" }); }, [row]);

  const issues = useMemo(() => {
    const out = new Map<number, string>(), put = (r: number, t: string) => out.set(r, [out.get(r), t].filter(Boolean).join(". "));
    for (const f of run.review.faults) if (f.sheet === kind && f.row !== null) put(f.row, f.text);
    if (kind === "balances") for (const a of run.review.open) put(a.row, a.issue ?? "");
    return out;
  }, [run, kind]);
  const names = kind === "balances" || kind === "check" ? new Map((book.accounts ?? []).map((r) => [String(r.cells.account), String(r.cells.name ?? "")])) : null;
  const text = find.trim().toLowerCase(), found = text ? rows.filter((r) => Object.values(r.cells).some((c) => String(c ?? "").toLowerCase().includes(text)) || (names?.get(String(r.cells.account)) ?? "").toLowerCase().includes(text)) : rows;
  const pages = Math.max(1, Math.ceil(found.length / PAGE)), now = Math.min(page, pages - 1);
  const add = () => { edit(kind, (rs) => added(rs, {})); setFind(""); setPage(Math.floor(rows.length / PAGE)); };

  return <>
    <Head title={sheet.name} actions={<button type="button" onClick={add}>Add a row</button>}><p className="soft">{sheet.note}</p></Head>
    {rows.length > 8 && <div className="row tools">
      <input type="search" aria-label="Search" placeholder="Search" value={find} onChange={(e) => { setFind(e.target.value); setPage(0); }} style={{ maxWidth: 260 }} />
      <span className="soft small">{found.length === rows.length ? `${rows.length} rows` : `${found.length} of ${rows.length} rows`}</span>
      {pages > 1 && <>
        <button type="button" className="plain" disabled={now === 0} onClick={() => setPage(now - 1)}>Previous</button>
        <span className="soft small">Page {now + 1} of {pages}</span>
        <button type="button" className="plain" disabled={now === pages - 1} onClick={() => setPage(now + 1)}>Next</button>
      </>}
    </div>}
    {!rows.length ? <div className="card"><p>This sheet is empty. Add a row here, or add a file with the sheet {sheet.name}.</p></div> : (
      <div className="scroll">
        <table className="edit">
          <thead><tr><th>Row</th>{sheet.columns.map((c) => <th key={c.key} className={c.type === "amount" || c.type === "number" ? "n" : undefined} title={c.note}>{c.label}{c.required && " *"}</th>)}<th><span className="soft">Remove</span></th></tr></thead>
          <tbody>
            {found.slice(now * PAGE, (now + 1) * PAGE).map((r) => (
              <tr key={r.row} ref={r.row === row ? wanted : undefined} className={[r.row === row && "found", issues.has(r.row) && "bad"].filter(Boolean).join(" ") || undefined}>
                <td className="name" title={issues.get(r.row)}>{r.row}{issues.has(r.row) && " !"}</td>
                {sheet.columns.map((c) => <td key={c.key}><Field kind={kind} column={c} row={r} hint={c.key === "name" ? names?.get(String(r.cells.account)) : undefined} set={(v) => edit(kind, (rs) => changed(rs, r.row, { [c.key]: v }))} /></td>)}
                <td><button type="button" className="danger" aria-label={`Remove row ${r.row}`} onClick={() => edit(kind, (rs) => rs.filter((x) => x !== r))}>Remove</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}
    {[...issues].slice(0, 20).map(([r, t]) => <p key={r} className="message bad">Row {r}: {t}</p>)}
    <details className="part"><summary>What the columns mean</summary>
      <div className="scroll"><table><thead><tr><th>Column</th><th>Heading in the file</th><th>Meaning</th></tr></thead><tbody>
        {sheet.columns.map((c) => <tr key={c.key}><td className="name">{c.label}{c.required && " *"}</td><td className="name element">{c.field}</td><td>{[c.note, c.options?.map(([v, l]) => `${v} ${l}`).join("; ")].filter(Boolean).join(". ")}</td></tr>)}
      </tbody></table></div>
    </details>
  </>;
}

function Field({ kind, column: c, row, set, hint }: { kind: SheetKind; column: Column; row: Row; set: (v: Cell) => void; hint?: string }) {
  const value = shown(row.cells[c.key], c.type), label = `${c.label}, row ${row.row}`, several = /set apart by a space/.test(c.note);
  const options = LISTS[`${kind}.${c.key}`] ?? (several ? undefined : c.options) ?? (c.type === "yes" ? ([["yes", "Yes"], ["no", "No"]] as [string, string][]) : undefined);
  if (options) return (
    <select value={value} aria-label={label} onChange={(e) => set(e.target.value || null)}>
      <option value=""></option>
      {options.map(([v, l]) => <option key={v} value={v}>{c.type === "yes" || v === l ? l : `${v} ${l}`}</option>)}
      {value && !options.some(([v]) => v === value) && <option value={value}>{value}</option>}
    </select>
  );
  const numeric = c.type === "amount" || c.type === "number";
  return <input key={value} aria-label={label} className={numeric ? "n" : c.key === "name" || c.key === "original" ? "wide" : undefined} defaultValue={value} placeholder={hint} inputMode={numeric ? "decimal" : undefined}
    onBlur={(e) => e.target.value !== value && set(parsed(e.target.value, c.type))} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />;
}
