/**
 * Cash and speed numbers. All of this is tuning; see docs/game-design.md §4
 * for where it's headed once power arrives (phase 3).
 */
import { gearCost } from "./geometry";
import { MAX_TIER, material } from "./materials";

/** Driver speed in degrees per frame at 60 fps. Power replaces this in phase 3. */
export const BASE_SPEED = 0.5;

/** Upgrading costs the gear's price times this, times UPGRADE_GROWTH per tier already gained. */
const UPGRADE_BASE = 4;
const UPGRADE_GROWTH = 2.2;

/** Cash a gear earns each full turn. */
export function earnPerTurn(teeth: number, z: number, tier: number): number {
  return Math.floor(teeth ** 1.5 * material(tier).earnMultiplier * (z + 1));
}

/** Price to raise a gear from `tier` to the next tier, or null at the top tier. */
export function upgradeCost(teeth: number, z: number, tier: number): number | null {
  if (tier >= MAX_TIER) return null;
  return Math.ceil(gearCost(teeth, z) * UPGRADE_BASE * UPGRADE_GROWTH ** tier);
}

/** Revolutions per minute for a gear turning at `ratio` times the driver. */
export function rpm(ratio: number): number {
  return (Math.abs(ratio) * BASE_SPEED * 60 * 60) / 360;
}
