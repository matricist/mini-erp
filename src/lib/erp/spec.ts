/**
 * What the engine asks of an ERP: a ledger, line by line, and on some lines a tag that says what the line is for
 * Pillar Two. Nothing here belongs to one ERP. A company connects its own column names and tag values to these: see
 * connection.ts, and presets.ts for an example.
 */
export interface Column {
  key: string;
  /** The heading in the file, unless the company has connected another. */
  field: string;
  label: string;
  type: "문자" | "숫자" | "금액" | "날짜";
  required: boolean;
  note: string;
}
export type SheetKind = "companies" | "rates" | "accounts" | "balances" | "journals";
export interface Sheet { kind: SheetKind; name: string; note: string; columns: Column[]; example: (string | number)[][] }

const col = (key: string, field: string, label: string, type: Column["type"], required: boolean, note = ""): Column => ({ key, field, label, type, required, note });
const company = col("company", "company", "회사코드", "문자", true, "회사 시트의 회사코드와 같아야 합니다");
const year = col("year", "year", "회계연도", "숫자", true, "1월~12월 회계연도만 받습니다");
const account = col("account", "account", "계정", "문자", true, "ERP의 계정 번호. 앞자리 0은 있어도 없어도 됩니다");
const partner = col("partner", "counterparty", "상대 그룹사", "문자", false, "그룹 회사와의 거래면 상대 회사 ID. 연결 제거와 배당 처리에 씁니다");
const chart = col("chart", "chart", "계정과목표", "문자", false, "회사마다 계정 체계가 다르면 적습니다. 매핑을 따로 관리합니다");

export const SHEETS: Sheet[] = [
  { kind: "journals", name: "원장", note: "확정된 전표를 줄 단위로 모두 담습니다. 태그 세 열은 비워 두어도 됩니다.", columns: [
    company, year, col("doc", "document", "전표번호", "문자", true, "회사코드, 회계연도와 함께 전표 하나를 가리킵니다"),
    col("line", "line", "줄번호", "숫자", false),
    col("date", "date", "전기일", "날짜", true, "YYYYMMDD 또는 YYYY-MM-DD"),
    account, partner,
    col("amount", "amount", "금액", "금액", true, "회사 통화. 차변 양수, 대변 음수"),
    col("currency", "currency", "통화", "문자", true, "회사 통화와 같아야 합니다"),
    col("text", "text", "적요", "문자", false),
    col("reference", "reference", "참조번호", "문자", false, "이 도구가 돌려보낸 전표를 알아보는 데 씁니다"),
    col("ledger", "ledger", "원장 구분", "문자", false, "회계기준별로 원장이 여럿일 때만. 연결재무제표의 회계기준으로 쓰는 원장 하나만 읽습니다"),
    col("code", "tag", "필라2 태그", "문자", false, "이 줄이 필라2에서 무엇인지. 태그표의 값이나, 회사가 연결해 둔 자기 값"),
    col("base", "tag_amount", "태그 금액", "금액", false, "일부 태그에만. 회사 통화, 이 줄의 금액과 같은 부호 규칙"),
    col("rate", "tag_rate", "태그 세율", "숫자", false, "일부 태그에만. 23.1처럼 퍼센트"),
  ], example: [["1000", 2025, "1900000012", 1, "20250331", "61100000", "", 2000000, "KRW", "3월 급여", "", "", "W01", "", ""], ["1000", 2025, "1900000012", 2, "20250331", "11000100", "", -2000000, "KRW", "3월 급여", "", "", "", "", ""]] },
  { kind: "balances", name: "시산표", note: "기초잔액을 만들고, 들어온 전표가 빠짐없는지 확인합니다. 전표가 없는 회사는 시산표의 변동액으로 계산합니다.", columns: [
    company, year, account, { ...partner, note: "종속기업 투자처럼 상대 회사가 있는 잔액이면 회사 ID" },
    col("opening", "opening", "기초잔액", "금액", true, "회사 통화. 차변 양수, 대변 음수"),
    col("closing", "closing", "기말잔액", "금액", true, "기초잔액과 그해 모든 기간의 합. 손익을 이익잉여금으로 마감하기 전 금액"),
    col("name", "account_name", "계정 이름", "문자", false, "계정 매핑을 고를 때 보여 줍니다"),
  ], example: [["1000", 2025, "61100000", "", 0, 8000000000, "급여"]] },
  { kind: "companies", name: "회사", note: "처음 한 번, 그리고 회사나 지분이 바뀔 때 올립니다. 지배회사를 먼저 적지 않아도 됩니다.", columns: [
    { ...company, note: "원장과 시산표의 회사코드와 같아야 합니다" },
    col("partner", "company_id", "회사 ID", "문자", false, "원장의 상대 그룹사에 나오는 값. 비우면 회사코드를 씁니다"),
    col("name", "company_name", "회사명", "문자", true),
    col("country", "country", "소재지국", "문자", true, "KR처럼 두 글자"),
    col("currency", "currency", "회사 통화", "문자", true, "KRW처럼 세 글자"),
    chart,
    col("controller", "controller", "직접 지배하는 회사", "문자", false, "회사코드. 최종모기업과 지분법 회사는 비웁니다"),
    col("holder", "holder", "지분을 가진 회사", "문자", false, "비우면 직접 지배하는 회사. 여러 회사가 나눠 가지면 줄을 더 적습니다"),
    col("ratio", "ratio", "지분율 (%)", "숫자", false, "holder가 직접 가진 비율"),
    col("netAssets", "net_assets", "취득일 순자산", "금액", false, "회사 통화. 영업권 계산에 씁니다"),
    col("investeeRate", "investee_rate", "취득일 회사 환율", "숫자", false, "그룹 통화 기준. 같은 통화면 비웁니다"),
    col("holderRate", "holder_rate", "취득일 투자회사 환율", "숫자", false, "그룹 통화 기준. 같은 통화면 비웁니다"),
    col("kind", "kind", "구분", "문자", false, "UPE 최종모기업, EQUITY 지분법, EXCLUDED 제외기업, INVESTMENT 투자기업. 종속기업은 비웁니다"),
    col("employees", "employees", "종업원 수", "숫자", false, "소득산입보완규칙 배분에 씁니다"),
  ], example: [["1000", "1000", "예시홀딩스", "KR", "KRW", "", "", "", "", "", "", "", "UPE", 60], ["3000", "3000", "예시베트남", "VN", "VND", "", "1000", "1000", 100, 2000000000000, 0.05, 1, "", 1800]] },
  { kind: "rates", name: "환율", note: "외화 1단위당 그룹 통화입니다. 화면에서 직접 입력해도 됩니다.", columns: [
    year, col("currency", "currency", "통화", "문자", true), col("average", "average", "평균환율", "숫자", true), col("closing", "closing", "기말환율", "숫자", true),
  ], example: [[2025, "VND", 0.055, 0.0548]] },
  { kind: "accounts", name: "계정매핑", note: "ERP 계정을 이 도구의 계정에 연결합니다. 화면에서 골라도 됩니다.", columns: [
    chart, account, col("name", "account_name", "계정 이름", "문자", false),
    col("target", "target", "이 도구의 계정", "문자", false, "양식의 '도구 계정' 시트에 있는 코드"),
    col("code", "default_tag", "기본 필라2 태그", "문자", false, "원장에 태그가 없을 때 쓸 태그. 벌과금 계정의 I07처럼 계정만으로 정해질 때 씁니다"),
  ], example: [["", "61100000", "급여", "5110", ""], ["", "65900000", "벌과금", "5130", "I07"]] },
];
export const sheetOf = (kind: SheetKind) => SHEETS.find((s) => s.kind === kind)!;

/** What goes back to the ERP. */
export const POSTING_COLUMNS: [field: string, label: string][] = [
  ["company", "회사코드"], ["date", "전기일"], ["currency", "통화"], ["reference", "참조번호"], ["description", "전표 적요"], ["line", "줄번호"], ["account", "계정"], ["debit", "차변"], ["credit", "대변"],
];
/** The reference a Pillar Two entry carries out and back. */
export const reference = (year: number, id: number) => `P2-${year}-${id}`;
export const isReference = (s: string) => /^P2-\d{4}-\d+$/.test(s);
