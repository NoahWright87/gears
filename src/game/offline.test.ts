import { describe, expect, it } from "vitest";
import { BASE_SPEED, earnPerTurn } from "./economy";
import { solve, type Piece } from "./model";
import { catchUp, MAX_AWAY_SEC } from "./offline";
import { CRANK_TEETH, WINDMILL_TEETH, stepPower } from "./power";

const crank: Piece = { id: 0, type: "crank", teeth: CRANK_TEETH, z: 0, tier: 0, attach: { kind: "free", x: 0, y: 0 }, tapLevel: 0, batteryLevel: 0 };
const mill: Piece = { id: 0, type: "windmill", teeth: WINDMILL_TEETH, z: 0, tier: 0, attach: { kind: "free", x: 0, y: 0 }, level: 0 };
const gear = (id: number, parent: number, teeth = 20): Piece => ({ id, type: "gear", teeth, z: 0, tier: 0, attach: { kind: "mesh", parent, angle: id } });

/** What the game loop itself would earn, frame by frame at 60 fps. */
function live(pieces: Piece[], energy: Map<number, number>, speeds: number[], secs: number) {
  const s = solve(pieces);
  let cash = 0;
  for (let f = 0; f < secs * 60; f++) {
    stepPower(s, energy, speeds, 1 / 60);
    for (const g of s.list) {
      if (g.type !== "gear") continue;
      cash += ((Math.abs(g.ratio) * speeds[g.network] * BASE_SPEED) / 360) * earnPerTurn(g.teeth, g.z, g.tier);
    }
  }
  return cash;
}

describe("catchUp", () => {
  it("earns what a running windmill machine would have", () => {
    const pieces = [mill, gear(1, 0), gear(2, 1, 12)];
    const expected = live(pieces, new Map(), [1], 600);
    const got = catchUp(solve(pieces), new Map(), [1], 600);
    expect(got.cash).toBeGreaterThan(0);
    expect(got.cash / expected).toBeCloseTo(1, 2);
  });

  it("drains a crank's battery and then stops earning", () => {
    const pieces = [crank, gear(1, 0)];
    const energy = new Map([[0, 50]]);
    const expected = live(pieces, new Map(energy), [1], 3600);
    const speeds = [1];
    const got = catchUp(solve(pieces), energy, speeds, 3600);
    expect(energy.get(0)).toBe(0);
    expect(speeds[0]).toBeLessThan(0.01);
    expect(got.cash / expected).toBeCloseTo(1, 1);
    // A day away earns no more than an hour once the battery is flat.
    const day = catchUp(solve(pieces), new Map([[0, 50]]), [1], 86400);
    expect(day.cash / got.cash).toBeCloseTo(1, 1);
  });

  it("does nothing for no time, and caps very long absences", () => {
    const pieces = [mill, gear(1, 0)];
    expect(catchUp(solve(pieces), new Map(), [1], 0).cash).toBe(0);
    const capped = catchUp(solve(pieces), new Map(), [1], MAX_AWAY_SEC * 10).cash;
    expect(capped).toBeCloseTo(catchUp(solve(pieces), new Map(), [1], MAX_AWAY_SEC).cash);
  });
});
