import { describe, it, expect, beforeEach } from "vitest";
import euroJackpotData from "../../../eurojackpot_data.json";
import {
  formatTicketForCopy,
  generateTicket,
  resetGenerationState,
} from "../algorithm";

describe("audit regression tests: generator invariants & edge cases", () => {
  beforeEach(() => {
    resetGenerationState();
  });

  it("produces valid sorted unique 5+2 tickets across 100 consecutive draws", () => {
    for (let i = 0; i < 100; i += 1) {
      const ticket = generateTicket(euroJackpotData);
      expect(ticket.numbers).toHaveLength(5);
      expect(ticket.starNumbers).toHaveLength(2);
      expect(new Set(ticket.numbers).size).toBe(5);
      expect(new Set(ticket.starNumbers).size).toBe(2);
      expect(
        ticket.numbers.every((n) => Number.isInteger(n) && n >= 1 && n <= 50),
      ).toBe(true);
      expect(
        ticket.starNumbers.every(
          (s) => Number.isInteger(s) && s >= 1 && s <= 12,
        ),
      ).toBe(true);
      expect(ticket.numbers).toEqual([...ticket.numbers].sort((a, b) => a - b));
      expect(ticket.starNumbers).toEqual(
        [...ticket.starNumbers].sort((a, b) => a - b),
      );
    }
  });

  it("never produces incomplete or undefined tickets on empty or sparse history", () => {
    const sparseCases = [
      [],
      [{ numbers: [1], starNumbers: [1] }],
      [{ numbers: [0, 51, "bad"], starNumbers: [0, 13, "x"] }],
    ];

    for (const input of sparseCases) {
      resetGenerationState();
      for (let i = 0; i < 10; i += 1) {
        const ticket = generateTicket(input);
        expect(ticket.numbers).toHaveLength(5);
        expect(ticket.starNumbers).toHaveLength(2);
        expect(new Set(ticket.numbers).size).toBe(5);
        expect(new Set(ticket.starNumbers).size).toBe(2);
        expect(
          ticket.numbers.every((n) => Number.isInteger(n) && n >= 1 && n <= 50),
        ).toBe(true);
        expect(
          ticket.starNumbers.every(
            (s) => Number.isInteger(s) && s >= 1 && s <= 12,
          ),
        ).toBe(true);
      }
    }
  });

  it("filters out invalid out-of-range values from raw draws", () => {
    const polluted = [
      { numbers: [0, 1, 2, 3, 4, 5, 51], starNumbers: [0, 1, 2, 13] },
    ];
    for (let i = 0; i < 20; i += 1) {
      const ticket = generateTicket(polluted);
      expect(ticket.numbers.every((n) => n >= 1 && n <= 50)).toBe(true);
      expect(ticket.starNumbers.every((s) => s >= 1 && s <= 12)).toBe(true);
    }
  });

  it("includes exact jackpot odds and non-predictive disclaimer text", () => {
    const ticket = generateTicket(euroJackpotData);
    expect(ticket.disclaimer).toContain("1 in 139,838,160");
    expect(ticket.disclaimer).toMatch(/for fun only/i);
    expect(ticket.disclaimer).toMatch(/prize-sharing risk/i);
    expect(ticket.closing).toMatch(/afford to lose/i);
  });

  it("rotates through all 6 strategies including uniform random every 6 clicks", () => {
    const firstCycle = new Set<string>();
    for (let i = 0; i < 6; i += 1) {
      firstCycle.add(generateTicket(euroJackpotData).strategy);
    }
    expect(firstCycle.size).toBe(6);
    expect(firstCycle.has("Uniform random quick pick")).toBe(true);
  });

  it("formats generated numbers cleanly for clipboard copy", () => {
    expect(formatTicketForCopy([4, 8, 15, 23, 42], [2, 11])).toBe(
      "04 08 15 23 42 + 02 11",
    );
  });

  it("uses plain-language rationale without dev jargon", () => {
    for (let i = 0; i < 12; i += 1) {
      const ticket = generateTicket(euroJackpotData);
      expect(ticket.rationale).not.toMatch(/web crypto/i);
      expect(ticket.disclaimer).not.toMatch(/history-weighted modes/i);
    }
  });

  it("reaches cold-only main combinations via uniform random strategy", () => {
    // 9 numbers strictly excluded from balanced-frequency & mild-hot-bias can appear under uniform-random
    const seenCold = new Set<number>();
    const coldNine = new Set([5, 24, 25, 26, 28, 36, 42, 48, 50]);
    for (let i = 0; i < 180; i += 1) {
      const ticket = generateTicket(euroJackpotData);
      if (ticket.strategy === "Uniform random quick pick") {
        for (const n of ticket.numbers) {
          if (coldNine.has(n)) seenCold.add(n);
        }
      }
    }
    expect(seenCold.size).toBeGreaterThanOrEqual(5);
  });

  it("uses crypto.getRandomValues instead of Math.random", () => {
    const origRandom = Math.random;
    let mathRandomCalls = 0;
    Math.random = () => {
      mathRandomCalls += 1;
      return 0.5;
    };
    try {
      generateTicket(euroJackpotData);
    } finally {
      Math.random = origRandom;
    }
    expect(mathRandomCalls).toBe(0);
  });

  it("keeps overlap at most 2 main numbers across first 20 sequential draws", () => {
    const previous: number[][] = [];
    for (let i = 0; i < 20; i += 1) {
      const ticket = generateTicket(euroJackpotData);
      for (const prev of previous) {
        const shared = ticket.numbers.filter((n) => prev.includes(n)).length;
        expect(shared).toBeLessThanOrEqual(2);
      }
      previous.push(ticket.numbers);
    }
  });

  it("reaches both min and max bounds (1, 50 for main; 1, 12 for euro)", () => {
    const seenMain = new Set<number>();
    const seenStar = new Set<number>();
    for (let i = 0; i < 250; i += 1) {
      const ticket = generateTicket(euroJackpotData);
      ticket.numbers.forEach((n) => seenMain.add(n));
      ticket.starNumbers.forEach((s) => seenStar.add(s));
    }
    expect(seenMain.has(1)).toBe(true);
    expect(seenMain.has(50)).toBe(true);
    expect(seenStar.has(1)).toBe(true);
    expect(seenStar.has(12)).toBe(true);
  });

  it("does not penalize stars 11 and 12 with pre-2022 era draws", () => {
    const draws = [
      // 300 legacy 2-of-8 draws heavily featuring stars 1 and 2
      ...Array.from({ length: 300 }, (_, i) => ({
        date: `2013-01-${String((i % 28) + 1).padStart(2, "0")}`,
        numbers: [1, 2, 3, 4, 5],
        starNumbers: [1, 2],
      })),
      // 100 modern 2-of-12 draws heavily featuring stars 11 and 12
      ...Array.from({ length: 100 }, (_, i) => ({
        date: `2025-01-${String((i % 28) + 1).padStart(2, "0")}`,
        numbers: [1, 2, 3, 4, 5],
        starNumbers: [11, 12],
      })),
    ];

    const starCounts = new Map<number, number>();
    for (let i = 0; i < 150; i += 1) {
      resetGenerationState();
      const ticket = generateTicket(draws);
      for (const s of ticket.starNumbers) {
        starCounts.set(s, (starCounts.get(s) || 0) + 1);
      }
    }
    expect(
      (starCounts.get(11) || 0) + (starCounts.get(12) || 0),
    ).toBeGreaterThan((starCounts.get(1) || 0) + (starCounts.get(2) || 0));
  });
});

describe("audit regression tests: historical dataset schema & rule eras", () => {
  it("contains unique chronologically ordered Tue/Fri draws with valid ranges per era", () => {
    const seenDates = new Set<string>();
    let prevDate = "";

    for (const draw of euroJackpotData) {
      expect(draw.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(seenDates.has(draw.date)).toBe(false);
      seenDates.add(draw.date);
      expect(draw.date >= prevDate).toBe(true);
      prevDate = draw.date;

      const wd = new Date(`${draw.date}T12:00:00Z`).getUTCDay();
      expect([2, 5]).toContain(wd);
      if (draw.date < "2022-03-29") {
        expect(wd).toBe(5);
      }

      const mains = draw.numbers.map(Number);
      const stars = draw.starNumbers.map(Number);
      expect(mains).toHaveLength(5);
      expect(stars).toHaveLength(2);
      expect(new Set(mains).size).toBe(5);
      expect(new Set(stars).size).toBe(2);
      expect(mains.every((n) => Number.isInteger(n) && n >= 1 && n <= 50)).toBe(
        true,
      );
      const maxStar =
        draw.date < "2014-10-10" ? 8 : draw.date < "2022-03-25" ? 10 : 12;
      expect(
        stars.every((s) => Number.isInteger(s) && s >= 1 && s <= maxStar),
      ).toBe(true);
    }
  });
});
