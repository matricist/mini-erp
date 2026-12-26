# Input and output

The engine takes the figures of one Reporting Fiscal Year and returns the calculation and the GloBE Information Return (GIR). It remembers nothing: history belongs to the ERP of the company.

```
 ERP                                     Engine (in the browser)
┌───────────────────────────┐          ┌──────────────────────────────────────┐
│ Tagged trial balance      │          │ connect names → check → calculate    │
│ Ownership and control     │ ───────→ │        └→ review list, with reasons  │ → GIR XML, GIR workbook
│ Balances brought forward  │          │                                      │
│ Managed items             │ ←─────── │ Top-up Tax entries, next year's      │
│ XML settings              │          │ balances, reference IDs of the XML   │
└───────────────────────────┘          └──────────────────────────────────────┘
```

- **It is not tied to one ERP.** Tags are defined by what they mean. Where a tag is kept and how it gets there is development inside each company's own ERP.
- **It does not judge.** It never works out from holding periods whether a dividend is excluded. The tag says so. For the ERP: a sale of part of a class of shares counts as a sale of the shares acquired last, the one-year period runs for each company, and the 10% test adds up the whole group (Commentary, Chapter 3, para. 40, 43 and 44).
- **It does not guess a missing tag.** The amount stays in the calculation on a stated assumption and is listed for review.
- **It covers one year.** Balances from earlier years come in as figures of this year, and what is left goes out again for the ERP to store.
- **The list of tags follows the inputs of the models** in [oecd-pillar2-dx-model](https://github.com/matricist/oecd-pillar2-dx-model). See [where each model input comes from](#where-each-model-input-comes-from).

## Who does what

| ERP of the company | Engine |
| --- | --- |
| Attaches tags to amounts, by its own rules | Defines the tags and checks them |
| Extracts a trial balance split by tag | Decides which tag prevails where one amount carries several |
| Keeps ownership, control, TINs and elections | Draws the structure from them, so that a person can check it |
| Keeps every balance that runs over several years | Uses the balance of the year, and returns what arose, was used and is left |
| Keeps the reference IDs of each XML it has sent | Creates new IDs, and refers to the old ones in a correction |

## Files

One Excel workbook with all sheets, or one CSV file (UTF-8 or EUC-KR) for each sheet. The first row holds the headings, and their order does not matter. The template can be downloaded on the first screen, and what is entered on screen can be saved in the same form and opened again.

Amounts of the trial balance are in the currency of the company, debit positive and credit negative. Amounts for a jurisdiction are in the group currency.

<!-- sheets -->
#### Settings

One value in each row. The fields are listed in the sheet Fields of the template.

| Column | Name | Type | Required | Note |
| --- | --- | --- | --- | --- |
| `field` | Field | text | yes |  |
| `value` | Value | text |  |  |

#### Tagged trial balance

The trial balance of the year. Only amounts that need a tag are split into rows of their own; every other account is one row without a tag.

| Column | Name | Type | Required | Note |
| --- | --- | --- | --- | --- |
| `company` | Company code | text | yes | As in the sheet Control |
| `year` | Fiscal year | number | yes | Must be the Reporting Fiscal Year |
| `account` | Account | text | yes | Account number of the ERP. Leading zeros do not matter |
| `counterparty` | Counterparty | text |  | Company ID of the other group company, for transactions within the group |
| `tag` | Tag | text |  | What the amount is for Pillar Two. Several tags are set apart by a space, such as I12 W01. A tag of the engine, or a value of your own connected in Names |
| `opening` | Opening balance | amount |  | Currency of the company, debit positive, credit negative. Empty for income and expense |
| `closing` | Closing balance | amount | yes | Opening balance plus the movement of the year, before income is closed to retained earnings |
| `tag_amount` | Tag amount | amount |  | Only for some tags. Same currency and signs as the balance |
| `tag_rate` | Tag rate | number |  | Only for some tags. A percentage such as 23.1. Amounts at different rates need rows of their own |
| `account_name` | Account name | text |  | Shown when accounts are mapped |

#### Trial balance

Optional. The trial balance the ERP makes anyway. It is compared account by account with the tagged one, to find amounts lost or counted twice. It is not used in the calculation.

| Column | Name | Type | Required | Note |
| --- | --- | --- | --- | --- |
| `company` | Company code | text | yes | As in the sheet Control |
| `year` | Fiscal year | number | yes | Must be the Reporting Fiscal Year |
| `account` | Account | text | yes | Account number of the ERP. Leading zeros do not matter |
| `closing` | Closing balance | amount | yes | Before income is closed to retained earnings |
| `account_name` | Account name | text |  |  |

#### Control

One row for each company at the end of the year. Control is stated here and interests in Ownership, because control does not always follow the percentage held.

| Column | Name | Type | Required | Note |
| --- | --- | --- | --- | --- |
| `company` | Company code | text | yes | As in the trial balance |
| `company_id` | Company ID | text |  | The value the trial balance uses as counterparty. Empty: the company code |
| `company_name` | Name | text | yes | Full legal name |
| `country` | Jurisdiction | text | yes | Two letters, such as KR |
| `currency` | Currency | text | yes | Currency of its trial balance, three letters |
| `chart` | Chart of accounts | text |  | Only where companies use different charts. Each has its own mapping |
| `controller` | Controlled directly by | text |  | Company code. Empty for the UPE and for companies under the equity method |
| `consolidation` | Consolidation | text |  | Empty: consolidated line by line, or left out only for size or materiality. `EQUITY` Equity method |
| `kind` | Kind | text |  | Empty for an ordinary Constituent Entity. Several are set apart by a space. `UPE` Ultimate Parent Entity; `EXCLUDED` Excluded Entity; `INVESTMENT` Investment Entity; `INSURANCE` Insurance Investment Entity; `PE` Permanent Establishment; `PE_STATELESS` Permanent Establishment of paragraph (d), stateless; `FLOWTHROUGH` Flow-through Entity; `HYBRID` Hybrid Entity; `SECURITISATION` Securitisation Entity; `NOT_JV` Equity method, but no Joint Venture by paragraphs (a) to (d) of the definition |
| `employees` | Employees | number |  | Full-time equivalents, for the UTPR |
| `tin` | TIN | text |  | Empty: reported as NOTIN |
| `tin_type` | Kind of TIN | text |  | Empty: GIR3001. `GIR3001` Tax identification number; `GIR3002` Functional equivalent; `GIR3003` Agreed GIR number; `GIR3005` Government Verification Service, version 2.0 only |
| `excluded_type` | Kind of Excluded Entity | text |  | Only for an Excluded Entity. `GIR1001` Governmental Entity; `GIR1002` International Organisation; `GIR1003` Non-profit Organisation; `GIR1004` Pension Fund; `GIR1005` Investment Fund that is a UPE; `GIR1006` Real Estate Investment Vehicle that is a UPE; `GIR1007` Entity of Article 1.5.2(a); `GIR1008` Entity of Article 1.5.2(b) |
| `change_date` | Date of a change | date |  | Date in the year on which its status changed. Changes of interests are taken from the dates in Ownership |
| `prior_status` | Status before | text |  | Codes GIR701 to GIR721, set apart by a space. Empty: the same status as now, or outside the group where nobody in it held an interest |

#### Ownership

Direct interests, one row each. The calculation uses the interests at the end of the year; interests that start or end during the year are reported as ownership changes.

| Column | Name | Type | Required | Note |
| --- | --- | --- | --- | --- |
| `holder` | Holder | text | yes | Company code, or OUTSIDE for owners outside the group. Outside owners may be left out |
| `company` | Company held | text | yes | Company code |
| `ratio` | Interest (%) | number | yes | Direct interest in profits, capital and reserves, their average where they differ (Commentary, Chapter 10, para. 83). A company holding its own shares names itself |
| `start_date` | From | date |  | Empty: held since before the year |
| `end_date` | Until | date |  | Last day held. Empty: still held |
| `profit_ratio` | Interest in the profits (%) | number |  | Only where it differs from the interest. It decides who is a Partially-Owned Parent Entity and how much of the Top-up Tax each Parent Entity bears |

#### Exchange rates

Group currency for one unit of the foreign currency.

| Column | Name | Type | Required | Note |
| --- | --- | --- | --- | --- |
| `year` | Fiscal year | number | yes | Must be the Reporting Fiscal Year |
| `currency` | Currency | text | yes |  |
| `average` | Average rate | number | yes |  |
| `closing` | Closing rate | number |  | Not used in the calculation |

#### Account mapping

Connects the accounts of the ERP with those of the engine. It can be done on screen as well.

| Column | Name | Type | Required | Note |
| --- | --- | --- | --- | --- |
| `chart` | Chart of accounts | text |  | Only where companies use different charts. Each has its own mapping |
| `account` | Account | text | yes | Account number of the ERP. Leading zeros do not matter |
| `account_name` | Account name | text |  |  |
| `target` | Account of the engine | text |  | A code of the sheet Engine accounts |
| `default_tag` | Default tag | text |  | For rows without a tag, where the account alone decides, such as I07 for an account of fines |

#### Brought forward and managed

Figures of the year that the trial balance does not hold. Codes with C and GIR change the tax. Codes with M, the managed items, only go into the XML. The ERP keeps their history.

| Column | Name | Type | Required | Note |
| --- | --- | --- | --- | --- |
| `item` | Item | text | yes | A code of the sheet Items |
| `company` | Company code | text |  | For items of a company, or to name a subgroup by one of its members |
| `country` | Jurisdiction | text |  | For items of a jurisdiction |
| `year` | Fiscal year | number |  | Only for items by year: the year the figure belongs to |
| `counterparty` | Counterparty | text |  | Only for items that need one |
| `value` | Value | text | yes | Company currency for items of a company, group currency for items of a jurisdiction. Percentages such as 12.5, yes or no, or text |

#### Recalculations

One row for each earlier year whose effective tax rate is calculated again this year. The engine works out the Additional Current Top-up Tax. Group currency.

| Column | Name | Type | Required | Note |
| --- | --- | --- | --- | --- |
| `country` | Jurisdiction | text | yes | Two letters, such as KR |
| `company` | Company code | text |  | Low-taxed company that bears the tax. Needed for a subgroup, and where the jurisdiction has no Net GloBE Income this year |
| `article` | Article | text | yes | Several are set apart by a space. `GIR2601` 3.2.6; `GIR2602` 4.4.4; `GIR2603` 4.6.1; `GIR2604` 4.6.4; `GIR2605` 7.3.5; `GIR2606` 7.3.7 |
| `year` | Fiscal year | number | yes | The earlier year |
| `previous_income` | Net GloBE Income as reported | amount | yes |  |
| `previous_tax` | Adjusted Covered Taxes as reported | amount | yes |  |
| `sbie` | Substance-based Income Exclusion of that year | amount |  |  |
| `previous_topup` | Top-up Tax as reported | amount |  | Empty: calculated from the other figures |
| `recalculated_income` | Net GloBE Income, recalculated | amount |  | Empty: unchanged |
| `recalculated_tax` | Adjusted Covered Taxes, recalculated | amount | yes |  |

#### Jurisdictions

One row for each jurisdiction. A jurisdiction without a row is taken to have none of the rules.

| Column | Name | Type | Required | Note |
| --- | --- | --- | --- | --- |
| `country` | Jurisdiction | text | yes | Two letters, such as KR |
| `name` | Name | text |  |  |
| `iir` | Income Inclusion Rule | yes |  |  |
| `qualified_iir` | Qualified IIR | yes |  | Empty: as the column before |
| `domestic_iir` | IIR applies to domestic companies | yes |  |  |
| `self_iir` | IIR applies to the parent itself | yes |  |  |
| `qualified_utpr` | Qualified UTPR | yes |  |  |
| `qdmtt` | Qualified Domestic Minimum Top-up Tax | yes |  |  |
| `tcsh_missed` | An earlier year went by without the Transitional CbCR Safe Harbour | yes |  |  |
| `cbcr_revenue` | CbCR revenue | amount |  | Group currency. Empty: taken from the trial balances |
| `cbcr_profit` | CbCR profit before tax | amount |  |  |
| `cbcr_tax` | Simplified Covered Taxes | amount |  |  |
| `revenue_1` | GloBE Revenue, 1st preceding year | amount |  | For the de minimis exclusion. Empty: no company there in that year |
| `income_1` | GloBE Income, 1st preceding year | amount |  |  |
| `fanil_1` | FANIL, 1st preceding year | amount |  |  |
| `revenue_2` | GloBE Revenue, 2nd preceding year | amount |  |  |
| `income_2` | GloBE Income, 2nd preceding year | amount |  |  |
| `fanil_2` | FANIL, 2nd preceding year | amount |  |  |

#### Elections

One row for each election in force, or revoked not longer than four years ago. The five-year rule is checked from the years stated here, because earlier returns are not in the input.

| Column | Name | Type | Required | Note |
| --- | --- | --- | --- | --- |
| `election` | Election | text | yes | A code of the sheet Election codes |
| `country` | Jurisdiction | text |  | For elections of a jurisdiction |
| `company` | Company code | text |  | For elections of a company |
| `election_year` | Election Year | number | yes |  |
| `revocation_year` | Revocation Year | number |  |  |

#### Corrections

Only for a message with corrections (GIR102). The file then holds the records listed here. The reference IDs come from the ERP, which kept them from the message before.

| Column | Name | Type | Required | Note |
| --- | --- | --- | --- | --- |
| `section` | Section | text | yes | `FilingInfo` FilingInfo; `GeneralSection` GeneralSection; `Summary` Summary; `JurisdictionSection` JurisdictionSection; `UTPRAttribution` UTPRAttribution |
| `country` | Jurisdiction | text |  | For Summary and JurisdictionSection |
| `company` | Company code | text |  | For the Summary of a subgroup: one of its members |
| `doc_type` | Document type | text |  | Empty: as in Settings. `OECD2` Corrected data; `OECD3` Deletion of data; `OECD0` Resent data (Filing Info only); `OECD12` Corrected test data; `OECD13` Deletion of test data; `OECD10` Resent test data (Filing Info only) |
| `corr_doc_ref_id` | Reference ID of the record sent last | text | yes | The last DocRefId of the same record |

#### Names

Connects headings and tag values of your own with those of the engine. Not needed where your files use ours.

| Column | Name | Type | Required | Note |
| --- | --- | --- | --- | --- |
| `sheet` | Sheet | text | yes | Name of the sheet, or tag |
| `key` | Name in the engine | text | yes | The heading in this template, or the tags, set apart by a space |
| `own_name` | Your name | text | yes |  |
<!-- /sheets -->

### Settings

The fields of the sheet Settings. Those with an element of `MessageSpec` or `DocSpec` exist only in the XML and not in the form of the return.

<!-- fields -->
| Field | Setting | While empty | Note | XML element |
| --- | --- | --- | --- | --- |
| `group_name` | Name of the MNE Group | **Required** |  | `FilingInfo/NameMNE` |
| `year` | Reporting Fiscal Year | **Required** | January to December years only | `FilingInfo/Period` |
| `currency` | Currency of the consolidated statements | **Required** | Three letters | `FilingInfo/AccountingInfo/Currency` |
| `eur_rate` | Group currency for one euro |  | The average of December of the preceding year. Needed for euro thresholds |  |
| `upe_tax_rate` | Nominal corporate tax rate of the UPE jurisdiction (%) |  | For the Transitional UTPR Safe Harbour |  |
| `in_scope` | The GloBE Rules apply to the year | yes | Revenue of EUR 750 million or more in two of the four preceding years. The history is not in the input, so the company says so |  |
| `phase_start` | Start of the initial phase of international activity |  | Only where Article 9.3 applies. It sets the UTPR to zero | `GLoBETax/InitialIntActivity/StartDate` |
| `names_preset` | Example names of columns |  | Reads files with the names of the example as well. `sap` SAP example |  |
| `filer` | Filing Constituent Entity | the Ultimate Parent Entity |  | `FilingInfo/FilingCE` |
| `role` | Role of the filer | GIR401 | `GIR401` Ultimate Parent Entity; `GIR402` Designated Filing Entity; `GIR403` Designated Local Entity; `GIR404` Constituent Entity; `GIR405` Other | `FilingInfo/FilingCE/Role` |
| `accounting_standard` | Accounting standard of the consolidated statements | **Required** |  | `FilingInfo/AccountingInfo/FAS` |
| `statements` | Kind of consolidated statements | GIR501 | `GIR501` Paragraph (a) of the definition; `GIR502` Paragraph (b); `GIR503` Paragraph (c); `GIR504` Paragraph (d) | `FilingInfo/AccountingInfo/CFSofUPE` |
| `additional_info` | Additional information |  |  | `FilingInfo/AdditionalInfo` |
| `article_10_3_5` | Jurisdiction under Article 10.3.5 |  | Only for a UPE that is a Flow-through Entity required to apply a QIIR where it was created | `CorporateStructure/UPE/OtherUPE/Art10.3.5` |
| `unreported_change` | Changes of the structure not reported because they do not affect the tax |  |  | `CorporateStructure/UnreportChangeCorpStr` |
| `structure_unchanged` | The structure reported in the previous return is still valid and complete | no | Version 2.0 only | `CorporateStructure/NoPreviousRFYChanges` |
| `schema_version` | Version of the OECD schema | 1.0 | Tax administrations exchange 1.0 until 15 June 2028 and 2.0 from 25 June 2028, corrections of earlier returns included. For domestic filing, the version the tax administration accepts. `1.0` January 2025; `2.0` October 2026 | `GLOBE_OECD/@version` |
| `sending_entity` | Sending entity number | the TIN of the filer | For domestic filing: the number by which the tax administration knows the sender | `MessageSpec/SendingEntityIN` |
| `transmitting_country` | Transmitting country | the jurisdiction of the filer |  | `MessageSpec/TransmittingCountry` |
| `receiving_country` | Receiving country | the transmitting country |  | `MessageSpec/ReceivingCountry` |
| `warning` | Warning |  | Cautionary instructions about the use of the content | `MessageSpec/Warning` |
| `contact` | Contact |  |  | `MessageSpec/Contact` |
| `message_type_indic` | Message type indicator | GIR101 | `GIR101` New information; `GIR102` Corrections or deletions of information sent before; `GIR103` No data to report | `MessageSpec/MessageTypeIndic` |
| `message_ref_id` | Message reference ID | transmitting country, year, receiving country and the time | Must be unique and start with transmitting country, year and receiving country | `MessageSpec/MessageRefId` |
| `timestamp` | Time stamp | the time the file is made | 2026-06-30T09:00:00 | `MessageSpec/Timestamp` |
| `doc_type_indic` | Document type of the records | OECD1 | In a correction, for the records listed in Corrections without a type of their own. `OECD1` New data; `OECD2` Corrected data; `OECD3` Deletion of data; `OECD0` Resent data (Filing Info only); `OECD11` New test data; `OECD12` Corrected test data; `OECD13` Deletion of test data; `OECD10` Resent test data (Filing Info only) | `DocSpec/DocTypeIndic` |
| `doc_ref_prefix` | Start of the document reference IDs | transmitting country, year and the time | A number is added for each record. Must be unique and start with transmitting country and year | `DocSpec/DocRefId` |
<!-- /fields -->

### Corrections and deletions

A message holds either new records or corrections, never both. Five kinds of record can be corrected one by one: FilingInfo, GeneralSection, Summary, JurisdictionSection and UTPRAttribution.

1. Correct the input of that year and run the engine again.
2. Set `message_type_indic` to `GIR102` and `doc_type_indic` to `OECD2`.
3. List the records to correct in the sheet Corrections, each with the reference ID it had when it was **last** sent. `OECD3` deletes a record.
4. FilingInfo is always listed: with `OECD0` and its last ID where it has not changed, or with `OECD2`.

The file then holds only those records. A correction replaces the whole record; single values cannot be corrected on their own. To delete a record that the new input no longer produces, use the input it was made from. To cancel a message, delete all of its records. Test records (`OECD10` to `OECD13`) are for agreed test periods and cannot stand beside live ones.

## Names of your own

Headings and tag values may differ from ours without a change in the ERP. The sheet Names connects them: a heading with `sheet`, `key` and `own_name`, a tag value with `tag` as the sheet. One value may stand for several tags, such as `SBC-LOCAL` for `I12 W01`. A value that is not connected goes to review. [An example with the names of SAP](sap-example.md) is included.

## Tags

The calculation takes the amount of the row as it stands, so a reversal in the ERP takes the adjustment back as well. Codes that start with GIR are the adjustment items of the return.

<!-- codes -->
| Tag | Name | Article | Meaning | Tag amount | Tag rate | Adjustment it changes |
| --- | --- | --- | --- | --- | --- | --- |
| `N00` | No adjustment | – | Reviewed, and kept at the accounting amount. A dividend stays in income, current tax counts as a Covered Tax of this company, and payroll is left out of Eligible Payroll Costs |  |  | None |
| `I02` | Excluded Dividends | 3.2.1(b) | Excluded Dividends. A dividend from a group company counts as one without a tag, except from an Investment Entity under Article 7.6 | Optional. The excluded part, where only part of the dividend is excluded |  | Excluded Dividends (GIR2002) |
| `I03` | Excluded Equity Gain or Loss | 3.2.1(c) | Fair value and disposal gains or losses on interests that count as Excluded Equity Gain or Loss |  |  | Excluded Equity Gain or Loss (GIR2003) |
| `I04` | Included Revaluation Method Gain or Loss | 3.2.1(d) | Revaluation of property, plant and equipment recognised in other comprehensive income |  |  | Included Revaluation Method Gain or Loss (GIR2004) |
| `I05` | Gain or loss on a GloBE Reorganisation | 3.2.1(e), 6.3 | Gain or loss on assets and liabilities disposed of in a GloBE Reorganisation, which leaves GloBE Income | Optional. The Non-qualifying Gain or Loss that stays in income, if any |  | Gain or loss from disposition of assets and liabilities excluded under Article 6.3 (GIR2005) |
| `I06` | Asymmetric Foreign Currency Gains or Losses | 3.2.1(f) | Foreign currency gain or loss due to a difference between the accounting and the tax functional currency | **Required**. The gain or loss measured in the tax functional currency, or 0 |  | Asymmetric Foreign Currency Gains or Losses (GIR2006) |
| `I07` | Policy Disallowed Expenses | 3.2.1(g) | Illegal payments, and fines and penalties that are Policy Disallowed Expenses |  |  | Policy Disallowed Expenses (GIR2007) |
| `I08` | Prior Period Errors | 3.2.1(h) | Prior-period error corrected through opening equity, for income of a year under the GloBE Rules |  |  | Prior Period Errors (GIR2008) |
| `I09` | Changes in Accounting Principles | 3.2.1(h) | Cumulative effect of a change in accounting policy, for income of years under the GloBE Rules |  |  | Changes in Accounting Principles (GIR2009) |
| `I10` | Accrued Pension Expenses | 3.2.1(i) | Pension expense for a Pension Fund outside the group. On a payroll account add W01 or N00, which says whether it is an Eligible Payroll Cost | **Required**. Contributions paid for it this year, with the sign of the row |  | Accrued Pension Expense (GIR2010) |
| `I11` | Debt releases | 3.2.1 | Debt release income elected out of GloBE Income |  |  | Debt releases (GIR2011) |
| `I12` | Stock-based compensation | 3.2.2 | Stock-based compensation expense. It counts only in jurisdictions with the election of Article 3.2.2. On a payroll account add W01 or N00 | **Required**. The amount deductible for tax, with the sign of the row, or 0 |  | Stock-based compensation (GIR2012) |
| `I13` | Arm's length adjustment | 3.2.3 | Transaction between group companies to be restated at the arm's length price. Tag it in the books of the other company as well | **Required**. The amount at the arm's length price, with the sign of the row |  | Arm’s length adjustments (GIR2013) |
| `I15` | Fair value and impairment, realisation method | 3.2.5 | Fair value changes, impairment and the disposal of such assets. It counts only in jurisdictions with the election of Article 3.2.5 | Optional. The gain or loss under the realisation method. Leave empty for fair value changes and impairment |  | Election for Gains and losses using realisation principle (GIR2015) |
| `I17` | Intragroup Financing Arrangement expense | 3.2.7 | Expense of an Intragroup Financing Arrangement that may not reduce GloBE Income |  |  | Intragroup Financing Arrangement expense (GIR2017) |
| `I19` | Taxes charged to policyholders | 3.2.9 | Income of an insurance company from charging policyholders for taxes it paid |  |  | Insurance company taxes charged to policyholders (GIR2019) |
| `I20` | Additional and Restricted Tier One Capital distributions | 3.2.10 | Distributions on Additional or Restricted Tier One Capital taken to equity |  |  | Increase/decrease to equity attributed to Additional Tier One and Restricted Tier One Capital distributions paid/payable or received/receivable (GIR2020) |
| `P01` | Income of a Permanent Establishment | 3.4 | Income or expense in the books of the Main Entity that belongs to the Permanent Establishment named as counterparty. On a payroll account add W01 or N00 |  |  | Only how it is calculated |
| `T02` | Tax on excluded income | 4.1.3(a) | Current tax on income that is excluded from GloBE Income |  |  | Net Taxes Expense (GIR2001), Current tax expense on income excluded from GloBE Income or Loss (GIR2405) |
| `T03` | Tax on a distribution, allocated to the distributing entity | 4.3.2(e) | Tax paid on receiving a dividend, moved to the Covered Taxes of the group company that paid it | Optional. The amount to move, if only part of the row |  | Net Taxes Expense (GIR2001) |
| `T04` | Covered Taxes accrued as an expense | 4.1.2(a) | Covered Taxes recorded above profit before tax |  |  | Net Taxes Expense (GIR2001), Covered Tax accrued as an expense in the profit before taxation in the financial accounts (GIR2401) |
| `T05` | Uncertain tax position | 4.1.3(d) | Current tax recognised for an uncertain tax position |  |  | Net Taxes Expense (GIR2001), Current tax expense related to uncertain tax position (GIR2408) |
| `T06` | Tax not expected to be paid within three years | 4.1.3(e) | Current tax not expected to be paid within three years of the end of the year |  |  | Net Taxes Expense (GIR2001), Current tax expense not expected to be paid within three years (GIR2409) |
| `T07` | Payment of tax on an uncertain tax position | 4.1.2(c) | Payment of tax excluded with T05 in an earlier year. Tag it on income tax payable |  |  | Covered Taxes for uncertain tax position recorded as a reduction to Covered Taxes in prior year (GIR2402) |
| `T08` | Tax refund recorded as income | 4.1.3(c) | Refund of Covered Taxes recorded as income and not in tax expense |  |  | Net Taxes Expense (GIR2001), Covered Taxes refunded or credited (except for any Qualified Refundable Tax Credit, or Marketable Transferable Tax Credits) not treated as an adjustment to current tax expense (GIR2407) |
| `T09` | Qualified credit recorded as a reduction of tax | 3.2.4, 4.1.2(d) | Qualified Refundable or Marketable Transferable Tax Credit that reduced current tax expense |  |  | Net Taxes Expense (GIR2001), Qualified Refundable Tax Credit or Marketable Transferable Tax Credit (GIR2014), Qualified Refundable Tax Credit or Marketable Transferable Tax Credits recorded as a reduction to current tax expense (GIR2403) |
| `T10` | Non-qualified credit recorded as income | 3.2.4, 4.1.3(b) | Any other tax credit recorded as income |  |  | Qualified Refundable Tax Credit or Marketable Transferable Tax Credit (GIR2014), Non-Qualified Refundable Tax Credit, Non-Marketable Transferable Tax Credit or Other Tax Credits not recorded as a reduction to current tax expense (GIR2406) |
| `T11` | Qualified Flow-through Tax Benefits | 3.2.1(c) | Flow-through tax benefits of a Qualified Ownership Interest that reduced tax expense |  |  | Net Taxes Expense (GIR2001), Qualified Flow-through Tax Benefits of Qualified Ownership Interests (GIR2404) |
| `T12` | Post-filing decrease of tax for an earlier year | 4.6.1 | Decrease in tax booked this year that is taken into account by recalculating the earlier year |  |  | Net Taxes Expense (GIR2001), Post-filing adjustments (GIR2410) |
| `T17` | Tax recorded in equity or OCI | 4.1.1(c) | Current or deferred tax on equity items that are included in GloBE Income |  | Optional. The tax rate applied (%), if it is deferred tax | Increase or decrease in Covered Taxes recorded in equity or Other Comprehensive Income relating to amounts included in GloBE Income or Loss that will be subject to tax under local tax rules (GIR2417) |
| `T21` | Tax on income of a Permanent Establishment | 4.3.2(a) | Tax paid by the Main Entity, moved to the Permanent Establishment named as counterparty | Optional. The amount to move, if only part of the row |  | Net Taxes Expense (GIR2001) |
| `T22` | Tax on income of a Tax Transparent Entity | 4.3.2(b) | Tax paid by the Tax Transparent Entity, moved to the owner named as counterparty | Optional. The amount to move, if only part of the row |  | Net Taxes Expense (GIR2001) |
| `T23` | Tax under a CFC regime | 4.3.2(c) | Tax of the owner under a Controlled Foreign Company Tax Regime, moved to that company. Only the amount within the limit for Passive Income (4.3.3) | Optional. The amount to move, if only part of the row |  | Net Taxes Expense (GIR2001) |
| `T24` | Tax on income of a Hybrid Entity | 4.3.2(d) | Tax of the owner, moved to the Hybrid Entity. Only the amount within the limit for Passive Income (4.3.3) | Optional. The amount to move, if only part of the row |  | Net Taxes Expense (GIR2001) |
| `T28` | Tax of a Permanent Establishment, moved to the Main Entity | 4.3.4 | Tax of a Permanent Establishment whose earlier loss reduced the income of the Main Entity | Optional. The amount to move, if only part of the row |  | Net Taxes Expense (GIR2001) |
| `D00` | Deferred tax | 4.4.1 | Origination and reversal of temporary differences |  | **Required**. The tax rate applied (%). Above 15% it is recast to 15% | Net Taxes Expense (GIR2001), Total Deferred Tax Adjustment Amount (GIR2416) |
| `D10` | Loss deferred tax asset | 4.4.3 | Deferred tax asset attributable to a GloBE Loss |  | **Required**. The tax rate applied (%). It is recast to 15% from below as well | Net Taxes Expense (GIR2001), Total Deferred Tax Adjustment Amount (GIR2416) |
| `D01` | Deferred tax on excluded income | 4.4.1(a) | Deferred tax on items excluded from GloBE Income |  |  | Deferred tax expense related to items excluded from GloBE Income or Loss (GIR2501) |
| `D02` | Disallowed Accruals | 4.4.1(b) | Deferred tax on uncertain tax positions and on expected distributions of group companies |  |  | Deferred tax expense related to Disallowed Accruals (GIR2502) |
| `D03` | Unclaimed Accruals | 4.4.1(b) | Deferred tax liability not expected to be paid within five years and elected not to be claimed |  |  | Deferred tax expense related to Unclaimed Accruals (GIR2503) |
| `D04` | Valuation or recognition adjustment | 4.4.1(c) | Valuation or accounting recognition adjustment of a deferred tax asset |  |  | Valuation adjustment or accounting recognition adjustment related to a deferred tax asset (GIR2504) |
| `D05` | Re-measurement for a change of tax rate | 4.4.1(d) | Deferred tax re-measured because the tax rate changed |  |  | Deferred tax expense arising from a re-measurement related to changes in the tax rate (GIR2505) |
| `D06` | Generation and use of tax credits | 4.4.1(e) | Deferred tax asset for tax credits carried forward. A Substitute Loss Carry-forward DTA is not excluded: tag it D10 (Commentary, para. 82.2 and 82.3) |  |  | Deferred tax expense related to the generation and use of tax credits (GIR2506) |
| `D08` | Disallowed or Unclaimed Accruals paid | 4.4.2(a) | Reversal of an Unclaimed Accrual excluded with D03, paid this year. The reversal of a Disallowed Accrual carries D02 like its increase (Commentary, para. 83) |  |  | Disallowed Accruals or Unclaimed Accruals paid during the fiscal year (GIR2508) |
| `D09` | Recaptured Deferred Tax Liability paid | 4.4.2(b) | Reversal of a liability recaptured under Article 4.4.4, paid this year |  |  | Recapture Deferred Tax Liability paid during the fiscal year (GIR2509) |
| `W01` | Eligible Payroll Costs | 5.3.3 | Payroll of employees working in the jurisdiction of the company |  |  | Only how it is calculated |
| `A01` | Revaluation of tangible assets | 5.3.4 | Increase in the carrying value of tangible assets by revaluation |  |  | Only how it is calculated |
<!-- /codes -->

Rows on these accounts are listed for review when they have no tag. Any other account may stay empty.

- Dividend income from outside the group, gains and losses on financial assets
- Payroll, deferred tax expense, other comprehensive income, direct changes of retained earnings
- Current tax with a group company as counterparty

Where the account alone decides, give it a default tag in the account mapping. A tag on the row comes first.

### Several tags on one amount

One amount can fall under several rules. The company attaches every tag that is true, separated by a space, and the engine decides what counts. The sequence of the tags does not matter. A pair without a rule in this table is not guessed at: it goes to review.

<!-- overlaps -->
| Tags | Together with | Result | Why | Article | Basis |
| --- | --- | --- | --- | --- | --- |
| I03 | I05 | I03 prevails | The transfer of an interest that is not a Portfolio Shareholding is an Excluded Equity Gain or Loss, not a GloBE Reorganisation under Article 6.3 | 3.2.1(c), 6.3 | [Stated in the rules](https://doi.org/10.1787/4377e89f-en) (Commentary, Chapter 3, para. 53 and 65) |
| I03 | I15 | I03 prevails | A fair value change of an interest has already left income in full as Excluded Equity Gain or Loss, so the realisation method has nothing left to change | 3.2.1(c), 3.2.5 | [Derived from the rules](https://doi.org/10.1787/4377e89f-en) (Commentary, Chapter 3, para. 49 and 116) |
| I10, I12 | W01 | Both count | The first tag changes income and W01 the Substance-based Income Exclusion. They are different inputs, so both count | 3.2.1(i), 3.2.2, 5.3.3 | [Derived from the rules](https://www.oecd.org/taxation/tax-challenges-arising-from-digitalisation-of-the-economy-global-anti-base-erosion-model-rules-pillar-two_782bac33-en.html) |
| I10, I12, P01 | N00 | Both count | Income is adjusted by the first tag, and the payroll is left out of Eligible Payroll Costs | 5.3.3 | [Derived from the rules](https://www.oecd.org/taxation/tax-challenges-arising-from-digitalisation-of-the-economy-global-anti-base-erosion-model-rules-pillar-two_782bac33-en.html) |
| P01 | W01 | Both count | Payroll that belongs to a Permanent Establishment is an Eligible Payroll Cost there and not of the Main Entity | 3.4, 5.3.6 | [Stated in the rules](https://www.oecd.org/taxation/tax-challenges-arising-from-digitalisation-of-the-economy-global-anti-base-erosion-model-rules-pillar-two_782bac33-en.html) |
| P01 | I03, I05, I06, I07, I10, I11, I12, I15, I19 | Both count | A Permanent Establishment is a Constituent Entity of its own, so the income moves there first and is adjusted there | 1.3.2, 3.4 | [Derived from the rules](https://www.oecd.org/taxation/tax-challenges-arising-from-digitalisation-of-the-economy-global-anti-base-erosion-model-rules-pillar-two_782bac33-en.html) |
| T03 | T02 | T03 prevails | Tax on a dividend from a group company leaves the recipient and moves to the Covered Taxes of the distributing company. Where the tag amount moves only a part, the rest is taken out as T02 says | 4.1.3(a), 4.3.2(e) | [Stated in the rules](https://doi.org/10.1787/4377e89f-en) (Commentary, Chapter 4, para. 11) |
| T02 | T21, T22, T23, T24, T28 | Both count | The tax moves to the other company first, and is taken out there because it is on income excluded from GloBE Income | 4.1.3(a), 4.3.2 | [Stated in the rules](https://doi.org/10.1787/4377e89f-en) (Commentary, Chapter 4, para. 52.29) |
| T02 | T05, T06 | T02 prevails | The same tax counts once. Tax on excluded income never becomes a Covered Tax, even when paid later, so T02 takes it out | 4.1.3, 4.1.4 | [Derived from the rules](https://doi.org/10.1787/4377e89f-en) (Commentary, Chapter 4, para. 7 and 18) |
| T05 | T06 | T05 prevails | The same tax is taken out once. Tax on an uncertain position can be added back when paid, even after three years, so T05 takes it out | 4.1.3(d), 4.1.3(e), 4.1.4 | [Derived from the rules](https://doi.org/10.1787/4377e89f-en) (Commentary, Chapter 4, para. 16 to 18) |
| T05, T06 | T03, T21, T22, T23, T24, T28 | The first tags prevail | Tax that is uncertain or not paid within three years would not be a Covered Tax after the move either, so it is taken out and not moved | 4.1.3(d), 4.1.3(e), 4.3.2 | [Derived from the rules](https://doi.org/10.1787/4377e89f-en) (Commentary, Chapter 4, para. 52.15 and 52.29) |
| D10 | D00 | D10 prevails | Article 4.4.3 applies to an asset attributable to a GloBE Loss: it is recast to 15% from below as well | 4.4.1, 4.4.3 | [Stated in the rules](https://doi.org/10.1787/4377e89f-en) (Commentary, Chapter 4, para. 87) |
| D01, D02, D03, D04, D05, D08, D09 | D00, D10 | The first tags prevail | This deferred tax is excluded in full, so nothing is left to recast at 15% | 4.4.1, 4.4.2 | [Stated in the rules](https://doi.org/10.1787/4377e89f-en) (Commentary, Chapter 4, para. 72 to 79 and 83) |
| D06 | D00 | D06 prevails | Deferred tax on tax credits is excluded in full, so nothing is left to recast at 15% | 4.4.1(e) | [Stated in the rules](https://doi.org/10.1787/4377e89f-en) (Commentary, Chapter 4, para. 80 to 82) |
| D01 | D02, D03, D04, D05, D06 | D01 prevails | The exclusions of Article 4.4.1 each take out the same amount in full. It is taken out once, and reported under the one that comes first in the article | 4.1.4, 4.4.1(a)~(e) | [Derived from the rules](https://doi.org/10.1787/4377e89f-en) (Commentary, Chapter 4, para. 18 and 72 to 82) |
| D02 | D03, D04, D05, D06 | D02 prevails | The exclusions of Article 4.4.1 each take out the same amount in full. It is taken out once, and reported under the one that comes first in the article | 4.1.4, 4.4.1(a)~(e) | [Derived from the rules](https://doi.org/10.1787/4377e89f-en) (Commentary, Chapter 4, para. 18 and 72 to 82) |
| D03 | D04, D05, D06 | D03 prevails | The exclusions of Article 4.4.1 each take out the same amount in full. It is taken out once, and reported under the one that comes first in the article | 4.1.4, 4.4.1(a)~(e) | [Derived from the rules](https://doi.org/10.1787/4377e89f-en) (Commentary, Chapter 4, para. 18 and 72 to 82) |
| D04 | D05, D06 | D04 prevails | The exclusions of Article 4.4.1 each take out the same amount in full. It is taken out once, and reported under the one that comes first in the article | 4.1.4, 4.4.1(a)~(e) | [Derived from the rules](https://doi.org/10.1787/4377e89f-en) (Commentary, Chapter 4, para. 18 and 72 to 82) |
| D05 | D06 | D05 prevails | The exclusions of Article 4.4.1 each take out the same amount in full. It is taken out once, and reported under the one that comes first in the article | 4.1.4, 4.4.1(a)~(e) | [Derived from the rules](https://doi.org/10.1787/4377e89f-en) (Commentary, Chapter 4, para. 18 and 72 to 82) |
<!-- /overlaps -->

"Stated in the rules" means that the source says so. "Derived from the rules" is our own reading of what the articles do to the amount. Paragraphs are those of the OECD Consolidated Commentary of 2026, counted within each chapter.

## Balances brought forward and other amounts that change the tax

They go in the sheet Brought forward, apart from the managed items. A tag is better where there is one, because it stays with the amount.

<!-- brought -->
| Item | Name | Article | Given for | Value | Year / counterparty | XML element | Note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `C01` | Excess Negative Tax Expense Carry-forward brought forward | 4.1.5, 5.2.1 | jurisdiction | amount |  | `OverallComputation/ExcessNegTaxExpense/PriorYearBalance` |  |
| `C02` | GloBE Loss Deferred Tax Asset brought forward | 4.5 | jurisdiction | amount |  | `OverallComputation/AdjustedCoveredTax/Adjustments (GIR2702)` | Counts only where the GloBE Loss Election applies |
| `C03` | UTPR Top-up Tax of earlier years not yet collected | 2.4.2, 2.6.3 | jurisdiction | amount |  | `UTPRAttribution/Attribution/UTPRTopUpTaxCarryForward` | A UTPR jurisdiction with such an amount has a UTPR Percentage of zero, unless all of them have one |
| `C05` | Undistributed Net GloBE Income for the Tested Year, owners' share | 7.6 | company | amount |  | `LowTaxJurisdiction/LTCE` | The Investment Entity. 15% of the amount is Top-up Tax where the Taxable Distribution Method applies |
| `C06` | Deferred tax expense in the accounts on assets and liabilities whose GloBE carrying value differs | 4.4, 9.1 | company | amount |  | `OverallComputation/AdjustedCoveredTax/DeferTaxAdjustAmt/DiffCarryValue` | At the lower of the tax rate and 15%. It is replaced by C07 |
| `C07` | Deferred tax expense on the same assets and liabilities by their GloBE carrying value | 4.4, 9.1 | company | amount |  | `OverallComputation/AdjustedCoveredTax/DeferTaxAdjustAmt/GLoBEValue` | At the lower of the tax rate and 15% |
| `GIR2002` | Excluded Dividends | 3.2.1(b) | company | amount |  | `CEComputation/NetGlobeIncome/Adjustments` | Usually given by a tag |
| `GIR2003` | Excluded Equity Gain or Loss | 3.2.1(c) | company | amount |  | `CEComputation/NetGlobeIncome/Adjustments` | Usually given by a tag |
| `GIR2004` | Included Revaluation Method Gain or Loss | 3.2.1(d) | company | amount |  | `CEComputation/NetGlobeIncome/Adjustments` | Usually given by a tag |
| `GIR2005` | Gain or loss from disposition of assets and liabilities excluded under Article 6.3 | 3.2.1(e), 6.3 | company | amount |  | `CEComputation/NetGlobeIncome/Adjustments` | Usually given by a tag |
| `GIR2006` | Asymmetric Foreign Currency Gains or Losses | 3.2.1(f) | company | amount |  | `CEComputation/NetGlobeIncome/Adjustments` | Usually given by a tag |
| `GIR2007` | Policy Disallowed Expenses | 3.2.1(g) | company | amount |  | `CEComputation/NetGlobeIncome/Adjustments` | Usually given by a tag |
| `GIR2008` | Prior Period Errors | 3.2.1(h) | company | amount |  | `CEComputation/NetGlobeIncome/Adjustments` | Usually given by a tag |
| `GIR2009` | Changes in Accounting Principles | 3.2.1(h) | company | amount |  | `CEComputation/NetGlobeIncome/Adjustments` | Usually given by a tag |
| `GIR2010` | Accrued Pension Expense | 3.2.1(i) | company | amount |  | `CEComputation/NetGlobeIncome/Adjustments` | Usually given by a tag |
| `GIR2011` | Debt releases | 3.2.1 | company | amount |  | `CEComputation/NetGlobeIncome/Adjustments` | Usually given by a tag |
| `GIR2012` | Stock-based compensation | 3.2.2 | company | amount |  | `CEComputation/NetGlobeIncome/Adjustments` | Usually given by a tag |
| `GIR2013` | Arm’s length adjustments | 3.2.3 | company | amount | The other group company | `CEComputation/NetGlobeIncome/Adjustments` | Usually given by a tag |
| `GIR2014` | Qualified Refundable Tax Credit or Marketable Transferable Tax Credit | 3.2.4 | company | amount |  | `CEComputation/NetGlobeIncome/Adjustments` | Usually given by a tag |
| `GIR2015` | Election for Gains and losses using realisation principle | 3.2.5 | company | amount |  | `CEComputation/NetGlobeIncome/Adjustments` | Usually given by a tag |
| `GIR2016` | Election for Adjusted Asset Gain | 3.2.6 | company | amount |  | `CEComputation/NetGlobeIncome/Adjustments` | No tag gives this item |
| `GIR2017` | Intragroup Financing Arrangement expense | 3.2.7 | company | amount | The other group company | `CEComputation/NetGlobeIncome/Adjustments` | Usually given by a tag |
| `GIR2018` | Election for intragroup transactions in same jurisdiction | 3.2.8 | company | amount |  | `CEComputation/NetGlobeIncome/Adjustments` | No tag gives this item |
| `GIR2019` | Insurance company taxes charged to policyholders | 3.2.9 | company | amount |  | `CEComputation/NetGlobeIncome/Adjustments` | Usually given by a tag |
| `GIR2020` | Increase/decrease to equity attributed to Additional Tier One and Restricted Tier One Capital distributions paid/payable or received/receivable | 3.2.10 | company | amount |  | `CEComputation/NetGlobeIncome/Adjustments` | Usually given by a tag |
| `GIR2021` | Constituent Entities joining and leaving an MNE Group | 3.2.11, 6.2 | company | amount |  | `CEComputation/NetGlobeIncome/Adjustments` | No tag gives this item |
| `GIR2022` | Reduction of GloBE Income of the UPE that is a Flow-through Entity | 3.2.11, 7.1 | company | amount |  | `CEComputation/NetGlobeIncome/Adjustments` | No tag gives this item |
| `GIR2023` | Reduction of GloBE Income of the UPE that is subject to a Deductible Dividend Regime | 3.2.11, 7.2 | company | amount |  | `CEComputation/NetGlobeIncome/Adjustments` | No tag gives this item |
| `GIR2024` | Taxable Distribution Method election | 3.2.11, 7.6 | company | amount |  | `CEComputation/NetGlobeIncome/Adjustments` | No tag gives this item |
| `GIR2025` | International Shipping Income | 3.3 | company | amount |  | `CEComputation/NetGlobeIncome/Adjustments` | No tag gives this item |
| `GIR2026` | Transactions between Constituent Entities | 9.1.3 | company | amount |  | `CEComputation/NetGlobeIncome/Adjustments` | No tag gives this item |
| `GIR2401` | Covered Tax accrued as an expense in the profit before taxation in the financial accounts | 4.1.2(a) | company | amount |  | `CEComputation/AdjustedCoveredTax/Adjustments` | Usually given by a tag |
| `GIR2402` | Covered Taxes for uncertain tax position recorded as a reduction to Covered Taxes in prior year | 4.1.2(c) | company | amount |  | `CEComputation/AdjustedCoveredTax/Adjustments` | Usually given by a tag |
| `GIR2403` | Qualified Refundable Tax Credit or Marketable Transferable Tax Credits recorded as a reduction to current tax expense | 4.1.2(d) | company | amount |  | `CEComputation/AdjustedCoveredTax/Adjustments` | Usually given by a tag |
| `GIR2404` | Qualified Flow-through Tax Benefits of Qualified Ownership Interests | 3.2.1(c) | company | amount |  | `CEComputation/AdjustedCoveredTax/Adjustments` | Usually given by a tag |
| `GIR2405` | Current tax expense on income excluded from GloBE Income or Loss | 4.1.3(a) | company | amount |  | `CEComputation/AdjustedCoveredTax/Adjustments` | Usually given by a tag |
| `GIR2406` | Non-Qualified Refundable Tax Credit, Non-Marketable Transferable Tax Credit or Other Tax Credits not recorded as a reduction to current tax expense | 4.1.3(b) | company | amount |  | `CEComputation/AdjustedCoveredTax/Adjustments` | Usually given by a tag |
| `GIR2407` | Covered Taxes refunded or credited (except for any Qualified Refundable Tax Credit, or Marketable Transferable Tax Credits) not treated as an adjustment to current tax expense | 4.1.3(c) | company | amount |  | `CEComputation/AdjustedCoveredTax/Adjustments` | Usually given by a tag |
| `GIR2408` | Current tax expense related to uncertain tax position | 4.1.3(d) | company | amount |  | `CEComputation/AdjustedCoveredTax/Adjustments` | Usually given by a tag |
| `GIR2409` | Current tax expense not expected to be paid within three years | 4.1.3(e) | company | amount |  | `CEComputation/AdjustedCoveredTax/Adjustments` | Usually given by a tag |
| `GIR2410` | Post-filing adjustments | 4.6.1 | company | amount |  | `CEComputation/AdjustedCoveredTax/Adjustments` | Usually given by a tag |
| `GIR2411` | Covered Taxes relating to Net Asset Gain or Net Asset Loss | 3.2.6 | company | amount |  | `CEComputation/AdjustedCoveredTax/Adjustments` | No tag gives this item |
| `GIR2412` | Reduction of Covered Taxes of the UPE that is a Flow-through Entity | 7.1 | company | amount |  | `CEComputation/AdjustedCoveredTax/Adjustments` | No tag gives this item |
| `GIR2413` | Covered Taxes for GloBE Income of the UPE that is reduced under a Deductible Dividend Regime | 7.2.2 | company | amount |  | `CEComputation/AdjustedCoveredTax/Adjustments` | No tag gives this item |
| `GIR2414` | Deemed Distribution Tax | 7.3 | company | amount |  | `CEComputation/AdjustedCoveredTax/Adjustments` | No tag gives this item |
| `GIR2415` | Taxable Distribution Method election | 7.6 | company | amount |  | `CEComputation/AdjustedCoveredTax/Adjustments` | No tag gives this item |
| `GIR2417` | Increase or decrease in Covered Taxes recorded in equity or Other Comprehensive Income relating to amounts included in GloBE Income or Loss that will be subject to tax under local tax rules | 4.1.1(c) | company | amount |  | `CEComputation/AdjustedCoveredTax/Adjustments` | Usually given by a tag |
| `GIR2501` | Deferred tax expense related to items excluded from GloBE Income or Loss | 4.4.1(a) | company | amount |  | `CEComputation/AdjustedCoveredTax/DeferTaxAdjustAmt/Adjustment` | Usually given by a tag |
| `GIR2502` | Deferred tax expense related to Disallowed Accruals | 4.4.1(b) | company | amount |  | `CEComputation/AdjustedCoveredTax/DeferTaxAdjustAmt/Adjustment` | Usually given by a tag |
| `GIR2503` | Deferred tax expense related to Unclaimed Accruals | 4.4.1(b) | company | amount |  | `CEComputation/AdjustedCoveredTax/DeferTaxAdjustAmt/Adjustment` | Usually given by a tag |
| `GIR2504` | Valuation adjustment or accounting recognition adjustment related to a deferred tax asset | 4.4.1(c) | company | amount |  | `CEComputation/AdjustedCoveredTax/DeferTaxAdjustAmt/Adjustment` | Usually given by a tag |
| `GIR2505` | Deferred tax expense arising from a re-measurement related to changes in the tax rate | 4.4.1(d) | company | amount |  | `CEComputation/AdjustedCoveredTax/DeferTaxAdjustAmt/Adjustment` | Usually given by a tag |
| `GIR2506` | Deferred tax expense related to the generation and use of tax credits | 4.4.1(e) | company | amount |  | `CEComputation/AdjustedCoveredTax/DeferTaxAdjustAmt/Adjustment` | Usually given by a tag |
| `GIR2507` | Substitute Loss Carry Forward DTA or deemed Substitute Loss Carry Forward DTA | 4.4.1(e) | company | amount |  | `CEComputation/AdjustedCoveredTax/DeferTaxAdjustAmt/Adjustment` | No tag gives this item |
| `GIR2508` | Disallowed Accruals or Unclaimed Accruals paid during the fiscal year | 4.4.2(a) | company | amount |  | `CEComputation/AdjustedCoveredTax/DeferTaxAdjustAmt/Adjustment` | Usually given by a tag |
| `GIR2509` | Recapture Deferred Tax Liability paid during the fiscal year | 4.4.2(b) | company | amount |  | `CEComputation/AdjustedCoveredTax/DeferTaxAdjustAmt/Adjustment` | Usually given by a tag |
| `GIR2510` | Recognition of a loss Deferred Tax Asset not included in the financials | 4.4.2(c) | company | amount |  | `CEComputation/AdjustedCoveredTax/DeferTaxAdjustAmt/Adjustment` | No tag gives this item |
| `GIR2511` | Deferred tax expense adjustment resulting from a reduction to a tax rate | 4.6.2 | company | amount |  | `CEComputation/AdjustedCoveredTax/DeferTaxAdjustAmt/Adjustment` | No tag gives this item |
| `GIR2512` | Deferred tax expense adjustment resulting from an increase to a tax rate | 4.6.3 | company | amount |  | `CEComputation/AdjustedCoveredTax/DeferTaxAdjustAmt/Adjustment` | No tag gives this item |
| `GIR2513` | Constituent Entities joining and leaving an MNE Group | 6.2 | company | amount |  | `CEComputation/AdjustedCoveredTax/DeferTaxAdjustAmt/Adjustment` | No tag gives this item |
| `GIR2514` | Deferred tax expense of the UPE that is a Flow-through Entity | 7.1 | company | amount |  | `CEComputation/AdjustedCoveredTax/DeferTaxAdjustAmt/Adjustment` | No tag gives this item |
| `GIR2515` | Deferred tax expense of the UPE that is subject to Deductible Dividend Regime | 7.2 | company | amount |  | `CEComputation/AdjustedCoveredTax/DeferTaxAdjustAmt/Adjustment` | No tag gives this item |
| `GIR2516` | Deferred tax adjustment resulting from transactions between Constituent Entities | 9.1.3 | company | amount |  | `CEComputation/AdjustedCoveredTax/DeferTaxAdjustAmt/Adjustment` | No tag gives this item |
<!-- /brought -->

An earlier year that is calculated again (Article 5.4) has a sheet of its own, Recalculations.

## Managed items

They go into the XML and **do not change the calculation**. The engine takes the value of the year as it is and does not roll it forward. An item without a place in the return, for instance because the jurisdiction is under a safe harbour, is listed.

<!-- managed -->
| Item | Name | Article | Given for | Value | Year / counterparty | XML element | Note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `M01` | Owner's investment in Qualified Ownership Interests: balance from earlier years | 3.2.1(c) | jurisdiction | amount |  | `Election/Art3.2.1.c/QualOwnerIntentBalance` |  |
| `M02` | Owner's investment in Qualified Ownership Interests: additions | 3.2.1(c) | jurisdiction | amount |  | `Election/Art3.2.1.c/Additions` |  |
| `M03` | Owner's investment in Qualified Ownership Interests: reductions | 3.2.1(c) | jurisdiction | amount |  | `Election/Art3.2.1.c/Reductions` |  |
| `M04` | Owner's investment in Qualified Ownership Interests: balance outstanding | 3.2.1(c) | jurisdiction | amount |  | `Election/Art3.2.1.c/OutstandingBalance` |  |
| `M05` | Gains and losses included under the Equity Investment Inclusion Election | 3.2.1(c) | jurisdiction | amount |  | `Election/Art3.2.1.c/InclusionEquityGainLoss` | Version 2.0 only |
| `M11` | Deferred tax liabilities subject to recapture claimed in the fifth preceding year | 4.4.4 | jurisdiction | amount |  | `OverallComputation/AdjustedCoveredTax/DeferTaxAdjustAmt/Adjustments/RecaptureDeferred/DTLRFYMinus5` |  |
| `M12` | Recaptured Deferred Tax Liability for the fifth preceding year | 4.4.4 | jurisdiction | amount |  | `OverallComputation/AdjustedCoveredTax/DeferTaxAdjustAmt/Adjustments/RecaptureDeferred/RecapDTLRFYMinus5` | Its tax effect is entered in Recalculations with Article 4.4.4 |
| `M13` | Deferred tax liabilities subject to recapture claimed this year | 4.4.4 | jurisdiction | amount |  | `OverallComputation/AdjustedCoveredTax/DeferTaxAdjustAmt/Adjustments/RecaptureDeferred/DTLRFY` |  |
| `M14` | Recapture accounts this year: pre-Transition Year liabilities | 4.4.4 | jurisdiction | amount |  | `OverallComputation/AdjustedCoveredTax/DeferTaxAdjustAmt/Adjustments/RecaptureDeferred/AggregateDTL/ReportingFiscalYear/AmountPreTransition` |  |
| `M15` | Recapture accounts this year: outstanding balance | 4.4.4 | jurisdiction | amount |  | `OverallComputation/AdjustedCoveredTax/DeferTaxAdjustAmt/Adjustments/RecaptureDeferred/AggregateDTL/ReportingFiscalYear/AmountOutBalance` |  |
| `M16` | Recapture accounts this year: unjustified balance | 4.4.4 | jurisdiction | amount |  | `OverallComputation/AdjustedCoveredTax/DeferTaxAdjustAmt/Adjustments/RecaptureDeferred/AggregateDTL/ReportingFiscalYear/AmountUnjustified` |  |
| `M17` | Recapture accounts of the prior year: pre-Transition Year liabilities | 4.4.4 | jurisdiction | amount |  | `OverallComputation/AdjustedCoveredTax/DeferTaxAdjustAmt/Adjustments/RecaptureDeferred/AggregateDTL/PriorFiscalYear/AmountPreTransition` |  |
| `M18` | Recapture accounts of the prior year: outstanding balance | 4.4.4 | jurisdiction | amount |  | `OverallComputation/AdjustedCoveredTax/DeferTaxAdjustAmt/Adjustments/RecaptureDeferred/AggregateDTL/PriorFiscalYear/AmountOutBalance` |  |
| `M19` | Recapture accounts of the prior year: unjustified balance | 4.4.4 | jurisdiction | amount |  | `OverallComputation/AdjustedCoveredTax/DeferTaxAdjustAmt/Adjustments/RecaptureDeferred/AggregateDTL/PriorFiscalYear/AmountUnjustified` |  |
| `M20` | Transition Year | 9.1 | jurisdiction | yes | The Transition Year | `OverallComputation/AdjustedCoveredTax/DeferTaxAdjustAmt/Transition/Year` | Reported every year. The amounts M21 to M30 are reported in the Transition Year only |
| `M21` | Deferred tax liabilities at the start of the Transition Year | 9.1.1 | jurisdiction | amount | The Transition Year | `OverallComputation/AdjustedCoveredTax/DeferTaxAdjustAmt/Transition/DeferredTaxLiabilityStart` |  |
| `M22` | The same liabilities recast at the Minimum Rate | 9.1.1 | jurisdiction | amount | The Transition Year | `OverallComputation/AdjustedCoveredTax/DeferTaxAdjustAmt/Transition/DeferredTaxLiabilityRecast` |  |
| `M23` | Deferred tax assets in total | 9.1.1 | jurisdiction | amount | The Transition Year | `OverallComputation/AdjustedCoveredTax/DeferTaxAdjustAmt/Transition/DeferredTaxAssets/Total` |  |
| `M24` | Deferred tax assets at the start of the Transition Year | 9.1.1 | jurisdiction | amount | The Transition Year | `OverallComputation/AdjustedCoveredTax/DeferTaxAdjustAmt/Transition/DeferredTaxAssets/DeferredTaxAssetStart` |  |
| `M25` | The same assets recast at the Minimum Rate | 9.1.1 | jurisdiction | amount | The Transition Year | `OverallComputation/AdjustedCoveredTax/DeferTaxAdjustAmt/Transition/DeferredTaxAssets/DeferredTaxAssetRecast` |  |
| `M26` | Deferred tax assets excluded under Article 9.1.2 | 9.1.2 | jurisdiction | amount | The Transition Year | `OverallComputation/AdjustedCoveredTax/DeferTaxAdjustAmt/Transition/DeferredTaxAssets/DeferredTaxAssetExcluded` |  |
| `M27` | Pre-transition transfers: net deferred tax in the accounts of the disposing company | 9.1.3 | jurisdiction | amount | The Transition Year / Jurisdiction of the disposing company | `OverallComputation/AdjustedCoveredTax/DeferTaxAdjustAmt/Transition/Disposal/NetDTADTL` |  |
| `M28` | Pre-transition transfers: GloBE carrying value of the assets | 9.1.3 | jurisdiction | amount | The Transition Year / Jurisdiction of the disposing company | `OverallComputation/AdjustedCoveredTax/DeferTaxAdjustAmt/Transition/Disposal/CarryingValue` |  |
| `M29` | Pre-transition transfers: tax paid | 9.1.3 | jurisdiction | amount | The Transition Year / Jurisdiction of the disposing company | `OverallComputation/AdjustedCoveredTax/DeferTaxAdjustAmt/Transition/Disposal/TaxPaid` |  |
| `M30` | Pre-transition transfers: net deferred tax for GloBE purposes | 9.1.3 | jurisdiction | amount | The Transition Year / Jurisdiction of the disposing company | `OverallComputation/AdjustedCoveredTax/DeferTaxAdjustAmt/Transition/Disposal/DTADTL` |  |
| `M31` | Loss carried back: deferred tax assets treated as reversed | 4.6.1 | jurisdiction | amount | The earlier year it belongs to | `OverallComputation/AdjustedCoveredTax/PostFilingAdjust/DeferTaxAsset` |  |
| `M32` | Loss carried back: refund of Covered Taxes | 4.6.1 | jurisdiction | amount | The earlier year it belongs to | `OverallComputation/AdjustedCoveredTax/PostFilingAdjust/CoveredTaxRefund` |  |
| `M35` | Deferred tax assets excluded because they arise from benefits of a General Government after 30 November 2021 | 9.1.2 | jurisdiction | amount | The Transition Year | `OverallComputation/AdjustedCoveredTax/DeferTaxAdjustAmt/Transition/DeferredTaxAssets/Post2021BenefitsDTA` | Version 2.0 only |
| `M41` | Deemed Distribution Tax Recapture Account: at the start of the year | 7.3 | jurisdiction | amount | The year of the account | `OverallComputation/AdjustedCoveredTax/DeemedDistTax/Election/Recapture/StartAmount` |  |
| `M42` | Deemed Distribution Tax paid or used this year | 7.3 | jurisdiction | amount | The year of the account | `OverallComputation/AdjustedCoveredTax/DeemedDistTax/Election/Recapture/DDTYear-0` |  |
| `M43` | Deemed Distribution Tax paid or used in the 1st preceding year | 7.3 | jurisdiction | amount | The year of the account | `OverallComputation/AdjustedCoveredTax/DeemedDistTax/Election/Recapture/DDTYear-1` |  |
| `M44` | Deemed Distribution Tax paid or used in the 2nd preceding year | 7.3 | jurisdiction | amount | The year of the account | `OverallComputation/AdjustedCoveredTax/DeemedDistTax/Election/Recapture/DDTYear-2` |  |
| `M45` | Deemed Distribution Tax paid or used in the 3rd preceding year | 7.3 | jurisdiction | amount | The year of the account | `OverallComputation/AdjustedCoveredTax/DeemedDistTax/Election/Recapture/DDTYear-3` |  |
| `M46` | Deemed Distribution Tax Recapture Account: outstanding at the end of the year | 7.3 | jurisdiction | amount | The year of the account | `OverallComputation/AdjustedCoveredTax/DeemedDistTax/Election/Recapture/EndAmount` |  |
| `M47` | Reduction of Adjusted Covered Taxes of earlier years | 7.3 | jurisdiction | amount |  | `OverallComputation/AdjustedCoveredTax/DeemedDistTax/Election/Reduction` | Its tax effect is entered in Recalculations with Article 7.3.5 or 7.3.7 |
| `M48` | Incremental Top-up Tax on departure | 7.3.7 | jurisdiction | amount |  | `OverallComputation/AdjustedCoveredTax/DeemedDistTax/Election/IncrementalTopUpTax` |  |
| `M49` | Disposition Recapture Ratio (%) | 7.3.8 | jurisdiction | percent |  | `OverallComputation/AdjustedCoveredTax/DeemedDistTax/Election/Ratio` |  |
| `M51` | QDMTT: accounting standard | 10.1 | jurisdiction | text |  | `OverallComputation/QDMTT/FAS` | Empty: the standard of the consolidated statements |
| `M52` | QDMTT: minimum rate, if above 15% (%) | 10.1 | jurisdiction | percent |  | `OverallComputation/QDMTT/MinRate` |  |
| `M53` | QDMTT: basis for blending, if different from the GloBE Rules | 10.1 | jurisdiction | text |  | `OverallComputation/QDMTT/BasisforBlending` |  |
| `M54` | QDMTT: Substance-based Income Exclusion available | 10.1 | jurisdiction | yes |  | `OverallComputation/QDMTT/SBIEAvailable` | Empty: yes |
| `M55` | QDMTT: de minimis exclusion available | 10.1 | jurisdiction | yes |  | `OverallComputation/QDMTT/DeMinAvailable` | Empty: yes |
| `M56` | QDMTT: currency | 10.1 | jurisdiction | text |  | `OverallComputation/QDMTT/Currency` | Three letters. Empty: the group currency |
| `M57` | QDMTT: currency election | 10.1 | jurisdiction | code | The Election Year | `OverallComputation/QDMTT/CurrencyElection` | GIR3101 local currency, GIR3102 currency of the consolidated statements |
| `M58` | Local currency, where the jurisdiction is computed in it | – | jurisdiction | text |  | `LocalCurrency` | Three letters |
| `M60` | QDMTT: the jurisdiction fully neutralises the benefits it gives | 10.1 | jurisdiction | yes |  | `Summary/SummaryInformation/QDMTTNeutralisation` | Version 2.0 only. Also in OverallComputation/QDMTT |
| `M61` | UTPR: additional cash tax expense of the year | 2.4.1 | jurisdiction | amount |  | `UTPRAttribution/Attribution/AddCashTaxExpense` | Empty: all of the tax allotted and brought forward |
| `M71` | Accounting standard of the company, if another than that of the group | 3.1.3 | company | text |  | `CEComputation/OtherFAS` |  |
| `M72` | Debt release election | 3.2.1 | company | yes |  | `CEComputation/Elections/Art3.2.1` | The amount itself carries tag I11 |
| `M73` | Fair value election of Article 6.3.4: how the net amount is included | 6.3.4 | company | code | The year of the triggering event | `CEComputation/Elections/Art6.3.4` | i: in that year, ii: over five years |
| `M74` | Taxable Distribution Method: actual and deemed distributions received | 7.6 | company | amount | The Investment Entity | `CEComputation/Elections/Art7.6/ActualDeemedDist` |  |
| `M75` | Taxable Distribution Method: Local Creditable Tax Gross-up | 7.6 | company | amount | The Investment Entity | `CEComputation/Elections/Art7.6/LocalCreditableTaxGross` |  |
| `M76` | Taxable Distribution Method: share of the Undistributed Net GloBE Income (%) | 7.6 | company | percent | The Investment Entity | `CEComputation/Elections/Art7.6/ShareOfUndistNetGlobeInc` |  |
| `M77` | Fair value election of Article 6.3.4: the Election Year | 6.3.4 | company | text | The year of the triggering event | `CEComputation/Elections/Art6.3.4/ElectionYear` | Version 2.0 only. A year of four digits. Empty: the year of the triggering event |
| `M81` | International Shipping Income: category | 3.3.2 | company | code |  | `CEComputation/NetGlobeIncome/IntShippingIncome/InternationalShipIncome/Category` | A code of the schema. The income itself is taken out with GIR2025 |
| `M82` | International Shipping Income: revenue | 3.3.2 | company | amount |  | `CEComputation/NetGlobeIncome/IntShippingIncome/InternationalShipIncome/Revenue` |  |
| `M83` | International Shipping Income: costs | 3.3.2 | company | amount |  | `CEComputation/NetGlobeIncome/IntShippingIncome/InternationalShipIncome/Costs` |  |
| `M84` | Qualified Ancillary International Shipping Income: category | 3.3.3 | company | code |  | `CEComputation/NetGlobeIncome/IntShippingIncome/QualifiedAncShipIncome/Category` | A code of the schema |
| `M85` | Qualified Ancillary International Shipping Income: revenue | 3.3.3 | company | amount |  | `CEComputation/NetGlobeIncome/IntShippingIncome/QualifiedAncShipIncome/Revenue` |  |
| `M86` | Qualified Ancillary International Shipping Income: costs | 3.3.3 | company | amount |  | `CEComputation/NetGlobeIncome/IntShippingIncome/QualifiedAncShipIncome/Costs` |  |
| `M87` | Shipping: payroll costs left out of the Substance-based Income Exclusion | 3.3.5 | company | amount |  | `CEComputation/NetGlobeIncome/IntShippingIncome/SubstanceExclusion/PayrollCosts` |  |
| `M88` | Shipping: tangible assets left out of the Substance-based Income Exclusion | 3.3.5 | company | amount |  | `CEComputation/NetGlobeIncome/IntShippingIncome/SubstanceExclusion/TangibleAssets` |  |
| `M89` | Shipping: Covered Taxes on the income | 3.3 | company | amount |  | `CEComputation/NetGlobeIncome/IntShippingIncome/CoveredTaxes` |  |
<!-- /managed -->

## Elections

<!-- elections -->
| Election | Article | Name | Given for | Term | Note |
| --- | --- | --- | --- | --- | --- |
| `3.2.2` | 3.2.2 | Stock-based compensation deducted as for tax | jurisdiction | five years | Deducts the amount allowed for tax in the jurisdiction in place of the accounting expense. |
| `3.2.5` | 3.2.5 | Realisation method for fair value and impairment | jurisdiction | five years | Fair value and impairment gains or losses leave income, and the whole gain or loss is taken on disposal. |
| `3.2.8` | 3.2.8 | Consolidation of intragroup transactions in a tax group | jurisdiction | five years | Eliminates transactions between companies of one jurisdiction. Enter the amount as GIR2018. |
| `4.3.2` | 4.3.2 | No allocation of cross-border deferred tax | jurisdiction | five years | Deferred tax that would move to a company in another jurisdiction is not moved. |
| `4.5` | 4.5 | GloBE Loss Election | jurisdiction | first return | In place of deferred tax, 15% of a loss is carried forward and added to Covered Taxes in years with income. Only with the first return that includes the jurisdiction. |
| `3.2.6` | 3.2.6 | Aggregate Asset Gain spread over five years | jurisdiction | one year | Enter the amounts as GIR2016 and GIR2411. |
| `4.1.5` | 4.1.5 | Excess Negative Tax Expense carry-forward | jurisdiction | one year | Where there is no income and Covered Taxes are below the expected amount, reduces later Covered Taxes in place of paying Additional Current Top-up Tax now. |
| `4.6.1` | 4.6.1 | Immaterial decrease in Covered Taxes taken this year | jurisdiction | one year | For a decrease below EUR 1 million. Enter the decrease as GIR2410 where it is not to count this year. |
| `5.3.1` | 5.3.1 | Substance-based Income Exclusion not applied | jurisdiction | one year | No payroll and tangible asset data are needed, but Top-up Tax may be higher. |
| `7.3.1` | 7.3.1 | Deemed Distribution Tax election | jurisdiction | one year | For jurisdictions that tax on distribution. Enter the amount as GIR2414. |
| `tcsh` | 8.2 | Transitional CbCR Safe Harbour | jurisdiction | one year | Top-up Tax is zero where one of the three tests on Country-by-Country Report data is passed. |
| `5.5.1` | 5.5.1 | De minimis exclusion | jurisdiction | one year | Top-up Tax is zero where three-year average revenue is below EUR 10 million and average income below EUR 1 million. |
| `3.2.1b` | 3.2.1(b) | Portfolio dividends included in income | entity | five years | Holding periods of shareholdings below 10% need not be tracked, but income is higher. |
| `3.2.1c` | 3.2.1(c) | Equity Investment Inclusion Election | entity | five years | Enter the gains, losses and taxes with tags or as GIR2003 and GIR2404. |
| `3.2.1c-fx` | 3.2.1(c) | Hedge of a net investment excluded from income | entity | five years | Foreign exchange gains or losses on hedges of equity interests. Tag them as I03. |
| `4.4.7` | 4.4.7 | Unclaimed Accrual election | entity | one year | Deferred tax liabilities not expected to be paid within five years are not claimed. Tag them as D03. The five-year form for a whole account or category (Commentary, para. 112.3) is given here each year. |
| `1.5.3` | 1.5.3 | Entity not treated as an Excluded Entity | entity | five years | Only for Excluded Entities under Article 1.5.2, which then enter the calculation. |
| `7.5` | 7.5 | Investment Entity Tax Transparency Election | entity | five years | Income of the Investment Entity belongs to its owners. Recorded for the return; move the income in the trial balance. |
| `7.6` | 7.6 | Taxable Distribution Method election | entity | five years | Income of the Investment Entity stays out of the ETR, and its dividends to other companies of the group count as income. Enter deemed distributions and the Local Creditable Tax Gross-up as GIR2024 and GIR2415, and undistributed income of the Tested Year as C05. |
| `4.5.6` | 4.5.6 | GloBE Loss Election of a Flow-through UPE | entity | five years | For a UPE that is a Flow-through Entity. Recorded for the return, not calculated. |
| `nmce` | 8.2 | Simplified calculations for Non-Material Constituent Entities | entity | one year | Recorded for the return, not calculated. |
| `8.1.4` | 8.1.4 | Transitional simplified jurisdictional reporting | jurisdiction | one year | Recorded for the return, which still shows each company. |
| `utprsh` | 8.2 | Transitional UTPR Safe Harbour | group | one year | Where the nominal rate of the UPE jurisdiction is at least 20%, its Top-up Tax is not subject to the UTPR for years up to 2025. |
| `sbs` | 8.2 | Side-by-Side Safe Harbour | group | one year | From 2026, no Top-up Tax under the IIR and the UTPR where the UPE is in a jurisdiction with a Qualified Side-by-Side Regime. QDMTTs remain. |
<!-- /elections -->

Whether an election may be made or revoked is checked from the years stated in the input. Earlier returns are not part of it.

## What does not fit

| | What happens |
| --- | --- |
| Unknown company, account without a mapping, unknown counterparty, debits unlike credits, wrong year | The whole trial balance of that company stays out, with every reason. No XML is made |
| Tag missing, unknown or not possible on the account, tag amount or rate missing | The amount stays in on a stated assumption and is listed. The XML can be made, with a warning |
| Interests or control that contradict each other | No calculation until they are corrected |
| Difference from the optional plain trial balance | Listed by account. The tagged one is used |

## What comes back

- **GIR as XML**, in version 1.0 or 2.0 of the OECD schema (`schema_version`), checked against it, and the same content as a workbook.
- **Top-up Tax entries** for each company that pays, in its own accounts and currency, less what its books already hold.

<!-- posting -->
| Column | Name |
| --- | --- |
| `company` | Company code |
| `date` | Posting date |
| `currency` | Currency |
| `reference` | Reference |
| `description` | Description |
| `line` | Line |
| `account` | Account |
| `debit` | Debit |
| `credit` | Credit |
<!-- /posting -->

- **Figures for next year:** the balances C01 to C03 after this year, what arose and what was used, the revenue and income that the de minimis exclusion asks for, and the reference ID of every record of the XML.

## What the ERP has to keep

The engine cannot find these in the figures of one year, so the company keeps them.

- Excess Negative Tax Expense Carry-forward, GloBE Loss Deferred Tax Asset and UTPR Top-up Tax not yet collected (C01, C02, C03)
- Undistributed Net GloBE Income of Investment Entities by Tested Year (C05)
- GloBE carrying values of assets and liabilities that differ from the accounts (C06, C07)
- Deferred tax liabilities by the year they arose, to recapture those not paid within five years (M11 to M19)
- Transition Year of each jurisdiction and its deferred tax (M20 to M30)
- Deemed Distribution Tax Recapture Accounts (M41 to M49)
- Income, taxes and Top-up Tax as reported for each earlier year, in case it is calculated again
- GloBE Revenue, GloBE Income and accounting profit of the two preceding years, by jurisdiction
- Years in which the Transitional CbCR Safe Harbour was not applied
- Election Years and Revocation Years
- Dates of changes in ownership and status
- Reference IDs of every message and record sent

## Where each model input comes from

### The tagged trial balance

<!-- tagged -->
| Input | Content | Accounts or tags |
| --- | --- | --- |
| fanil | Financial Accounting Net Income or Loss | All income and expense accounts |
| income-tax, defer-expense | Current and deferred tax expense | Accounts of current and deferred tax, D00, D10 |
| payroll | Eligible Payroll Costs | W01 |
| tangible | Eligible Tangible Assets | Accounts of tangible assets, A01 |
| Def^hi, Def^lo | Deferred tax recast at the Minimum Rate | Tag rate of D00 and D10 |
| transfer: GIR1701 | Income of a Main Entity and its Permanent Establishment (3.4) | P01 |
| tax-transfer: GIR2301-2305, 2308 | Covered Taxes allocated to another company (4.3.2, 4.3.4) | T21, T22, T23, T24, T03, T28 |
| cross-border | Arm’s length adjustments and Intragroup Financing Arrangements (3.2.3, 3.2.7) | I13, I17 with the counterparty |
| GIR2001 | Net Taxes Expense (3.2.1(a)) | Accounts of current and deferred tax, T04, T08 |
| GIR2002 | Excluded Dividends (3.2.1(b)) | I02 |
| GIR2003 | Excluded Equity Gain or Loss (3.2.1(c)) | I03 |
| GIR2004 | Included Revaluation Method Gain or Loss (3.2.1(d)) | I04 |
| GIR2005 | Gain or loss from disposition of assets and liabilities excluded under Article 6.3 (3.2.1(e), 6.3) | I05 |
| GIR2006 | Asymmetric Foreign Currency Gains or Losses (3.2.1(f)) | I06 |
| GIR2007 | Policy Disallowed Expenses (3.2.1(g)) | I07 |
| GIR2008 | Prior Period Errors (3.2.1(h)) | I08 |
| GIR2009 | Changes in Accounting Principles (3.2.1(h)) | I09 |
| GIR2010 | Accrued Pension Expense (3.2.1(i)) | I10 |
| GIR2011 | Debt releases (3.2.1) | I11 |
| GIR2012 | Stock-based compensation (3.2.2) | I12 |
| GIR2013 | Arm’s length adjustments (3.2.3) | I13 |
| GIR2014 | Qualified Refundable Tax Credit or Marketable Transferable Tax Credit (3.2.4) | T09, T10 |
| GIR2015 | Election for Gains and losses using realisation principle (3.2.5) | I15 |
| GIR2017 | Intragroup Financing Arrangement expense (3.2.7) | I17 |
| GIR2019 | Insurance company taxes charged to policyholders (3.2.9) | I19 |
| GIR2020 | Increase/decrease to equity attributed to Additional Tier One and Restricted Tier One Capital distributions paid/payable or received/receivable (3.2.10) | I20 |
| GIR2401 | Covered Tax accrued as an expense in the profit before taxation in the financial accounts (4.1.2(a)) | T04 |
| GIR2402 | Covered Taxes for uncertain tax position recorded as a reduction to Covered Taxes in prior year (4.1.2(c)) | T07 |
| GIR2403 | Qualified Refundable Tax Credit or Marketable Transferable Tax Credits recorded as a reduction to current tax expense (4.1.2(d)) | T09 |
| GIR2404 | Qualified Flow-through Tax Benefits of Qualified Ownership Interests (3.2.1(c)) | T11 |
| GIR2405 | Current tax expense on income excluded from GloBE Income or Loss (4.1.3(a)) | T02 |
| GIR2406 | Non-Qualified Refundable Tax Credit, Non-Marketable Transferable Tax Credit or Other Tax Credits not recorded as a reduction to current tax expense (4.1.3(b)) | T10 |
| GIR2407 | Covered Taxes refunded or credited (except for any Qualified Refundable Tax Credit, or Marketable Transferable Tax Credits) not treated as an adjustment to current tax expense (4.1.3(c)) | T08 |
| GIR2408 | Current tax expense related to uncertain tax position (4.1.3(d)) | T05 |
| GIR2409 | Current tax expense not expected to be paid within three years (4.1.3(e)) | T06 |
| GIR2410 | Post-filing adjustments (4.6.1) | T12 |
| GIR2416 | Total Deferred Tax Adjustment Amount (4.1.1(b), 4.4.1) | The deferred tax rows together (D tags) |
| GIR2417 | Increase or decrease in Covered Taxes recorded in equity or Other Comprehensive Income relating to amounts included in GloBE Income or Loss that will be subject to tax under local tax rules (4.1.1(c)) | T17 |
| GIR2501 | Deferred tax expense related to items excluded from GloBE Income or Loss (4.4.1(a)) | D01 |
| GIR2502 | Deferred tax expense related to Disallowed Accruals (4.4.1(b)) | D02 |
| GIR2503 | Deferred tax expense related to Unclaimed Accruals (4.4.1(b)) | D03 |
| GIR2504 | Valuation adjustment or accounting recognition adjustment related to a deferred tax asset (4.4.1(c)) | D04 |
| GIR2505 | Deferred tax expense arising from a re-measurement related to changes in the tax rate (4.4.1(d)) | D05 |
| GIR2506 | Deferred tax expense related to the generation and use of tax credits (4.4.1(e)) | D06 |
| GIR2508 | Disallowed Accruals or Unclaimed Accruals paid during the fiscal year (4.4.2(a)) | D08 |
| GIR2509 | Recapture Deferred Tax Liability paid during the fiscal year (4.4.2(b)) | D09 |
<!-- /tagged -->

### Other sheets

<!-- data -->
| Input | Content | Where it is entered |
| --- | --- | --- |
| X0 | Direct Ownership Interests | Ownership |
| X0^profit | Direct Profit Ownership Interests | Ownership: interest in the profits, or the interest where it is empty |
| C0, jur, cjur, pe, fte, ie, ee, upe | Direct control, location and kind of each company | Control |
| iir, qiir, dom-iir, qutpr, qdmtt | Rules in force | Jurisdictions |
| rev, pbt, tax, d_R, d_P | Country-by-Country Report and de minimis figures | Jurisdictions; this year's from the trial balances where empty |
| elections | Elections and safe harbours | Elections |
| emp | Employees | Control |
| ente-prior, loss-dta, utpr-carry | Balances of earlier years that change the tax | Brought forward: C01, C02, C03 |
| def-diff | Deferred tax by GloBE carrying values | Brought forward: C06, C07 |
| art-7.6 | Undistributed Net GloBE Income of the Tested Year | Brought forward: C05; managed items M74 to M76 |
| recalc | Earlier years calculated again (GIR2601 to GIR2606) | Recalculations |
| Recapture | Recapture of deferred tax liabilities (4.4.4) | Managed items M11 to M19; the tax through Recalculations |
| ddt-* | Deemed Distribution Tax Recapture Account (7.3) | Managed items M41 to M49; the tax as GIR2414 |
| transition, art-6.3.4 | Transition Year and fair value election | Managed items M20 to M30 and M73 |
| ship-*, anc-* | International shipping (3.3) | Managed items M81 to M89; the income taken out as GIR2025 |
| filing, TIN, ee-type, change | Filer, TINs, kinds of Excluded Entity, dates of changes | Settings, Control, Ownership |
| GIR2016 | Election for Adjusted Asset Gain (3.2.6) | Brought forward: GIR2016 |
| GIR2018 | Election for intragroup transactions in same jurisdiction (3.2.8) | Brought forward: GIR2018 |
| GIR2021 | Constituent Entities joining and leaving an MNE Group (3.2.11, 6.2) | Brought forward: GIR2021 |
| GIR2022 | Reduction of GloBE Income of the UPE that is a Flow-through Entity (3.2.11, 7.1) | Brought forward: GIR2022 |
| GIR2023 | Reduction of GloBE Income of the UPE that is subject to a Deductible Dividend Regime (3.2.11, 7.2) | Brought forward: GIR2023 |
| GIR2024 | Taxable Distribution Method election (3.2.11, 7.6) | Brought forward: GIR2024 |
| GIR2025 | International Shipping Income (3.3) | Brought forward: GIR2025 |
| GIR2026 | Transactions between Constituent Entities (9.1.3) | Brought forward: GIR2026 |
| GIR2411 | Covered Taxes relating to Net Asset Gain or Net Asset Loss (3.2.6) | Brought forward: GIR2411 |
| GIR2412 | Reduction of Covered Taxes of the UPE that is a Flow-through Entity (7.1) | Brought forward: GIR2412 |
| GIR2413 | Covered Taxes for GloBE Income of the UPE that is reduced under a Deductible Dividend Regime (7.2.2) | Brought forward: GIR2413 |
| GIR2414 | Deemed Distribution Tax (7.3) | Brought forward: GIR2414 |
| GIR2415 | Taxable Distribution Method election (7.6) | Brought forward: GIR2415 |
| GIR2507 | Substitute Loss Carry Forward DTA or deemed Substitute Loss Carry Forward DTA (4.4.1(e)) | Brought forward: GIR2507 |
| GIR2510 | Recognition of a loss Deferred Tax Asset not included in the financials (4.4.2(c)) | Brought forward: GIR2510 |
| GIR2511 | Deferred tax expense adjustment resulting from a reduction to a tax rate (4.6.2) | Brought forward: GIR2511 |
| GIR2512 | Deferred tax expense adjustment resulting from an increase to a tax rate (4.6.3) | Brought forward: GIR2512 |
| GIR2513 | Constituent Entities joining and leaving an MNE Group (6.2) | Brought forward: GIR2513 |
| GIR2514 | Deferred tax expense of the UPE that is a Flow-through Entity (7.1) | Brought forward: GIR2514 |
| GIR2515 | Deferred tax expense of the UPE that is subject to Deductible Dividend Regime (7.2) | Brought forward: GIR2515 |
| GIR2516 | Deferred tax adjustment resulting from transactions between Constituent Entities (9.1.3) | Brought forward: GIR2516 |
<!-- /data -->

### Not yet

<!-- missing -->
| Input | Content | At present |
| --- | --- | --- |
| transfer: GIR1702-1704 | Income of a Flow-through Entity allocated to its owners and Permanent Establishments (3.5) | Not calculated |
| tax-transfer: GIR2306, 2307, 2309 | Limit for Passive Income (4.3.3) and Blended CFC regimes | Not calculated. With T23 and T24, enter the amount within the limit |
| CEComputation/AdjustedFANIL/Adjustment/UPEAdjustments | Reductions of a Flow-through UPE or one under a Deductible Dividend Regime by owner (Articles 7.1, 7.2). The amounts themselves can be entered as GIR2022 and GIR2023 | Not in the return |
| CEComputation/Elections/AggregatedReporting | Aggregated reporting of a tax consolidation group | Not in the return |
| OverallComputation/AdjustedCoveredTax/TransBlendCFC | Taxes under a Blended CFC Tax Regime | Not in the return |
| OverallComputation/SubstanceExclusion/PEAllocation, FTEAllocation | Substance allocated to Permanent Establishments and Flow-through Entities, by owner | Not in the return |
| ETRComputation/Non-MaterialCE | Simplified calculations for Non-Material Constituent Entities | Not in the return |
| JurWithTaxingRights/ReportDifference, Summary/JurWithTaxingRights/DiffDomesticTut | Differences between the GloBE Rules and domestic rules | Not in the return |
| ETRException/SBTI, Summary/SummaryInformation/QTIs | Version 2.0: Substance-based Tax Incentive Safe Harbour, not calculated. Nor are the Simplified ETR and UPE Safe Harbours | Not in the return |
| QDMTT/Benefits, OverallComputation/QDMTTChallenged | Version 2.0: benefits that reduce a QDMTT, and a QDMTT that is challenged or cannot be collected. They would change the Top-up Tax | Not in the return |
| AdditionalTopUpTax/NONArt4.1.5/Articles (GIR2607), Adjustments (GIR2418, GIR2721, GIR2722) | Version 2.0: Additional Current Top-up Tax without a recalculation, and benefits treated as a refund of Covered Tax | Not in the return |
| AdditionalDataPoint | Only on the basis of approved governmental guidance | Not in the return |
<!-- /missing -->

## Assumptions and limits

- Fiscal years run from January to December.
- One company code is one legal entity. A Permanent Establishment is a company of its own; its income in the books of the Main Entity carries `P01` and the counterparty. Its tangible assets are not moved.
- The calculation uses the interests held at the end of the year. Changes during the year are reported but do not split the calculation. A company that left the group during the year is not reported.
- The trial balance follows the accounting standard of the consolidated statements, before consolidation entries. The engine does not consolidate.
- A tag missing on an account that normally needs none, such as a fine among other expenses, cannot be found from the form of the data.
- Version 1.0 of the GIR schema (January 2025) is for exchanges until 15 June 2028, version 2.0 (October 2026) from 25 June 2028. The Side-by-Side Safe Harbour can only be reported in 2.0.
- Not calculated, and so not in a return of version 2.0: the Simplified ETR, Substance-based Tax Incentive and UPE Safe Harbours, benefits of a General Government that reduce Covered Taxes or a QDMTT, and a QDMTT that is challenged or cannot be collected.

Articles are those of the OECD Model Rules, read with the [Consolidated Commentary of 2026](https://doi.org/10.1787/4377e89f-en).
