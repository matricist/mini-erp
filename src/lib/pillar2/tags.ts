/** How an amount of the trial balance is read by the calculation, once its tags have been settled: see lib/erp/codes.ts. */
export type P2Tag =
  | "excluded_dividend" | "included_dividend" | "covered_tax" | "not_covered_tax" | "tax_to_payer" | "tax_main_pe" | "tax_transparent" | "tax_cfc" | "tax_hybrid" | "tax_from_pe" | "pe_income" | "pe_payroll"
  | "eligible_payroll" | "not_eligible_payroll" | "not_eligible_tangible" | "disallowed";

/** Income that stands in the books of a main entity and belongs to its permanent establishment. */
export const ofEstablishment = (t: P2Tag | null) => t === "pe_income" || t === "pe_payroll";
