"use client";
import { useState } from "react";
import type { P2Code } from "../../lib/erp/codes.ts";
import type { FormState } from "../change.ts";
import { ActionForm } from "../forms.tsx";

type CodeView = Pick<P2Code, "code" | "name" | "article" | "when" | "base" | "rate">;

/** Puts a Pillar Two code on a line, asking only for what the code needs. */
export function TagForm({ action, entry, line, codes, others, current, currency, credit }: {
  action: (s: FormState, f: FormData) => Promise<FormState>; entry: number; line: number; codes: CodeView[];
  /** Open lines of the same account and company besides this one. */
  others: number; current: string | null; currency: string; credit: boolean;
}) {
  const [code, setCode] = useState(codes.some((c) => c.code === current) ? current! : "");
  const c = codes.find((x) => x.code === code);
  if (!codes.length) return <p className="soft">이 계정에 쓸 수 있는 코드가 없습니다. 계정 매핑을 확인하거나, ERP에서 코드를 지우고 다시 올려 주세요.</p>;
  return (
    <ActionForm action={action} submit="정하기" className="stack">
      <input type="hidden" name="entry" value={entry} /><input type="hidden" name="line" value={line} />
      <label className="field">필라2 코드<select name="code" required value={code} onChange={(e) => setCode(e.target.value)}><option value="">선택</option>{codes.map((x) => <option key={x.code} value={x.code}>{x.code} {x.name}</option>)}</select></label>
      {c && <p className="soft small">{c.when} ({c.article})</p>}
      {c?.base && <label className="field">기준 금액, {currency}{!c.base.required && " (선택)"}{credit && ", 대변이면 음수"}<input name="base" inputMode="decimal" required={c.base.required} /><span className="small">{c.base.what}</span></label>}
      {c?.rate && <label className="field">적용세율 (%){!c.rate.required && " (선택)"}<input name="rate" inputMode="decimal" required={c.rate.required} /><span className="small">{c.rate.what}</span></label>}
      <div className="checks">
        {others > 0 && <label><input type="checkbox" name="alike" />같은 계정의 나머지 {others}줄에도</label>}
        {c && !c.base?.required && !c.rate?.required && <label><input type="checkbox" name="always" />앞으로 이 계정의 기본값으로</label>}
      </div>
    </ActionForm>
  );
}
