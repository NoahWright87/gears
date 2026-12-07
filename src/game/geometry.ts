import { gearPath, ringOfHoles } from "../gear";

/** Tooth size per layer; higher layers have chunkier teeth. */
export const LAYER_MODULES = [5, 8, 12, 16] as const;

export const MIN_TEETH = 6;
/** Largest gear the placement helper will offer when meshing. */
export const MAX_TEETH = 40;
/** Size of a gear placed on its own, away from other gears. */
export const FREE_TEETH = 16;
export const START_TEETH = 24;

/**
 * Two gears on the same layer mesh when their centres are within this many
 * modules of the sum of their pitch radii.
 */
export const MESH_TOLERANCE = 0.3;

export function moduleFor(z: number): number {
  return LAYER_MODULES[Math.min(Math.max(z, 0), LAYER_MODULES.length - 1)];
}

export type GearDims = {
  module: number;
  rPitch: number;
  rOuter: number;
  rRoot: number;
};

export function gearDims(teeth: number, z: number): GearDims {
  const module = moduleFor(z);
  const rPitch = (module * teeth) / 2;
  return { module, rPitch, rOuter: rPitch + module, rRoot: rPitch - 1.25 * module };
}

export function gearCost(teeth: number, z: number): number {
  return Math.floor(teeth ** 1.5) * (z + 1) ** 2;
}

/** SVG path for a gear centred on the origin, tooth 0 along +x (fill-rule evenodd). */
export function gearOutline(teeth: number, z: number): string {
  const { module, rPitch, rRoot } = gearDims(teeth, z);
  let d = gearPath({ teeth, module, holeRadius: rPitch * 0.2 });
  // Higher layers get windows so you can see down through them.
  const windows = Math.min(z * 3, 12);
  if (windows > 0 && rPitch * 0.75 < rRoot - module * 0.3) {
    d += " " + ringOfHoles(windows, rPitch * 0.6, rPitch * 0.15, 180 / windows);
  }
  return d;
}
