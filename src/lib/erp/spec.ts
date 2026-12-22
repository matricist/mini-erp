/** The files the interface reads: sheets, columns, and which of them are standard in SAP. */

/** standard: a field SAP has. custom: a field the company has to add. ours: only this app needs it. */
export type Origin = "standard" | "custom" | "ours";
export interface Column {
  key: string;
  /** The heading in the file. */
  field: string;
  /** Other headings that mean the same. */
  aliases?: string[];
  label: string;
  type: string;
  required: boolean;
  origin: Origin;
  note: string;
}
export type SheetKind = "companies" | "rates" | "accounts" | "balances" | "journals";
export interface Sheet { kind: SheetKind; name: string; note: string; columns: Column[]; example: (string | number)[][] }

const col = (key: string, field: string, label: string, type: string, required: boolean, origin: Origin, note: string, aliases?: string[]): Column => ({ key, field, label, type, required, origin, note, aliases });
const company = col("company", "RBUKRS", "회사코드", "CHAR 4", true, "standard", "회사 시트의 회사코드와 같아야 합니다", ["BUKRS"]);
const year = col("year", "GJAHR", "회계연도", "NUMC 4", true, "standard", "1월~12월 회계연도만 받습니다", ["RYEAR"]);
const account = col("account", "RACCT", "G/L 계정", "CHAR 10", true, "standard", "앞자리 0은 있어도 없어도 됩니다", ["HKONT", "SAKNR"]);
const partner = col("partner", "RASSC", "상대 그룹사", "CHAR 6", false, "standard", "그룹 회사와의 거래면 상대 회사 ID(RCOMP). 연결 제거와 배당 처리에 씁니다", ["VBUND"]);

export const SHEETS: Sheet[] = [
  { kind: "companies", name: "회사", note: "처음 한 번, 그리고 회사나 지분이 바뀔 때 올립니다. 지배회사를 먼저 적지 않아도 됩니다.", columns: [
    { ...company, field: "BUKRS", aliases: ["RBUKRS"], note: "전표와 시산표의 회사코드와 같아야 합니다" },
    col("partner", "RCOMP", "회사 ID", "CHAR 6", false, "standard", "전표의 상대 그룹사(RASSC)에 나오는 값. 비우면 회사코드를 씁니다"),
    col("name", "BUTXT", "회사명", "CHAR 25", true, "standard", ""),
    col("country", "LAND1", "소재지국", "CHAR 2", true, "standard", "KR처럼 두 글자"),
    col("currency", "WAERS", "회사 통화", "CUKY 5", true, "standard", "회사코드 통화"),
    col("chart", "KTOPL", "계정과목표", "CHAR 4", false, "standard", "회사마다 계정과목표가 다르면 적습니다. 매핑을 따로 관리합니다"),
    col("controller", "CONTROLLER", "직접 지배하는 회사", "CHAR 4", false, "ours", "회사코드. 최종모기업과 지분법 회사는 비웁니다"),
    col("holder", "HOLDER", "지분을 가진 회사", "CHAR 4", false, "ours", "비우면 직접 지배하는 회사. 여러 회사가 나눠 가지면 줄을 더 적습니다"),
    col("ratio", "RATIO", "지분율 (%)", "NUMC", false, "ours", "HOLDER가 직접 가진 비율"),
    col("netAssets", "NET_ASSETS", "취득일 순자산", "금액", false, "ours", "회사 통화. 영업권 계산에 씁니다"),
    col("investeeRate", "INVESTEE_RATE", "취득일 회사 환율", "숫자", false, "ours", "그룹 통화 기준. 같은 통화면 비웁니다"),
    col("holderRate", "HOLDER_RATE", "취득일 투자회사 환율", "숫자", false, "ours", "그룹 통화 기준. 같은 통화면 비웁니다"),
    col("kind", "KIND", "구분", "문자", false, "ours", "UPE 최종모기업, EQUITY 지분법, EXCLUDED 제외기업, INVESTMENT 투자기업. 종속기업은 비웁니다"),
    col("employees", "EMPLOYEES", "종업원 수", "숫자", false, "ours", "소득산입보완규칙 배분에 씁니다"),
  ], example: [["1000", "1000", "예시홀딩스", "KR", "KRW", "", "", "", "", "", "", "", "UPE", 60], ["3000", "3000", "예시베트남", "VN", "VND", "", "1000", "1000", 100, 2000000000000, 0.05, 1, "", 1800]] },
  { kind: "rates", name: "환율", note: "외화 1단위당 그룹 통화입니다. 화면에서 직접 입력해도 됩니다.", columns: [
    year, col("currency", "FCURR", "통화", "CUKY 5", true, "standard", ""), col("average", "AVERAGE", "평균환율", "숫자", true, "ours", ""), col("closing", "CLOSING", "기말환율", "숫자", true, "ours", ""),
  ], example: [[2025, "VND", 0.055, 0.0548]] },
  { kind: "accounts", name: "계정매핑", note: "ERP 계정을 이 도구의 계정에 연결합니다. 비워 두면 화면에서 고릅니다.", columns: [
    col("chart", "KTOPL", "계정과목표", "CHAR 4", false, "standard", "회사 시트에 적었을 때만"), account, col("name", "TXT50", "계정 이름", "CHAR 50", false, "standard", "", ["TXT20"]),
    col("target", "TARGET", "이 도구의 계정", "CHAR 4", false, "ours", "이 파일의 '도구 계정' 시트에 있는 코드"),
    col("code", "P2CODE", "기본 필라2 코드", "CHAR 3", false, "ours", "전표에 코드가 없을 때 쓸 코드. 벌과금 계정의 I07처럼 계정만으로 정해질 때 씁니다"),
  ], example: [["", "61100000", "급여", "5110", ""], ["", "65900000", "벌과금", "5130", "I07"]] },
  { kind: "balances", name: "시산표", note: "기초잔액을 만들고, 들어온 전표가 빠짐없는지 확인합니다. 전표가 없는 회사는 시산표의 변동액으로 계산합니다.", columns: [
    company, year, account, { ...partner, note: "종속기업 투자처럼 상대 회사가 있는 잔액이면 회사 ID" },
    col("opening", "HSLVT", "기초잔액", "CURR 23,2", true, "standard", "회사 통화. 차변 양수, 대변 음수", ["OPENING"]),
    col("closing", "CLOSING", "기말잔액", "CURR 23,2", true, "ours", "기초잔액과 그해 모든 기간의 합. 손익을 이익잉여금으로 마감하기 전 금액"),
    col("name", "TXT50", "계정 이름", "CHAR 50", false, "standard", "계정 매핑을 고를 때 보여 줍니다", ["TXT20"]),
  ], example: [["1000", 2025, "61100000", "", 0, 8000000000, "급여"]] },
  { kind: "journals", name: "전표", note: "확정된 전표를 줄 단위로 모두 뽑습니다. SAP S/4HANA라면 ACDOCA, 원장 하나만 뽑습니다.", columns: [
    col("ledger", "RLDNR", "원장", "CHAR 2", false, "standard", "연결재무제표의 회계기준으로 쓰는 원장 하나. 다른 원장의 줄은 읽지 않습니다"),
    company, year, col("doc", "BELNR", "전표번호", "CHAR 10", true, "standard", "회사코드, 회계연도와 함께 전표 하나를 가리킵니다"),
    col("line", "DOCLN", "줄번호", "NUMC 6", false, "standard", "", ["BUZEI"]),
    col("date", "BUDAT", "전기일", "DATS 8", true, "standard", "YYYYMMDD 또는 YYYY-MM-DD"),
    account, partner,
    col("amount", "HSL", "금액", "CURR 23,2", true, "standard", "회사 통화. 차변 양수, 대변 음수"),
    col("currency", "RHCUR", "통화", "CUKY 5", true, "standard", "회사코드 통화와 같아야 합니다"),
    col("text", "SGTXT", "적요", "CHAR 50", false, "standard", ""),
    col("reference", "XBLNR", "참조번호", "CHAR 16", false, "standard", "이 도구가 돌려보낸 전표를 알아보는 데 씁니다. ACDOCA에 없으므로 전표 머리(BKPF)에서 붙입니다"),
    col("code", "P2CODE", "필라2 코드", "CHAR 3", false, "custom", "코드표의 값"),
    col("base", "P2BASE", "필라2 기준 금액", "CHAR 24", false, "custom", "일부 코드에만. 회사 통화, 이 줄의 금액과 같은 부호 규칙. 소수점은 마침표"),
    col("rate", "P2RATE", "이연법인세 세율", "CHAR 7", false, "custom", "일부 코드에만. 23.1처럼 퍼센트"),
  ], example: [["0L", "1000", 2025, "1900000012", 1, "20250331", "61100000", "", 2000000, "KRW", "3월 급여", "", "W01", "", ""], ["0L", "1000", 2025, "1900000012", 2, "20250331", "11000100", "", -2000000, "KRW", "3월 급여", "", "", "", ""]] },
];
export const sheetOf = (kind: SheetKind) => SHEETS.find((s) => s.kind === kind)!;

/** What goes back to the ERP. */
export const POSTING_COLUMNS: [field: string, label: string][] = [
  ["BUKRS", "회사코드"], ["BLART", "전표유형"], ["BLDAT", "증빙일"], ["BUDAT", "전기일"], ["MONAT", "전기기간"], ["WAERS", "통화"], ["XBLNR", "참조번호"], ["BKTXT", "전표 적요"],
  ["BUZEI", "줄번호"], ["HKONT", "G/L 계정"], ["SHKZG", "차변 S, 대변 H"], ["WRBTR", "금액"], ["SGTXT", "줄 적요"],
];
/** The reference a Pillar Two entry carries out and back. XBLNR holds 16 characters. */
export const reference = (year: number, id: number) => `P2-${year}-${id}`;
export const isReference = (s: string) => /^P2-\d{4}-\d+$/.test(s);
