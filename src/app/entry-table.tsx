import type { P2Tag } from "../lib/events/types.ts";
import { consolidationEffect, pillar2Effect } from "../lib/events/trace.ts";
import { consolidated, type EntryView, entryLines, yearData } from "./data.ts";
import { money } from "./ui.tsx";

/** The lines of an entry, each with the place it takes in the consolidation and in Pillar Two. */
export async function EntryTable({ entry }: { entry: EntryView }) {
  const [lines, d, c] = [await entryLines(entry.id), await yearData(), await consolidated()];
  const accounts = new Map(d.accounts.map((a) => [a.code, a]));
  const scope = new Set(c.scope);
  return (
    <div className="scroll"><table>
      <thead><tr><th>계정과목</th><th className="n">차변 {entry.currency}</th><th className="n">대변 {entry.currency}</th><th>상대 그룹사</th><th>연결에서</th><th>필라2에서</th></tr></thead>
      <tbody>{lines.map((l) => {
        const account = accounts.get(l.account)!;
        const at = { account, partnerId: l.partnerId, p2Tag: l.p2Tag as P2Tag | null, scope, entityId: entry.entityId };
        const p2 = pillar2Effect(at);
        return (
          <tr key={l.no}><td className="name">{l.account} {account.name}</td><td className="n">{l.amount > 0 && money(l.amount)}</td><td className="n">{l.amount < 0 && money(-l.amount)}</td>
            <td className="name">{l.partner ?? <span className="soft">–</span>}</td><td>{consolidationEffect(at)}</td>
            <td>{p2.startsWith("판단 필요") ? <span className="tag warn">{p2}</span> : p2}{l.p2Amount !== null && l.p2Amount !== l.amount && ` · ${money(l.p2Amount)}`}</td></tr>
        );
      })}</tbody>
    </table></div>
  );
}
