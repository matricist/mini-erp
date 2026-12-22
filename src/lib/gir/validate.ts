/** Checks a return against the OECD's own schema, GLOBEXML v1.0. */
import { readFileSync } from "node:fs";
import path from "node:path";

const FOLDER = path.join(process.cwd(), "schemas", "gir-1.0"), MAIN = "GLOBEXML_v1.0.xsd";
type Check = (xml: string) => string[];
let ready: Promise<Check> | undefined;

async function open(): Promise<Check> {
  const { XmlBufferInputProvider, XmlDocument, XmlLibError, XsdValidator, xmlRegisterInputProvider } = await import("libxml2-wasm");
  xmlRegisterInputProvider(new XmlBufferInputProvider(Object.fromEntries([MAIN, "isoglobetypes_v1.1.xsd", "oecdglobetypes_v5.0.xsd"].map((f) => [f, readFileSync(path.join(FOLDER, f))]))));
  const schema = XmlDocument.fromBuffer(readFileSync(path.join(FOLDER, MAIN)), { url: MAIN });
  const validator = XsdValidator.fromDoc(schema);
  return (xml) => {
    let doc;
    try {
      doc = XmlDocument.fromString(xml);
      validator.validate(doc);
      return [];
    } catch (e) {
      if (!(e instanceof XmlLibError)) throw e;
      return e.details.map((x) => `${x.line}행: ${x.message.replace(/\{[^}]*\}/g, "").trim()}`);
    } finally {
      doc?.dispose();
    }
  };
}
/** What the schema finds wrong; empty for a valid return. */
export const schemaErrors = async (xml: string) => (await (ready ??= open()))(xml);
