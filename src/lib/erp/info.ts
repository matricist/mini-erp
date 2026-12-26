/** The settings of a run: one value each. Those of the last two parts exist only in the XML and not in the form of the return. */
export type Part = "Group and year" | "Filing" | "XML message" | "XML records";
export interface Setting {
  field: string;
  part: Part;
  label: string;
  type: "text" | "number" | "percent" | "yes" | "company" | "country" | "date" | "choice";
  options?: [value: string, label: string][];
  required?: boolean;
  /** What counts while it is empty. */
  otherwise?: string;
  note?: string;
  /** Where the value goes in the XML. */
  element?: string;
}
const s = (part: Part, field: string, label: string, type: Setting["type"], more: Partial<Setting> = {}): Setting => ({ part, field, label, type, ...more });

export const DOC_TYPES: [string, string][] = [
  ["OECD1", "New data"], ["OECD2", "Corrected data"], ["OECD3", "Deletion of data"], ["OECD0", "Resent data (Filing Info only)"],
  ["OECD11", "New test data"], ["OECD12", "Corrected test data"], ["OECD13", "Deletion of test data"], ["OECD10", "Resent test data (Filing Info only)"],
];
export const SETTINGS: Setting[] = [
  s("Group and year", "group_name", "Name of the MNE Group", "text", { required: true, element: "FilingInfo/NameMNE" }),
  s("Group and year", "year", "Reporting Fiscal Year", "number", { required: true, note: "January to December years only", element: "FilingInfo/Period" }),
  s("Group and year", "currency", "Currency of the consolidated statements", "text", { required: true, note: "Three letters", element: "FilingInfo/AccountingInfo/Currency" }),
  s("Group and year", "eur_rate", "Group currency for one euro", "number", { note: "The average of December of the preceding year. Needed for euro thresholds" }),
  s("Group and year", "upe_tax_rate", "Nominal corporate tax rate of the UPE jurisdiction (%)", "percent", { note: "For the Transitional UTPR Safe Harbour" }),
  s("Group and year", "in_scope", "The GloBE Rules apply to the year", "yes", { otherwise: "yes", note: "Revenue of EUR 750 million or more in two of the four preceding years. The history is not in the input, so the company says so" }),
  s("Group and year", "phase_start", "Start of the initial phase of international activity", "date", { note: "Only where Article 9.3 applies. It sets the UTPR to zero", element: "GLoBETax/InitialIntActivity/StartDate" }),
  s("Group and year", "names_preset", "Example names of columns", "choice", { options: [["sap", "SAP example"]], note: "Reads files with the names of the example as well" }),

  s("Filing", "filer", "Filing Constituent Entity", "company", { otherwise: "the Ultimate Parent Entity", element: "FilingInfo/FilingCE" }),
  s("Filing", "role", "Role of the filer", "choice", { otherwise: "GIR401", element: "FilingInfo/FilingCE/Role", options: [["GIR401", "Ultimate Parent Entity"], ["GIR402", "Designated Filing Entity"], ["GIR403", "Designated Local Entity"], ["GIR404", "Constituent Entity"], ["GIR405", "Other"]] }),
  s("Filing", "accounting_standard", "Accounting standard of the consolidated statements", "text", { required: true, element: "FilingInfo/AccountingInfo/FAS" }),
  s("Filing", "statements", "Kind of consolidated statements", "choice", { otherwise: "GIR501", element: "FilingInfo/AccountingInfo/CFSofUPE", options: [["GIR501", "Paragraph (a) of the definition"], ["GIR502", "Paragraph (b)"], ["GIR503", "Paragraph (c)"], ["GIR504", "Paragraph (d)"]] }),
  s("Filing", "additional_info", "Additional information", "text", { element: "FilingInfo/AdditionalInfo" }),
  s("Filing", "article_10_3_5", "Jurisdiction under Article 10.3.5", "country", { note: "Only for a UPE that is a Flow-through Entity required to apply a QIIR where it was created", element: "CorporateStructure/UPE/OtherUPE/Art10.3.5" }),
  s("Filing", "unreported_change", "Changes of the structure not reported because they do not affect the tax", "yes", { element: "CorporateStructure/UnreportChangeCorpStr" }),
  s("Filing", "structure_unchanged", "The structure reported in the previous return is still valid and complete", "yes", { otherwise: "no", note: "Version 2.0 only", element: "CorporateStructure/NoPreviousRFYChanges" }),

  s("XML message", "schema_version", "Version of the OECD schema", "choice", { otherwise: "1.0", element: "GLOBE_OECD/@version", options: [["1.0", "January 2025"], ["2.0", "October 2026"]], note: "Tax administrations exchange 1.0 until 15 June 2028 and 2.0 from 25 June 2028, corrections of earlier returns included. For domestic filing, the version the tax administration accepts" }),
  s("XML message", "sending_entity", "Sending entity number", "text", { otherwise: "the TIN of the filer", note: "For domestic filing: the number by which the tax administration knows the sender", element: "MessageSpec/SendingEntityIN" }),
  s("XML message", "transmitting_country", "Transmitting country", "country", { otherwise: "the jurisdiction of the filer", element: "MessageSpec/TransmittingCountry" }),
  s("XML message", "receiving_country", "Receiving country", "country", { otherwise: "the transmitting country", element: "MessageSpec/ReceivingCountry" }),
  s("XML message", "warning", "Warning", "text", { note: "Cautionary instructions about the use of the content", element: "MessageSpec/Warning" }),
  s("XML message", "contact", "Contact", "text", { element: "MessageSpec/Contact" }),
  s("XML message", "message_type_indic", "Message type indicator", "choice", { otherwise: "GIR101", element: "MessageSpec/MessageTypeIndic", options: [["GIR101", "New information"], ["GIR102", "Corrections or deletions of information sent before"], ["GIR103", "No data to report"]] }),
  s("XML message", "message_ref_id", "Message reference ID", "text", { otherwise: "transmitting country, year, receiving country and the time", note: "Must be unique and start with transmitting country, year and receiving country", element: "MessageSpec/MessageRefId" }),
  s("XML message", "timestamp", "Time stamp", "text", { otherwise: "the time the file is made", note: "2026-06-30T09:00:00", element: "MessageSpec/Timestamp" }),

  s("XML records", "doc_type_indic", "Document type of the records", "choice", { otherwise: "OECD1", element: "DocSpec/DocTypeIndic", options: DOC_TYPES, note: "In a correction, for the records listed in Corrections without a type of their own" }),
  s("XML records", "doc_ref_prefix", "Start of the document reference IDs", "text", { otherwise: "transmitting country, year and the time", note: "A number is added for each record. Must be unique and start with transmitting country and year", element: "DocSpec/DocRefId" }),
];
export const settingOf = (field: string) => SETTINGS.find((x) => x.field === field);
