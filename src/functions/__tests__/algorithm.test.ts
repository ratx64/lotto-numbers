import { describe, it, expect, beforeEach } from "vitest";
import euroJackpotData from "../../../eurojackpot_data.json";
import { generateTicket, resetGenerationState } from "../algorithm";

describe("EuroJackpot data", () => {
  it("should return the correct numbers and star numbers for a specific draw", () => {
    const drawIndex = 0;
    const draw = euroJackpotData[drawIndex];

    expect(draw.numbers).toEqual(["5", "8", "21", "37", "46"]);
    expect(draw.starNumbers).toEqual(["6", "8"]);
  });

  it("should return the correct total number of draws", () => {
    expect(euroJackpotData.length).toBeGreaterThan(0);
  });

  it("should have the required properties in each draw", () => {
    for (const draw of euroJackpotData) {
      expect(draw).toHaveProperty("numbers");
      expect(draw).toHaveProperty("starNumbers");
    }
  });

  it("should have unique numbers and star numbers in each draw", () => {
    for (const draw of euroJackpotData) {
      expect(new Set(draw.numbers).size).toBe(draw.numbers.length);
      expect(new Set(draw.starNumbers).size).toBe(draw.starNumbers.length);
    }
  });
});

describe("generateTicket", () => {
  beforeEach(() => {
    resetGenerationState();
  });

  it("returns five unique mains and two unique stars in range", () => {
    const ticket = generateTicket(euroJackpotData);

    expect(ticket.numbers).toHaveLength(5);
    expect(ticket.starNumbers).toHaveLength(2);
    expect(new Set(ticket.numbers).size).toBe(5);
    expect(new Set(ticket.starNumbers).size).toBe(2);
    expect(ticket.numbers.every((n) => n >= 1 && n <= 50)).toBe(true);
    expect(ticket.starNumbers.every((n) => n >= 1 && n <= 12)).toBe(true);
    expect(ticket.numbers).toEqual([...ticket.numbers].sort((a, b) => a - b));
    expect(ticket.starNumbers).toEqual(
      [...ticket.starNumbers].sort((a, b) => a - b),
    );
  });

  it("includes strategy, rationale, and disclaimer", () => {
    const ticket = generateTicket(euroJackpotData);

    expect(ticket.strategy.length).toBeGreaterThan(0);
    expect(ticket.rationale.length).toBeGreaterThan(0);
    expect(ticket.disclaimer).toMatch(/for fun only/i);
    expect(ticket.closing).toMatch(/afford to lose/i);
  });

  it("avoids exact duplicate tickets across successive clicks", () => {
    const keys = new Set<string>();

    for (let i = 0; i < 15; i += 1) {
      const ticket = generateTicket(euroJackpotData);
      const key = `${ticket.numbers.join(",")}|${ticket.starNumbers.join(",")}`;
      expect(keys.has(key)).toBe(false);
      keys.add(key);
    }
  });

  it("rotates through different strategies over clicks", () => {
    const strategies = new Set<string>();

    for (let i = 0; i < 10; i += 1) {
      strategies.add(generateTicket(euroJackpotData).strategy);
    }

    expect(strategies.size).toBeGreaterThan(1);
  });
});
