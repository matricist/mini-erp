import { describe, expect, it } from "vitest";
import { advise, differs, type Facts } from "../src/lib/pillar2/advice.ts";
import { heldForYear, judgeHolding, type Movement, pillar2Lots, position } from "../src/lib/shares.ts";

const m = (kind: Movement["kind"], date: string, shares = 0, amount = 0): Movement => ({ kind, date, shares, amount });
const bought = [m("acquire", "2023-01-01", 60, 600), m("acquire", "2025-01-01", 40, 800)];
const sold = [...bought, m("dispose", "2025-06-01", 20)];

describe("cost flow in the books", () => {
  it("weighted average and first-in first-out give their own carrying amounts", () => {
    expect(position(sold, "average")).toEqual({ shares: 80, carrying: 1120, sold: 280 });
    expect(position(sold, "fifo")).toEqual({ shares: 80, carrying: 1200, sold: 200 });
  });
  it("values every share alike once it is at fair value, and takes returned capital off", () => {
    const valued = [...bought, m("value", "2025-03-31", 0, 3000)];
    for (const method of ["average", "fifo"] as const) {
      expect(position([...valued, m("dispose", "2025-06-01", 10)], method).sold).toBeCloseTo(300);
      expect(position([...valued, m("return", "2025-06-01", 0, 500)], method).carrying).toBeCloseTo(2500);
    }
  });
  it("refuses to sell more than is held", () => {
    expect(() => position([...bought, m("dispose", "2025-06-01", 101)], "fifo")).toThrow("많이 처분");
  });
});

describe("Pillar Two holding period", () => {
  it("deems the most recently acquired shares to be sold first, whatever the books do", () => {
    expect(pillar2Lots(sold)).toEqual([{ date: "2023-01-01", shares: 60 }, { date: "2025-01-01", shares: 20 }]);
    expect(pillar2Lots([...bought, m("dispose", "2025-06-01", 50)])).toEqual([{ date: "2023-01-01", shares: 50 }]);
  });
  it("follows the published example: 5% of 1 January 2025 stays, the 5% sold is 3% and 2% of the later purchases", () => {
    const lots = pillar2Lots([m("acquire", "2025-01-01", 5), m("acquire", "2026-07-01", 2), m("acquire", "2027-01-01", 3), m("dispose", "2027-03-01", 5)]);
    expect(lots).toEqual([{ date: "2025-01-01", shares: 5 }]);
  });
  it("counts a full year to the day", () => {
    expect([heldForYear("2024-06-30", "2025-06-29"), heldForYear("2024-06-30", "2025-06-30")]).toEqual([false, true]);
    expect([heldForYear("2024-02-29", "2025-02-28"), heldForYear("2024-02-29", "2025-03-01")]).toEqual([false, true]);
  });
  it("splits a dividend by the age of the shares, tests 10% on the group, and follows the election", () => {
    expect(judgeHolding(sold, [sold], 1000, "2025-07-01").excluded).toBeCloseTo(0.75);
    expect(judgeHolding(sold, [sold], 1000, "2025-07-01", true).excluded).toBe(0);
    const together = judgeHolding(sold, [sold, [m("acquire", "2025-05-01", 20, 1)]], 1000, "2025-07-01", true);
    expect(together).toMatchObject({ groupShare: 0.1, major: true, excluded: 1 });
  });
});

describe("the suggestion", () => {
  const at = "2025-07-01", facts = (over: Partial<Facts> = {}): Facts => ({
    subject: "dividend", amount: 900, date: at, security: { name: "가", issued: 1000 }, holding: judgeHolding(sold, [sold], 1000, at), holders: [{ name: "갑", shares: 80 }], includePortfolio: false, realisation: false, ...over,
  });
  const major = judgeHolding(sold, [sold], 800, at);
  it.each<[string, Partial<Facts>, string | null, number, string]>([
    ["by the age of the shares", {}, "partial", 675, "75%"],
    ["all of it from 10%", { holding: major }, "excluded", 900, "10% 이상"],
    ["none with the election", { holding: judgeHolding(sold, [sold], 1000, at, true), includePortfolio: true }, "included", 0, "선택했습니다"],
    ["for a reversal, with the sign turned", { amount: -900 }, "partial", -675, "75%"],
    ["a gain from 10%", { subject: "gain", holding: major }, "excluded", 900, "3.2.1(c)"],
    ["a gain below 10%", { subject: "gain" }, "included", 0, "그대로"],
    ["nothing for a gain under the realisation method", { subject: "gain", realisation: true }, null, 0, "3.2.5"],
    ["nothing without the shares", { security: null, holding: null }, null, 0, "어느 종목인지"],
    ["nothing without a record", { holding: judgeHolding([], [[]], 1000, at) }, null, 0, "보유한 기록이 없어"],
  ])("%s", (_, over, treatment, excluded, why) => {
    const a = advise(facts(over));
    expect([a.treatment, a.excluded]).toEqual([treatment, excluded]);
    expect(a.basis.join(" ")).toContain(why);
  });
  it("differs from a choice by the amount, not by how it was put", () => {
    const a = advise(facts());
    expect([differs(a, { treatment: "partial", excluded: 675.4 }), differs(a, { treatment: "included", excluded: 0 }), differs(advise(facts({ security: null })), { treatment: "included", excluded: 0 })]).toEqual([false, true, false]);
    expect(differs(advise(facts({ holding: major })), { treatment: "partial", excluded: 900 })).toBe(false);
  });
});
