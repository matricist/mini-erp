/** The control chart as defined in Structure Chart.md of the Taxing Rights Model, vertical direction. */
export interface Node { id: number; controllerId: number | null }

/**
 * The companies to show, each under the nearest company shown that controls it, so that a company left out does not cut
 * the chain through it. `skipped` counts the companies left out on the line to the controller.
 */
export function select(nodes: Node[], shown: (id: number) => boolean): (Node & { skipped: number })[] {
  const controller = new Map(nodes.map((n) => [n.id, n.controllerId]));
  return nodes.filter((n) => shown(n.id)).map((n) => {
    const passed = new Set<number>([n.id]);
    let up = n.controllerId;
    while (up !== null && controller.has(up) && !shown(up) && !passed.has(up)) { passed.add(up); up = controller.get(up)!; }
    const found = up !== null && controller.has(up) && shown(up) && up !== n.id;
    return { id: n.id, controllerId: found ? up : null, skipped: found ? passed.size - 1 : 0 };
  });
}

/** Positions of the companies. `row` is the place in a stack below the level, null outside a stack. */
export interface Placed { id: number; level: number; column: number; parent: number | null; row: number | null }

/**
 * Without `stack` as in the model: every company that controls nothing takes a column. That makes the chart of a large
 * group very wide, so with `stack` such companies of one controller stand below each other, at most so many in a column.
 */
export function layout(nodes: Node[], stack = 0): { placed: Placed[]; columns: number; levels: number } {
  const known = new Set(nodes.map((n) => n.id));
  const by = new Map<number | null, Node[]>();
  for (const n of nodes) { const up = n.controllerId !== null && known.has(n.controllerId) ? n.controllerId : null; by.set(up, [...(by.get(up) ?? []), n]); }
  const below = (id: number | null) => by.get(id) ?? [];
  const placed: Placed[] = [];
  const seen = new Set<number>();
  /** Places a subtree from `column` on and returns the number of columns it takes. */
  const place = (id: number, parent: number | null, level: number, column: number): number => {
    if (seen.has(id)) return 0;
    seen.add(id);
    placed.push({ id, level, column, parent, row: null });
    let width = 0;
    const under = below(id), ends = stack > 0 ? under.filter((c) => !below(c.id).length && !seen.has(c.id)) : [], stacked = new Set(ends.length > 1 ? ends : []);
    for (const c of under) if (!stacked.has(c)) width += place(c.id, id, level + 1, column + width);
    [...stacked].forEach((c, k) => { seen.add(c.id); placed.push({ id: c.id, level: level + 1, column: column + width + Math.floor(k / stack), parent: id, row: k % stack }); });
    width += Math.ceil(stacked.size / (stack || 1));
    return Math.max(width, 1);
  };
  let columns = 0;
  const roots = below(null).sort((a, b) => Number(below(b.id).length > 0) - Number(below(a.id).length > 0));
  for (const r of roots) columns += place(r.id, null, 0, columns);
  return { placed, columns, levels: Math.max(0, ...placed.map((p) => p.level)) + 1 };
}
