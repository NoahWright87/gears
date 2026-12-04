import { describe, expect, it } from "vitest";
import { earnPerTurn, rpm, upgradeCost, BASE_SPEED } from "./economy";
import { MAX_TIER } from "./materials";
import { gearAt, solve, type Piece } from "./model";

describe("upgrades", () => {
  it("earn more per turn at every tier", () => {
    for (let t = 0; t < MAX_TIER; t++) expect(earnPerTurn(20, 0, t + 1)).toBeGreaterThan(earnPerTurn(20, 0, t));
  });

  it("cost more at every tier and stop at the top", () => {
    for (let t = 0; t < MAX_TIER - 1; t++) expect(upgradeCost(20, 0, t + 1)!).toBeGreaterThan(upgradeCost(20, 0, t)!);
    expect(upgradeCost(20, 0, MAX_TIER)).toBeNull();
  });

  it("pay for themselves within a sensible number of turns", () => {
    for (const z of [0, 1, 2])
      for (let t = 0; t < MAX_TIER; t++) {
        const gain = earnPerTurn(20, z, t + 1) - earnPerTurn(20, z, t);
        const turns = upgradeCost(20, z, t)! / gain;
        expect(turns).toBeGreaterThan(1);
        expect(turns).toBeLessThan(200);
      }
  });
});

describe("rpm", () => {
  it("is the driver speed in turns per minute, either direction", () => {
    expect(rpm(1)).toBeCloseTo((BASE_SPEED * 3600) / 360);
    expect(rpm(-2)).toBeCloseTo(rpm(2));
  });
});

describe("gearAt", () => {
  const pieces: Piece[] = [
    { id: 0, type: "gear", teeth: 24, z: 0, tier: 0, attach: { kind: "free", x: 0, y: 0 } },
    { id: 1, type: "gear", teeth: 12, z: 0, tier: 0, attach: { kind: "mesh", parent: 0, angle: 0 } },
    { id: 2, type: "gear", teeth: 10, z: 1, tier: 0, attach: { kind: "axle", parent: 0 } },
  ];
  const s = solve(pieces);

  it("finds the gear under the point on the given layer only", () => {
    expect(gearAt(s, { x: 5, y: 0 }, 0)?.id).toBe(0);
    expect(gearAt(s, { x: 5, y: 0 }, 1)?.id).toBe(2);
    expect(gearAt(s, { x: s.byId.get(1)!.x, y: 3 }, 0)?.id).toBe(1);
    expect(gearAt(s, { x: 500, y: 500 }, 0)).toBeUndefined();
  });
});
