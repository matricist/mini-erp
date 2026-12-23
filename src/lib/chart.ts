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

/** Positions of the companies. */
export interface Placed { id: number; level: number; column: number; parent: number | null }

export function layout(nodes: Node[]): { placed: Placed[]; columns: number; levels: number } {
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
