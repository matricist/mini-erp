import { Head } from "../../ui.tsx";
import { ErpReview } from "../review.tsx";

export default function Review() {
  return (
    <>
      <Head title="검토 필요">연동 규격에 맞지 않는 전표를 모두 모았습니다. 회사별로는 각 회사의 판단 필요 화면에도 나옵니다.</Head>
      <ErpReview />
    </>
  );
}
