/** Positions of the companies in a control chart: Structure Chart.md of the Taxing Rights Model, vertical direction. */
export interface Placed { id: number; level: number; column: number; parent: number | null }

export function layout(nodes: { id: number; controllerId: number | null }[]): { placed: Placed[]; columns: number; levels: number } {
  const known = new Set(nodes.map((n) => n.id));
  const children = (id: number | null) => nodes.filter((n) => (n.controllerId !== null && known.has(n.controllerId) ? n.controllerId : null) === id);
  const placed: Placed[] = [];
  const seen = new Set<number>();
  /** Places a subtree from `column` on and returns the number of columns it takes. */
  const place = (id: number, parent: number | null, level: number, column: number): number => {
    if (seen.has(id)) return 0;
    seen.add(id);
    placed.push({ id, level, column, parent });
    let width = 0;
    for (const c of children(id)) width += place(c.id, id, level + 1, column + width);
    return Math.max(width, 1);
  };
  let columns = 0;
  const roots = children(null).sort((a, b) => Number(children(b.id).length > 0) - Number(children(a.id).length > 0));
  for (const r of roots) columns += place(r.id, null, 0, columns);
  return { placed, columns, levels: Math.max(0, ...placed.map((p) => p.level)) + 1 };
}
