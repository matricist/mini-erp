/** Checks a return against the OECD's own schema, GLOBEXML v1.0. */
import { FILES, MAIN, schemas } from "./schema.ts";

type Check = (xml: string) => string[];
let ready: Promise<Check> | undefined;

async function open(): Promise<Check> {
  const { XmlBufferInputProvider, XmlDocument, XmlLibError, XsdValidator, xmlRegisterInputProvider } = await import("libxml2-wasm");
  const files = await schemas(), bytes = (name: (typeof FILES)[number]) => new TextEncoder().encode(files[name]);
  xmlRegisterInputProvider(new XmlBufferInputProvider(Object.fromEntries(FILES.map((f) => [f, bytes(f)]))));
  const schema = XmlDocument.fromBuffer(bytes(MAIN), { url: MAIN });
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
/** What the schema finds wrong; empty for a valid return. */
export const schemaErrors = async (xml: string) => (await (ready ??= open()))(xml);
