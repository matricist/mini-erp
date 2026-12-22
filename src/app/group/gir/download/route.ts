import { makeReturn } from "../make.ts";

export const dynamic = "force-dynamic";

export async function GET() {
  const { xml, errors, reference, problems } = await makeReturn();
  const plain = { "content-type": "text/plain; charset=utf-8" };
  if (xml === null) return new Response(problems.filter((x) => x.stops).map((x) => x.text).join("\n"), { status: 409, headers: plain });
  if (errors.length) return new Response(`OECD 스키마 검사를 통과하지 못했습니다.\n${errors.join("\n")}`, { status: 500, headers: plain });
  return new Response(xml, { headers: { "content-type": "application/xml; charset=utf-8", "content-disposition": `attachment; filename="GIR-${reference}.xml"`, "cache-control": "no-store" } });
}
