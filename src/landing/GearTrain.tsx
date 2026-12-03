import type { CSSProperties } from "react";
import { gearPath, meshPhase, pitchRadius } from "../gear";

const MODULE = 6;
/** Seconds for one tooth to pass the mesh point; every gear shares it. */
const SECONDS_PER_TOOTH = 0.55;

type Spec = { teeth: number; color: string; hole: number };

/** Driver first; each later gear meshes with the one before it at `angle` degrees. */
const TRAIN: (Spec & { angle: number })[] = [
  { teeth: 18, color: "var(--gears-orange)", hole: 12, angle: 0 },
  { teeth: 11, color: "var(--secondary)", hole: 7, angle: -38 },
  { teeth: 14, color: "var(--gears-orange)", hole: 9, angle: 62 },
];

type Placed = Spec & { x: number; y: number; phase: number; dir: 1 | -1 };

function layout(): Placed[] {
  const placed: Placed[] = [];
  TRAIN.forEach((g, i) => {
    if (i === 0) {
      placed.push({ ...g, x: 0, y: 0, phase: 0, dir: 1 });
      return;
    }
    const prev = placed[i - 1];
    const d = pitchRadius({ teeth: prev.teeth, module: MODULE }) + pitchRadius({ teeth: g.teeth, module: MODULE });
    const rad = (g.angle * Math.PI) / 180;
    placed.push({
      ...g,
      x: prev.x + d * Math.cos(rad),
      y: prev.y + d * Math.sin(rad),
      phase: meshPhase(prev.teeth, prev.phase, g.teeth, g.angle),
      dir: prev.dir === 1 ? -1 : 1,
    });
  });
  return placed;
}

const GEARS = layout();

/** Three meshed gears turning together: the hero illustration. */
export function GearTrain() {
  return (
    <svg className="gear-train" viewBox="-80 -150 290 250" role="img" aria-label="Three meshed gears turning together">
      {GEARS.map((g) => (
        <g key={g.teeth} transform={`translate(${g.x.toFixed(2)} ${g.y.toFixed(2)})`}>
          <g
            className="gear-train__gear"
            style={
              {
                "--phase": `${g.phase}deg`,
                "--turn": `${g.dir * 360}deg`,
                "--duration": `${g.teeth * SECONDS_PER_TOOTH}s`,
                "--gear-color": g.color,
              } as CSSProperties
            }
          >
            <path d={gearPath({ teeth: g.teeth, module: MODULE, holeRadius: g.hole })} fillRule="evenodd" />
            <circle r={g.hole + 5} className="gear-train__hub" />
          </g>
        </g>
      ))}
    </svg>
  );
}
