import "server-only";
import { database } from "../../../db/client.ts";
import { loadFiling, structureChanged } from "../../../db/filing.ts";
import { informationReturn } from "../../../lib/gir/build.ts";
import { schemaErrors } from "../../../lib/gir/validate.ts";
import { carriedData, currentYear, minimumTax } from "../../data.ts";

/** The return of the year being looked at, and what the OECD's schema says about it. */
export async function makeReturn() {
  const db = await database(), year = await currentYear(), p = await minimumTax(), filing = await loadFiling(db, year);
  const made = informationReturn(await carriedData(), p, filing, { now: new Date(), changed: await structureChanged(db, year) });
  return { ...made, year, filing, errors: made.xml === null ? [] : await schemaErrors(made.xml) };
}
