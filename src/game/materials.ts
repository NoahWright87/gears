/**
 * Gear material tiers, lowest to highest.
 *
 * Every tier is a placeholder for now: a flat color stepping through the
 * rainbow (red → violet), the same progression the old Quality upgrade used.
 * To give a tier a real look, set its `texture`. The renderer then fills gears
 * of that tier with the image, tiled every `size` world units and rotating
 * with the gear, instead of the flat `fill`. `stroke` is still used for the
 * outline, so pick one that suits the texture.
 */
export type MaterialTexture = {
  /** Image URL, e.g. an import of a file in src/game/textures/. */
  href: string;
  /** Tile size in world units. */
  size: number;
};

export type Material = {
  id: string;
  name: string;
  fill: string;
  stroke: string;
  texture: MaterialTexture | null;
  /** Multiplies the cash a gear earns per revolution. Grows by EARN_STEP per tier. */
  earnMultiplier: number;
};

const TIERS: Array<[id: string, name: string]> = [
  ["wood", "Wood"],
  ["iron", "Iron"],
  ["bronze", "Bronze"],
  ["brass", "Brass"],
  ["copper", "Copper"],
  ["silver", "Silver"],
  ["gold", "Gold"],
  ["aether", "Aether"],
];

/** Each tier earns this many times the tier below. */
export const EARN_STEP = 1.6;

/** Placeholder hues run from red (0°) to violet (270°). */
const LAST_HUE = 270;

export const MATERIALS: readonly Material[] = TIERS.map(([id, name], i) => {
  const hue = Math.round((i / (TIERS.length - 1)) * LAST_HUE);
  return {
    id,
    name,
    fill: `hsl(${hue}, 80%, 50%)`,
    stroke: `hsl(${hue}, 90%, 30%)`,
    texture: null,
    earnMultiplier: EARN_STEP ** i,
  };
});

export const MAX_TIER = MATERIALS.length - 1;

export function material(tier: number): Material {
  return MATERIALS[Math.max(0, Math.min(MAX_TIER, tier))];
}
