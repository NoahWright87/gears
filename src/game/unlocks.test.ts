import { describe, expect, it } from "vitest";
import { BLUEPRINTS, Unlocks, blueprint } from "./unlocks";

describe("unlocks", () => {
  it("start hidden and are revealed by milestones", () => {
    const u = new Unlocks();
    expect(u.state("crankUpgrades")).toBe("hidden");
    expect(u.update({ gears: 4, revolutions: 0 })).toEqual([]);
    expect(u.update({ gears: 5, revolutions: 0 }).map((b) => b.id)).toEqual(["crankUpgrades"]);
    expect(u.state("crankUpgrades")).toBe("revealed");
    expect(u.state("windmill")).toBe("hidden");
  });

  it("stay revealed and are only reported once", () => {
    const u = new Unlocks();
    u.update({ gears: 10, revolutions: 0 });
    expect(u.update({ gears: 10, revolutions: 0 })).toEqual([]);
    expect(u.state("extendAxle")).toBe("revealed");
  });

  it("are bought with cash once revealed, never before", () => {
    const u = new Unlocks();
    const price = blueprint("windmill").price;
    expect(u.buy("windmill", Infinity)).toBeNull();
    u.update({ gears: 1, revolutions: 300 });
    expect(u.buy("windmill", price - 1)).toBeNull();
    expect(u.buy("windmill", price)).toBe(price);
    expect(u.has("windmill")).toBe(true);
    expect(u.buy("windmill", Infinity)).toBeNull();
  });

  it("each have a hint and a price", () => {
    for (const b of BLUEPRINTS) {
      expect(b.hint.length).toBeGreaterThan(0);
      expect(b.price).toBeGreaterThan(0);
    }
  });
});
