import type { Consolidation } from "../lib/consolidation/engine.ts";
import type { YearData } from "../db/queries.ts";
import { layout } from "../lib/chart.ts";
import { percent } from "./ui.tsx";

const W = 176, H = 66, GX = 20, GY = 46;

export function StructureChart({ data, result, labels }: { data: YearData; result: Consolidation; labels: Map<number, string> }) {
  const { placed, columns, levels } = layout(data.entities);
  const at = new Map(placed.map((p) => [p.id, { x: p.column * (W + GX) + 1, y: p.level * (H + GY) + 1 }]));
  const width = columns * (W + GX) - GX + 2, height = levels * (H + GY) - GY + 2;
  const main = new Set(placed.map((p) => `${p.parent}|${p.id}`));
  return (
    <div className="scroll" style={{ padding: 20 }}>
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label="지배 구조와 지분율" style={{ display: "block", fontSize: 12 }}>
        {data.holdings.filter((h) => h.holderId !== h.investeeId && main.has(`${h.holderId}|${h.investeeId}`)).map((h) => {
          const a = at.get(h.holderId)!, b = at.get(h.investeeId)!, x1 = a.x + W / 2, x2 = b.x + W / 2, y1 = a.y + H, y2 = b.y, mid = y2 - 24;
          return <g key={h.id}><path d={`M${x1} ${y1}V${mid}H${x2}V${y2}`} fill="none" stroke="var(--rule)" /><text x={x2 + 6} y={y2 - 7} fill="var(--soft)">{percent(h.ratio, 0)}</text></g>;
        })}
        {data.entities.map((e) => {
          const p = at.get(e.id)!, c = result.companies.find((x) => x.id === e.id)!;
          return (
            <g key={e.id} transform={`translate(${p.x} ${p.y})`}>
              <rect width={W} height={H} rx="6" fill={e.isUpe ? "var(--accent-soft)" : "var(--card)"} stroke={e.isUpe ? "var(--accent)" : "var(--rule)"} strokeDasharray={c.consolidated ? undefined : "4 3"} />
              <text x="12" y="21" fontWeight="600" fontSize="13" fill="var(--ink)">{e.name}</text>
              <text x={W - 12} y="21" textAnchor="end" fill="var(--soft)">{e.jurisdiction}</text>
              <text x="12" y="39" fill="var(--soft)">{labels.get(e.id)}</text>
              <text x="12" y="56" fill="var(--soft)">지배기업 몫 {percent(c.effective)}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
