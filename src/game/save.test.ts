import { describe, expect, it } from "vitest";
import type { Piece } from "./model";
import { blueprintsFor, decodeShare, deserialize, encodeShare, serialize } from "./save";

const machine: Piece[] = [
  { id: 0, type: "crank", teeth: 16, z: 0, tier: 0, attach: { kind: "free", x: -50, y: 0 }, tapLevel: 1, batteryLevel: 2 },
  { id: 1, type: "gear", teeth: 20, z: 0, tier: 3, attach: { kind: "mesh", parent: 0, angle: 0 } },
  { id: 5, type: "gear", teeth: 12, z: 1, tier: 0, attach: { kind: "axle", parent: 1 } },
  { id: 7, type: "chime", teeth: 6, z: 2, tier: 0, attach: { kind: "axle", parent: 5 } },
  { id: 9, type: "windmill", teeth: 24, z: 0, tier: 0, attach: { kind: "free", x: 400, y: 300 }, level: 2 },
];

describe("local save", () => {
  it("round-trips the machine and progress", () => {
    const data = { pieces: machine, score: 1234, revolutions: 99, energy: [[0, 40]] as [number, number][], revealed: ["chime" as const], owned: ["chime" as const], speeds: [1, 0.5], savedAt: 1700000000000 };
    expect(deserialize(serialize(data))).toEqual(data);
  });

  it("drops anything that isn't a valid save", () => {
    expect(deserialize(null)).toBeNull();
    expect(deserialize("not json")).toBeNull();
    expect(deserialize(JSON.stringify({ v: 1, pieces: [] }))).toBeNull();
    // A piece whose parent comes later.
    const bad = [machine[1], machine[0]];
    expect(deserialize(JSON.stringify({ v: 1, pieces: bad }))).toBeNull();
  });

  it("ignores unknown blueprints and stray batteries", () => {
    const s = deserialize(JSON.stringify({ v: 1, pieces: machine, energy: [[0, 5], [42, 5]], owned: ["chime", "nope"] }))!;
    expect(s.energy).toEqual([[0, 5]]);
    expect(s.owned).toEqual(["chime"]);
  });
});

describe("share codes", () => {
  it("round-trip the machine, renumbering ids in order", async () => {
    const code = await encodeShare(machine);
    expect(code).toMatch(/^[A-Za-z0-9_-]+$/);
    const back = (await decodeShare(code))!;
    expect(back.map((p) => p.type)).toEqual(machine.map((p) => p.type));
    expect(back[2].attach).toEqual({ kind: "axle", parent: 1 });
    expect(back[3].attach).toEqual({ kind: "axle", parent: 2 });
    expect(back[4]).toMatchObject({ level: 2, attach: { kind: "free", x: 400, y: 300 } });
    expect(back[0]).toMatchObject({ tapLevel: 1, batteryLevel: 2 });
  });

  it("reject damaged codes", async () => {
    expect(await decodeShare("garbage!!")).toBeNull();
    expect(await decodeShare("")).toBeNull();
  });

  it("stay short for a modest machine", async () => {
    const big: Piece[] = [machine[0]];
    for (let i = 1; i < 60; i++) big.push({ id: i, type: "gear", teeth: 12 + (i % 9), z: 0, tier: i % 4, attach: { kind: "mesh", parent: i - 1, angle: (i * 0.7) % 6 } });
    expect((await encodeShare(big)).length).toBeLessThan(1500);
  });
});

describe("blueprintsFor", () => {
  it("owns what a copied machine uses", () => {
    expect(blueprintsFor(machine).sort()).toEqual(["chime", "crankUpgrades", "extendAxle", "windmill"]);
  });
});
