/**
 * Gear outline geometry shared by the landing page art and the header mark.
 *
 * Teeth are trapezoids centred on multiples of 360°/teeth, so tooth 0 points
 * along +x. That makes meshing two gears a matter of phase arithmetic (see
 * `meshPhase`).
 */
export type GearShape = {
  teeth: number;
  /** Tooth size: pitch radius = module * teeth / 2. */
  module: number;
  /** Fraction of each tooth period occupied by the tooth tip. */
  tipRatio?: number;
  /** Fraction of each tooth period occupied by the tooth root. */
  rootRatio?: number;
  /** Radius of the centre hole; 0 for none. */
  holeRadius?: number;
};

const fmt = (n: number) => (Math.abs(n) < 1e-9 ? "0" : n.toFixed(2));

export function pitchRadius({ teeth, module }: GearShape) {
  return (module * teeth) / 2;
}

/** SVG path data for a gear centred on the origin (use fill-rule="evenodd"). */
export function gearPath(shape: GearShape): string {
  const { teeth, module, tipRatio = 0.32, rootRatio = 0.5, holeRadius = 0 } = shape;
  const rp = pitchRadius(shape);
  const rOuter = rp + module;
  const rRoot = rp - module * 1.25;
  const period = (2 * Math.PI) / teeth;
  const pt = (r: number, a: number) => `${fmt(r * Math.cos(a))} ${fmt(r * Math.sin(a))}`;

  const parts: string[] = [];
  for (let i = 0; i < teeth; i++) {
    const c = i * period;
    const root0 = c - (rootRatio * period) / 2;
    const tip0 = c - (tipRatio * period) / 2;
    const tip1 = c + (tipRatio * period) / 2;
    const root1 = c + (rootRatio * period) / 2;
    parts.push(i === 0 ? `M ${pt(rRoot, root0)}` : `A ${fmt(rRoot)} ${fmt(rRoot)} 0 0 1 ${pt(rRoot, root0)}`);
    parts.push(`L ${pt(rOuter, tip0)}`);
    parts.push(`A ${fmt(rOuter)} ${fmt(rOuter)} 0 0 1 ${pt(rOuter, tip1)}`);
    parts.push(`L ${pt(rRoot, root1)}`);
  }
  parts.push(`A ${fmt(rRoot)} ${fmt(rRoot)} 0 0 1 ${pt(rRoot, -(rootRatio * period) / 2)} Z`);

  if (holeRadius > 0) {
    const h = fmt(holeRadius);
    parts.push(`M ${h} 0 A ${h} ${h} 0 1 0 -${h} 0 A ${h} ${h} 0 1 0 ${h} 0 Z`);
  }
  return parts.join(" ");
}

/** A circle subpath; append to a gear path to punch a hole with fill-rule="evenodd". */
export function circlePath(cx: number, cy: number, r: number) {
  const [x0, x1, y, rr] = [fmt(cx - r), fmt(cx + r), fmt(cy), fmt(r)];
  return `M ${x0} ${y} A ${rr} ${rr} 0 1 0 ${x1} ${y} A ${rr} ${rr} 0 1 0 ${x0} ${y} Z`;
}

/** `count` circular windows evenly spaced on a ring of radius `ring`. */
export function ringOfHoles(count: number, ring: number, r: number, offsetDeg = 0) {
  return Array.from({ length: count }, (_, i) => {
    const a = ((i / count) * 360 + offsetDeg) * (Math.PI / 180);
    return circlePath(ring * Math.cos(a), ring * Math.sin(a), r);
  }).join(" ");
}

/**
 * Starting rotation (degrees) for a driven gear so its teeth slot between the
 * driver's. `angle` is the direction from driver to driven centre, in degrees.
 */
export function meshPhase(driverTeeth: number, driverRotation: number, drivenTeeth: number, angle: number) {
  const ratio = driverTeeth / drivenTeeth;
  return -ratio * (driverRotation - angle) + angle + 180 - 180 / drivenTeeth;
}
