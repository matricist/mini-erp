# SAP 연결 예시

[인터페이스](interface.md)를 SAP에 연결하면 어떤 모습인지 보여 주는 예입니다. **규격이 아닙니다.** 태그를 붙이는 일은 회사 ERP 안의 개발이므로 필드의 이름과 위치는 회사가 정하고, 이름이 다르면 앱의 이름 연결에서 이어 줍니다. 실제 SAP 시스템에 연결해 시험하지 않았습니다.

이 이름으로 만든 파일이 [`samples/sap-hanbit-2025.xlsx`](../samples/sap-hanbit-2025.xlsx)입니다. 이름 연결에서 "SAP 예시"를 고르면 아래 이름을 그대로 읽습니다.

## 이름

<!-- names -->
#### 원장

| 인터페이스 | 이름 | SAP | 구분 |
| --- | --- | --- | --- |
| `company` | 회사코드 | `RBUKRS`, `BUKRS` | SAP 표준 |
| `year` | 회계연도 | `GJAHR`, `RYEAR` | SAP 표준 |
| `document` | 전표번호 | `BELNR` | SAP 표준 |
| `line` | 줄번호 | `DOCLN`, `BUZEI` | SAP 표준 |
| `date` | 전기일 | `BUDAT` | SAP 표준 |
| `account` | 계정 | `RACCT`, `HKONT`, `SAKNR` | SAP 표준 |
| `counterparty` | 상대 그룹사 | `RASSC`, `VBUND` | SAP 표준 |
| `amount` | 금액 | `HSL` | SAP 표준 |
| `currency` | 통화 | `RHCUR` | SAP 표준 |
| `text` | 적요 | `SGTXT` | SAP 표준 |
| `reference` | 참조번호 | `XBLNR` | SAP 표준 |
| `ledger` | 원장 구분 | `RLDNR` | SAP 표준 |
| `tag` | 필라2 태그 | `P2CODE` | **추가 개발** |
| `tag_amount` | 태그 금액 | `P2BASE` | **추가 개발** |
| `tag_rate` | 태그 세율 | `P2RATE` | **추가 개발** |

#### 시산표

| 인터페이스 | 이름 | SAP | 구분 |
| --- | --- | --- | --- |
| `company` | 회사코드 | `RBUKRS`, `BUKRS` | SAP 표준 |
| `year` | 회계연도 | `GJAHR`, `RYEAR` | SAP 표준 |
| `account` | 계정 | `RACCT`, `HKONT`, `SAKNR` | SAP 표준 |
| `counterparty` | 상대 그룹사 | `RASSC`, `VBUND` | SAP 표준 |
| `opening` | 기초잔액 | `HSLVT`, `OPENING` | SAP 표준 |
| `closing` | 기말잔액 | `CLOSING` | SAP에 없음 |
| `account_name` | 계정 이름 | `TXT50`, `TXT20` | SAP 표준 |

#### 회사

| 인터페이스 | 이름 | SAP | 구분 |
| --- | --- | --- | --- |
| `company` | 회사코드 | `BUKRS`, `RBUKRS` | SAP 표준 |
| `company_id` | 회사 ID | `RCOMP` | SAP 표준 |
| `company_name` | 회사명 | `BUTXT` | SAP 표준 |
| `country` | 소재지국 | `LAND1` | SAP 표준 |
| `currency` | 회사 통화 | `WAERS` | SAP 표준 |
| `chart` | 계정과목표 | `KTOPL` | SAP 표준 |
| `controller` | 직접 지배하는 회사 | `CONTROLLER` | SAP에 없음 |
| `holder` | 지분을 가진 회사 | `HOLDER` | SAP에 없음 |
| `ratio` | 지분율 (%) | `RATIO` | SAP에 없음 |
| `net_assets` | 취득일 순자산 | `NET_ASSETS` | SAP에 없음 |
| `investee_rate` | 취득일 회사 환율 | `INVESTEE_RATE` | SAP에 없음 |
| `holder_rate` | 취득일 투자회사 환율 | `HOLDER_RATE` | SAP에 없음 |
| `kind` | 구분 | `KIND` | SAP에 없음 |
| `employees` | 종업원 수 | `EMPLOYEES` | SAP에 없음 |

#### 환율

| 인터페이스 | 이름 | SAP | 구분 |
| --- | --- | --- | --- |
| `year` | 회계연도 | `GJAHR`, `RYEAR` | SAP 표준 |
| `currency` | 통화 | `FCURR` | SAP 표준 |
| `average` | 평균환율 | `AVERAGE` | SAP에 없음 |
| `closing` | 기말환율 | `CLOSING` | SAP에 없음 |

#### 계정매핑

| 인터페이스 | 이름 | SAP | 구분 |
| --- | --- | --- | --- |
| `chart` | 계정과목표 | `KTOPL` | SAP 표준 |
| `account` | 계정 | `RACCT`, `HKONT`, `SAKNR` | SAP 표준 |
| `account_name` | 계정 이름 | `TXT50`, `TXT20` | SAP 표준 |
| `target` | 이 도구의 계정 | `TARGET` | SAP에 없음 |
| `default_tag` | 기본 필라2 태그 | `P2CODE` | SAP에 없음 |
<!-- /names -->

`YY1_P2CODE_COB`, `ZZP2CODE`, `P2CODE`는 모두 같은 필드로 읽습니다.

## 태그를 담을 필드

예시에서는 전표 줄에 사용자 필드 세 개를 둔다고 가정했습니다. 태그 `P2CODE`(CHAR 3), 태그 금액 `P2BASE`(CHAR 24), 태그 세율 `P2RATE`(CHAR 7)입니다. 이미 쓰는 필드에 비슷한 구분이 있으면 새로 만들지 않고 그 값을 태그에 연결해도 됩니다.

금액과 세율도 문자 필드로 둡니다. 전표 줄에 붙이는 사용자 필드(코딩 블록)는 문자(CHAR)와 숫자 문자(NUMC)만 받기 때문입니다.

- **S/4HANA Cloud:** 사용자 필드 앱에서 업무 맥락을 **Coding Block**으로 골라 만듭니다. 이 맥락이어야 전표 업로드 양식과 전표 API에도 필드가 나옵니다. 최대 20개, 합쳐서 400자까지입니다. 이름 앞에 `YY1_`이 붙습니다. [[1]](#근거) [[2]](#근거)
- **온프레미스, ECC:** 코딩 블록 구조 `CI_COBL`에 추가합니다(트랜잭션 `OXK3`). 이름은 `ZZ`나 `YY`로 시작하고 최대 18개입니다. S/4HANA에서는 ACDOCA에도 생깁니다. [[3]](#근거)
- 두 방법 모두 **G/L 계정 줄에만** 붙습니다. 고객, 공급업체, 자산 줄에는 붙지 않습니다. 태그는 `A01`만 빼고 모두 G/L 줄에 붙으므로 괜찮습니다. `A01`(재평가로 늘어난 유형자산)은 유형자산 재평가를 G/L 계정에 직접 전기할 때만 SAP에서 붙일 수 있고, 자산 회계로 전기하면 이 도구의 계정 매핑에서 재평가 계정의 기본 태그로 지정합니다.

전표를 역분개하면 원래 줄의 태그와 금액이 따라가야 합니다. 사용자 필드가 역분개 전표에 복사되는지는 확인하지 못했으므로 시스템에서 먼저 시험해 주세요.

## 뽑을 때

- 원장은 `ACDOCA`에서 확정된 전표를 줄 단위로 뽑습니다. 확장 원장을 쓰면 기준 원장의 줄과 합치고 `RLDNR`을 같은 값으로 적습니다.
- 전기기간 000의 기초 이월 줄은 뺍니다.
- `XBLNR`은 ACDOCA에 없으므로 `BKPF`에서 붙입니다. 돌려보낸 필라2 전표를 알아보는 데 씁니다.
- `HSL`은 이미 대변이 음수입니다. `BSEG`에서 뽑으면 `SHKZG`가 `H`인 줄을 음수로 바꿉니다.

## 추가세액 전표를 올릴 때

내보낸 파일의 열을 회사 시스템의 전표 업로드 양식이나 전표 API에 옮깁니다. `reference`는 참조번호 `XBLNR`에 그대로 넣습니다. 양식은 시스템마다 다를 수 있어 여기서 정하지 않았습니다.

## 근거

SAP에 관한 내용은 2026년 12월에 아래 글로 확인했습니다. 회사의 버전에 따라 다를 수 있으니 개발 전에 확인해 주세요.

1. [Custom fields using the Coding Block business context, SAP Blogs](https://blogs.sap.com/2023/11/22/extensibility-_how-to-implement-custom-fields-using-coding-block-business-context-in-sap-s-4hana-cloud): 앱, 형식, 개수, 길이, G/L 줄 제한
2. [SAP KBA 3679406](https://userapps.support.sap.com/sap/support/knowledge/en/3679406): 업로드 양식에 나오는 조건
3. [Conversion to S/4HANA with coding block enhancement, SAP Community](https://community.sap.com/t5/enterprise-resource-planning-blogs-by-sap/conversion-to-sap-s-4hana-with-coding-block-enhancement-in-sap-ecc-system/ba-p/13580169): `CI_COBL`, `OXK3`, 제한, ACDOCA
4. [SAP KBA 3491508](https://userapps.support.sap.com/sap/support/knowledge/en/3491508): 전표 API와 BAdI
5. [ACDOCA 필드 목록, queryviz](https://queryviz.io/tables/ACDOCA)
