/** What the codes of the return mean, in the words of the OECD's schema. */
import { schemas, type Version } from "./schema.ts";

export type Labels = (code: string) => string | undefined;
const known = new Map<Version, Map<string, string>>();
export async function codeLabels(version: Version = "1.0"): Promise<Labels> {
  if (!known.has(version)) known.set(version, new Map([...(await schemas(version)).main
    .matchAll(/<xsd:enumeration value="(GIR\d+)">\s*<xsd:annotation>\s*<xsd:documentation>([^<]*)</g)].map((m) => [m[1], m[2].trim().replaceAll("&amp;", "&")])));
  return (code) => known.get(version)!.get(code);
}
