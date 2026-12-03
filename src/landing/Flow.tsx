import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { usePrefersReducedMotion } from "@noahwright/design";
import { gearPath, pitchRadius, ringOfHoles } from "../gear";

/* ---------- timing ---------- */

/**
 * Seconds since the element first became visible. Runs only while the element is
 * on screen; holds `still` when the viewer prefers reduced motion.
 */
function useSceneTime(ref: RefObject<Element>, still: number) {
  const reduced = usePrefersReducedMotion();
  const [t, setT] = useState(still);

  useEffect(() => {
    const el = ref.current;
    if (reduced || !el) {
      setT(still);
      return;
    }
    let raf = 0;
    let elapsed = still;
    let last: number | null = null;
    const tick = (now: number) => {
      if (last !== null) elapsed += Math.min(0.1, (now - last) / 1000);
      last = now;
      setT(elapsed);
      raf = requestAnimationFrame(tick);
    };
    const io = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(raf);
      last = null;
      if (entry.isIntersecting) raf = requestAnimationFrame(tick);
    });
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [ref, reduced, still]);

  return t;
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const easeInOut = (x: number) => (x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2);
/** 0 → 1 with a little overshoot, for "pop in". */
const easeBack = (x: number) => {
  const c = 1.9;
  return 1 + (c + 1) * (x - 1) ** 3 + c * (x - 1) ** 2;
};

/* ---------- shared bits ---------- */

const W = 200;
const H = 120;

function Scene({ children, sceneRef, label }: { children: ReactNode; sceneRef: RefObject<SVGSVGElement>; label: string }) {
  return (
    <svg ref={sceneRef} className="flow__scene" viewBox={`${-W / 2} ${-H / 2} ${W} ${H}`} role="img" aria-label={label}>
      {children}
    </svg>
  );
}

type GearProps = {
  teeth: number;
  module: number;
  x?: number;
  y?: number;
  rotate?: number;
  scale?: number;
  hole?: number;
  extra?: string;
  className?: string;
  fill?: string;
};

function Gear({ teeth, module, x = 0, y = 0, rotate = 0, scale = 1, hole, extra = "", className = "flow__gear", fill }: GearProps) {
  const d = gearPath({ teeth, module, holeRadius: hole ?? pitchRadius({ teeth, module }) * 0.28 }) + " " + extra;
  return (
    <g transform={`translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${scale.toFixed(3)}) rotate(${rotate.toFixed(2)})`}>
      <path className={className} d={d} fillRule="evenodd" style={fill ? { fill } : undefined} />
    </g>
  );
}

/* ---------- Build: gears pop in and roll off on a meshed conveyor ---------- */

function BuildScene() {
  const ref = useRef<SVGSVGElement>(null);
  const t = useSceneTime(ref, 0.9);
  const P = 1.5; // seconds per new gear
  const teeth = 12;
  const module = 3.4;
  const spacing = 2 * pitchRadius({ teeth, module });
  const x0 = -W / 2 + spacing * 0.9;

  const k = Math.floor(t / P);
  const f = t / P - k;
  const steps = k + easeInOut(clamp01((f - 0.45) / 0.55)); // pause, then slide one slot
  const spin = t * 70;

  const gears = [];
  for (let i = k; i >= Math.max(0, k - 5); i--) {
    const x = x0 + spacing * (steps - i);
    if (x - spacing > W / 2) break;
    const pop = i === k ? easeBack(clamp01(f / 0.35)) : 1;
    // Neighbouring gears turn in opposite directions with their teeth interlocked.
    const rotate = i % 2 === 0 ? spin : 180 - 180 / teeth - spin;
    gears.push(<Gear key={i} teeth={teeth} module={module} x={x} rotate={rotate} scale={pop} />);
  }
  return (
    <Scene sceneRef={ref} label="Gears appear one after another and slide away">
      {gears}
    </Scene>
  );
}

/* ---------- Earn: a spinning gear throwing off $ ---------- */

function EarnScene() {
  const ref = useRef<SVGSVGElement>(null);
  const t = useSceneTime(ref, 1.1);
  const P = 0.45;
  const life = 1.6;
  const k = Math.floor(t / P);

  const coins = [];
  for (let i = k; i > k - Math.ceil(life / P) - 1 && i >= 0; i--) {
    const age = t - i * P;
    if (age < 0 || age > life) continue;
    const p = age / life;
    // Deterministic scatter so the pattern varies without randomness.
    const x = ((i * 37) % 70) - 35;
    const y = -16 - p * 40;
    const opacity = p < 0.15 ? p / 0.15 : 1 - clamp01((p - 0.55) / 0.45);
    coins.push(
      <text key={i} className="flow__coin" x={x} y={y} opacity={opacity} fontSize={14 + (i % 3) * 3}>
        $
      </text>,
    );
  }
  return (
    <Scene sceneRef={ref} label="A spinning gear earning money">
      <Gear teeth={14} module={4} y={14} rotate={t * 60} />
      {coins}
    </Scene>
  );
}

/* ---------- Improve: one gear upgrading through styles ---------- */

const STAGES = 4;

function ImproveScene() {
  const ref = useRef<SVGSVGElement>(null);
  const t = useSceneTime(ref, 4.7);
  const P = 1.6;
  const k = Math.floor(t / P);
  const f = t / P - k;
  const stage = k % STAGES;
  // Squash out at the end of a stage, pop back in at the start of the next.
  const scale = f < 0.25 ? 0.6 + 0.4 * easeBack(f / 0.25) : f > 0.9 ? 1 - 0.4 * ((f - 0.9) / 0.1) : 1;
  const rotate = t * 50;

  const gear = [
    <Gear key="0" teeth={8} module={7} hole={0} rotate={rotate} scale={scale} className="flow__gear flow__gear--plain" />,
    <Gear key="1" teeth={10} module={6} hole={8} rotate={rotate} scale={scale} />,
    <Gear
      key="2"
      teeth={14}
      module={4.4}
      hole={6}
      rotate={rotate}
      scale={scale}
      extra={ringOfHoles(6, 17, 5)}
      className="flow__gear flow__gear--purple"
    />,
    <Gear
      key="3"
      teeth={18}
      module={3.6}
      hole={5}
      rotate={rotate}
      scale={scale}
      extra={ringOfHoles(8, 19, 4.2) + " " + ringOfHoles(8, 11, 2.2, 22.5)}
      className="flow__gear flow__gear--fancy"
    />,
  ][stage];

  const sparkles =
    stage === STAGES - 1
      ? [
          [-50, -30],
          [52, -22],
          [44, 34],
          [-46, 30],
        ].map(([x, y], i) => {
          const s = Math.max(0, Math.sin((t * 3 + i * 1.7) % (2 * Math.PI)));
          return (
            <path
              key={i}
              className="flow__sparkle"
              transform={`translate(${x} ${y}) scale(${(s * 1.1).toFixed(2)})`}
              d="M0 -7 L1.6 -1.6 L7 0 L1.6 1.6 L0 7 L-1.6 1.6 L-7 0 L-1.6 -1.6 Z"
            />
          );
        })
      : null;

  return (
    <Scene sceneRef={ref} label="A plain gear upgrading into fancier gears">
      <defs>
        <linearGradient id="flow-fancy" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--gears-accent)" />
          <stop offset="0.5" stopColor="var(--gears-orange)" />
          <stop offset="1" stopColor="var(--secondary)" />
        </linearGradient>
      </defs>
      {gear}
      {sparkles}
    </Scene>
  );
}

/* ---------- Expand: zoom out as ever-bigger gears join ---------- */

function ExpandScene() {
  const ref = useRef<SVGSVGElement>(null);
  const t = useSceneTime(ref, 0.8);
  const P = 1.9;
  const g = 1.55; // each new gear is this much bigger
  const R0 = 24; // on-screen pitch radius of the current gear
  const teeth = 16;

  const k = Math.floor(t / P);
  const f = t / P - k;
  const L = k + easeInOut(clamp01((f - 0.4) / 0.6)); // continuous zoom level

  // Gears sit in a row, each touching the last. In screen space everything is a
  // function of (n - L), so the zoom loops forever without growing numbers.
  const K = (R0 * (1 + g)) / (g - 1);
  const shift = (R0 * (1 + g)) / 2;

  const gears = [];
  for (let n = k + 1; n >= k - 8 && n >= 0; n--) {
    const u = n - L;
    const r = R0 * g ** u;
    if (r < 0.6) break;
    const x = K * (g ** u - 1) - shift;
    const pop = n === k + 1 ? easeBack(clamp01(f / 0.3)) : 1;
    const dir = n % 2 === 0 ? 1 : -1;
    gears.push(
      <Gear
        key={n}
        teeth={teeth}
        module={(2 * r) / teeth}
        x={x}
        y={8}
        scale={pop}
        rotate={(dir * t * 90) / g ** (n - k)}
      />,
    );
  }
  return (
    <Scene sceneRef={ref} label="Zooming out as bigger and bigger gears are added">
      {gears}
    </Scene>
  );
}

/* ---------- the loop ---------- */

function Block({ label, children }: { label: string; children: ReactNode }) {
  return (
    <figure className="flow__block">
      {children}
      <figcaption className="flow__label">{label}</figcaption>
    </figure>
  );
}

function Arrow({ dir }: { dir: "right" | "down" | "left" | "up" }) {
  const rot = { right: 0, down: 90, left: 180, up: 270 }[dir];
  return (
    <div className={`flow__arrow flow__arrow--${dir}`} aria-hidden="true">
      <svg viewBox="-20 -10 40 20" style={{ transform: `rotate(${rot}deg)` }}>
        <path className="flow__arrow-line" d="M -16 0 H 12" />
        <path className="flow__arrow-head" d="M 6 -6 L 14 0 L 6 6" />
      </svg>
    </div>
  );
}

/** Build → Earn → Improve → Expand → back to Build, laid out as a clockwise loop. */
export function Flow() {
  return (
    <div className="flow">
      <Block label="Build">
        <BuildScene />
      </Block>
      <Arrow dir="right" />
      <Block label="Earn">
        <EarnScene />
      </Block>

      <Arrow dir="up" />
      <div />
      <Arrow dir="down" />

      <Block label="Expand">
        <ExpandScene />
      </Block>
      <Arrow dir="left" />
      <Block label="Improve">
        <ImproveScene />
      </Block>
    </div>
  );
}
