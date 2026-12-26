/** The OECD's schema files. Where they are read from depends on where the engine runs, so whoever starts it hands them over. */
export const VERSIONS = ["1.0", "2.0"] as const;
export type Version = (typeof VERSIONS)[number];
/** The types share their file names in both versions, but not their content. */
export const TYPES = ["isoglobetypes_v1.1.xsd", "oecdglobetypes_v5.0.xsd"] as const;
export const mainOf = (version: Version) => `GLOBEXML_v${version}.xsd`;
export interface Schemas { main: string; types: Record<(typeof TYPES)[number], string> }

let given: ((version: Version) => Promise<Schemas>) | undefined;
const loaded = new Map<Version, Promise<Schemas>>();
export function provideSchemas(load: (version: Version) => Promise<Schemas>) { given = load; loaded.clear(); }
export function schemas(version: Version): Promise<Schemas> {
  if (!given) throw new Error("The schema files have not been provided. Call provideSchemas first, or import src/node.ts.");
  if (!loaded.has(version)) loaded.set(version, given(version));
  return loaded.get(version)!;
}
