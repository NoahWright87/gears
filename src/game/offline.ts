/**
 * Time away (idle progress). When you come back to the game, the machine has
 * kept running: batteries drained, windmills turned and gears earned for the
 * whole time, just as if the page had stayed open.
 */
import { BASE_SPEED, earnPerTurn } from "./economy";
import type { Solved } from "./model";
import { demand, steadySupply, stepPower, stored } from "./power";

/** Longest absence that counts. Beyond this the machine is assumed to have idled. */
export const MAX_AWAY_SEC = 7 * 24 * 3600;
/** Simulation steps for a catch-up, roughly, however long the absence. */
const MAX_STEPS = 3600;
/** Shortest step: fine enough for speeds easing up or down. */
const MIN_STEP_SEC = 0.25;
/** Gears turn BASE_SPEED degrees per frame at 1×, at 60 frames a second. */
const DEG_PER_SEC = BASE_SPEED * 60;

export type AwayResult = { cash: number; revolutions: number };

/**
 * Runs the machine forward `seconds`, updating batteries and network speeds
 * in place, and returns what its gears earned. Earnings follow the true
 * speed, as they do while playing.
 */
export function catchUp(s: Solved, energy: Map<number, number>, speeds: number[], seconds: number): AwayResult {
  const total = Math.min(Math.max(0, seconds), MAX_AWAY_SEC);
  if (total === 0) return { cash: 0, revolutions: 0 };
  const longStep = Math.max(MIN_STEP_SEC, total / MAX_STEPS);
  let cash = 0;
  let revolutions = 0;
  for (let t = 0; t < total; ) {
    // Step short around the moment a battery runs flat and while speeds
    // ease to where they're headed; long once everything is steady.
    let dt = Math.min(longStep, total - t);
    for (const net of s.networks) {
      const need = demand(s, net);
      const short = need - steadySupply(s, net);
      const have = stored(net, energy);
      if (short > 0 && have > 0) dt = Math.min(dt, Math.max(MIN_STEP_SEC, have / short));
      const target = need <= 0 ? 0 : short > 0 && have > 0 ? 1 : steadySupply(s, net) / need;
      if (Math.abs((speeds[net.id] ?? 0) - target) > 1e-3) dt = Math.min(dt, MIN_STEP_SEC);
    }
    t += dt;
    const before = [...speeds];
    stepPower(s, energy, speeds, dt);
    for (const g of s.list) {
      if (g.type !== "gear") continue;
      // Average of the step's start and end speed, so slowing down is counted fairly.
      const speed = ((before[g.network] ?? 0) + (speeds[g.network] ?? 0)) / 2;
      const turns = (Math.abs(g.ratio) * speed * DEG_PER_SEC * dt) / 360;
      revolutions += turns;
      cash += turns * earnPerTurn(g.teeth, g.z, g.tier);
    }
  }
  return { cash, revolutions };
}
