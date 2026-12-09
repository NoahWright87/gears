import { describe, expect, it } from "vitest";
import { BLUEPRINTS, Unlocks, blueprint } from "./unlocks";

describe("unlocks", () => {
  it("start hidden and are revealed by milestones", () => {
    const u = new Unlocks();
    expect(u.state("crankUpgrades")).toBe("hidden");
    expect(u.update({ gears: 4, revolutions: 0, topTier: 0 })).toEqual([]);
    expect(u.update({ gears: 5, revolutions: 0, topTier: 0 }).map((b) => b.id)).toEqual(["crankUpgrades"]);
    expect(u.state("crankUpgrades")).toBe("revealed");
    expect(u.state("windmill")).toBe("hidden");
  });

  it("stay revealed and are only reported once", () => {
    const u = new Unlocks();
    u.update({ gears: 10, revolutions: 0, topTier: 0 });
    expect(u.update({ gears: 10, revolutions: 0, topTier: 0 })).toEqual([]);
    expect(u.state("crankUpgrades")).toBe("revealed");
  });

  it("reveal extend axle only after the windmill is bought", () => {
    const u = new Unlocks();
    const p = { gears: 20, revolutions: 1000, topTier: 0 };
    u.update(p);
    expect(u.state("windmill")).toBe("revealed");
    expect(u.state("extendAxle")).toBe("hidden");
    u.buy("windmill", Infinity);
    expect(u.update(p).map((b) => b.id)).toEqual(["extendAxle"]);
  });

  it("reveal the chime at bronze and the lamp at gold", () => {
    const u = new Unlocks();
    u.update({ gears: 1, revolutions: 0, topTier: 2 });
    expect(u.state("chime")).toBe("revealed");
    expect(u.state("lamp")).toBe("hidden");
    u.update({ gears: 1, revolutions: 0, topTier: 6 });
    expect(u.state("lamp")).toBe("revealed");
  });

  it("are bought with cash once revealed, never before", () => {
    const u = new Unlocks();
    const price = blueprint("windmill").price;
    expect(u.buy("windmill", Infinity)).toBeNull();
    u.update({ gears: 1, revolutions: 300, topTier: 0 });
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
