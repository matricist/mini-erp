"use client";
import { type ReactNode, useActionState, useState } from "react";
import type { Field, Values } from "../lib/events/types.ts";
import type { FormState } from "./change.ts";

type Action = (state: FormState, data: FormData) => Promise<FormState>;
export interface Option { id: number; name: string; currency: string }
export interface SecurityOption { id: number; name: string }
/** Names to choose from, by kind of field. */
export type Lists = Partial<Record<Field["kind"], SecurityOption[]>>;

export function Message({ state }: { state: FormState }) {
  if (state.error) return <p className="message bad" role="alert">{state.error}</p>;
  return state.done ? <p className="message" role="status">{state.done}</p> : null;
}

/** A form whose inputs keep what was typed when the server refuses it. */
export function ActionForm({ action, children, submit, plain, className = "fields" }: { action: Action; children?: ReactNode; submit: string; plain?: boolean; className?: string }) {
  const [state, setState] = useState<FormState>({});
  const [pending, setPending] = useState(false);
  return (
    <form className={className} onSubmit={async (e) => {
      e.preventDefault();
      setPending(true);
      try { setState((await action({}, new FormData(e.currentTarget))) ?? {}); } finally { setPending(false); }
    }}>
      {children}
      <div className="full row"><button className={plain ? "plain" : undefined} disabled={pending}>{pending ? "처리 중" : submit}</button><Message state={state} /></div>
    </form>
  );
}

function Input({ field: f, value, set, companies, securities, lists = {}, answering }: { field: Field; value: string; set: (v: string) => void; companies: Option[]; securities: SecurityOption[]; lists?: Lists; answering?: boolean }) {
  const common = { name: `v.${f.key}`, value, onChange: (e: { target: { value: string } }) => set(e.target.value) };
  const missing = !answering && (f.need === "posting" || f.need === "pillar2");
  return (
    <label className="field">
      {f.label}{f.need === "optional" && !/선택/.test(f.label) && " (선택)"}
      {f.kind === "select"
        ? <select {...common} required={f.need === "entry"}><option value="">{missing ? "모름 (회계에서 판단)" : "선택"}</option>{f.options!.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        : f.kind === "security"
          ? <select {...common} required={f.need === "entry"}><option value="">{missing ? "없음 또는 모름" : "선택"}</option>{securities.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        : f.kind === "counterparty" || f.kind === "payee"
          ? <select {...common} required={f.need === "entry"}><option value="">{f.need === "entry" ? "선택" : "적지 않음"}</option>{lists[f.kind]?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        : f.kind === "company"
          ? <select {...common} required={f.need === "entry"}><option value="">{f.need === "entry" ? "선택" : "외부"}</option>{companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          : <input {...common} inputMode="decimal" required={f.need === "entry"} placeholder={missing ? "모르면 비워 두세요" : undefined} />}
    </label>
  );
}

export interface TypeView { key: string; name: string; fields: Omit<Field, "when">[] }

export function EventForm({ action, type, companies, securities = [], lists, year, entityId, submit = "거래 저장" }: { lists?: Lists; action: Action; type: TypeView; companies: Option[]; securities?: SecurityOption[]; year: number; /** Set inside a company. */ entityId?: number; submit?: string }) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [entity, setEntity] = useState(entityId ? String(entityId) : "");
  const currency = companies.find((c) => String(c.id) === entity)?.currency;
  return (
    <ActionForm action={action} submit={submit}>
      <input type="hidden" name="type" value={type.key} />
      {entityId ? <input type="hidden" name="entity" value={entityId} /> : <label className="field">회사<select name="entity" required value={entity} onChange={(e) => setEntity(e.target.value)}><option value="">선택</option>{companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
      <label className="field">거래일<input type="date" name="date" required min={`${year}-01-01`} max={`${year}-12-31`} defaultValue={`${year}-12-31`} /></label>
      <label className="field">적요<input name="description" placeholder={type.name} /></label>
      {type.fields.filter((f) => f.need !== "derived").map((f) => (
        <Input key={f.key} lists={lists} securities={securities} companies={companies.filter((c) => String(c.id) !== entity)} value={values[f.key] ?? ""} set={(v) => setValues({ ...values, [f.key]: v })}
          field={f.kind === "money" && currency ? { ...f, label: `${f.label}, ${currency}` } : f} />
      ))}
    </ActionForm>
  );
}

/** The open questions of one event. */
export function AnswerForm({ action, id, type, questions, submit, securities = [] }: { securities?: SecurityOption[]; action: Action; id: number; type: string; questions: Omit<Field, "when">[]; submit: string }) {
  const [values, setValues] = useState<Values>({});
  return (
    <ActionForm action={action} submit={submit} className="stack">
      <input type="hidden" name="id" value={id} /><input type="hidden" name="type" value={type} />
      {questions.map((f) => (
        <div key={f.key}>
          <h3>{f.question} <span className={`tag ${f.need === "posting" ? "warn" : ""}`}>{f.need === "posting" ? "전표에 필요" : "필라2에 필요"}</span></h3>
          {f.why && <p className="soft small">{f.why}</p>}
          <div style={{ maxWidth: 380 }}><Input answering companies={[]} securities={securities} value={String(values[f.key] ?? "")} set={(v) => setValues({ ...values, [f.key]: v })} field={{ ...f, label: "답" }} /></div>
        </div>
      ))}
    </ActionForm>
  );
}

interface EntryLine { account: string; debit: string; credit: string; partner: string; tag: string }
const BLANK: EntryLine = { account: "", debit: "", credit: "", partner: "", tag: "" };

export function EntryForm({ action, entityId, companies, accounts, tags, year, event, solo, opening: isOpening = false }: {
  action: Action; entityId: number; companies: Option[]; year: number; accounts: { code: string; name: string }[]; tags: [string, string][];
  /** No group, so no counterparty in it and no Pillar Two treatment. */
  solo?: boolean; opening?: boolean;
  event?: { id: number; date: string; description: string };
}) {
  const [state, submit, pending] = useActionState(action, {});
  const [head, setHead] = useState({ date: event?.date ?? `${year}-${isOpening ? "01-01" : "12-31"}`, description: event?.description ?? (isOpening ? "기초잔액" : "") });
  const [opening, setOpening] = useState(isOpening);
  const [lines, setLines] = useState<EntryLine[]>([BLANK, BLANK]);
  const set = (i: number, patch: Partial<EntryLine>) => setLines(lines.map((l, k) => (k === i ? { ...l, ...patch } : l)));
  const sum = (k: "debit" | "credit") => lines.reduce((s, l) => s + (Number(l[k].replaceAll(",", "")) || 0), 0);
  const debit = sum("debit"), credit = sum("credit"), difference = Math.round((debit - credit) * 100) / 100;
  const show = (x: number) => x.toLocaleString("ko-KR", { maximumFractionDigits: 2 });
  return (
    <form action={submit} className="stack">
      {event && <input type="hidden" name="event" value={event.id} />}<input type="hidden" name="entity" value={entityId} />
      <div className="card" style={{ display: "grid", gap: 14, gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))" }}>
        <label className="field">전표일<input type="date" name="date" required min={`${year}-01-01`} max={`${year}-12-31`} value={head.date} onChange={(e) => setHead({ ...head, date: e.target.value })} /></label>
        <label className="field">적요<input name="description" required value={head.description} onChange={(e) => setHead({ ...head, description: e.target.value })} /></label>
      </div>
      <div className="scroll">
        <table className="lines" style={{ minWidth: solo ? 560 : 900 }}>
          <thead><tr><th>계정과목</th><th className="n">차변</th><th className="n">대변</th>{!solo && <><th>상대 그룹사</th><th>필라2 처리</th></>}<th /></tr></thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={i}>
                <td><select name="account" aria-label="계정과목" value={l.account} onChange={(e) => set(i, { account: e.target.value })}><option value="">선택</option>{accounts.map((a) => <option key={a.code} value={a.code}>{a.code} {a.name}</option>)}</select></td>
                <td><input name="debit" aria-label="차변" inputMode="decimal" style={{ textAlign: "right" }} value={l.debit} onChange={(e) => set(i, { debit: e.target.value, credit: "" })} /></td>
                <td><input name="credit" aria-label="대변" inputMode="decimal" style={{ textAlign: "right" }} value={l.credit} onChange={(e) => set(i, { credit: e.target.value, debit: "" })} /></td>
                {!solo && <><td><select name="partner" aria-label="상대 그룹사" value={l.partner} onChange={(e) => set(i, { partner: e.target.value })}><option value="">없음</option>{companies.filter((c) => c.id !== entityId).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></td>
                <td><select name="tag" aria-label="필라2 처리" value={l.tag} onChange={(e) => set(i, { tag: e.target.value })}><option value="">계정과목의 기본 처리</option>{tags.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></td></>}
                <td>{lines.length > 2 && <button type="button" className="plain" onClick={() => setLines(lines.filter((_, k) => k !== i))}>삭제</button>}</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr className="sum"><td><button type="button" className="plain" onClick={() => setLines([...lines, BLANK])}>줄 추가</button></td><td className="n">{show(debit)}</td><td className="n">{show(credit)}</td><td colSpan={solo ? 1 : 3}>{difference === 0 ? (debit > 0 ? "차변과 대변이 맞습니다." : "") : <span className="message bad">차이 {show(difference)}</span>}</td></tr></tfoot>
        </table>
      </div>
      {!event && <label className="row" style={{ gap: 0 }}><input type="checkbox" name="opening" checked={opening} onChange={(e) => setOpening(e.target.checked)} />기초잔액 전표</label>}
      <div className="row">
        <button name="intent" value="post" disabled={pending || difference !== 0 || debit === 0}>확정</button>
        <button name="intent" value="draft" className="plain" disabled={pending}>임시 저장</button>
        <Message state={state} />
      </div>
    </form>
  );
}
