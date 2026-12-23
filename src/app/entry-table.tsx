import type { P2Tag } from "../lib/events/types.ts";
import { codesOf, p2Code } from "../lib/erp/codes.ts";
import { resolve, told } from "../lib/erp/overlaps.ts";
import { consolidationEffect, pillar2Effect } from "../lib/events/trace.ts";
import { consolidated, type EntryView, entryLines, yearData, inGroup } from "./data.ts";
import { money } from "./ui.tsx";

/** The lines of an entry, each with the place it takes in the consolidation and in Pillar Two. */
export async function EntryTable({ entry }: { entry: EntryView }) {
  const [lines, d, solo] = [await entryLines(entry.id), await yearData(), !(await inGroup())];
  const accounts = new Map(d.accounts.map((a) => [a.code, a]));
  const scope = new Set(solo ? [] : (await consolidated()).scope);
  return (
    <div className="scroll"><table>
      <thead><tr><th>계정과목</th><th className="n">차변 {entry.currency}</th><th className="n">대변 {entry.currency}</th>{!solo && <><th>상대 그룹사</th><th>연결에서</th><th>필라2에서</th></>}</tr></thead>
      <tbody>{lines.map((l) => {
        const account = accounts.get(l.account)!;
        const at = { account, partnerId: l.partnerId, p2Tag: l.p2Tag as P2Tag | null, scope, entityId: entry.entityId };
        const p2 = pillar2Effect(at);
        return (
          <tr key={l.no}><td className="name">{l.account} {account.name}{l.erpAccount && <><br /><span className="soft small">ERP {l.erpAccount}{l.text && ` · ${l.text}`}</span></>}</td><td className="n">{l.amount > 0 && money(l.amount)}</td><td className="n">{l.amount < 0 && money(-l.amount)}</td>
            {!solo && <><td className="name">{l.partner ?? <span className="soft">–</span>}</td><td>{consolidationEffect(at)}</td>
            <td>{codesOf(l.p2Code).map((c) => <span key={c}>{c} {p2Code(c)?.name}<br /></span>)}{l.p2Issue ? <span className="tag warn">검토 필요</span> : l.p2Code && !l.p2Tag ? null : p2.startsWith("판단 필요") ? <span className="tag warn">{p2}</span> : p2}{l.p2Amount !== null && l.p2Amount !== l.amount && ` · ${money(l.p2Amount)}`}{!l.p2Issue && resolve(codesOf(l.p2Code), account.role).notes.map((n) => <span className="small soft" key={n.tags.join()}><br />{told(n)}</span>)}</td></>}</tr>
        );
      })}</tbody>
    </table></div>
  );
}
