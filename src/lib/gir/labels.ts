/** What the codes of the return mean, in the words of the OECD's schema. */
import { MAIN, schemas } from "./schema.ts";

export type Labels = (code: string) => string | undefined;
let all: Map<string, string> | undefined;
export async function codeLabels(): Promise<Labels> {
  all ??= new Map([...(await schemas())[MAIN]
    .matchAll(/<xsd:enumeration value="(GIR\d+)">\s*<xsd:annotation>\s*<xsd:documentation>([^<]*)</g)].map((m) => [m[1], m[2].trim().replaceAll("&amp;", "&")]));
  return (code) => all!.get(code);
}
