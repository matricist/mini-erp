"use client";

/** What the system suggests, and why. Filling it in is one press, but choosing stays with the person. */
export function AdviceBox({ suggestion, basis, fill }: { suggestion: string | null; basis: string[]; fill?: () => void }) {
  return (
    <div className="note small" style={{ margin: 0 }}>
      <b>{suggestion === null ? "제안 없음" : `제안: ${suggestion}`}</b>
      <ul style={{ margin: "4px 0", paddingLeft: 18 }}>{basis.map((b) => <li key={b}>{b}</li>)}</ul>
      {suggestion !== null && fill && <button type="button" className="plain" onClick={fill}>제안대로 채우기</button>}
    </div>
  );
}
