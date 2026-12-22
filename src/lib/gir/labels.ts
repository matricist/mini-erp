/** What the codes of the return mean, in the words of the OECD's schema. */
import { readFileSync } from "node:fs";
import path from "node:path";

let all: Map<string, string> | undefined;
export function codeLabel(code: string): string | undefined {
  all ??= new Map([...readFileSync(path.join(process.cwd(), "schemas", "gir-1.0", "GLOBEXML_v1.0.xsd"), "utf8")
    .matchAll(/<xsd:enumeration value="(GIR\d+)">\s*<xsd:annotation>\s*<xsd:documentation>([^<]*)</g)].map((m) => [m[1], m[2].trim().replaceAll("&amp;", "&")]));
  return all.get(code);
}
