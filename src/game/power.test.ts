import { describe, expect, it } from "vitest";
import { solve, type Piece } from "./model";
import {
  CRANK_TEETH,
  carrySpeeds,
  crankCapacity,
  crankTapEnergy,
  crankUpgradeCost,
  demand,
  ease,
  gearDraw,
  stepPower,
  visualSpeed,
  WINDMILL_OUTPUT,
  WINDMILL_TEETH,
  windmillOutput,
  windmillUpgradeCost,
} from "./power";

const crank = (id: number, x: number): Piece => ({
  id,
  type: "crank",
  teeth: CRANK_TEETH,
  z: 0,
  tier: 0,
  attach: { kind: "free", x, y: 0 },
  tapLevel: 0,
  batteryLevel: 0,
});
const gear = (id: number, parent: number, teeth = 24, tier = 0): Piece => ({
  id,
  type: "gear",
  teeth,
  z: 0,
  tier,
  attach: { kind: "mesh", parent, angle: Math.PI / 2 },
});

/** Runs the power loop for `secs` seconds at 60 steps a second. */
function run(pieces: Piece[], energy: Map<number, number>, secs: number, speeds: number[] = []) {
  const s = solve(pieces);
  for (let i = 0; i < secs * 60; i++) stepPower(s, energy, speeds, 1 / 60);
  return { s, speeds };
}

describe("gear draw", () => {
  it("grows with size and layer and shrinks with better materials", () => {
    expect(gearDraw(32, 0, 0)).toBeGreaterThan(gearDraw(16, 0, 0));
    expect(gearDraw(16, 1, 0)).toBeGreaterThan(gearDraw(16, 0, 0));
    for (let t = 0; t < 7; t++) expect(gearDraw(16, 0, t + 1)).toBeLessThan(gearDraw(16, 0, t));
  });
});

describe("a crank's network", () => {
  it("runs at base speed while the battery has charge", () => {
    const energy = new Map([[0, 50]]);
    const { speeds } = run([crank(0, 0), gear(1, 0)], energy, 6);
    expect(speeds[0]).toBe(1);
    expect(energy.get(0)!).toBeLessThan(50);
  });

  it("drains at the network's draw", () => {
    const pieces = [crank(0, 0), gear(1, 0)];
    const energy = new Map([[0, 50]]);
    const { s } = run(pieces, energy, 2);
    expect(50 - energy.get(0)!).toBeCloseTo(demand(s, s.networks[0]) * 2, 1);
  });

  it("runs out sooner with more gears", () => {
    const small = new Map([[0, 50]]);
    const big = new Map([[0, 50]]);
    run([crank(0, 0), gear(1, 0)], small, 4);
    run([crank(0, 0), gear(1, 0), gear(2, 1), gear(3, 2)], big, 4);
    expect(big.get(0)!).toBeLessThan(small.get(0)!);
  });

  it("coasts to a stop when the battery is flat, rather than stopping dead", () => {
    const energy = new Map([[0, 0]]);
    const s = solve([crank(0, 0), gear(1, 0)]);
    const speeds = [1];
    stepPower(s, energy, speeds, 1 / 60);
    expect(speeds[0]).toBeGreaterThan(0.9);
    for (let i = 0; i < 5 * 60; i++) stepPower(s, energy, speeds, 1 / 60);
    expect(speeds[0]).toBe(0);
  });

  it("never lets a battery go negative", () => {
    const energy = new Map([[0, 0.01]]);
    run([crank(0, 0), gear(1, 0, 40)], energy, 2);
    expect(energy.get(0)).toBe(0);
  });

  it("shares the drain between cranks in one network", () => {
    // Two cranks meshed with the same gear.
    const pieces: Piece[] = [
      crank(0, 0),
      gear(1, 0),
      { ...crank(2, 0), attach: { kind: "mesh", parent: 1, angle: Math.PI / 2 } },
    ];
    const s = solve(pieces);
    expect(s.networks).toHaveLength(1);
    const energy = new Map([
      [0, 40],
      [2, 20],
    ]);
    run(pieces, energy, 1);
    expect(40 - energy.get(0)!).toBeCloseTo(2 * (20 - energy.get(2)!), 6);
  });

  it("leaves gears with no crank still", () => {
    const { speeds } = run([gear(0, -1, 24)].map((p) => ({ ...p, attach: { kind: "free" as const, x: 0, y: 0 } })), new Map(), 1);
    expect(speeds[0]).toBe(0);
  });
});

const windmill = (id: number, x: number): Piece => ({
  id,
  type: "windmill",
  teeth: WINDMILL_TEETH,
  z: 0,
  tier: 0,
  attach: { kind: "free", x, y: 0 },
  level: 0,
});

describe("a windmill's network", () => {
  it("gets faster with each upgrade, and upgrades cost more each time", () => {
    for (let l = 0; l < 5; l++) {
      expect(windmillOutput(l + 1)).toBeGreaterThan(windmillOutput(l));
      expect(windmillUpgradeCost(l + 1)!).toBeGreaterThan(windmillUpgradeCost(l)!);
    }
    const slow = run([windmill(0, 0), gear(1, 0, 40)], new Map(), 10).speeds[0];
    const fast = run([{ ...windmill(0, 0), level: 3 } as Piece, gear(1, 0, 40)], new Map(), 10).speeds[0];
    expect(fast).toBeGreaterThan(slow * 3);
  });

  it("runs at supply ÷ demand, above 1× when there's wind to spare", () => {
    const pieces = [windmill(0, 0), gear(1, 0, 16)];
    const { s, speeds } = run(pieces, new Map(), 10);
    const need = demand(s, s.networks[0]);
    expect(need).toBeLessThan(WINDMILL_OUTPUT);
    expect(speeds[0]).toBeCloseTo(WINDMILL_OUTPUT / need, 6);
    expect(speeds[0]).toBeGreaterThan(1);
  });

  it("slows with more gears but never stops", () => {
    const pieces = [windmill(0, 0), gear(1, 0, 40), gear(2, 1, 40), gear(3, 2, 40), gear(4, 3, 40)];
    const { speeds } = run(pieces, new Map(), 10);
    expect(speeds[0]).toBeGreaterThan(0);
    expect(speeds[0]).toBeLessThan(1);
  });

  it("leaves a crank's battery alone when the wind covers demand", () => {
    const pieces: Piece[] = [
      windmill(0, 0),
      gear(1, 0, 16),
      { ...crank(2, 0), attach: { kind: "mesh", parent: 1, angle: Math.PI / 2 } },
    ];
    const energy = new Map([[2, 30]]);
    run(pieces, energy, 5);
    expect(energy.get(2)).toBe(30);
  });

  it("lets a crank cover only the shortfall, at 1×", () => {
    const pieces: Piece[] = [
      windmill(0, 0),
      gear(1, 0, 40),
      gear(2, 1, 40),
      gear(3, 2, 40),
      gear(4, 3, 40),
      { ...crank(5, 0), attach: { kind: "mesh", parent: 4, angle: Math.PI / 2 } },
    ];
    const s = solve(pieces);
    expect(s.networks).toHaveLength(1);
    const energy = new Map([[5, 1000]]);
    const { speeds } = run(pieces, energy, 6);
    expect(speeds[0]).toBe(1);
    const shortfall = demand(s, s.networks[0]) - WINDMILL_OUTPUT;
    expect(shortfall).toBeGreaterThan(0);
    expect(1000 - energy.get(5)!).toBeCloseTo(shortfall * 6, 1);
  });
});

describe("crank upgrades", () => {
  it("give more per tap and a bigger battery at every level", () => {
    for (let l = 0; l < 5; l++) {
      expect(crankTapEnergy(l + 1)).toBeGreaterThan(crankTapEnergy(l));
      expect(crankCapacity(l + 1)).toBeGreaterThan(crankCapacity(l));
      expect(crankUpgradeCost("tap", l + 1)!).toBeGreaterThan(crankUpgradeCost("tap", l)!);
    }
  });
});

describe("speeds", () => {
  it("ease toward the target and settle exactly on it", () => {
    let v = 0;
    v = ease(v, 1, 0.1);
    expect(v).toBeGreaterThan(0);
    expect(v).toBeLessThan(1);
    for (let i = 0; i < 100; i++) v = ease(v, 1, 0.1);
    expect(v).toBe(1);
  });

  it("look the same as true speed up to the knee, then keep rising more slowly", () => {
    expect(visualSpeed(0.5)).toBe(0.5);
    expect(visualSpeed(2)).toBe(2);
    expect(visualSpeed(2.0001)).toBeCloseTo(2, 3);
    expect(visualSpeed(20)).toBeGreaterThan(visualSpeed(10));
    expect(visualSpeed(20)).toBeLessThan(10);
  });

  it("carry over when the machine changes, so a new gear joins at speed", () => {
    const before = solve([crank(0, 0), gear(1, 0)]);
    const after = solve([crank(0, 0), gear(1, 0), gear(2, 1)]);
    expect(carrySpeeds(before, after, [0.8])).toEqual([0.8]);
  });
});
