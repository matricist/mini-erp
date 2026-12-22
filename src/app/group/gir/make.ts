import "server-only";
import { database } from "../../../db/client.ts";
import { loadFiling, structureChanged } from "../../../db/filing.ts";
import { informationReturn } from "../../../lib/gir/build.ts";
import { schemaErrors } from "../../../lib/gir/validate.ts";
import { carriedData, currentYear, heldBack, minimumTax } from "../../data.ts";

/** The return of the year being looked at, and what the OECD's schema says about it. */
export async function makeReturn() {
  const db = await database(), year = await currentYear(), p = await minimumTax(), filing = await loadFiling(db, year);
  const made = informationReturn(await carriedData(), p, filing, { now: new Date(), changed: await structureChanged(db, year) });
  const held = await heldBack();
  if (held) made.problems.push({ stops: false, text: `장부에 넣지 못한 ERP 전표 ${held}건이 빠져 있습니다`, href: "/erp/review" });
  return { ...made, year, filing, errors: made.xml === null ? [] : await schemaErrors(made.xml) };
}
