/**
 * What the engine asks for: the figures of one year, sheet by sheet. Nothing here belongs to one ERP. A company connects
 * its own column names and tag values to these: see connection.ts, and presets.ts for an example.
 */
import { DOC_TYPES } from "./info.ts";

export interface Column {
  key: string;
  /** The heading in the file, unless the company has connected another. */
  field: string;
  label: string;
  type: "text" | "number" | "amount" | "date" | "yes";
  required: boolean;
  note: string;
  options?: [value: string, label: string][];
}
export type SheetKind = "settings" | "balances" | "check" | "companies" | "holdings" | "rates" | "accounts" | "entries" | "recalculations" | "countries" | "elections" | "corrections" | "names";
export interface Sheet { kind: SheetKind; name: string; /** What it is for, in a few words. */ what: string; note: string; columns: Column[]; example: (string | number)[][] }

const col = (key: string, field: string, label: string, type: Column["type"], required: boolean, note = "", options?: Column["options"]): Column => ({ key, field, label, type, required, note, options });
const company = col("company", "company", "Company code", "text", true, "As in the sheet Control");
const year = col("year", "year", "Fiscal year", "number", true, "Must be the Reporting Fiscal Year");
const account = col("account", "account", "Account", "text", true, "Account number of the ERP. Leading zeros do not matter");
const partner = col("partner", "counterparty", "Counterparty", "text", false, "Company ID of the other group company, for transactions within the group");
const chart = col("chart", "chart", "Chart of accounts", "text", false, "Only where companies use different charts. Each has its own mapping");
const country = col("country", "country", "Jurisdiction", "text", true, "Two letters, such as KR");
const yes = (key: string, field: string, label: string, note = "") => col(key, field, label, "yes", false, note);
const money = (key: string, field: string, label: string, note = "", required = false) => col(key, field, label, "amount", required, note);

/** Kinds of company. Several may stand together, set apart by a space. */
export const KINDS: [value: string, label: string][] = [
  ["UPE", "Ultimate Parent Entity"], ["EXCLUDED", "Excluded Entity"], ["INVESTMENT", "Investment Entity"], ["INSURANCE", "Insurance Investment Entity"], ["PE", "Permanent Establishment"],
  ["PE_STATELESS", "Permanent Establishment of paragraph (d), stateless"], ["FLOWTHROUGH", "Flow-through Entity"], ["HYBRID", "Hybrid Entity"], ["SECURITISATION", "Securitisation Entity"],
  ["NOT_JV", "Equity method, but no Joint Venture by paragraphs (a) to (d) of the definition"],
];
export const OUTSIDE = "OUTSIDE";
export const ARTICLES: [code: string, article: string][] = [["GIR2601", "3.2.6"], ["GIR2602", "4.4.4"], ["GIR2603", "4.6.1"], ["GIR2604", "4.6.4"], ["GIR2605", "7.3.5"], ["GIR2606", "7.3.7"]];
export const SECTIONS = ["FilingInfo", "GeneralSection", "Summary", "JurisdictionSection", "UTPRAttribution"] as const;
export type Section = (typeof SECTIONS)[number];

export const SHEETS: Sheet[] = [
  { kind: "settings", name: "Settings", what: "Group, year, filer and XML header", note: "One value in each row. The fields are listed in the sheet Fields of the template.", columns: [
    col("field", "field", "Field", "text", true), col("value", "value", "Value", "text", false),
  ], example: [["group_name", "Example Group"], ["year", 2025], ["currency", "KRW"], ["accounting_standard", "K-IFRS"], ["eur_rate", 1500], ["doc_type_indic", "OECD11"]] },
  { kind: "balances", name: "Tagged trial balance", what: "Books of the year, split by tag", note: "The trial balance of the year. Only amounts that need a tag are split into rows of their own; every other account is one row without a tag.", columns: [
    company, year, account, partner,
    col("code", "tag", "Tag", "text", false, "What the amount is for Pillar Two. Several tags are set apart by a space, such as I12 W01. A tag of the engine, or a value of your own connected in Names"),
    money("opening", "opening", "Opening balance", "Currency of the company, debit positive, credit negative. Empty for income and expense"),
    money("closing", "closing", "Closing balance", "Opening balance plus the movement of the year, before income is closed to retained earnings", true),
    money("base", "tag_amount", "Tag amount", "Only for some tags. Same currency and signs as the balance"),
    col("rate", "tag_rate", "Tag rate", "number", false, "Only for some tags. A percentage such as 23.1. Amounts at different rates need rows of their own"),
    col("name", "account_name", "Account name", "text", false, "Shown when accounts are mapped"),
  ], example: [["1000", 2025, "61100000", "", "W01", "", 7200000000, "", "", "Wages"], ["1000", 2025, "61100000", "", "I12 W01", "", 800000000, 500000000, "", "Wages"], ["1000", 2025, "11000100", "", "", 9000000000, 1000000000, "", "", "Bank"]] },
  { kind: "check", name: "Trial balance", what: "Optional, to compare with the tagged one", note: "Optional. The trial balance the ERP makes anyway. It is compared account by account with the tagged one, to find amounts lost or counted twice. It is not used in the calculation.", columns: [
    company, year, account, money("closing", "closing", "Closing balance", "Before income is closed to retained earnings", true), col("name", "account_name", "Account name", "text", false),
  ], example: [["1000", 2025, "61100000", 8000000000, "Wages"], ["1000", 2025, "11000100", 1000000000, "Bank"]] },
  { kind: "companies", name: "Control", what: "Who controls whom, and what each company is", note: "One row for each company at the end of the year. Control is stated here and interests in Ownership, because control does not always follow the percentage held.", columns: [
    { ...company, note: "As in the trial balance" },
    col("partner", "company_id", "Company ID", "text", false, "The value the trial balance uses as counterparty. Empty: the company code"),
    col("name", "company_name", "Name", "text", true, "Full legal name"),
    country, col("currency", "currency", "Currency", "text", true, "Currency of its trial balance, three letters"), chart,
    col("controller", "controller", "Controlled directly by", "text", false, "Company code. Empty for the UPE and for companies under the equity method"),
    col("method", "consolidation", "Consolidation", "text", false, "Empty: consolidated line by line, or left out only for size or materiality", [["EQUITY", "Equity method"]]),
    col("kind", "kind", "Kind", "text", false, "Empty for an ordinary Constituent Entity. Several are set apart by a space", KINDS),
    col("employees", "employees", "Employees", "number", false, "Full-time equivalents, for the UTPR"),
    col("tin", "tin", "TIN", "text", false, "Empty: reported as NOTIN"),
    col("tinType", "tin_type", "Kind of TIN", "text", false, "Empty: GIR3001", [["GIR3001", "Tax identification number"], ["GIR3002", "Functional equivalent"], ["GIR3003", "Agreed GIR number"], ["GIR3005", "Government Verification Service, version 2.0 only"]]),
    col("excludedType", "excluded_type", "Kind of Excluded Entity", "text", false, "Only for an Excluded Entity", [["GIR1001", "Governmental Entity"], ["GIR1002", "International Organisation"], ["GIR1003", "Non-profit Organisation"], ["GIR1004", "Pension Fund"], ["GIR1005", "Investment Fund that is a UPE"], ["GIR1006", "Real Estate Investment Vehicle that is a UPE"], ["GIR1007", "Entity of Article 1.5.2(a)"], ["GIR1008", "Entity of Article 1.5.2(b)"]]),
    col("changed", "change_date", "Date of a change", "date", false, "Date in the year on which its status changed. Changes of interests are taken from the dates in Ownership"),
    col("before", "prior_status", "Status before", "text", false, "Codes GIR701 to GIR721, set apart by a space. Empty: the same status as now, or outside the group where nobody in it held an interest"),
  ], example: [["1000", "1000", "Example Holdings", "KR", "KRW", "", "", "", "UPE", 60, "", "", "", "", ""], ["3000", "3000", "Example Vietnam", "VN", "VND", "", "1000", "", "", 1800, "", "", "", "", ""]] },
  { kind: "holdings", name: "Ownership", what: "Who holds what percentage of whom", note: "Direct interests, one row each. The calculation uses the interests at the end of the year; interests that start or end during the year are reported as ownership changes.", columns: [
    col("holder", "holder", "Holder", "text", true, "Company code, or OUTSIDE for owners outside the group. Outside owners may be left out"),
    col("company", "company", "Company held", "text", true, "Company code"),
    col("ratio", "ratio", "Interest (%)", "number", true, "Direct interest in profits, capital and reserves, their average where they differ (Commentary, Chapter 10, para. 83). A company holding its own shares names itself"),
    col("from", "start_date", "From", "date", false, "Empty: held since before the year"),
    col("until", "end_date", "Until", "date", false, "Last day held. Empty: still held"),
    col("profit", "profit_ratio", "Interest in the profits (%)", "number", false, "Only where it differs from the interest. It decides who is a Partially-Owned Parent Entity and how much of the Top-up Tax each Parent Entity bears"),
  ], example: [["1000", "3000", 80, "", "", ""], ["OUTSIDE", "3000", 20, "", "", ""]] },
  { kind: "rates", name: "Exchange rates", what: "Group currency for one unit", note: "Group currency for one unit of the foreign currency.", columns: [
    year, col("currency", "currency", "Currency", "text", true), col("average", "average", "Average rate", "number", true), col("closing", "closing", "Closing rate", "number", false, "Not used in the calculation"),
  ], example: [[2025, "VND", 0.055, 0.0548]] },
  { kind: "accounts", name: "Account mapping", what: "Your accounts to those of the engine", note: "Connects the accounts of the ERP with those of the engine. It can be done on screen as well.", columns: [
    chart, account, col("name", "account_name", "Account name", "text", false),
    col("target", "target", "Account of the engine", "text", false, "A code of the sheet Engine accounts"),
    col("code", "default_tag", "Default tag", "text", false, "For rows without a tag, where the account alone decides, such as I07 for an account of fines"),
  ], example: [["", "61100000", "Wages", "5110", ""], ["", "65900000", "Fines", "5130", "I07"]] },
  { kind: "entries", name: "Brought forward and managed", what: "Balances from earlier years, adjustments without a tag, and values for the XML only", note: "Figures of the year that the trial balance does not hold. Codes with C and GIR change the tax. Codes with M, the managed items, only go into the XML. The ERP keeps their history.", columns: [
    col("item", "item", "Item", "text", true, "A code of the sheet Items"),
    { ...company, required: false, note: "For items of a company, or to name a subgroup by one of its members" }, { ...country, required: false, note: "For items of a jurisdiction" },
    { ...year, required: false, note: "Only for items by year: the year the figure belongs to" }, { ...partner, note: "Only for items that need one" },
    col("value", "value", "Value", "text", true, "Company currency for items of a company, group currency for items of a jurisdiction. Percentages such as 12.5, yes or no, or text"),
  ], example: [["C01", "", "VN", "", "", 120000000], ["M13", "", "KR", "", "", 45000000]] },
  { kind: "recalculations", name: "Recalculations", what: "Earlier years calculated again (Article 5.4)", note: "One row for each earlier year whose effective tax rate is calculated again this year. The engine works out the Additional Current Top-up Tax. Group currency.", columns: [
    country, { ...company, required: false, note: "Low-taxed company that bears the tax. Needed for a subgroup, and where the jurisdiction has no Net GloBE Income this year" },
    col("articles", "article", "Article", "text", true, "Several are set apart by a space", ARTICLES), { ...year, note: "The earlier year" },
    money("income0", "previous_income", "Net GloBE Income as reported", "", true), money("tax0", "previous_tax", "Adjusted Covered Taxes as reported", "", true),
    money("sbie", "sbie", "Substance-based Income Exclusion of that year"), money("topup0", "previous_topup", "Top-up Tax as reported", "Empty: calculated from the other figures"),
    money("income1", "recalculated_income", "Net GloBE Income, recalculated", "Empty: unchanged"), money("tax1", "recalculated_tax", "Adjusted Covered Taxes, recalculated", "", true),
  ], example: [["KR", "", "GIR2602", 2020, 1000000000, 170000000, 200000000, 0, "", 140000000]] },
  { kind: "countries", name: "Jurisdictions", what: "Rules in force, Country-by-Country Report, earlier years", note: "One row for each jurisdiction. A jurisdiction without a row is taken to have none of the rules.", columns: [
    country, col("name", "name", "Name", "text", false),
    yes("iir", "iir", "Income Inclusion Rule"), yes("qiir", "qualified_iir", "Qualified IIR", "Empty: as the column before"), yes("domesticIir", "domestic_iir", "IIR applies to domestic companies"), yes("selfIir", "self_iir", "IIR applies to the parent itself"),
    yes("qutpr", "qualified_utpr", "Qualified UTPR"), yes("qdmtt", "qdmtt", "Qualified Domestic Minimum Top-up Tax"),
    yes("onceOut", "tcsh_missed", "An earlier year went by without the Transitional CbCR Safe Harbour"),
    money("cbcrRevenue", "cbcr_revenue", "CbCR revenue", "Group currency. Empty: taken from the trial balances"), money("cbcrProfit", "cbcr_profit", "CbCR profit before tax"), money("cbcrTax", "cbcr_tax", "Simplified Covered Taxes"),
    money("revenue1", "revenue_1", "GloBE Revenue, 1st preceding year", "For the de minimis exclusion. Empty: no company there in that year"), money("income1", "income_1", "GloBE Income, 1st preceding year"), money("fanil1", "fanil_1", "FANIL, 1st preceding year"),
    money("revenue2", "revenue_2", "GloBE Revenue, 2nd preceding year"), money("income2", "income_2", "GloBE Income, 2nd preceding year"), money("fanil2", "fanil_2", "FANIL, 2nd preceding year"),
  ], example: [["KR", "Korea", "yes", "yes", "", "", "yes", "", "", "", "", "", "", "", "", "", "", ""], ["VN", "Viet Nam", "yes", "yes", "", "", "", "yes", "", "", "", "", "", "", "", "", "", ""]] },
  { kind: "elections", name: "Elections", what: "Elections and safe harbours", note: "One row for each election in force, or revoked not longer than four years ago. The five-year rule is checked from the years stated here, because earlier returns are not in the input.", columns: [
    col("election", "election", "Election", "text", true, "A code of the sheet Election codes"), { ...country, required: false, note: "For elections of a jurisdiction" }, { ...company, required: false, note: "For elections of a company" },
    col("from", "election_year", "Election Year", "number", true), col("until", "revocation_year", "Revocation Year", "number", false),
  ], example: [["3.2.2", "KR", "", 2024, ""]] },
  { kind: "corrections", name: "Corrections", what: "Records of an earlier message to correct or delete", note: "Only for a message with corrections (GIR102). The file then holds the records listed here. The reference IDs come from the ERP, which kept them from the message before.", columns: [
    col("section", "section", "Section", "text", true, "", SECTIONS.map((x) => [x, x])), { ...country, required: false, note: "For Summary and JurisdictionSection" }, { ...company, required: false, note: "For the Summary of a subgroup: one of its members" },
    col("type", "doc_type", "Document type", "text", false, "Empty: as in Settings", DOC_TYPES.filter(([c]) => !/1$/.test(c))),
    col("original", "corr_doc_ref_id", "Reference ID of the record sent last", "text", true, "The last DocRefId of the same record"),
  ], example: [["JurisdictionSection", "VN", "", "OECD2", "KR202520260630090000000-7"]] },
  { kind: "names", name: "Names", what: "Your own headings and tag values", note: "Connects headings and tag values of your own with those of the engine. Not needed where your files use ours.", columns: [
    col("sheet", "sheet", "Sheet", "text", true, "Name of the sheet, or tag"), col("key", "key", "Name in the engine", "text", true, "The heading in this template, or the tags, set apart by a space"), col("name", "own_name", "Your name", "text", true),
  ], example: [["Tagged trial balance", "tag", "ZZTAG"], ["tag", "I12 W01", "SBC-LOCAL"]] },
];
export const sheetOf = (kind: SheetKind) => SHEETS.find((s) => s.kind === kind)!;

/** What goes back to the ERP. */
export const POSTING_COLUMNS: [field: string, label: string][] = [
  ["company", "Company code"], ["date", "Posting date"], ["currency", "Currency"], ["reference", "Reference"], ["description", "Description"], ["line", "Line"], ["account", "Account"], ["debit", "Debit"], ["credit", "Credit"],
];
