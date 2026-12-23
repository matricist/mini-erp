"use client";
import { useState } from "react";
import { codesOf } from "../../lib/erp/codes.ts";

/** Chooses one tag or several for one amount. The form gets them as one text. */
export function Tags({ name, label, value, codes, required = false, none = "선택", onChange }: {
  name: string; label: string; value: string | null; codes: { code: string; name: string }[]; required?: boolean; none?: string; onChange?: (code: string) => void;
}) {
  const start = codesOf(value).filter((x) => codes.some((c) => c.code === x)), [list, setList] = useState(start.length ? start : [""]);
  const set = (next: string[]) => { setList(next.length ? next : [""]); onChange?.(next.filter(Boolean).join(" ")); };
  return (
    <>
      <input type="hidden" name={name} value={list.filter(Boolean).join(" ")} />
      {list.map((x, i) => (
        <select key={i} aria-label={i ? `${label}, ${i + 1}번째` : label} required={required && i === 0} value={x} style={i ? { marginTop: 6 } : undefined}
          onChange={(e) => set(e.target.value || i === 0 ? list.map((y, k) => (k === i ? e.target.value : y)) : list.filter((_, k) => k !== i))}>
          <option value="">{i ? "빼기" : none}</option>{codes.filter((c) => c.code === x || !list.includes(c.code)).map((c) => <option key={c.code} value={c.code}>{c.code} {c.name}</option>)}
        </select>
      ))}
      {list[list.length - 1] !== "" && codes.length > list.length && <button type="button" className="link small" onClick={() => setList([...list, ""])}>함께 붙일 태그 추가</button>}
    </>
  );
}
