import { alone, years } from "./data.ts";
import { ActionForm } from "./forms.tsx";
import { closeYear, openNextYear, reopenYear } from "./year-actions.ts";

/** Opening, closing and reopening fiscal years. */
export async function FiscalYears() {
  const [all, solo] = [await years(), await alone()], last = all[all.length - 1];
  const nextToClose = all.find((y) => !y.closed), lastClosed = all.filter((y) => y.closed).at(-1);
  return (
    <>
      <h2 style={{ marginTop: 0 }}>회계연도</h2>
      <p>다음 연도는 이번 연도를 마감하기 전에도 열 수 있습니다. 마감하면 자산, 부채, 자본의 잔액이 다음 연도 기초잔액이 되고, 당기순이익과 배당은 이익잉여금으로 들어갑니다. 판단이 필요한 거래와 승인을 기다리는 전표가 없어야 마감할 수 있습니다.</p>
      <div className="scroll"><table><thead><tr><th>연도</th><th>상태</th><th>할 수 있는 일</th></tr></thead><tbody>{all.map((y) => (
        <tr key={y.year}><td>{y.year}년</td><td>{y.closed ? <span className="tag ok">마감</span> : <span className="tag">입력 중</span>}</td><td>
          {y === nextToClose && <ActionForm key="close" className="" plain action={closeYear} submit="마감하기"><input type="hidden" name="year" value={y.year} /></ActionForm>}
          {y === lastClosed && <ActionForm key="reopen" className="" plain action={reopenYear} submit="마감 취소"><input type="hidden" name="year" value={y.year} /></ActionForm>}
        </td></tr>
      ))}</tbody></table></div>
      <div style={{ marginTop: 12 }}><ActionForm key={last.year} className="" action={openNextYear} submit={`${last.year + 1}년 열기`} /></div>
      {!solo && <ul className="small">
        <li>지분과 국가별 제도는 복사해서 시작하고 연도마다 따로 고칩니다. 환율, 유로 환율, 새해의 제도 변화는 직접 입력해야 합니다.</li>
        <li>필라2 이월은 저장하지 않고 이전 연도에서 매번 다시 계산합니다. 마감한 뒤에도 필라2 판단과 선택은 바꿀 수 있고, 바꾸면 다음 연도까지 반영됩니다.</li>
        <li>재고에 남은 내부이익은 기말 금액을 새로 입력하기 전까지 그대로 남아 있는 것으로 봅니다.</li>
      </ul>}
    </>
  );
}
