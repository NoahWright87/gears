/**
 * The machine as data, and everything derived from it.
 *
 * Pieces are stored relative to what they attach to (see docs/game-design.md
 * §8), so a saved machine is small and positions are always recomputed the
 * same way. `solve` turns the piece list into positions, contacts, networks
 * and speed ratios.
 */
import { meshPhase } from "../gear";
import { MESH_TOLERANCE, gearDims, type GearDims } from "./geometry";

export type Attach =
  /** Stands on its own at an absolute position. */
  | { kind: "free"; x: number; y: number }
  /** Meshes with `parent`, its centre in direction `angle` (radians) from the parent's. */
  | { kind: "mesh"; parent: number; angle: number }
  /** Rides on `parent`'s axle, one layer up. */
  | { kind: "axle"; parent: number };

type PieceBase = {
  id: number;
  /** Teeth on the piece's gear (a crank's is built in and fixed). */
  teeth: number;
  /** Layer. */
  z: number;
  /** Material tier, an index into MATERIALS. Cranks stay at 0. */
  tier: number;
  attach: Attach;
};

export type GearPiece = PieceBase & { type: "gear" };

/**
 * A hand crank: a generator with a built-in gear and battery (§5). Tapping it
 * charges the battery; the battery powers its network.
 */
export type CrankPiece = PieceBase & {
  type: "crank";
  /** Upgrade levels: energy per tap, and battery size. */
  tapLevel: number;
  batteryLevel: number;
};

/**
 * A windmill (§6): a tower three layers tall with a built-in gear at its base.
 * It gives a steady flow of power, with no tapping.
 */
export type WindmillPiece = PieceBase & {
  type: "windmill";
  /** Upgrade level: bigger sails, more power. */
  level: number;
};

/**
 * A machine on a gear's axle, one layer up (§6). It turns with the gear and
 * reacts once per revolution: a chime rings, a lamp flashes. `teeth` only
 * sets its footprint; it has no teeth to mesh with.
 */
export type MountPiece = PieceBase & { type: "chime" | "lamp" };

/** Pieces in placement order; a piece's parent always comes before it. */
export type Piece = GearPiece | CrankPiece | WindmillPiece | MountPiece;

/** Pieces that make power rather than cash. */
export const isGenerator = (p: { type: Piece["type"] }) => p.type === "crank" || p.type === "windmill";

/** Axle-mounted machines. */
export const isMount = (p: { type: Piece["type"] }): p is MountPiece => p.type === "chime" || p.type === "lamp";

/** Whether a piece has teeth other gears can mesh with. */
export const meshes = (p: { type: Piece["type"] }) => !isMount(p);

/**
 * How many layers a piece takes up, from its own layer upward (§3). A gear
 * takes one. A crank's handle sticks up into the layer above, so nothing can
 * be built over it there. A windmill's tower and sails take two layers above
 * its base.
 */
export function pieceHeight(p: { type: Piece["type"] }): number {
  return p.type === "windmill" ? 3 : p.type === "crank" ? 2 : 1;
}

/**
 * The highest layer you can view: the highest one something is built on. A
 * tall piece blocks the layers above it but doesn't open them up.
 */
export function topLayer(pieces: readonly Piece[]): number {
  let top = 0;
  for (const p of pieces) if (!isMount(p)) top = Math.max(top, p.z);
  return top;
}

export type SolvedGear = Piece &
  GearDims & {
    x: number;
    y: number;
    network: number;
    /** Signed angular velocity relative to the network's anchor gear. */
    ratio: number;
  };

export type Edge = { to: number; kind: "mesh" | "axle" };

export type Network = {
  id: number;
  /** A generator if the network has one, else its first gear. */
  anchor: number;
  /** True when the network has at least one generator. */
  powered: boolean;
  /** Generators (cranks and windmills) in the network. */
  generators: number[];
  members: number[];
};

export type Solved = {
  byId: Map<number, SolvedGear>;
  list: SolvedGear[];
  byLayer: Map<number, SolvedGear[]>;
  edges: Map<number, Edge[]>;
  networks: Network[];
  /** Gears that already carry a gear on their axle. */
  axleParents: Set<number>;
};

type Circle = { x: number; y: number; z: number; rPitch: number; rOuter: number; module: number };

/** How two gears relate: meshing, colliding, or not touching at all. */
export function contact(a: Circle, b: Circle): "mesh" | "collide" | null {
  if (a.z !== b.z) return null;
  const d = Math.hypot(a.x - b.x, a.y - b.y);
  if (d >= a.rOuter + b.rOuter) return null;
  if (Math.abs(d - (a.rPitch + b.rPitch)) <= MESH_TOLERANCE * a.module) return "mesh";
  return "collide";
}

export function solve(pieces: readonly Piece[]): Solved {
  const byId = new Map<number, SolvedGear>();
  const list: SolvedGear[] = [];
  const byLayer = new Map<number, SolvedGear[]>();
  const edges = new Map<number, Edge[]>();
  const axleParents = new Set<number>();
  const link = (a: number, b: number, kind: Edge["kind"]) => {
    edges.get(a)!.push({ to: b, kind });
    edges.get(b)!.push({ to: a, kind });
  };

  for (const p of pieces) {
    const dims = gearDims(p.teeth, p.z);
    let x = 0;
    let y = 0;
    const a = p.attach;
    if (a.kind === "free") {
      x = a.x;
      y = a.y;
    } else {
      const parent = byId.get(a.parent);
      if (!parent) throw new Error(`Piece ${p.id} attaches to missing piece ${a.parent}`);
      if (a.kind === "mesh") {
        const dist = parent.rPitch + dims.rPitch;
        x = parent.x + dist * Math.cos(a.angle);
        y = parent.y + dist * Math.sin(a.angle);
      } else {
        x = parent.x;
        y = parent.y;
      }
    }
    const g: SolvedGear = { ...p, ...dims, x, y, network: -1, ratio: 0 };
    byId.set(p.id, g);
    list.push(g);
    edges.set(p.id, []);
    if (!byLayer.has(p.z)) byLayer.set(p.z, []);
    byLayer.get(p.z)!.push(g);
    if (a.kind === "axle") {
      link(a.parent, p.id, "axle");
      axleParents.add(a.parent);
    }
  }

  for (const layer of byLayer.values()) {
    for (let i = 0; i < layer.length; i++) {
      for (let j = i + 1; j < layer.length; j++) {
        if (meshes(layer[i]) && meshes(layer[j]) && contact(layer[i], layer[j]) === "mesh") link(layer[i].id, layer[j].id, "mesh");
      }
    }
  }

  // Networks: connected groups. Speeds follow from the anchor: shared axles
  // turn together, meshing gears turn the other way at the tooth ratio.
  const networks: Network[] = [];
  const ordered = [...list].sort((a, b) => Number(isGenerator(b)) - Number(isGenerator(a)));
  for (const start of ordered) {
    if (start.network !== -1) continue;
    const net: Network = { id: networks.length, anchor: start.id, powered: false, generators: [], members: [] };
    networks.push(net);
    start.network = net.id;
    start.ratio = 1;
    const queue = [start];
    while (queue.length) {
      const g = queue.shift()!;
      net.members.push(g.id);
      if (isGenerator(g)) {
        net.powered = true;
        net.generators.push(g.id);
      }
      for (const e of edges.get(g.id)!) {
        const h = byId.get(e.to)!;
        if (h.network !== -1) continue;
        h.network = net.id;
        h.ratio = e.kind === "axle" ? g.ratio : (-g.ratio * g.teeth) / h.teeth;
        queue.push(h);
      }
    }
  }

  return { byId, list, byLayer, edges, networks, axleParents };
}

const toDeg = (rad: number) => (rad * 180) / Math.PI;

/** Rotation (degrees) that makes `driven`'s teeth sit in `driver`'s gaps. */
export function phaseFrom(driver: SolvedGear, driverAngle: number, driven: { x: number; y: number; teeth: number }) {
  const dir = toDeg(Math.atan2(driven.y - driver.y, driven.x - driver.x));
  return meshPhase(driver.teeth, driverAngle, driven.teeth, dir);
}

/**
 * Sets the rotation of every gear reachable from `start` (whose own rotation
 * must already be in `angles`) so meshing teeth line up. Gears for which
 * `skip` returns true are left alone and not walked through.
 */
export function propagatePhases(
  s: Solved,
  start: number,
  angles: Map<number, number>,
  skip: (id: number) => boolean = () => false,
) {
  const seen = new Set([start]);
  const queue = [start];
  while (queue.length) {
    const id = queue.shift()!;
    const g = s.byId.get(id)!;
    const a = angles.get(id) ?? 0;
    for (const e of s.edges.get(id)!) {
      if (seen.has(e.to) || skip(e.to)) continue;
      seen.add(e.to);
      const h = s.byId.get(e.to)!;
      angles.set(h.id, e.kind === "axle" ? a : phaseFrom(g, a, h));
      queue.push(h.id);
    }
  }
}

/** Starting rotations for a freshly loaded machine. */
export function initialPhases(s: Solved): Map<number, number> {
  const angles = new Map<number, number>();
  for (const net of s.networks) {
    angles.set(net.anchor, 0);
    propagatePhases(s, net.anchor, angles);
  }
  return angles;
}

/** The gear on layer z under point p (nearest centre wins), if any. */
export function gearAt(s: Solved, p: { x: number; y: number }, z: number): SolvedGear | undefined {
  let best: SolvedGear | undefined;
  let bestD = Infinity;
  for (const g of s.byLayer.get(z) ?? []) {
    const d = Math.hypot(g.x - p.x, g.y - p.y);
    if (d <= g.rOuter && d < bestD) {
      best = g;
      bestD = d;
    }
  }
  return best;
}
