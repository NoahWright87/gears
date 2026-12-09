/**
 * Power (docs/game-design.md §4): generators feed networks, gears draw from
 * them, and each network's speed follows from what's available.
 *
 * Two kinds of generator so far:
 *
 * - A hand crank's battery makes up whatever its network is short of, so a
 *   charged network never runs slower than base speed (1×). A flat one coasts
 *   to a stop.
 * - A windmill gives a steady supply. Speed is supply ÷ demand, so a network
 *   with more wind than it needs runs above 1×, and one with too little runs
 *   slower but never stops. Cranks only drain for the shortfall.
 */
import type { Network, Solved, SolvedGear } from "./model";

/** Teeth on a crank's built-in gear. */
export const CRANK_TEETH = 16;

/** Teeth on a windmill's built-in gear. */
export const WINDMILL_TEETH = 20;
/** Steady power a windmill supplies at level 0 (constant until weather arrives, §7). */
export const WINDMILL_OUTPUT = 6;
/** Each windmill upgrade multiplies its output by this. */
const WINDMILL_GROWTH = 1.6;
const WINDMILL_UPGRADE_BASE = 400;
const WINDMILL_UPGRADE_GROWTH = 2.5;
export const MAX_WINDMILL_LEVEL = 12;

export const windmillOutput = (level: number) => WINDMILL_OUTPUT * WINDMILL_GROWTH ** level;

export function windmillUpgradeCost(level: number): number | null {
  return level >= MAX_WINDMILL_LEVEL ? null : Math.ceil(WINDMILL_UPGRADE_BASE * WINDMILL_UPGRADE_GROWTH ** level);
}

/** What an axle-mounted machine draws at base speed. */
export const MOUNT_DRAW = 0.4;

/** What a crank's own gear draws, so a crank on its own still runs down. */
const CRANK_DRAW = 0.5;
/** Each material tier needs this fraction of the power of the tier below. */
export const TIER_EFFICIENCY = 0.8;

/** Seconds a network takes to cover about two thirds of a change in speed. */
const COAST_TIME = 0.6;
/** Above this many times base speed, on-screen rotation stops keeping up. */
const VISUAL_KNEE = 2;

/** Energy per tap and battery size at upgrade level 0, and how they grow. */
const TAP_ENERGY = 10;
const TAP_GROWTH = 1.5;
const BATTERY_SIZE = 60;
const BATTERY_GROWTH = 2;

/** Upgrade prices: base × growth^level. */
const TAP_UPGRADE_BASE = 150;
const BATTERY_UPGRADE_BASE = 100;
const CRANK_UPGRADE_GROWTH = 3;
export const MAX_CRANK_LEVEL = 10;

/** Building another crank: base × growth^(cranks already built − 1). */
const CRANK_BASE_COST = 300;
const CRANK_COST_GROWTH = 4;

/** Power a gear draws while its network runs at base speed. */
export function gearDraw(teeth: number, z: number, tier: number): number {
  return (teeth / 16) * (z + 1) * TIER_EFFICIENCY ** tier;
}

export function pieceDraw(g: SolvedGear): number {
  if (g.type === "windmill") return 0;
  if (g.type === "chime" || g.type === "lamp") return MOUNT_DRAW;
  return g.type === "crank" ? CRANK_DRAW : gearDraw(g.teeth, g.z, g.tier);
}

/** Steady supply from a network's windmills. */
export function steadySupply(s: Solved, net: Network): number {
  let w = 0;
  for (const id of net.generators) {
    const g = s.byId.get(id)!;
    if (g.type === "windmill") w += windmillOutput(g.level);
  }
  return w;
}

/** Total draw of a network at base speed. */
export function demand(s: Solved, net: Network): number {
  let d = 0;
  for (const id of net.members) d += pieceDraw(s.byId.get(id)!);
  return d;
}

export const crankTapEnergy = (level: number) => TAP_ENERGY * TAP_GROWTH ** level;
export const crankCapacity = (level: number) => BATTERY_SIZE * BATTERY_GROWTH ** level;

export function crankUpgradeCost(kind: "tap" | "battery", level: number): number | null {
  if (level >= MAX_CRANK_LEVEL) return null;
  const base = kind === "tap" ? TAP_UPGRADE_BASE : BATTERY_UPGRADE_BASE;
  return Math.ceil(base * CRANK_UPGRADE_GROWTH ** level);
}

/** Price of a new crank when `built` cranks already exist. */
export function crankCost(built: number): number {
  return Math.ceil(CRANK_BASE_COST * CRANK_COST_GROWTH ** Math.max(0, built - 1));
}

/** Energy stored across a network's cranks. */
export function stored(net: Network, energy: ReadonlyMap<number, number>): number {
  let e = 0;
  for (const id of net.generators) e += energy.get(id) ?? 0;
  return e;
}

/** Moves `current` toward `target` the way a flywheel would: quickly at first, then settling. */
export function ease(current: number, target: number, dtSec: number): number {
  const next = target + (current - target) * Math.exp(-dtSec / COAST_TIME);
  return Math.abs(next - target) < 1e-3 ? target : next;
}

/**
 * Speed multiplier for drawing. Cash is earned at the true speed; on screen,
 * speeds above the knee grow only logarithmically so fast gears don't strobe.
 * It's applied per network, so meshing teeth stay in step.
 */
export function visualSpeed(speed: number): number {
  return speed <= VISUAL_KNEE ? speed : VISUAL_KNEE * (1 + Math.log(speed / VISUAL_KNEE));
}

/**
 * Advances power by `dtSec` seconds: drains batteries in `energy` and eases
 * each network's speed in `speeds` (indexed by network id) toward its target.
 */
export function stepPower(s: Solved, energy: Map<number, number>, speeds: number[], dtSec: number) {
  for (const net of s.networks) {
    const need = demand(s, net);
    const steady = steadySupply(s, net);
    let target = need > 0 ? steady / need : 0;
    const have = stored(net, energy);
    if (target < 1 && have > 0) {
      // Batteries make up the shortfall, so the network holds base speed.
      target = 1;
      const use = Math.min(have, (need - steady) * dtSec);
      // Each crank gives its share, so they run flat together.
      for (const id of net.generators) {
        const e = energy.get(id);
        if (e === undefined) continue;
        energy.set(id, Math.max(0, e - (use * e) / have));
      }
    }
    speeds[net.id] = ease(speeds[net.id] ?? 0, target, dtSec);
  }
}

/**
 * Network speeds after the machine changes shape. A network keeps the
 * fastest speed among the networks its gears came from, so adding a gear
 * doesn't jolt anything.
 */
export function carrySpeeds(before: Solved, after: Solved, speeds: readonly number[]): number[] {
  return after.networks.map((net) => {
    let v = 0;
    for (const id of net.members) {
      const old = before.byId.get(id);
      if (old) v = Math.max(v, speeds[old.network] ?? 0);
    }
    return v;
  });
}
