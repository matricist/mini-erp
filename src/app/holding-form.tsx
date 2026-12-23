"use client";
import { useState } from "react";
import { type Advice, type Choice, type Subject, type Treatment, TREATMENTS } from "../lib/pillar2/advice.ts";
import { AdviceBox } from "./advice-box.tsx";
import type { FormState } from "./change.ts";
import { ActionForm } from "./forms.tsx";

const QUESTION: Record<Subject, string> = { dividend: "제외배당인가요?", gain: "제외지분손익인가요?" };

/** The treatment of a dividend or a gain of the investment module, chosen next to the suggestion. */
export function HoldingForm({ action, id, type, subject, advice, currency, choice }: {
  action: (s: FormState, f: FormData) => Promise<FormState>; id: number; type: string; subject: Subject; advice: Advice; currency: string; choice: Choice | null;
}) {
  const [treatment, setTreatment] = useState<string>(choice?.treatment ?? ""), [excluded, setExcluded] = useState(choice?.treatment === "partial" ? String(choice.excluded) : "");
  const names = TREATMENTS[subject];
  return (
    <ActionForm action={action} submit={choice ? "다시 정하기" : "정하기"} className="stack">
      <input type="hidden" name="id" value={id} /><input type="hidden" name="type" value={type} />
      <h3>{QUESTION[subject]}</h3>
      <AdviceBox basis={advice.basis} suggestion={advice.treatment && `${names[advice.treatment]}${advice.treatment === "partial" ? ` ${advice.excluded.toLocaleString("ko-KR")} ${currency}` : ""}`}
        fill={() => { setTreatment(advice.treatment!); setExcluded(advice.treatment === "partial" ? String(advice.excluded) : ""); }} />
      <label className="field">필라2 처리<select name="v.treatment" required value={treatment} onChange={(e) => setTreatment(e.target.value)}>
        <option value="">선택</option>{(Object.entries(names) as [Treatment, string][]).map(([k, n]) => <option key={k} value={k}>{n}</option>)}
      </select></label>
      {treatment === "partial" && <label className="field">배당 중 제외배당 금액, {currency}<input name="v.excluded" inputMode="decimal" required value={excluded} onChange={(e) => setExcluded(e.target.value)} /></label>}
    </ActionForm>
  );
}
