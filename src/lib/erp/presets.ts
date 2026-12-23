/** Examples of a connection: the names one kind of ERP uses. The engine works the same without them. */
import type { SheetKind } from "./spec.ts";

/** standard: a field the ERP has. custom: one the company has to add. ours: not in the ERP, typed or made in the extract. */
export type Origin = "standard" | "custom" | "ours";
export interface Preset {
  name: string;
  /** Sheets that no ERP holds are missing here: they keep the names of the engine. */
  columns: Partial<Record<SheetKind, Record<string, { names: string[]; origin: Origin }>>>;
  /** Takes off what the ERP puts around the name of an added field. */
  clean?: (heading: string) => string;
}
const own = (...names: string[]) => ({ names, origin: "standard" as const }), added = (...names: string[]) => ({ names, origin: "custom" as const }), ours = (...names: string[]) => ({ names, origin: "ours" as const });
const [company, year, account, partner, accountName, chart] = [own("RBUKRS", "BUKRS"), own("GJAHR", "RYEAR"), own("RACCT", "HKONT", "SAKNR"), own("RASSC", "VBUND"), own("TXT50", "TXT20"), own("KTOPL")];

export const PRESETS: Record<string, Preset> = {
  sap: {
    name: "SAP example",
    columns: {
      balances: { company, year, account, partner, code: added("P2CODE"), opening: own("HSLVT", "OPENING"), closing: ours("CLOSING"), base: added("P2BASE"), rate: added("P2RATE"), name: accountName },
      check: { company, year, account, closing: ours("CLOSING"), name: accountName },
      companies: {
        company: own("BUKRS", "RBUKRS"), partner: own("RCOMP"), name: own("BUTXT"), country: own("LAND1"), currency: own("WAERS"), chart, controller: ours("CONTROLLER"), method: ours("CONSOLIDATION"), kind: ours("KIND"),
        employees: ours("EMPLOYEES"), tin: own("STCEG"), tinType: ours("TIN_TYPE"), excludedType: ours("EXCLUDED_TYPE"), changed: ours("CHANGE_DATE"), before: ours("PRIOR_STATUS"),
      },
      rates: { year, currency: own("FCURR"), average: ours("AVERAGE"), closing: ours("CLOSING") },
      accounts: { chart, account, name: accountName, target: ours("TARGET"), code: ours("P2CODE") },
    },
    // YY1_P2CODE_COB, ZZP2CODE and P2CODE are the same field.
    clean: (h) => h.replace(/^(YY1_|ZZ1_|ZZ_?|YY_?)(?=P2)/, "").replace(/^(P2\w+?)_(COB|JEI)$/, "$1"),
  },
};
