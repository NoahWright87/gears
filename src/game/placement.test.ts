import { describe, expect, it } from "vitest";
import { START_TEETH, gearDims } from "./geometry";
import { contact, initialPhases, phaseFrom, pieceHeight, solve, topLayer, type Piece, type Solved } from "./model";
import { MOUNT_TEETH, applyPlacement, canExtendAxle, findPlacement, mountSpot } from "./placement";
import { CRANK_TEETH, WINDMILL_TEETH } from "./power";

function startMachine() {
  const pieces: Piece[] = [
    { id: 0, type: "gear", teeth: START_TEETH, z: 0, tier: 0, attach: { kind: "free", x: 0, y: 0 } },
  ];
  const solved = solve(pieces);
  return { pieces, solved, angles: initialPhases(solved), nextId: 1 };
}

/** Small deterministic PRNG so failures reproduce. */
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

/** Builds a machine by clicking at random points, like a player would. */
function buildRandom(seed: number, clicks: number, layers = 1) {
  const m = startMachine();
  const rand = rng(seed);
  for (let i = 0; i < clicks; i++) {
    const p = { x: (rand() - 0.5) * 900, y: (rand() - 0.5) * 900 };
    const z = Math.floor(rand() * layers);
    const c = findPlacement(m.solved, m.angles, p, z);
    if (c) m.solved = applyPlacement(m.pieces, m.solved, m.angles, c, m.nextId++, 0);
  }
  return m;
}

function sameLayerPairs(s: Solved) {
  const pairs: Array<[Solved["list"][number], Solved["list"][number]]> = [];
  for (const layer of s.byLayer.values())
    for (let i = 0; i < layer.length; i++) for (let j = i + 1; j < layer.length; j++) pairs.push([layer[i], layer[j]]);
  return pairs;
}

describe("findPlacement", () => {
  it("meshes a new gear at exactly the pitch distance from its neighbour", () => {
    const { solved, angles } = startMachine();
    const start = solved.byId.get(0)!;
    const c = findPlacement(solved, angles, { x: start.rOuter + 30, y: 0 }, 0)!;
    expect(c.attach.kind).toBe("mesh");
    expect(Math.hypot(c.x, c.y)).toBeCloseTo(start.rPitch + c.rPitch, 6);
    expect(c.contacts).toEqual([0]);
  });

  it("places a free-standing gear out in empty space", () => {
    const { solved, angles } = startMachine();
    const c = findPlacement(solved, angles, { x: 2000, y: -1500 }, 0)!;
    expect(c.attach).toEqual({ kind: "free", x: 2000, y: -1500 });
    expect(c.contacts).toEqual([]);
  });

  it("never offers a spot on top of an existing gear", () => {
    const { solved, angles } = startMachine();
    for (const p of [{ x: 0, y: 0 }, { x: 10, y: -20 }, { x: 40, y: 30 }]) {
      const c = findPlacement(solved, angles, p, 0);
      if (c) for (const g of solved.list) expect(contact(c, g)).not.toBe("collide");
    }
  });

  it("stacks on a free axle on the layer above", () => {
    const { solved, angles } = startMachine();
    const c = findPlacement(solved, angles, { x: 20, y: 0 }, 1)!;
    expect(c.attach).toEqual({ kind: "axle", parent: 0 });
    expect([c.x, c.y]).toEqual([0, 0]);
  });

  it("sizes a stacked gear by how far the pointer is from the axle", () => {
    const { solved, angles } = startMachine();
    const small = findPlacement(solved, angles, { x: 5, y: 0 }, 1)!;
    const big = findPlacement(solved, angles, { x: 50, y: 0 }, 1)!;
    expect(big.teeth).toBeGreaterThan(small.teeth);
  });
});

describe("placing a crank (fixed-size built-in gear)", () => {
  it("only offers its own tooth count, meshing or free-standing", () => {
    const { solved, angles } = startMachine();
    const near = findPlacement(solved, angles, { x: 110, y: 0 }, 0, { teeth: CRANK_TEETH })!;
    expect(near.teeth).toBe(CRANK_TEETH);
    expect(near.attach.kind).toBe("mesh");
    const far = findPlacement(solved, angles, { x: 3000, y: 0 }, 0, { teeth: CRANK_TEETH })!;
    expect(far.teeth).toBe(CRANK_TEETH);
    expect(far.attach.kind).toBe("free");
  });

  it("never stacks on an axle", () => {
    const { solved, angles } = startMachine();
    const c = findPlacement(solved, angles, { x: 20, y: 0 }, 1, { teeth: CRANK_TEETH });
    expect(c?.attach.kind).not.toBe("axle");
  });

  it("can't carry a gear on its own axle", () => {
    const pieces: Piece[] = [
      { id: 0, type: "crank", teeth: CRANK_TEETH, z: 0, tier: 0, attach: { kind: "free", x: 0, y: 0 }, tapLevel: 0, batteryLevel: 0 },
    ];
    const solved = solve(pieces);
    const c = findPlacement(solved, initialPhases(solved), { x: 10, y: 0 }, 1);
    expect(c?.attach.kind).not.toBe("axle");
  });

  it("powers the network it joins", () => {
    const m = startMachine();
    expect(m.solved.networks[0].powered).toBe(false);
    const c = findPlacement(m.solved, m.angles, { x: 110, y: 0 }, 0, { teeth: CRANK_TEETH })!;
    const after = applyPlacement(m.pieces, m.solved, m.angles, c, 1, 0, "crank");
    expect(after.networks).toHaveLength(1);
    expect(after.networks[0].powered).toBe(true);
    expect(after.networks[0].generators).toEqual([1]);
    expect(after.networks[0].anchor).toBe(1);
  });
});

describe("machines built from random clicks", () => {
  const machines = [1, 2, 3, 4, 5].map((seed) => buildRandom(seed, 120, 3));

  it("grow", () => {
    for (const m of machines) expect(m.pieces.length).toBeGreaterThan(30);
  });

  it("have no overlapping gears", () => {
    for (const m of machines) for (const [a, b] of sameLayerPairs(m.solved)) expect(contact(a, b)).not.toBe("collide");
  });

  it("turn consistently: meshing gears pass teeth at the same rate, axles turn together", () => {
    for (const m of machines) {
      for (const g of m.solved.list) {
        for (const e of m.solved.edges.get(g.id)!) {
          const h = m.solved.byId.get(e.to)!;
          if (e.kind === "axle") expect(h.ratio).toBeCloseTo(g.ratio, 9);
          else expect(h.ratio * h.teeth).toBeCloseTo(-g.ratio * g.teeth, 9);
        }
      }
    }
  });

  it("line up their teeth", () => {
    for (const m of machines) {
      for (const g of m.solved.list) {
        for (const e of m.solved.edges.get(g.id)!) {
          if (e.kind !== "mesh") continue;
          const h = m.solved.byId.get(e.to)!;
          const want = phaseFrom(g, m.angles.get(g.id)!, h);
          const period = 360 / h.teeth;
          const off = (((m.angles.get(h.id)! - want) % period) + period) % period;
          expect(Math.min(off, period - off)).toBeLessThanOrEqual(0.25 * period + 1e-6);
        }
      }
    }
  });

  it("stack at most one gear on each axle", () => {
    for (const m of machines) {
      const parents = m.pieces.flatMap((p) => (p.attach.kind === "axle" ? [p.attach.parent] : []));
      expect(new Set(parents).size).toBe(parents.length);
    }
  });

  it("rebuild to the same positions from the saved pieces", () => {
    for (const m of machines) {
      const again = solve(m.pieces.map((p) => structuredClone(p)));
      for (const g of m.solved.list) {
        const h = again.byId.get(g.id)!;
        expect([h.x, h.y]).toEqual([g.x, g.y]);
      }
    }
  });
});

describe("gearDims", () => {
  it("uses bigger teeth on higher layers", () => {
    expect(gearDims(12, 1).rPitch).toBeGreaterThan(gearDims(12, 0).rPitch);
  });
});

describe("extending an axle", () => {
  it("only offers a gear on that axle, one layer up, sized by pointer distance", () => {
    const { solved, angles } = startMachine();
    const near = findPlacement(solved, angles, { x: 30, y: 0 }, 1, { axleOf: 0 })!;
    const far = findPlacement(solved, angles, { x: 400, y: 300 }, 1, { axleOf: 0 })!;
    for (const c of [near, far]) {
      expect(c.attach).toEqual({ kind: "axle", parent: 0 });
      expect([c.x, c.y, c.z]).toEqual([0, 0, 1]);
    }
    expect(far.teeth).toBeGreaterThan(near.teeth);
  });

  it("is not offered once the axle carries a gear", () => {
    const m = startMachine();
    expect(canExtendAxle(m.solved, m.angles, 0)).toBe(true);
    const c = findPlacement(m.solved, m.angles, { x: 30, y: 0 }, 1, { axleOf: 0 })!;
    m.solved = applyPlacement(m.pieces, m.solved, m.angles, c, 1, 0);
    expect(canExtendAxle(m.solved, m.angles, 0)).toBe(false);
    expect(findPlacement(m.solved, m.angles, { x: 30, y: 0 }, 1, { axleOf: 0 })).toBeNull();
  });

  it("opens the next layer", () => {
    const m = startMachine();
    expect(topLayer(m.pieces)).toBe(0);
    const c = findPlacement(m.solved, m.angles, { x: 30, y: 0 }, 1, { axleOf: 0 })!;
    applyPlacement(m.pieces, m.solved, m.angles, c, 1, 0);
    expect(topLayer(m.pieces)).toBe(1);
  });

  it("turns the stacked gear with the one below", () => {
    const m = startMachine();
    const c = findPlacement(m.solved, m.angles, { x: 30, y: 0 }, 1, { axleOf: 0 })!;
    const after = applyPlacement(m.pieces, m.solved, m.angles, c, 1, 0);
    expect(after.byId.get(1)!.ratio).toBe(after.byId.get(0)!.ratio);
    expect(after.byId.get(1)!.network).toBe(after.byId.get(0)!.network);
  });
});

describe("tall pieces", () => {
  const crankAt = (id: number, x: number): Piece => ({
    id,
    type: "crank",
    teeth: CRANK_TEETH,
    z: 0,
    tier: 0,
    attach: { kind: "free", x, y: 0 },
    tapLevel: 0,
    batteryLevel: 0,
  });

  it("block the layer above: no gear is offered over a crank's handle", () => {
    const pieces: Piece[] = [crankAt(0, 0)];
    const s = solve(pieces);
    const angles = initialPhases(s);
    const crank = s.byId.get(0)!;
    for (const p of [{ x: 0, y: 0 }, { x: 15, y: -10 }, { x: -30, y: 20 }]) {
      const c = findPlacement(s, angles, p, 1);
      if (c) expect(Math.hypot(c.x, c.y)).toBeGreaterThanOrEqual(crank.rOuter + c.rOuter);
    }
    expect(topLayer(pieces)).toBe(0); // blocking a layer doesn't open it
  });

  it("can't be placed under a gear on the layer above", () => {
    // A free-standing gear on layer 1, then a crank wanted right under it.
    const pieces: Piece[] = [{ id: 0, type: "gear", teeth: 16, z: 1, tier: 0, attach: { kind: "free", x: 0, y: 0 } }];
    const s = solve(pieces);
    const c = findPlacement(s, initialPhases(s), { x: 0, y: 0 }, 0, { teeth: CRANK_TEETH, height: 2 });
    const upper = s.byId.get(0)!;
    if (c) expect(Math.hypot(c.x, c.y)).toBeGreaterThanOrEqual(upper.rOuter + c.rOuter);
  });

  it("still mesh normally on their own layer", () => {
    const pieces: Piece[] = [crankAt(0, 0)];
    const s = solve(pieces);
    const c = findPlacement(s, initialPhases(s), { x: 90, y: 0 }, 0)!;
    expect(c.attach.kind).toBe("mesh");
  });

  it("a windmill blocks the two layers above it, but not the third", () => {
    const pieces: Piece[] = [{ id: 0, type: "windmill", teeth: WINDMILL_TEETH, z: 0, tier: 0, attach: { kind: "free", x: 0, y: 0 }, level: 0 }];
    expect(pieceHeight(pieces[0])).toBe(3);
    const s = solve(pieces);
    const angles = initialPhases(s);
    const mill = s.byId.get(0)!;
    for (const z of [1, 2]) {
      const c = findPlacement(s, angles, { x: 0, y: 0 }, z);
      if (c) expect(Math.hypot(c.x, c.y)).toBeGreaterThanOrEqual(mill.rOuter + c.rOuter);
    }
    const above = findPlacement(s, angles, { x: 0, y: 0 }, 3)!;
    expect(Math.hypot(above.x, above.y)).toBeLessThan(1);
    expect(topLayer(pieces)).toBe(0); // tall pieces don't open layers
  });

  it("a windmill is placed with its fixed gear, meshing like any other piece", () => {
    const m = startMachine();
    const c = findPlacement(m.solved, m.angles, { x: 120, y: 0 }, 0, { teeth: WINDMILL_TEETH, height: 3 })!;
    expect(c.teeth).toBe(WINDMILL_TEETH);
    const after = applyPlacement(m.pieces, m.solved, m.angles, c, 1, 0, "windmill");
    expect(after.byId.get(1)!.type).toBe("windmill");
    expect(after.networks[after.byId.get(0)!.network].powered).toBe(true);
  });
});

describe("axle mounts", () => {
  function mounted(type: "chime" | "lamp") {
    const m = startMachine();
    const c = mountSpot(m.solved, m.angles, 0)!;
    expect(c).not.toBeNull();
    const after = applyPlacement(m.pieces, m.solved, m.angles, c, 1, 0, type);
    return { ...m, solved: after };
  }

  it("ride on a gear's axle one layer up, turning with it", () => {
    const { solved } = mounted("chime");
    const chime = solved.byId.get(1)!;
    expect(chime.z).toBe(1);
    expect(chime.teeth).toBe(MOUNT_TEETH);
    expect(chime.ratio).toBe(solved.byId.get(0)!.ratio);
    expect(chime.network).toBe(solved.byId.get(0)!.network);
  });

  it("take the axle, so nothing else mounts or stacks there", () => {
    const { solved, angles } = mounted("lamp");
    expect(mountSpot(solved, angles, 0)).toBeNull();
    expect(canExtendAxle(solved, angles, 0)).toBe(false);
  });

  it("don't open a layer and never mesh with gears", () => {
    const { pieces, solved, angles } = mounted("chime");
    expect(topLayer(pieces)).toBe(0);
    const lamp = solved.byId.get(1)!;
    for (let a = 0; a < 6.28; a += 0.3) {
      const r = lamp.rOuter + 20;
      const c = findPlacement(solved, angles, { x: r * Math.cos(a), y: r * Math.sin(a) }, 1);
      if (c) {
        expect(c.contacts).not.toContain(1);
        expect(contact(c, lamp)).toBeNull();
      }
    }
  });
});
