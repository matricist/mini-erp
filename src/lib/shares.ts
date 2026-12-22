/**
 * Shares outside the group. The investment module records only what happened: shares bought and sold, their fair
 * value, dividends. What is left after a partial sale is answered twice, under two separate assumptions.
 *
 *   Accounting: the carrying amount of what was sold follows the cost-flow method the group chose, weighted
 *   average or first-in first-out.
 *   Pillar Two: a sale is deemed to be of the most recently acquired shares of the class (Commentary to Article
 *   3.2.1(b), paragraph 43). The order is not a choice.
 */
export type CostMethod = "average" | "fifo";
export interface Movement {
  /** acquire: `amount` paid. dispose: none. value: `amount` is the fair value of all shares held. return: `amount` of capital received. */
  kind: "acquire" | "dispose" | "value" | "return";
  date: string;
  shares: number;
  amount: number;
}
export interface Lot { date: string; shares: number; carrying: number }

const EPS = 1e-6;
const total = (lots: Lot[], k: "shares" | "carrying") => lots.reduce((s, l) => s + l[k], 0);

/** Takes shares off the lots in the given order. Returns the lots left and the carrying amount taken. */
function take(lots: Lot[], shares: number, newestFirst: boolean): { left: Lot[]; carrying: number } {
  if (shares > total(lots, "shares") + EPS) throw new Error("보유한 주식보다 많이 처분할 수 없습니다.");
  const left: Lot[] = [];
  let need = shares, carrying = 0;
  for (const l of newestFirst ? [...lots].reverse() : lots) {
    const n = Math.min(need, l.shares), part = (l.carrying * n) / l.shares;
    need -= n;
    carrying += part;
    if (l.shares - n > EPS) left.push({ date: l.date, shares: l.shares - n, carrying: l.carrying - part });
  }
  return { left: newestFirst ? left.reverse() : left, carrying };
}

/** The lots after the movements, which must be in the order they happened. `sold` is the carrying amount of the last sale. */
function replay(movements: Movement[], newestFirst: boolean, average: boolean) {
  let lots: Lot[] = [], sold = 0;
  const spread = (amount: number) => {
    const n = total(lots, "shares");
    lots = lots.map((l) => ({ ...l, carrying: (amount * l.shares) / n }));
  };
  for (const m of movements) {
    if (m.kind === "acquire") {
      lots.push({ date: m.date, shares: m.shares, carrying: m.amount });
      if (average) spread(total(lots, "carrying"));
    } else if (m.kind === "dispose") {
      ({ left: lots, carrying: sold } = take(lots, m.shares, newestFirst));
    } else {
      if (!lots.length) throw new Error("보유한 주식이 없습니다. 보유 주식을 먼저 등록해 주세요.");
      // At fair value every share is worth the same, whatever it cost.
      if (m.kind === "value") spread(m.amount);
      else {
        const n = total(lots, "shares");
        lots = lots.map((l) => ({ ...l, carrying: l.carrying - (m.amount * l.shares) / n }));
      }
    }
  }
  return { lots, sold };
}

/** The books: shares held, their carrying amount, and the carrying amount of the last sale. */
export function position(movements: Movement[], method: CostMethod) {
  const { lots, sold } = replay(movements, false, method === "average");
  return { shares: total(lots, "shares"), carrying: total(lots, "carrying"), sold };
}

/** Pillar Two: the shares held, by the date each was acquired. */
export const pillar2Lots = (movements: Movement[]) => replay(movements, true, false).lots.map(({ date, shares }) => ({ date, shares }));

/** Held for a year or more, without interruption, at the date. */
export function heldForYear(acquired: string, at: string): boolean {
  const [y, m, d] = acquired.split("-").map(Number);
  return new Date(Date.UTC(y + 1, m - 1, d)).getTime() <= Date.parse(`${at}T00:00:00Z`);
}

export interface Holding {
  /** Share of the rights held by the whole group (Commentary, paragraphs 39 and 40). */
  groupShare: number;
  /** 10% or more: not a Portfolio Shareholding. */
  major: boolean;
  lots: { date: string; shares: number; long: boolean }[];
  /** The part of a dividend that is an Excluded Dividend. */
  excluded: number;
}

/**
 * Judges a holding at a date. The 10% test looks at all companies of the group together, the one-year test at the
 * company that received the dividend (paragraph 44). With the election of paragraph 45 every dividend of a
 * Portfolio Shareholding stays in GloBE Income.
 */
export function judgeHolding(own: Movement[], group: Movement[][], issued: number, at: string, includePortfolio = false): Holding {
  const held = group.reduce((s, m) => s + pillar2Lots(m).reduce((n, l) => n + l.shares, 0), 0);
  const groupShare = held / issued, major = groupShare >= 0.1 - 1e-12;
  const lots = pillar2Lots(own).map((l) => ({ ...l, long: heldForYear(l.date, at) }));
  const n = lots.reduce((s, l) => s + l.shares, 0), long = lots.reduce((s, l) => s + (l.long ? l.shares : 0), 0);
  return { groupShare, major, lots, excluded: major ? 1 : includePortfolio || n === 0 ? 0 : long / n };
}
