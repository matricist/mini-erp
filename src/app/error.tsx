"use client";
export default function ErrorPage({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <div className="stack">
      <h1>화면을 만들지 못했습니다</h1>
      <p className="note bad">{error.message}</p>
      <p>기준정보에서 지분, 환율, 자본 환산액이 빠지지 않았는지 확인해 주세요.</p>
      <div className="row"><button onClick={reset}>다시 시도</button><a className="button plain" href="/group/settings?tab=rates">기준정보</a></div>
    </div>
  );
}
