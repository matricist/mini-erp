# Example: names from SAP

What the [input](interface.md) could look like when it comes out of SAP. **It is not a standard.** Attaching tags is development inside the ERP of each company, so the company decides on names and places of its fields. It was not tested on a real SAP system.

[`samples/sap-example-2025.xlsx`](../samples/sap-example-2025.xlsx) uses these names. With `names_preset` set to `sap` in the sheet Settings, the engine reads them as they are.

## Names

<!-- names -->
#### Tagged trial balance

| Column | Name | SAP | Origin |
| --- | --- | --- | --- |
| `company` | Company code | `RBUKRS`, `BUKRS` | SAP standard |
| `year` | Fiscal year | `GJAHR`, `RYEAR` | SAP standard |
| `account` | Account | `RACCT`, `HKONT`, `SAKNR` | SAP standard |
| `counterparty` | Counterparty | `RASSC`, `VBUND` | SAP standard |
| `tag` | Tag | `P2CODE` | **Added development** |
| `opening` | Opening balance | `HSLVT`, `OPENING` | SAP standard |
| `closing` | Closing balance | `CLOSING` | Not in SAP |
| `tag_amount` | Tag amount | `P2BASE` | **Added development** |
| `tag_rate` | Tag rate | `P2RATE` | **Added development** |
| `account_name` | Account name | `TXT50`, `TXT20` | SAP standard |

#### Trial balance

| Column | Name | SAP | Origin |
| --- | --- | --- | --- |
| `company` | Company code | `RBUKRS`, `BUKRS` | SAP standard |
| `year` | Fiscal year | `GJAHR`, `RYEAR` | SAP standard |
| `account` | Account | `RACCT`, `HKONT`, `SAKNR` | SAP standard |
| `closing` | Closing balance | `CLOSING` | Not in SAP |
| `account_name` | Account name | `TXT50`, `TXT20` | SAP standard |

#### Control

| Column | Name | SAP | Origin |
| --- | --- | --- | --- |
| `company` | Company code | `BUKRS`, `RBUKRS` | SAP standard |
| `company_id` | Company ID | `RCOMP` | SAP standard |
| `company_name` | Name | `BUTXT` | SAP standard |
| `country` | Jurisdiction | `LAND1` | SAP standard |
| `currency` | Currency | `WAERS` | SAP standard |
| `chart` | Chart of accounts | `KTOPL` | SAP standard |
| `controller` | Controlled directly by | `CONTROLLER` | Not in SAP |
| `consolidation` | Consolidation | `CONSOLIDATION` | Not in SAP |
| `kind` | Kind | `KIND` | Not in SAP |
| `employees` | Employees | `EMPLOYEES` | Not in SAP |
| `tin` | TIN | `STCEG` | SAP standard |
| `tin_type` | Kind of TIN | `TIN_TYPE` | Not in SAP |
| `excluded_type` | Kind of Excluded Entity | `EXCLUDED_TYPE` | Not in SAP |
| `change_date` | Date of a change | `CHANGE_DATE` | Not in SAP |
| `prior_status` | Status before | `PRIOR_STATUS` | Not in SAP |

#### Exchange rates

| Column | Name | SAP | Origin |
| --- | --- | --- | --- |
| `year` | Fiscal year | `GJAHR`, `RYEAR` | SAP standard |
| `currency` | Currency | `FCURR` | SAP standard |
| `average` | Average rate | `AVERAGE` | Not in SAP |
| `closing` | Closing rate | `CLOSING` | Not in SAP |

#### Account mapping

| Column | Name | SAP | Origin |
| --- | --- | --- | --- |
| `chart` | Chart of accounts | `KTOPL` | SAP standard |
| `account` | Account | `RACCT`, `HKONT`, `SAKNR` | SAP standard |
| `account_name` | Account name | `TXT50`, `TXT20` | SAP standard |
| `target` | Account of the engine | `TARGET` | Not in SAP |
| `default_tag` | Default tag | `P2CODE` | Not in SAP |
<!-- /names -->

`YY1_P2CODE_COB`, `ZZP2CODE` and `P2CODE` are read as the same field.

## A field for the tag

The example assumes three custom fields on the journal line: the tag, the tag amount `P2BASE` (CHAR 24) and the tag rate `P2RATE` (CHAR 7). One amount can carry several tags, so `P2CODE` needs room for more than three characters, such as CHAR 20. A field in use with a similar distinction can be connected instead of adding one.

Amount and rate are character fields as well, because custom fields of the coding block only take CHAR and NUMC.

- **S/4HANA Cloud:** the app Custom Fields with the business context **Coding Block**. Only then does the field appear in the upload template and the journal entry API. At most 20 fields with 400 characters together. Names start with `YY1_`. [[1]](#sources) [[2]](#sources)
- **On premise, ECC:** the structure `CI_COBL` (transaction `OXK3`). Names start with `ZZ` or `YY`, at most 18 fields. In S/4HANA they appear in ACDOCA as well. [[3]](#sources)
- Both are possible on **G/L account lines only**, not on customer, vendor or asset lines. Every tag except `A01` belongs on a G/L line. For `A01` (revaluation of tangible assets), give the revaluation account a default tag in the account mapping when the posting comes from asset accounting.

A reversal has to carry the tag and the amount of the original line. We could not confirm that custom fields are copied to the reversal, so test it first.

## Extracting the trial balance

- Add up `HSL` of `ACDOCA` by company, account, trading partner, tag and tag rate, with period 000 as opening balance. Rows with a tag amount stand apart from those without.
- Take one ledger only. With an extension ledger, add the lines of its base ledger.
- `HSL` is already negative on the credit side. From `BSEG`, turn the sign where `SHKZG` is `H`.
- Leave out the closing of income and expense to retained earnings.

## Posting the Top-up Tax

Move the columns of the exported file into the upload template or the journal entry API of the company. Templates differ between systems, so none is given here.

## Sources

Checked in December 2026. Details can differ by release.

1. [Custom fields using the Coding Block business context, SAP Blogs](https://blogs.sap.com/2023/11/22/extensibility-_how-to-implement-custom-fields-using-coding-block-business-context-in-sap-s-4hana-cloud): app, types, number, length, G/L lines only
2. [SAP KBA 3679406](https://userapps.support.sap.com/sap/support/knowledge/en/3679406): when a field appears in the upload template
3. [Conversion to S/4HANA with coding block enhancement, SAP Community](https://community.sap.com/t5/enterprise-resource-planning-blogs-by-sap/conversion-to-sap-s-4hana-with-coding-block-enhancement-in-sap-ecc-system/ba-p/13580169): `CI_COBL`, `OXK3`, limits, ACDOCA
4. [SAP KBA 3491508](https://userapps.support.sap.com/sap/support/knowledge/en/3491508): journal entry API and BAdI
5. [Fields of ACDOCA, queryviz](https://queryviz.io/tables/ACDOCA)
