/** Checks a return against the OECD's own schema, GLOBEXML v1.0 or v2.0. */
import { mainOf, schemas, TYPES, type Version, VERSIONS } from "./schema.ts";

type Check = (xml: string) => string[];
const ready = new Map<Version, Promise<Check>>();

async function open(version: Version): Promise<Check> {
  const { XmlBufferInputProvider, XmlDocument, XmlLibError, XsdValidator, xmlRegisterInputProvider } = await import("libxml2-wasm");
  // A folder for each version, because the files with the types have the same names in both.
  const { main, types } = await schemas(version), bytes = (x: string) => new TextEncoder().encode(x), url = (f: string) => `gir-${version}/${f}`;
  xmlRegisterInputProvider(new XmlBufferInputProvider(Object.fromEntries(TYPES.map((f) => [url(f), bytes(types[f])]))));
  const schema = XmlDocument.fromBuffer(bytes(main), { url: url(mainOf(version)) });
  const validator = XsdValidator.fromDoc(schema);
  return (xml) => {
    let doc;
    try {
      doc = XmlDocument.fromString(xml);
      validator.validate(doc);
      return [];
    } catch (e) {
      if (!(e instanceof XmlLibError)) throw e;
      return e.details.map((x) => `Line ${x.line}: ${x.message.replace(/\{[^}]*\}/g, "").trim()}`);
    } finally {
      doc?.dispose();
    }
  };
}
const stated = (xml: string): Version => VERSIONS.find((v) => new RegExp(`<(?:\\w+:)?GLOBE_OECD[^>]*\\sversion="${v}"`).test(xml)) ?? "1.0";
/** What the schema of its version finds wrong; empty for a valid return. */
export async function schemaErrors(xml: string, version = stated(xml)): Promise<string[]> {
  if (!ready.has(version)) ready.set(version, open(version));
  return (await ready.get(version)!)(xml);
}
