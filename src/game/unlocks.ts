/**
 * Progression (docs/game-design.md §5): milestones reveal blueprints, cash
 * buys them. Until a blueprint is revealed its build-menu slot is a
 * silhouette with a hint; nothing is ever lost or taken away.
 *
 * Only blueprints for pieces that exist so far are listed. The rest of the §5
 * table (chime, sideways gear, belt, lamp) joins as those pieces are built.
 */

/** What the machine has done so far, for milestones. */
export type Progress = {
  /** Gears in the machine (the starting gear counts). */
  gears: number;
  /** Full turns made by all gears, ever. */
  revolutions: number;
  /** Highest material tier any gear has reached. */
  topTier: number;
};

export type BlueprintId = "crankUpgrades" | "extendAxle" | "windmill" | "chime" | "lamp";

export type Blueprint = {
  id: BlueprintId;
  name: string;
  /** Shown on the silhouette before it's revealed. */
  hint: string;
  /** Shown once it's bought. */
  bought: string;
  price: number;
  reached: (p: Progress) => boolean;
  /** Not revealed until this blueprint is owned, so unlocks come in order. */
  after?: BlueprintId;
};

export const BLUEPRINTS: readonly Blueprint[] = [
  {
    id: "crankUpgrades",
    name: "Crank upgrades",
    hint: "Place 5 gears",
    bought: "Tap a crank to upgrade it",
    price: 150,
    reached: (p) => p.gears >= 5,
  },
  {
    id: "windmill",
    name: "Windmill",
    hint: "Turn gears 300 times",
    bought: "Windmill ready to build",
    price: 1500,
    reached: (p) => p.revolutions >= 300,
  },
  {
    id: "extendAxle",
    name: "Extend axle",
    hint: "Buy the windmill and place 10 gears",
    bought: "Tap a gear to extend its axle",
    price: 2500,
    reached: (p) => p.gears >= 10,
    after: "windmill",
  },
  {
    id: "chime",
    name: "Chime",
    hint: "Upgrade a gear to bronze",
    bought: "Tap a gear to mount a chime on its axle",
    price: 1200,
    reached: (p) => p.topTier >= 2,
  },
  {
    id: "lamp",
    name: "Lamp",
    hint: "Upgrade a gear to gold",
    bought: "Tap a gear to mount a lamp on its axle",
    price: 20000,
    reached: (p) => p.topTier >= 6,
  },
];

export const blueprint = (id: BlueprintId) => BLUEPRINTS.find((b) => b.id === id)!;

export type BlueprintState = "hidden" | "revealed" | "owned";

/**
 * Tracks which blueprints are revealed and owned. Revealing is one-way: once
 * a milestone is hit, the blueprint stays on offer.
 */
export class Unlocks {
  readonly revealed = new Set<BlueprintId>();
  readonly owned = new Set<BlueprintId>();

  /** Reveals every blueprint whose milestone is reached; returns the newly revealed ones. */
  update(p: Progress): Blueprint[] {
    const fresh = BLUEPRINTS.filter(
      (b) => !this.revealed.has(b.id) && (!b.after || this.owned.has(b.after)) && b.reached(p),
    );
    for (const b of fresh) this.revealed.add(b.id);
    return fresh;
  }

  state(id: BlueprintId): BlueprintState {
    return this.owned.has(id) ? "owned" : this.revealed.has(id) ? "revealed" : "hidden";
  }

  has(id: BlueprintId): boolean {
    return this.owned.has(id);
  }

  /** Buys a revealed blueprint if `cash` covers it; returns the price paid, or null. */
  buy(id: BlueprintId, cash: number): number | null {
    const b = blueprint(id);
    if (this.state(id) !== "revealed" || cash < b.price) return null;
    this.owned.add(id);
    return b.price;
  }
}
