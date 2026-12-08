/**
 * The placement helper (docs/game-design.md §1): find a valid spot for a new
 * gear near the pointer. A spot is valid when the gear overlaps nothing, and
 * everything it would mesh with agrees on how fast and which way it turns and
 * on where its teeth sit. The player is only ever shown valid spots.
 */
import { FREE_TEETH, MAX_TEETH, MIN_TEETH, gearCost, gearDims, type GearDims } from "./geometry";
import {
  contact,
  meshes,
  phaseFrom,
  pieceHeight,
  propagatePhases,
  solve,
  type Attach,
  type Piece,
  type Solved,
  type SolvedGear,
} from "./model";

export type Candidate = GearDims & {
  x: number;
  y: number;
  teeth: number;
  z: number;
  attach: Attach;
  cost: number;
  /** Starting rotation (degrees) so the teeth line up with neighbours. */
  angle: number;
  /** Gear the starting rotation was taken from, if any. */
  refId?: number;
  /** Gears it would mesh with. */
  contacts: number[];
};

type Point = { x: number; y: number };

/** Angular search around a neighbour: ±90° in 2° steps. */
const ANGLE_STEP = (2 * Math.PI) / 180;
const ANGLE_STEPS = 45;
/** Teeth may disagree by at most this fraction of a tooth. */
const PHASE_TOLERANCE = 0.25;

const mod = (a: number, n: number) => ((a % n) + n) % n;

/**
 * Checks one spot. Returns the candidate if a piece whose gear has `teeth`
 * teeth can go at (x, y) on layer z, attached as `attach`; otherwise null.
 * A piece `height` layers tall also needs the layers above clear.
 */
export function evaluateSpot(
  s: Solved,
  angles: ReadonlyMap<number, number>,
  spot: Point & { teeth: number; z: number; height?: number; meshes?: boolean },
  attach: Attach,
): Candidate | null {
  const dims = gearDims(spot.teeth, spot.z);
  const me = { ...spot, ...dims };
  const myTop = spot.z + (spot.height ?? 1) - 1;

  const contacts: SolvedGear[] = [];
  for (const g of s.list) {
    const top = g.z + pieceHeight(g) - 1;
    if (top < spot.z || g.z > myTop) continue; // no layer in common
    if (g.z === spot.z) {
      // Same base layer: gears mesh or collide.
      const c = contact(me, g);
      // Machines have no teeth: touching one is as bad as overlapping it.
      if (c === "collide" || (c === "mesh" && (spot.meshes === false || !meshes(g)))) return null;
      if (c === "mesh") contacts.push(g);
    } else if (Math.hypot(g.x - spot.x, g.y - spot.y) < g.rOuter + dims.rOuter) {
      // One of them reaches up into the other's layer and is in the way.
      return null;
    }
  }

  let parent: SolvedGear | undefined;
  if (attach.kind === "axle") {
    parent = s.byId.get(attach.parent);
    if (!parent || parent.type !== "gear" || parent.z !== spot.z - 1 || s.axleParents.has(parent.id)) return null;
  }

  // Speed: within one network, every neighbour must imply the same speed for
  // the new gear. (For plain meshes that boils down to spin direction.)
  const implied = new Map<number, number>();
  const agrees = (net: number, w: number) => {
    const prev = implied.get(net);
    if (prev === undefined) {
      implied.set(net, w);
      return true;
    }
    return Math.abs(prev - w) <= 1e-6 * Math.max(1, Math.abs(w));
  };
  if (parent && !agrees(parent.network, parent.ratio)) return null;
  for (const c of contacts) {
    if (!agrees(c.network, (-c.ratio * c.teeth) / spot.teeth)) return null;
  }

  // Teeth: neighbours in the same network must agree on the gear's rotation.
  // Neighbours in other networks get turned to match once it's placed.
  const period = 360 / spot.teeth;
  const firstPhase = new Map<number, number>();
  for (const c of contacts) {
    const a = phaseFrom(c, angles.get(c.id) ?? 0, me);
    const first = firstPhase.get(c.network);
    if (first === undefined) firstPhase.set(c.network, a);
    else {
      const off = mod(a - first, period);
      if (Math.min(off, period - off) > PHASE_TOLERANCE * period) return null;
    }
  }

  // Take the rotation from a turning neighbour if there is one.
  const isPowered = (g: SolvedGear) => s.networks[g.network]?.powered ?? false;
  const ref = [...contacts].sort((a, b) => Number(isPowered(b)) - Number(isPowered(a)))[0];
  let angle = 0;
  let refId: number | undefined;
  if (ref && (!parent || !isPowered(parent) || isPowered(ref))) {
    angle = firstPhase.get(ref.network)!;
    refId = ref.id;
  } else if (parent) {
    angle = angles.get(parent.id) ?? 0;
    refId = parent.id;
  }

  return {
    ...dims,
    x: spot.x,
    y: spot.y,
    teeth: spot.teeth,
    z: spot.z,
    attach,
    cost: gearCost(spot.teeth, spot.z),
    angle,
    refId,
    contacts: contacts.map((c) => c.id),
  };
}

const clampTeeth = (n: number) => Math.max(MIN_TEETH, Math.min(MAX_TEETH, n));

export type PlacementOptions = {
  /**
   * Only offer this tooth count, for pieces with a fixed built-in gear (the
   * crank). Fixed-size pieces never stack on an axle.
   */
  teeth?: number;
  /** Layers the piece takes up (see pieceHeight). */
  height?: number;
  /**
   * Extend this gear's axle: only offer a gear stacked on it, one layer up,
   * sized by how far the pointer is from the axle.
   */
  axleOf?: number;
};

/** Teeth for a gear stacked on an axle, from the pointer's distance to it. */
function stackTeeth(distance: number, z: number) {
  const { module } = gearDims(MIN_TEETH, z);
  return clampTeeth(Math.ceil((2 * (distance - module)) / module));
}

/** The biggest gear up to n0 teeth that fits on `parent`'s axle, or null. */
function stackOn(s: Solved, angles: ReadonlyMap<number, number>, parent: SolvedGear, n0: number) {
  const z = parent.z + 1;
  for (let n = n0; n >= MIN_TEETH; n--) {
    const c = evaluateSpot(s, angles, { x: parent.x, y: parent.y, teeth: n, z }, { kind: "axle", parent: parent.id });
    if (c) return c;
  }
  return null;
}

/** Footprint of an axle-mounted machine (chime, lamp). */
export const MOUNT_TEETH = 8;

/** Where a machine would sit on this gear's axle, or null if it can't. */
export function mountSpot(s: Solved, angles: ReadonlyMap<number, number>, id: number): Candidate | null {
  const g = s.byId.get(id);
  if (!g || g.type !== "gear" || s.axleParents.has(id)) return null;
  return evaluateSpot(
    s,
    angles,
    { x: g.x, y: g.y, teeth: MOUNT_TEETH, z: g.z + 1, meshes: false },
    { kind: "axle", parent: id },
  );
}

/** Whether a gear could be stacked on this gear's axle at all. */
export function canExtendAxle(s: Solved, angles: ReadonlyMap<number, number>, id: number): boolean {
  const g = s.byId.get(id);
  return !!g && g.type === "gear" && !s.axleParents.has(id) && stackOn(s, angles, g, MIN_TEETH) !== null;
}

/**
 * The best spot for a new gear on layer z near point p, or null.
 *
 * 1. Over the axle of a free gear on the layer below: stack on it, sized by
 *    how far the pointer is from the axle.
 * 2. Near gears on this layer: mesh with one, sized and angled so the new
 *    gear's centre lands as close to the pointer as possible.
 * 3. Out in empty space: a free-standing gear under the pointer.
 */
export function findPlacement(
  s: Solved,
  angles: ReadonlyMap<number, number>,
  p: Point,
  z: number,
  opts: PlacementOptions = {},
): Candidate | null {
  const fixed = opts.teeth;
  const height = opts.height ?? 1;
  const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

  // 0. Extending a particular axle: nothing else is on offer.
  if (opts.axleOf !== undefined) {
    const g = s.byId.get(opts.axleOf);
    if (!g || g.type !== "gear" || g.z !== z - 1 || s.axleParents.has(g.id)) return null;
    return stackOn(s, angles, g, stackTeeth(dist(g, p), z));
  }

  // 1. Stack on an axle.
  if (z > 0 && fixed === undefined) {
    const below = (s.byLayer.get(z - 1) ?? [])
      .filter((g) => g.type === "gear" && !s.axleParents.has(g.id) && dist(g, p) <= g.rOuter)
      .sort((a, b) => dist(a, p) - dist(b, p));
    for (const g of below) {
      const c = stackOn(s, angles, g, stackTeeth(dist(g, p), z));
      if (c) return c;
    }
  }

  // 2. Mesh with a nearby gear.
  const near = (s.byLayer.get(z) ?? [])
    .map((g) => ({ g, rim: dist(g, p) - g.rOuter }))
    .sort((a, b) => a.rim - b.rim)
    .slice(0, 4);
  let best: Candidate | null = null;
  let bestScore = Infinity;
  for (const { g } of near) {
    const d = dist(g, p);
    const half = g.module / 2;
    const n0 = clampTeeth(Math.round((d - g.rPitch) / half));
    const a0 = Math.atan2(p.y - g.y, p.x - g.x);
    const [hi, lo] = fixed === undefined ? [Math.min(MAX_TEETH, n0 + 2), MIN_TEETH] : [fixed, fixed];
    for (let n = hi; n >= lo; n--) {
      const reach = g.rPitch + n * half;
      for (let k = 0; k <= 2 * ANGLE_STEPS; k++) {
        // 0, +1, -1, +2, -2, ... so the nearest angles come first.
        const step = k % 2 ? (k + 1) / 2 : -k / 2;
        const a = a0 + step * ANGLE_STEP;
        const x = g.x + reach * Math.cos(a);
        const y = g.y + reach * Math.sin(a);
        const score = Math.hypot(x - p.x, y - p.y);
        if (score >= bestScore) continue;
        const c = evaluateSpot(s, angles, { x, y, teeth: n, z, height }, { kind: "mesh", parent: g.id, angle: a });
        if (c) {
          best = c;
          bestScore = score;
        }
      }
    }
  }
  if (best && bestScore <= best.rPitch * 0.5) return best;

  // 3. Stand alone.
  const [freeHi, freeLo] = fixed === undefined ? [FREE_TEETH, MIN_TEETH] : [fixed, fixed];
  for (let n = freeHi; n >= freeLo; n--) {
    const c = evaluateSpot(s, angles, { x: p.x, y: p.y, teeth: n, z, height }, { kind: "free", x: p.x, y: p.y });
    if (c) return c;
  }

  // Nothing fits right here; fall back to a nearby mesh if it's close enough.
  if (best && bestScore <= best.rOuter * 2) return best;
  return null;
}

/**
 * Adds candidate `c` to the machine as piece `id` (a gear of material `tier`,
 * a crank or a windmill), returning the new solved state. `angles` is updated: the new
 * piece gets its starting rotation, and any other network it just joined
 * turns to line its teeth up.
 */
export function applyPlacement(
  pieces: Piece[],
  before: Solved,
  angles: Map<number, number>,
  c: Candidate,
  id: number,
  tier: number,
  type: Piece["type"] = "gear",
): Solved {
  const base = { id, teeth: c.teeth, z: c.z, attach: c.attach };
  pieces.push(
    type === "crank"
      ? { ...base, type, tier: 0, tapLevel: 0, batteryLevel: 0 }
      : type === "windmill"
        ? { ...base, type, tier: 0, level: 0 }
        : { ...base, type, tier },
  );
  const after = solve(pieces);
  angles.set(id, c.angle);
  const refNet = c.refId !== undefined ? before.byId.get(c.refId)?.network : undefined;
  propagatePhases(after, id, angles, (gid) => refNet !== undefined && before.byId.get(gid)?.network === refNet);
  return after;
}
