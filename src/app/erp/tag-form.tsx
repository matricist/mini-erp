"use client";
import { useState } from "react";
import { codesOf, type P2Code } from "../../lib/erp/codes.ts";
import { resolve, told } from "../../lib/erp/overlaps.ts";
import type { FormState } from "../change.ts";
import { ActionForm } from "../forms.tsx";
import { Tags } from "./tags.tsx";

type CodeView = Pick<P2Code, "code" | "name" | "article" | "meaning" | "base" | "rate">;

/** Puts tags on an amount, asking only for what the tags that count need. */
export function TagForm({ action, entry, line, codes, role, others, current, currency, credit }: {
  action: (s: FormState, f: FormData) => Promise<FormState>; entry: number; line: number; codes: CodeView[]; role: string;
  /** Open lines of the same account and company besides this one. */
  others: number; current: string | null; currency: string; credit: boolean;
}) {
  const [text, setText] = useState(codesOf(current).filter((x) => codes.some((c) => c.code === x)).join(" "));
  const chosen = codesOf(text), { apply, notes, clash } = resolve(chosen, role), find = (x: string) => codes.find((c) => c.code === x)!;
  const used = apply.map(find), sized = used.find((c) => c.base), rated = used.find((c) => c.rate);
  if (!codes.length) return <p className="soft">이 계정에 쓸 수 있는 태그가 없습니다. 계정 매핑을 확인하거나, ERP에서 태그를 지우고 다시 올려 주세요.</p>;
  return (
    <ActionForm action={action} submit="정하기" className="stack">
      <input type="hidden" name="entry" value={entry} /><input type="hidden" name="line" value={line} />
      <div className="field">필라2 태그<Tags name="code" label="필라2 태그" value={current} codes={codes} required onChange={setText} /></div>
      {chosen.map(find).map((c) => <p className="soft small" key={c.code}>{chosen.length > 1 && `${c.code}: `}{c.meaning} ({c.article})</p>)}
      {clash ? <p className="small" style={{ color: "var(--warn)" }}>{clash.join("과 ")}이 함께 있을 때의 규칙이 없습니다. 하나만 고르거나 금액을 나눠 주세요.</p> : notes.map((n) => <p className="small" key={n.tags.join()}>{told(n)}</p>)}
      {sized?.base && <label className="field">{sized.code} 태그 금액, {currency}{!sized.base.required && " (선택)"}{credit && ", 대변이면 음수"}<input name="base" inputMode="decimal" required={sized.base.required} /><span className="small">{sized.base.what}</span></label>}
      {rated?.rate && <label className="field">태그 세율 (%){!rated.rate.required && " (선택)"}<input name="rate" inputMode="decimal" required={rated.rate.required} /><span className="small">{rated.rate.what}</span></label>}
      <div className="checks">
        {others > 0 && <label><input type="checkbox" name="alike" />같은 계정의 나머지 {others}줄에도</label>}
        {used.length > 0 && !used.some((c) => c.base?.required || c.rate?.required) && <label><input type="checkbox" name="always" />앞으로 이 계정의 기본값으로</label>}
      </div>
    </ActionForm>
  );
}
