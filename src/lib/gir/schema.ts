/** The OECD's schema files. Where they are read from depends on where the engine runs, so whoever starts it hands them over. */
export const MAIN = "GLOBEXML_v1.0.xsd";
export const FILES = [MAIN, "isoglobetypes_v1.1.xsd", "oecdglobetypes_v5.0.xsd"] as const;
export type Schemas = Record<(typeof FILES)[number], string>;

let given: (() => Promise<Schemas>) | undefined, loaded: Promise<Schemas> | undefined;
export function provideSchemas(load: () => Promise<Schemas>) { given = load; loaded = undefined; }
export function schemas(): Promise<Schemas> {
  if (!given) throw new Error("The schema files have not been provided. Call provideSchemas first, or import src/node.ts.");
  return (loaded ??= given());
}
