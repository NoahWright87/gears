/**
 * The game page: camera, input, rendering, the piece popover and the
 * animation loop. Geometry and placement rules live in model.ts and
 * placement.ts; cash numbers in economy.ts; power in power.ts.
 */
import "../game-chrome";
import { BASE_SPEED, earnPerTurn, rpm, upgradeCost } from "./economy";
import { MIN_TEETH, START_TEETH, gearCost, gearOutline } from "./geometry";
import { MATERIALS, material } from "./materials";
import {
  gearAt,
  initialPhases,
  isMount,
  pieceHeight,
  solve,
  topLayer,
  type CrankPiece,
  type Piece,
  type Solved,
  type SolvedGear,
} from "./model";
import { applyPlacement, canExtendAxle, findPlacement, mountSpot, type Candidate } from "./placement";
import { MIN_STRIKE_GAP, Sound, noteIndex, noteName } from "./sound";
import {
  CRANK_TEETH,
  carrySpeeds,
  crankCapacity,
  crankCost,
  crankTapEnergy,
  crankUpgradeCost,
  demand,
  gearDraw,
  stepPower,
  steadySupply,
  stored,
  visualSpeed,
  MOUNT_DRAW,
  WINDMILL_TEETH,
  windmillOutput,
  windmillUpgradeCost,
} from "./power";
import { Unlocks, blueprint, type BlueprintId } from "./unlocks";
import { catchUp } from "./offline";
import { SAVE_KEY, blueprintsFor, decodeShare, deserialize, encodeShare, serialize } from "./save";

// --- Tuning ---------------------------------------------------------------

const STARTING_SCORE = 500;
/** How often the game saves itself, besides when the page is hidden. */
const AUTOSAVE_MS = 5000;
/** Building a windmill: base × growth^(windmills already built). */
const WINDMILL_BASE_COST = 500;
const WINDMILL_COST_GROWTH = 3;
/** How long a toast message stays up. */
const TOAST_MS = 3000;
/** Price of the first chime and lamp; each one after costs MOUNT_COST_GROWTH times more. */
const MOUNT_BASE_COST = { chime: 300, lamp: 3000 } as const;
const MOUNT_COST_GROWTH = 1.25;
/** How fast a lamp's flash fades, per second. */
const LAMP_FADE = 2.5;

/** How much smaller each layer below the focus looks (and larger above), for depth and parallax. */
const LAYER_DEPTH = 0.08;
/** Layers drawn above the focus; higher ones are hidden so they don't cloud the view. */
const LAYERS_SHOWN_ABOVE = 2;

const MIN_ZOOM = 0.05;
const MAX_ZOOM = 4;
/** Screen pixels a press must move before it counts as a drag rather than a tap. */
const DRAG_THRESHOLD = 5;
/** Touch previews sit this far above the finger so it doesn't hide them. */
const TOUCH_LIFT_PX = 48;
/** World spacing of the background dots. */
const GRID = 24;

// --- DOM ------------------------------------------------------------------

const SVG_NS = "http://www.w3.org/2000/svg";
const byId = <T extends Element = HTMLElement>(id: string) => document.getElementById(id) as unknown as T;

const svg = byId<SVGSVGElement>("gearSVG");
const defs = byId<SVGDefsElement>("materialDefs");
const cameraGroup = byId<SVGGElement>("cameraGroup");
const gearContainer = byId<SVGGElement>("gearContainer");
const effectContainer = byId<SVGGElement>("effectContainer");
const previewGroup = byId<SVGGElement>("previewGroup");
const previewGear = byId<SVGPathElement>("previewGear");
const previewCenter = byId<SVGCircleElement>("previewCenter");
const previewText = byId<SVGTextElement>("previewText");
const scoreEl = byId("canvasScore");
const layerDisplay = byId("layerDisplay");
const layerUpBtn = byId("layerUpBtn");
const layerDownBtn = byId("layerDownBtn");
const modeHint = byId("modeHint");
const modeHintText = byId("modeHintText");
const modeHintCancel = byId("modeHintCancel");
const fitBtn = byId("fitBtn");
const buildItems = [...document.querySelectorAll<HTMLButtonElement>(".build-item")];
const popover = byId("gearPopover");
const popSwatch = byId("popSwatch");
const popTitle = byId("popTitle");
const popClose = byId("popClose");
const popStats = byId("popStats");
const popActions = byId("popActions");
const popMaxed = byId("popMaxed");
const powerEl = byId("powerValue");
const crankCostEl = byId("crankCost");
const toastEl = byId("toast");
const muteBtn = byId<HTMLButtonElement>("muteBtn");
const volumeEl = byId<HTMLInputElement>("volume");
const shareBtn = byId<HTMLButtonElement>("shareBtn");
const viewerBar = byId("viewerBar");
const copyMachineBtn = byId<HTMLButtonElement>("copyMachineBtn");

// --- State ----------------------------------------------------------------

/** The opening machine: a hand crank turning one gear. */
const pieces: Piece[] = [
  { id: 0, type: "crank", teeth: CRANK_TEETH, z: 0, tier: 0, attach: { kind: "free", x: -50, y: 0 }, tapLevel: 0, batteryLevel: 0 },
  { id: 1, type: "gear", teeth: START_TEETH, z: 0, tier: 0, attach: { kind: "mesh", parent: 0, angle: 0 } },
];
let nextId = 2;
let solved: Solved = solve(pieces);
/** Current rotation of each gear, in degrees. */
let angles = initialPhases(solved);
/** Degrees turned (at true speed) since the gear last paid out. */
const turned = new Map<number, number>();
/** Energy in each crank's battery. The first starts half full so the machine is moving. */
const energy = new Map<number, number>([[0, crankCapacity(0) / 2]]);
/** Each network's current speed, × base, indexed by network id. Eases toward its target. */
let speeds: number[] = [];

let score = STARTING_SCORE;
/** Milestones reached and blueprints bought (§5). */
const unlocks = new Unlocks();
/** Full turns made by every gear so far, for milestones. */
let revolutions = 0;
const sound = new Sound();
/** What the build menu will place. */
let buildPiece: Piece["type"] = "gear";
/** Piece whose popover is open. */
let selectedId: number | null = null;
/** Gear under the mouse. */
let hoveredId: number | null = null;
/** The layer in focus: the only one you can tap or build on. */
let viewLayer = 0;
/** Gear whose axle is being extended (§3), or null when building normally. */
let extendFrom: number | null = null;
/** Looking at someone's shared machine: watch only, nothing is built or saved. */
let viewOnly = false;

/** Screen-space camera: screen = world * zoom + (x, y). */
const cam = { x: 0, y: 0, zoom: 1 };

// --- Helpers --------------------------------------------------------------

function formatScore(value: number) {
  const n = Math.floor(value);
  return n >= 1e9 ? n.toExponential(2).replace("+", "") : n.toLocaleString();
}

function addScore(amount: number) {
  score += amount;
  scoreEl.textContent = formatScore(score);
  updateButtons();
}

function spawnFloatingText(x: number, y: number, text: string, isCost = false, extra = "") {
  const el = document.createElementNS(SVG_NS, "text");
  el.setAttribute("x", String(x));
  el.setAttribute("y", String(y));
  el.setAttribute("font-size", (20 / cam.zoom).toFixed(2));
  el.setAttribute("class", `floating-score${isCost ? " cost" : ""}${extra ? ` ${extra}` : ""}`);
  el.textContent = text;
  effectContainer.appendChild(el);
  setTimeout(() => el.remove(), 2500);
}

/** Fill for a material tier: its texture pattern if it has one, else its flat color. */
function materialPaint(t: number): string {
  const m = material(t);
  if (!m.texture) return m.fill;
  const id = `mat-${m.id}`;
  if (!document.getElementById(id)) {
    const pattern = document.createElementNS(SVG_NS, "pattern");
    pattern.id = id;
    pattern.setAttribute("patternUnits", "userSpaceOnUse");
    pattern.setAttribute("width", String(m.texture.size));
    pattern.setAttribute("height", String(m.texture.size));
    const image = document.createElementNS(SVG_NS, "image");
    image.setAttribute("href", m.texture.href);
    image.setAttribute("width", String(m.texture.size));
    image.setAttribute("height", String(m.texture.size));
    image.setAttribute("preserveAspectRatio", "xMidYMid slice");
    pattern.appendChild(image);
    defs.appendChild(pattern);
  }
  return `url(#${id})`;
}

function crankPiece(id: number): CrankPiece | undefined {
  const p = pieces.find((q) => q.id === id);
  return p?.type === "crank" ? p : undefined;
}

const cranksBuilt = () => pieces.filter((p) => p.type === "crank").length;
const windmillsBuilt = () => pieces.filter((p) => p.type === "windmill").length;
const mountCost = (type: "chime" | "lamp") =>
  Math.ceil(MOUNT_BASE_COST[type] * MOUNT_COST_GROWTH ** pieces.filter((p) => p.type === type).length);
const windmillCost = () => Math.ceil(WINDMILL_BASE_COST * WINDMILL_COST_GROWTH ** windmillsBuilt());

/** Messages waiting their turn, so one never hides another. */
const toasts: string[] = [];
let toastTimer = 0;
function toast(text: string) {
  if (toasts.includes(text) || (toastTimer !== 0 && toastEl.textContent === text)) return;
  toasts.push(text);
  if (toastTimer === 0) nextToast();
}
function nextToast() {
  const text = toasts.shift();
  if (text === undefined) {
    toastEl.hidden = true;
    toastTimer = 0;
    return;
  }
  toastEl.textContent = text;
  toastEl.hidden = false;
  toastTimer = window.setTimeout(nextToast, TOAST_MS);
}

/** Reveals any blueprints whose milestones have just been reached. */
function checkMilestones() {
  let topTier = 0;
  for (const p of pieces) if (p.type === "gear") topTier = Math.max(topTier, p.tier);
  const fresh = unlocks.update({ gears: pieces.filter((p) => p.type === "gear").length, revolutions, topTier });
  if (!fresh.length) return;
  toast(`New blueprint: ${fresh.map((b) => b.name).join(", ")}`);
  updateButtons();
}

/** A tap on a blueprint in the build menu: say what it needs, or buy it. */
function blueprintTap(id: BlueprintId) {
  const b = blueprint(id);
  const state = unlocks.state(id);
  if (state === "hidden") return toast(`Locked: ${b.hint.toLowerCase()} to reveal this blueprint.`);
  if (state === "owned") return;
  const paid = unlocks.buy(id, score);
  if (paid === null) return toast(`${b.name} blueprint: ${formatScore(b.price)} pts`);
  addScore(-paid);
  toast(`${b.name} unlocked. ${b.bought}.`);
  updateButtons();
}

/** Re-solves after the machine changed, keeping network speeds steady. */
function setSolved(next: Solved) {
  speeds = carrySpeeds(solved, next, speeds);
  solved = next;
}

// --- Camera ---------------------------------------------------------------

function applyCamera() {
  closePopover();
  cameraGroup.setAttribute("transform", `translate(${cam.x.toFixed(2)} ${cam.y.toFixed(2)}) scale(${cam.zoom})`);
  updateParallax();
  // Keep the dot grid in world space; thin it out when zoomed far out.
  let spacing = GRID * cam.zoom;
  while (spacing < 12) spacing *= 2;
  svg.style.backgroundSize = `${spacing}px ${spacing}px`;
  svg.style.backgroundPosition = `${cam.x}px ${cam.y}px`;
}

function screenPoint(clientX: number, clientY: number) {
  const r = svg.getBoundingClientRect();
  return { x: clientX - r.left, y: clientY - r.top };
}

function toWorld(sx: number, sy: number) {
  return { x: (sx - cam.x) / cam.zoom, y: (sy - cam.y) / cam.zoom };
}

function zoomAt(sx: number, sy: number, factor: number) {
  const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, cam.zoom * factor));
  const w = toWorld(sx, sy);
  cam.zoom = zoom;
  cam.x = sx - w.x * zoom;
  cam.y = sy - w.y * zoom;
  applyCamera();
}

function panBy(dx: number, dy: number) {
  cam.x += dx;
  cam.y += dy;
  applyCamera();
}

/** Frame every gear on screen. */
function fitView() {
  const w = svg.clientWidth;
  const h = svg.clientHeight;
  if (!w || !h) return;
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const g of solved.list) {
    minX = Math.min(minX, g.x - g.rOuter);
    minY = Math.min(minY, g.y - g.rOuter);
    maxX = Math.max(maxX, g.x + g.rOuter);
    maxY = Math.max(maxY, g.y + g.rOuter);
  }
  const pad = 48;
  // Leave room for a few more gears around a small machine.
  const spanX = Math.max(maxX - minX, 360);
  const spanY = Math.max(maxY - minY, 360);
  const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.min((w - 2 * pad) / spanX, (h - 2 * pad) / spanY)));
  cam.zoom = zoom;
  cam.x = w / 2 - ((minX + maxX) / 2) * zoom;
  cam.y = h / 2 - ((minY + maxY) / 2) * zoom;
  applyCamera();
}

let lastSize = { w: 0, h: 0 };
function handleResize() {
  const w = svg.clientWidth;
  const h = svg.clientHeight;
  if (!w || !h) return;
  svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
  // Keep whatever was in the middle of the screen in the middle.
  if (lastSize.w) panBy((w - lastSize.w) / 2, (h - lastSize.h) / 2);
  lastSize = { w, h };
}

// --- Rendering ------------------------------------------------------------

/** Each piece's outer group (positioned, never rotated). */
const gearEls = new Map<number, SVGGElement>();
/** The parts of each piece that turn with it. */
const spinEls = new Map<number, SVGGElement[]>();
/** Battery gauges on cranks. */
const batteryEls = new Map<number, { arc: SVGPathElement; r: number; shown: number }>();

function svgEl<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

const spinTransform = (id: number) => `rotate(${(angles.get(id) ?? 0).toFixed(2)})`;

/** An arc from 12 o'clock, clockwise, covering fraction f of a circle of radius r. */
function arcPath(r: number, f: number) {
  if (f <= 0) return "";
  if (f >= 0.999) return `M 0 ${-r} A ${r} ${r} 0 1 1 0 ${r} A ${r} ${r} 0 1 1 0 ${-r}`;
  const a = f * 2 * Math.PI - Math.PI / 2;
  return `M 0 ${-r} A ${r} ${r} 0 ${f > 0.5 ? 1 : 0} 1 ${(r * Math.cos(a)).toFixed(2)} ${(r * Math.sin(a)).toFixed(2)}`;
}

/** Rebuilds the piece elements. Call after the machine or the viewed layer changes. */
function render() {
  gearContainer.replaceChildren();
  gearEls.clear();
  spinEls.clear();
  batteryEls.clear();
  mountEls.clear();
  layerGroups.clear();
  const maxShown = viewLayer + LAYERS_SHOWN_ABOVE;
  // Make the layer groups bottom to top first, since tall pieces draw into several.
  for (let z = 0; z <= Math.min(maxShown, topLayer(pieces) + 2); z++) layerGroup(z);
  const visible = solved.list.filter((g) => g.z <= maxShown).sort((a, b) => a.z - b.z);
  for (const g of visible) {
    const group = svgEl("g", { transform: `translate(${g.x.toFixed(2)} ${g.y.toFixed(2)})` });
    let cls = "gear-group";
    if (g.type !== "gear") cls += ` ${g.type}`;
    if (g.id === selectedId) cls += " is-selected";
    if (g.id === hoveredId) cls += " is-hovered";
    group.setAttribute("class", cls);

    const spin = svgEl("g", { transform: spinTransform(g.id) });
    if (!isMount(g)) {
      const path = svgEl("path", { d: gearOutline(g.teeth, g.z), "fill-rule": "evenodd", class: "gear-path" });
      if (g.type === "gear") paintGear(path, g.tier);
      spin.appendChild(path);
    }
    group.appendChild(spin);
    const spins = [spin];

    if (g.type === "crank") {
      // Battery gauge (stays upright), then the handle on top (turns).
      const r = g.rRoot * 0.62;
      const width = g.module * 1.3;
      group.appendChild(svgEl("circle", { r, class: "crank-battery-track", "stroke-width": width }));
      const arc = svgEl("path", { class: "crank-battery", "stroke-width": width });
      group.appendChild(arc);
      batteryEls.set(g.id, { arc, r, shown: -1 });
      const handle = svgEl("g", { transform: spinTransform(g.id), class: "crank-handle" });
      const reach = g.rRoot * 0.78;
      handle.appendChild(svgEl("line", { x1: 0, y1: 0, x2: reach, y2: 0, "stroke-width": g.module * 1.1 }));
      handle.appendChild(svgEl("circle", { r: g.module * 0.9 }));
      handle.appendChild(svgEl("circle", { cx: reach, r: g.module * 1.3, class: "crank-knob" }));
      group.appendChild(handle);
      spins.push(handle);
    }

    if (g.type === "windmill") {
      group.appendChild(svgEl("circle", { r: g.rRoot * 0.35, class: "windmill-hub" }));
      spins.push(...drawWindmillUpper(g, maxShown));
    }
    if (isMount(g)) drawMount(g, group, spin);

    // A machine sits right on its gear's axle cap, so it's drawn with that
    // gear's layer: it reads as part of the gear instead of a faint ghost.
    layerGroup(isMount(g) ? g.z - 1 : g.z).appendChild(group);
    gearEls.set(g.id, group);
    spinEls.set(g.id, spins);
  }
  updateParallax();
  updateBatteries();
}

/**
 * A windmill's tower (on the layer above its gear) and its sails (two layers
 * up). They sit in those layers' groups so they get the same depth effects.
 * Returns the sails, which turn with the gear.
 */
function drawWindmillUpper(g: SolvedGear, maxShown: number): SVGGElement[] {
  const at = `translate(${g.x.toFixed(2)} ${g.y.toFixed(2)})`;
  if (g.z + 1 <= maxShown) {
    const tower = svgEl("g", { transform: at, class: "windmill-upper" });
    const w = g.rRoot * 0.5;
    tower.appendChild(svgEl("rect", { x: -w / 2, y: -w / 2, width: w, height: w, rx: w * 0.15, class: "windmill-tower" }));
    layerGroup(g.z + 1).appendChild(tower);
  }
  if (g.z + 2 > maxShown) return [];
  const outer = svgEl("g", { transform: at, class: "windmill-upper" });
  const sails = svgEl("g", { transform: spinTransform(g.id), class: "windmill-sails" });
  const len = g.rOuter * 0.98;
  const wide = len * 0.24;
  for (let i = 0; i < 4; i++) {
    const blade = svgEl("path", {
      d: `M ${len * 0.12} ${-wide * 0.15} L ${len} ${-wide} L ${len} ${wide * 0.1} L ${len * 0.12} ${wide * 0.15} Z`,
      transform: `rotate(${i * 90})`,
    });
    sails.appendChild(blade);
  }
  sails.appendChild(svgEl("circle", { r: g.module * 1.2 }));
  outer.appendChild(sails);
  layerGroup(g.z + 2).appendChild(outer);
  return [sails];
}

/** Chimes and lamps: what reacts when they come round. */
const mountEls = new Map<number, { ripple?: SVGCircleElement; glow?: SVGCircleElement; flash: number }>();
/** Degrees each mount has turned on screen since it last struck, and when it last struck. */
const mountTurn = new Map<number, { deg: number; last: number }>();

/** The gear a mount sits on. */
const mountBase = (g: SolvedGear) => solved.byId.get(g.attach.kind === "axle" ? g.attach.parent : g.id)!;

/**
 * A chime is a small bell with a striker arm that turns with the axle; a lamp
 * is a glass bulb with a shutter that turns, plus a glow in the color of the
 * gear's material.
 */
function drawMount(g: SolvedGear, group: SVGGElement, spin: SVGGElement) {
  const r = g.rOuter;
  if (g.type === "chime") {
    group.insertBefore(svgEl("circle", { r: r * 0.75, class: "chime-bell" }), spin);
    group.insertBefore(svgEl("circle", { r: r * 0.45, class: "chime-bell-inner" }), spin);
    spin.appendChild(svgEl("line", { x1: 0, y1: 0, x2: r * 0.95, y2: 0, class: "chime-arm", "stroke-width": g.module * 0.7 }));
    spin.appendChild(svgEl("circle", { cx: r * 0.95, r: g.module * 0.8, class: "chime-striker" }));
    spin.appendChild(svgEl("circle", { r: g.module * 0.7, class: "chime-striker" }));
    const ripple = svgEl("circle", { r: r * 0.75, class: "chime-ripple" });
    group.appendChild(ripple);
    mountEls.set(g.id, { ripple, flash: 0 });
  } else {
    const color = material(mountBase(g).tier).fill;
    const glow = svgEl("circle", { r: r * 1.6, class: "lamp-glow", fill: color, opacity: 0 });
    group.insertBefore(glow, spin);
    group.insertBefore(svgEl("circle", { r: r * 0.8, class: "lamp-bulb", fill: color }), spin);
    spin.appendChild(svgEl("path", { d: `M 0 0 L ${r * 0.8} 0 A ${r * 0.8} ${r * 0.8} 0 0 1 0 ${r * 0.8} Z`, class: "lamp-shutter" }));
    mountEls.set(g.id, { glow, flash: 0 });
  }
}

/** A mount came round: ring or flash. */
function strike(g: SolvedGear) {
  const el = mountEls.get(g.id);
  if (g.type === "chime") {
    // Quieter when it's on a layer you aren't looking at, like a distant clock.
    sound.chime(noteIndex(mountBase(g).teeth), g.z - 1 === viewLayer || g.z === viewLayer ? 1 : 0.5);
    if (el?.ripple) {
      el.ripple.classList.remove("is-ringing");
      void el.ripple.getBoundingClientRect(); // restart the animation
      el.ripple.classList.add("is-ringing");
    }
  } else if (el) {
    el.flash = 1;
  }
}

/** One group per layer, so each layer can be dimmed, blurred and shifted as a whole. */
const layerGroups = new Map<number, SVGGElement>();

function layerGroup(z: number) {
  let el = layerGroups.get(z);
  if (!el) {
    const d = viewLayer - z;
    const cls =
      d === 0 ? `layer-group is-focus${z > 0 ? " is-raised" : ""}` : d > 0 ? `layer-group is-below below-${Math.min(d, 3)}` : `layer-group is-above above-${Math.min(-d, 2)}`;
    el = svgEl("g", { class: cls, "data-z": z });
    layerGroups.set(z, el);
    // Layers are created in ascending order, so later (higher) ones draw on top.
    gearContainer.appendChild(el);
  }
  return el;
}

/**
 * Lower layers look smaller and drift toward the middle of the screen, higher
 * ones larger and away from it. Panning then moves lower layers less than the
 * focus: parallax, which is most of what makes the machine feel deep.
 */
function updateParallax() {
  if (!layerGroups.size) return;
  const c = toWorld(svg.clientWidth / 2, svg.clientHeight / 2);
  for (const [z, el] of layerGroups) {
    const d = viewLayer - z;
    if (d === 0) {
      el.removeAttribute("transform");
      continue;
    }
    const k = d > 0 ? 1 / (1 + LAYER_DEPTH * d) : 1 + LAYER_DEPTH * -d;
    el.setAttribute("transform", `translate(${c.x.toFixed(2)} ${c.y.toFixed(2)}) scale(${k.toFixed(4)}) translate(${(-c.x).toFixed(2)} ${(-c.y).toFixed(2)})`);
  }
}

/** Redraws crank gauges whose charge has visibly changed. */
function updateBatteries() {
  for (const [id, b] of batteryEls) {
    const crank = crankPiece(id);
    if (!crank) continue;
    const f = Math.min(1, (energy.get(id) ?? 0) / crankCapacity(crank.batteryLevel));
    const shown = Math.round(f * 200) / 200;
    if (shown === b.shown) continue;
    b.shown = shown;
    b.arc.setAttribute("d", arcPath(b.r, shown));
    gearEls.get(id)?.classList.toggle("is-flat", shown === 0);
  }
}

function paintGear(path: SVGPathElement, tier: number) {
  path.style.fill = materialPaint(tier);
  path.style.stroke = material(tier).stroke;
}

/** Toggles a class on one gear's element without rebuilding everything. */
function markGear(id: number | null, cls: string, on: boolean) {
  if (id !== null) gearEls.get(id)?.classList.toggle(cls, on);
}

function setHovered(id: number | null) {
  if (id === hoveredId) return;
  markGear(hoveredId, "is-hovered", false);
  hoveredId = id;
  markGear(hoveredId, "is-hovered", true);
  svg.classList.toggle("over-gear", id !== null);
}

function updateButtons() {
  if (selectedId !== null) refreshPopover();

  const nextCrank = crankCost(cranksBuilt());
  crankCostEl.textContent = formatScore(nextCrank);
  for (const b of buildItems) {
    if (b.dataset.piece === "crank") b.classList.toggle("is-unaffordable", score < nextCrank);
    const bp = b.dataset.blueprint as BlueprintId | undefined;
    if (!bp) continue;
    const state = unlocks.state(bp);
    const info = blueprint(bp);
    const costEl = b.querySelector(".hud-btn__cost")!;
    b.classList.toggle("is-locked", state === "hidden");
    b.classList.toggle("is-blueprint", state === "revealed");
    if (state === "hidden") {
      b.dataset.tip = info.hint;
      b.setAttribute("aria-label", `Locked blueprint. ${info.hint}`);
      costEl.textContent = "?";
      b.classList.remove("is-unaffordable");
    } else if (state === "revealed") {
      b.dataset.tip = `${info.name} blueprint: buy to unlock`;
      b.setAttribute("aria-label", `Buy ${info.name} blueprint`);
      costEl.textContent = formatScore(info.price);
      b.classList.toggle("is-unaffordable", score < info.price);
    } else if (b.dataset.piece) {
      // Bought: it's an ordinary build item now.
      b.dataset.tip = "Windmill: steady power, no tapping";
      b.removeAttribute("aria-label");
      costEl.textContent = formatScore(windmillCost());
      b.classList.toggle("is-unaffordable", score < windmillCost());
    } else {
      // Bought features live in piece popovers, so the menu slot goes away.
      b.hidden = true;
    }
  }

  layerDisplay.textContent = `L${String(viewLayer).padStart(2, "0")}`;
  layerDownBtn.classList.toggle("disabled", viewLayer === 0);
  const atTop = viewLayer >= topLayer(pieces);
  layerUpBtn.classList.toggle("disabled", atTop);
  layerUpBtn.dataset.tip = atTop ? "Extend an axle to build higher" : "Up a layer";
}

// --- Placement ------------------------------------------------------------

function hidePreview() {
  previewGroup.style.opacity = "0";
}

/** Shows where a gear would go for this world point; returns the candidate or null. */
/** The spot the selected build piece would go for world point p, with its price. */
function candidateAt(p: { x: number; y: number }): Candidate | null {
  if (viewOnly) return null;
  if (extendFrom !== null) return findPlacement(solved, angles, p, viewLayer, { axleOf: extendFrom });
  if (buildPiece === "crank") {
    const c = findPlacement(solved, angles, p, viewLayer, { teeth: CRANK_TEETH, height: pieceHeight({ type: "crank" }) });
    return c && { ...c, cost: crankCost(cranksBuilt()) };
  }
  if (buildPiece === "windmill") {
    const c = findPlacement(solved, angles, p, viewLayer, { teeth: WINDMILL_TEETH, height: pieceHeight({ type: "windmill" }) });
    return c && { ...c, cost: windmillCost() };
  }
  return findPlacement(solved, angles, p, viewLayer);
}

function showPreviewAt(p: { x: number; y: number }): Candidate | null {
  const c = candidateAt(p);
  if (!c) {
    hidePreview();
    return null;
  }
  previewGear.setAttribute("d", gearOutline(c.teeth, c.z));
  previewGear.setAttribute("transform", `translate(${c.x} ${c.y}) rotate(${c.angle})`);
  const type = placingType();
  previewGear.style.fill = type === "crank" ? "var(--crank-fill)" : type === "windmill" ? "#a98b62" : materialPaint(0);
  previewGear.classList.toggle("error", score < c.cost);
  previewCenter.setAttribute("cx", String(c.x));
  previewCenter.setAttribute("cy", String(c.y));
  previewCenter.setAttribute("r", (4 / cam.zoom).toFixed(2));
  previewText.setAttribute("x", String(c.x));
  previewText.setAttribute("y", String(c.y - c.rOuter - 8 / cam.zoom));
  previewText.setAttribute("font-size", (14 / cam.zoom).toFixed(2));
  previewText.textContent = `${formatScore(c.cost)} pts`;
  previewGroup.style.opacity = "1";
  return c;
}

/** What a tap on empty space builds right now. */
const placingType = (): Piece["type"] => (extendFrom !== null ? "gear" : buildPiece);

function placeAt(p: { x: number; y: number }) {
  const c = candidateAt(p);
  if (!c) return;
  if (score < c.cost) {
    spawnFloatingText(c.x, c.y, "Too expensive!", true);
    return;
  }
  addScore(-c.cost);
  spawnFloatingText(c.x, c.y, `-${formatScore(c.cost)}`, true);

  const id = nextId++;
  const type = placingType();
  setSolved(applyPlacement(pieces, solved, angles, c, id, 0, type));
  if (extendFrom !== null) endExtend();
  if (type === "crank") energy.set(id, 0);
  if (type !== "gear") {
    // Generators are occasional; go back to building gears.
    selectBuildItem(buildItems.find((b) => b.dataset.piece === "gear")!);
  }
  render();
  updateButtons();
  checkMilestones();
}

// --- Piece popover --------------------------------------------------------

function swatch(el: HTMLElement, tier: number | "crank" | "windmill") {
  if (tier === "crank" || tier === "windmill") {
    el.style.background = tier === "crank" ? "var(--crank-fill)" : "#a98b62";
    return;
  }
  const m = material(tier);
  el.style.background = m.texture ? `center / cover url("${m.texture.href}")` : m.fill;
}

/** One stat in the popover, and one upgrade button. Built on open, refreshed in place. */
type Stat = { label: string; value: () => string };
type Action = {
  /** Button text, or null when there's nothing left to buy. */
  label: () => string | null;
  swatch?: () => number;
  cost: () => number | null;
  /** Shown before the price, e.g. "from " when the final price depends on size. */
  costPrefix?: string;
  run: () => void;
};
type PopoverSpec = { title: () => string; swatch: () => number | "crank" | "windmill"; stats: Stat[]; actions: Action[] };
let liveStats: Array<{ dd: HTMLElement; value: () => string }> = [];
let liveActions: Array<{ btn: HTMLButtonElement; text: HTMLElement; swatchEl?: HTMLElement; costEl: HTMLElement; a: Action }> = [];

function gearPopover(g: SolvedGear): PopoverSpec {
  const live = () => solved.byId.get(g.id) ?? g;
  const speed = () => speeds[live().network] ?? 0;
  return {
    title: () => `${material(live().tier).name} gear`,
    swatch: () => live().tier,
    stats: [
      { label: "Teeth", value: () => String(g.teeth) },
      { label: "Speed", value: () => (speed() > 0 ? `${rpm(live().ratio, speed()).toFixed(1)} rpm` : "Still") },
      { label: "Per turn", value: () => formatScore(earnPerTurn(g.teeth, g.z, live().tier)) },
      { label: "Draw", value: () => `${gearDraw(g.teeth, g.z, live().tier).toFixed(1)}/s` },
    ],
    actions: [
      {
        label: () => (upgradeCost(g.teeth, g.z, live().tier) === null ? null : `Upgrade to ${material(live().tier + 1).name}`),
        swatch: () => live().tier + 1,
        cost: () => upgradeCost(g.teeth, g.z, live().tier),
        run: () => upgradeGear(g.id),
      },
      {
        label: () => (unlocks.has("extendAxle") && canExtendAxle(solved, angles, g.id) ? "Extend axle ↑" : null),
        cost: () => gearCost(MIN_TEETH, g.z + 1),
        costPrefix: "from ",
        run: () => startExtend(g.id),
      },
      ...(["chime", "lamp"] as const).map(
        (type): Action => ({
          label: () => (unlocks.has(type) && mountSpot(solved, angles, g.id) ? `Mount ${type} ↑` : null),
          cost: () => mountCost(type),
          run: () => mountOn(g.id, type),
        }),
      ),
    ],
  };
}

function crankPopover(g: SolvedGear): PopoverSpec {
  const crank = crankPiece(g.id)!;
  const net = () => solved.networks[solved.byId.get(g.id)!.network];
  const cap = () => crankCapacity(crank.batteryLevel);
  return {
    title: () => "Hand crank",
    swatch: () => "crank",
    stats: [
      { label: "Battery", value: () => `${Math.floor(energy.get(g.id) ?? 0)}/${Math.round(cap())}` },
      { label: "Per tap", value: () => String(Math.round(crankTapEnergy(crank.tapLevel))) },
      { label: "Draw", value: () => `${demand(solved, net()).toFixed(1)}/s` },
      {
        label: "Runs",
        value: () => {
          const short = demand(solved, net()) - steadySupply(solved, net());
          if (short <= 0) return "On wind";
          const secs = stored(net(), energy) / short;
          return secs >= 1 ? formatDuration(secs) : "Tap it!";
        },
      },
    ],
    actions: [
      {
        label: () =>
          !unlocks.has("crankUpgrades") || crankUpgradeCost("tap", crank.tapLevel) === null
            ? null
            : `Stronger crank: ${Math.round(crankTapEnergy(crank.tapLevel + 1))}/tap`,
        cost: () => crankUpgradeCost("tap", crank.tapLevel),
        run: () => upgradeCrank(g.id, "tap"),
      },
      {
        label: () =>
          !unlocks.has("crankUpgrades") || crankUpgradeCost("battery", crank.batteryLevel) === null
            ? null
            : `Bigger battery: ${Math.round(crankCapacity(crank.batteryLevel + 1))}`,
        cost: () => crankUpgradeCost("battery", crank.batteryLevel),
        run: () => upgradeCrank(g.id, "battery"),
      },
    ],
  };
}

function windmillPopover(g: SolvedGear): PopoverSpec {
  const mill = () => pieces.find((p) => p.id === g.id) as Extract<Piece, { type: "windmill" }>;
  const net = () => solved.networks[solved.byId.get(g.id)!.network];
  return {
    title: () => "Windmill",
    swatch: () => "windmill",
    stats: [
      { label: "Output", value: () => `${windmillOutput(mill().level).toFixed(1)}/s` },
      { label: "Supply", value: () => `${steadySupply(solved, net()).toFixed(1)}/s` },
      { label: "Draw", value: () => `${demand(solved, net()).toFixed(1)}/s` },
      { label: "Speed", value: () => `${(speeds[net().id] ?? 0).toFixed(2)}×` },
    ],
    actions: [
      {
        label: () => (windmillUpgradeCost(mill().level) === null ? null : `Bigger sails: ${windmillOutput(mill().level + 1).toFixed(1)}/s`),
        cost: () => windmillUpgradeCost(mill().level),
        run: () => {
          const cost = windmillUpgradeCost(mill().level);
          if (cost === null || score < cost) return;
          mill().level++;
          const live = solved.byId.get(g.id);
          if (live?.type === "windmill") live.level = mill().level;
          spawnFloatingText(g.x, g.y, "Bigger sails");
          addScore(-cost);
        },
      },
    ],
  };
}

function mountPopover(g: SolvedGear): PopoverSpec {
  const base = () => mountBase(g);
  const isChime = g.type === "chime";
  return {
    title: () => (isChime ? "Chime" : "Lamp"),
    swatch: () => base().tier,
    stats: [
      isChime
        ? { label: "Note", value: () => noteName(noteIndex(base().teeth)) }
        : { label: "Color", value: () => material(base().tier).name },
      { label: "Speed", value: () => ((speeds[g.network] ?? 0) > 0 ? `${rpm(g.ratio, speeds[g.network]).toFixed(1)} rpm` : "Still") },
      { label: "Draw", value: () => `${MOUNT_DRAW.toFixed(1)}/s` },
    ],
    actions: [],
  };
}

function formatDuration(secs: number) {
  if (secs < 60) return `${Math.floor(secs)}s`;
  const m = Math.floor(secs / 60);
  return m < 60 ? `${m}m ${Math.floor(secs % 60)}s` : `${Math.floor(m / 60)}h ${m % 60}m`;
}

let popTitleFn: () => string = () => "";
let popSwatchFn: () => number | "crank" | "windmill" = () => 0;

function openPopover(id: number) {
  const g = solved.byId.get(id);
  if (!g) return;
  markGear(selectedId, "is-selected", false);
  selectedId = id;
  markGear(selectedId, "is-selected", true);
  hidePreview();

  const spec =
    g.type === "crank" ? crankPopover(g) : g.type === "windmill" ? windmillPopover(g) : isMount(g) ? mountPopover(g) : gearPopover(g);
  popTitleFn = spec.title;
  popSwatchFn = spec.swatch;
  popStats.replaceChildren();
  liveStats = spec.stats.map((st) => {
    const row = document.createElement("div");
    const dt = document.createElement("dt");
    dt.textContent = st.label;
    const dd = document.createElement("dd");
    row.append(dt, dd);
    popStats.appendChild(row);
    return { dd, value: st.value };
  });
  popActions.replaceChildren();
  liveActions = spec.actions.map((a) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "gear-popover__upgrade";
    const text = document.createElement("span");
    text.className = "gear-popover__upgrade-label";
    btn.appendChild(text);
    let swatchEl: HTMLElement | undefined;
    if (a.swatch) {
      swatchEl = document.createElement("span");
      swatchEl.className = "gear-popover__swatch";
      swatchEl.setAttribute("aria-hidden", "true");
      btn.appendChild(swatchEl);
    }
    const costEl = document.createElement("span");
    costEl.className = "gear-popover__cost";
    btn.appendChild(costEl);
    btn.addEventListener("click", () => {
      const cost = a.cost();
      if (cost === null || score < cost) return;
      a.run();
    });
    popActions.appendChild(btn);
    return { btn, text, swatchEl, costEl, a };
  });

  popover.hidden = false;
  refreshPopover();
  positionPopover();
}

function closePopover() {
  if (selectedId === null) return;
  markGear(selectedId, "is-selected", false);
  selectedId = null;
  popover.hidden = true;
}

function refreshPopover() {
  if (selectedId === null || !solved.byId.has(selectedId)) return closePopover();
  swatch(popSwatch, popSwatchFn());
  popTitle.textContent = popTitleFn();
  for (const st of liveStats) {
    const v = st.value();
    if (st.dd.textContent !== v) st.dd.textContent = v;
  }
  let anyLeft = false;
  for (const { btn, text, swatchEl, costEl, a } of liveActions) {
    const label = a.label();
    const cost = a.cost();
    btn.hidden = label === null || cost === null;
    if (btn.hidden) continue;
    anyLeft = true;
    text.textContent = label;
    if (swatchEl && a.swatch) swatch(swatchEl, a.swatch());
    costEl.textContent = (a.costPrefix ?? "") + formatScore(cost!);
    const short = score < cost!;
    btn.classList.toggle("disabled", short);
    btn.setAttribute("aria-disabled", String(short));
  }
  popMaxed.hidden = anyLeft;
}
/**
 * Puts the popover next to its gear without covering it: beside it if there's
 * room, else below or above, else wherever it fits best.
 */
function positionPopover() {
  const g = selectedId !== null ? solved.byId.get(selectedId) : undefined;
  if (!g) return;
  const area = popover.parentElement!.getBoundingClientRect();
  const board = svg.getBoundingClientRect();
  const cx = board.left - area.left + cam.x + g.x * cam.zoom;
  const cy = board.top - area.top + cam.y + g.y * cam.zoom;
  const r = g.rOuter * cam.zoom;
  const w = popover.offsetWidth;
  const h = popover.offsetHeight;
  const gap = 12;
  const clampX = (x: number) => Math.max(gap, Math.min(area.width - w - gap, x));
  const clampY = (y: number) => Math.max(gap, Math.min(area.height - h - gap, y));
  const spots = [
    { left: cx + r + gap, top: clampY(cy - h / 2) },
    { left: cx - r - gap - w, top: clampY(cy - h / 2) },
    { left: clampX(cx - w / 2), top: cy + r + gap },
    { left: clampX(cx - w / 2), top: cy - r - gap - h },
  ];
  const fits = (p: { left: number; top: number }) =>
    p.left >= gap && p.top >= gap && p.left + w <= area.width - gap && p.top + h <= area.height - gap;
  // Fall back to the edge of the play area farthest from the gear.
  const spot = spots.find(fits) ?? { left: clampX(cx - w / 2), top: cy > area.height / 2 ? gap : area.height - h - gap };
  popover.style.left = `${spot.left}px`;
  popover.style.top = `${spot.top}px`;
}

function upgradeGear(id: number) {
  const g = solved.byId.get(id);
  const piece = pieces.find((p) => p.id === id);
  if (!g || piece?.type !== "gear") return;
  const cost = upgradeCost(g.teeth, g.z, g.tier);
  if (cost === null || score < cost) return;
  piece.tier = g.tier = g.tier + 1;
  const path = gearEls.get(g.id)?.querySelector<SVGPathElement>(".gear-path");
  if (path) paintGear(path, g.tier);
  spawnFloatingText(g.x, g.y, material(g.tier).name);
  addScore(-cost);
  // A lamp on this axle takes the new color.
  for (const m of solved.list) {
    if (m.type === "lamp" && m.attach.kind === "axle" && m.attach.parent === id) render();
  }
  checkMilestones();
}

/** Puts a chime or lamp on a gear's axle. */
function mountOn(id: number, type: "chime" | "lamp") {
  const c = mountSpot(solved, angles, id);
  const cost = mountCost(type);
  if (!c || score < cost) return;
  addScore(-cost);
  const g = solved.byId.get(id)!;
  spawnFloatingText(g.x, g.y, `-${formatScore(cost)}`, true);
  closePopover();
  setSolved(applyPlacement(pieces, solved, angles, c, nextId++, 0, type));
  render();
  updateButtons();
}

function upgradeCrank(id: number, kind: "tap" | "battery") {
  const crank = crankPiece(id);
  const g = solved.byId.get(id);
  if (!crank || !g) return;
  const level = kind === "tap" ? crank.tapLevel : crank.batteryLevel;
  const cost = crankUpgradeCost(kind, level);
  if (cost === null || score < cost) return;
  if (kind === "tap") crank.tapLevel++;
  else crank.batteryLevel++;
  spawnFloatingText(g.x, g.y, kind === "tap" ? "Stronger!" : "Bigger battery");
  addScore(-cost);
  for (const b of batteryEls.values()) b.shown = -1;
  updateBatteries();
}

/**
 * Extend axle: focus the layer above the gear and let the pointer size a gear
 * on its axle. The next tap on the board places it; Esc or × cancels.
 */
function startExtend(id: number) {
  const g = solved.byId.get(id);
  if (!g) return;
  closePopover();
  extendFrom = id;
  setViewLayer(g.z + 1);
  modeHintText.textContent = "Extend axle: move out from the axle to size the gear, then tap to place.";
  modeHint.hidden = false;
  showPreviewAt({ x: g.x + g.rOuter * 0.6, y: g.y });
}

function endExtend() {
  if (extendFrom === null) return;
  extendFrom = null;
  modeHint.hidden = true;
  hidePreview();
}

modeHintCancel.addEventListener("click", endExtend);

/** A tap on a crank: charge its battery. */
function crankTap(id: number) {
  const crank = crankPiece(id);
  const g = solved.byId.get(id);
  if (!crank || !g) return;
  const cap = crankCapacity(crank.batteryLevel);
  const before = energy.get(id) ?? 0;
  const after = Math.min(cap, before + crankTapEnergy(crank.tapLevel));
  energy.set(id, after);
  if (after > before) spawnFloatingText(g.x, g.y - g.rOuter * 0.3, `+${Math.round(after - before)}`, false, "power");
  else spawnFloatingText(g.x, g.y - g.rOuter * 0.3, "Full", false, "power");
  updateBatteries();
  updateButtons();
}

popClose.addEventListener("click", closePopover);
window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    closePopover();
    endExtend();
  }
});

// --- Input ----------------------------------------------------------------

type Pointer = { x: number; y: number; startX: number; startY: number; type: string };
const pointers = new Map<number, Pointer>();
/** The pointer currently previewing a placement (mouse button or one finger). */
let placingId: number | null = null;
/** Set once a press turns into a pan or pinch, so lifting doesn't place. */
let gestureMoved = false;
/** Gear the current press started on: lifting without dragging opens its popover. */
let pressedGear: number | null = null;
let lastMouse: { x: number; y: number } | null = null;

function previewPoint(ptr: Pointer) {
  const lift = ptr.type === "mouse" ? 0 : TOUCH_LIFT_PX;
  return toWorld(ptr.x, ptr.y - lift);
}

function pinchState() {
  const [a, b] = [...pointers.values()];
  return { mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, dist: Math.hypot(a.x - b.x, a.y - b.y) };
}
let pinch: ReturnType<typeof pinchState> | null = null;

svg.addEventListener("pointerdown", (e) => {
  const s = screenPoint(e.clientX, e.clientY);
  pointers.set(e.pointerId, { ...s, startX: s.x, startY: s.y, type: e.pointerType });
  svg.setPointerCapture(e.pointerId);
  if (pointers.size === 1) {
    gestureMoved = e.pointerType === "mouse" && e.button !== 0; // right/middle drag only pans
    placingId = gestureMoved ? null : e.pointerId;
    pressedGear = gestureMoved || extendFrom !== null ? null : (gearAt(solved, toWorld(s.x, s.y), viewLayer)?.id ?? null);
    // A touch on a gear might be a tap to open it, so don't preview yet.
    if (e.pointerType !== "mouse" && placingId !== null && pressedGear === null && selectedId === null) {
      showPreviewAt(previewPoint(pointers.get(e.pointerId)!));
    }
  } else if (pointers.size === 2) {
    // A second finger: pan and pinch, never place.
    gestureMoved = true;
    placingId = null;
    pressedGear = null;
    hidePreview();
    pinch = pinchState();
  }
});

svg.addEventListener("pointermove", (e) => {
  const s = screenPoint(e.clientX, e.clientY);
  const ptr = pointers.get(e.pointerId);
  if (!ptr) {
    // Mouse hovering with no button down.
    if (e.pointerType === "mouse") {
      lastMouse = s;
      hoverAt(s);
    }
    return;
  }
  const dx = s.x - ptr.x;
  const dy = s.y - ptr.y;
  ptr.x = s.x;
  ptr.y = s.y;
  if (e.pointerType === "mouse") lastMouse = s;

  if (pointers.size >= 2 && pinch) {
    const next = pinchState();
    panBy(next.mx - pinch.mx, next.my - pinch.my);
    if (pinch.dist > 0) zoomAt(next.mx, next.my, next.dist / pinch.dist);
    pinch = next;
    return;
  }
  if (ptr.type === "mouse") {
    if (!gestureMoved && Math.hypot(s.x - ptr.startX, s.y - ptr.startY) > DRAG_THRESHOLD) {
      gestureMoved = true;
      placingId = null;
      hidePreview();
    }
    if (gestureMoved) panBy(dx, dy);
    return;
  }
  if (e.pointerId !== placingId) return;
  // Dragging away from a gear turns the press into placing a new one.
  if (pressedGear !== null || selectedId !== null) {
    if (Math.hypot(s.x - ptr.startX, s.y - ptr.startY) <= DRAG_THRESHOLD) return;
    pressedGear = null;
    closePopover();
  }
  showPreviewAt(previewPoint(ptr));
});

/** Mouse hover: highlight a gear under the pointer, or preview a placement. */
function hoverAt(s: { x: number; y: number }) {
  if (selectedId !== null) {
    setHovered(null);
    return;
  }
  const over = extendFrom === null ? gearAt(solved, toWorld(s.x, s.y), viewLayer) : undefined;
  setHovered(over?.id ?? null);
  if (over) hidePreview();
  else showPreviewAt(toWorld(s.x, s.y));
}

/** A press that didn't drag: open a gear, dismiss the popover, or build. */
function tap(ptr: Pointer) {
  if (extendFrom !== null) {
    placeAt(previewPoint(ptr));
    return;
  }
  if (pressedGear !== null) {
    if (solved.byId.get(pressedGear)?.type === "crank") {
      // Tapping a crank winds it; its popover stays open while you do.
      crankTap(pressedGear);
      if (pressedGear !== selectedId) openPopover(pressedGear);
      return;
    }
    if (pressedGear === selectedId) closePopover();
    else openPopover(pressedGear);
    return;
  }
  if (selectedId !== null) {
    closePopover();
    return;
  }
  placeAt(previewPoint(ptr));
}

function endPointer(e: PointerEvent, cancelled: boolean) {
  const ptr = pointers.get(e.pointerId);
  if (!ptr) return;
  pointers.delete(e.pointerId);
  if (pointers.size < 2) pinch = null;
  if (e.pointerId === placingId) {
    placingId = null;
    if (!cancelled && !gestureMoved) tap(ptr);
    if (ptr.type === "mouse" && lastMouse) hoverAt(lastMouse);
    else hidePreview();
  }
  pressedGear = null;
  if (pointers.size === 0) gestureMoved = false;
}

svg.addEventListener("pointerup", (e) => endPointer(e, false));
svg.addEventListener("pointercancel", (e) => endPointer(e, true));
svg.addEventListener("pointerleave", (e) => {
  if (e.pointerType === "mouse" && !pointers.has(e.pointerId)) {
    lastMouse = null;
    setHovered(null);
    hidePreview();
  }
});

svg.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    const s = screenPoint(e.clientX, e.clientY);
    zoomAt(s.x, s.y, Math.exp(-e.deltaY * 0.0015));
    if (lastMouse) hoverAt(lastMouse);
  },
  { passive: false },
);

// --- Build menu and layers ------------------------------------------------

function selectBuildItem(item: HTMLButtonElement) {
  const bp = item.dataset.blueprint as BlueprintId | undefined;
  if (bp && !unlocks.has(bp)) return blueprintTap(bp);
  if (!item.dataset.piece) return;
  endExtend();
  buildPiece = item.dataset.piece as Piece["type"];
  for (const b of buildItems) {
    const on = b === item;
    b.classList.toggle("is-selected", on);
    b.setAttribute("aria-pressed", String(on));
  }
}

/** Layers are places you look at, not things you buy: you can go as high as you've built. */
function changeLayer(delta: number) {
  const target = viewLayer + delta;
  if (target < 0 || target > topLayer(pieces)) return;
  endExtend();
  setViewLayer(target);
}

function setViewLayer(target: number) {
  viewLayer = target;
  effectContainer.replaceChildren();
  closePopover();
  setHovered(null);
  updateButtons();
  hidePreview();
  render();
}

for (const item of buildItems) item.addEventListener("click", () => selectBuildItem(item));
layerDownBtn.addEventListener("click", () => changeLayer(-1));
layerUpBtn.addEventListener("click", () => changeLayer(1));
fitBtn.addEventListener("click", fitView);

// Sound: mute and volume, remembered between visits.
function showSound() {
  volumeEl.value = String(Math.round(sound.volume * 100));
  muteBtn.setAttribute("aria-pressed", String(sound.muted));
  muteBtn.classList.toggle("is-muted", sound.muted || sound.volume === 0);
  muteBtn.title = sound.muted ? "Unmute" : "Mute";
}
muteBtn.addEventListener("click", () => {
  sound.set(sound.volume, !sound.muted);
  showSound();
});
volumeEl.addEventListener("input", () => {
  sound.set(Number(volumeEl.value) / 100, false);
  showSound();
});
showSound();

// Cheat: hold X to multiply funds by 10.
let xHeld = false;
window.addEventListener("keydown", (e) => {
  if (e.key.toLowerCase() !== "x" || xHeld || viewOnly) return;
  xHeld = true;
  addScore(score * 9);
});
window.addEventListener("keyup", (e) => {
  if (e.key.toLowerCase() === "x") xHeld = false;
});

// --- Animation ------------------------------------------------------------

let lastFrame = performance.now();
let shownPower = "";
let milestoneDue = false;
function frame(now: number) {
  const dtSec = Math.min(0.1, (now - lastFrame) / 1000);
  const dt = dtSec * 60; // frames at 60 fps
  lastFrame = now;
  if (viewOnly) for (const p of pieces) if (p.type === "crank") energy.set(p.id, crankCapacity(p.batteryLevel));
  stepPower(solved, energy, speeds, dtSec);
  const visual = speeds.map(visualSpeed);
  for (const g of solved.list) {
    const speed = speeds[g.network] ?? 0;
    if (speed === 0) continue;
    angles.set(g.id, ((angles.get(g.id) ?? 0) + BASE_SPEED * g.ratio * visual[g.network] * dt) % 360);
    for (const el of spinEls.get(g.id) ?? []) el.setAttribute("transform", spinTransform(g.id));
    if (isMount(g)) {
      // React once per revolution as seen on screen, so sound and sight agree.
      const m = mountTurn.get(g.id) ?? { deg: 0, last: 0 };
      m.deg += Math.abs(BASE_SPEED * g.ratio * visual[g.network] * dt);
      if (m.deg >= 360) {
        m.deg %= 360;
        if (now / 1000 - m.last >= MIN_STRIKE_GAP) {
          m.last = now / 1000;
          strike(g);
        }
      }
      mountTurn.set(g.id, m);
    }
    if (g.type !== "gear") continue; // generators make power, not cash
    // Cash follows the true speed, however fast that is.
    let t = (turned.get(g.id) ?? 0) + Math.abs(BASE_SPEED * g.ratio * speed * dt);
    if (t >= 360) {
      const turns = Math.floor(t / 360);
      t -= turns * 360;
      revolutions += turns;
      milestoneDue = true;
      const points = earnPerTurn(g.teeth, g.z, g.tier) * turns;
      if (viewOnly) continue;
      addScore(points);
      if (g.z === viewLayer) spawnFloatingText(g.x, g.y, `+${formatScore(points)}`);
    }
    turned.set(g.id, t);
  }
  if (milestoneDue) {
    milestoneDue = false;
    checkMilestones();
  }
  for (const el of mountEls.values()) {
    if (!el.glow || el.flash <= 0) continue;
    el.flash = Math.max(0, el.flash - LAMP_FADE * dtSec);
    el.glow.setAttribute("opacity", (el.flash * 0.55).toFixed(3));
  }
  updateBatteries();
  let total = 0;
  for (const e of energy.values()) total += e;
  const power = String(Math.floor(total));
  if (power !== shownPower) {
    shownPower = power;
    powerEl.textContent = power;
    if (selectedId !== null) refreshPopover();
  }
  requestAnimationFrame(frame);
}

// --- Saving and sharing (§8) ---------------------------------------------

/** Replaces the machine with a loaded one and starts it from rest. */
function loadMachine(next: Piece[]) {
  pieces.splice(0, pieces.length, ...next);
  nextId = Math.max(...next.map((p) => p.id)) + 1;
  solved = solve(pieces);
  angles = initialPhases(solved);
  speeds = [];
  turned.clear();
  mountTurn.clear();
  energy.clear();
  for (const p of pieces) if (p.type === "crank") energy.set(p.id, 0);
}

function saveGame() {
  if (viewOnly) return;
  try {
    localStorage.setItem(
      SAVE_KEY,
      serialize({
        pieces,
        score,
        revolutions,
        energy: [...energy],
        revealed: [...unlocks.revealed],
        owned: [...unlocks.owned],
        speeds,
        savedAt: Date.now(),
      }),
    );
  } catch {
    // Storage full or blocked: keep playing, just unsaved.
  }
}

function loadSave(): boolean {
  let text: string | null = null;
  try {
    text = localStorage.getItem(SAVE_KEY);
  } catch {
    return false;
  }
  const data = deserialize(text);
  if (!data) return false;
  loadMachine(data.pieces);
  for (const [id, e] of data.energy) energy.set(id, e);
  score = data.score;
  revolutions = data.revolutions;
  for (const id of data.revealed) unlocks.revealed.add(id);
  for (const id of data.owned) unlocks.owned.add(id);
  speeds = solved.networks.map((n) => data.speeds[n.id] ?? 0);
  makeUpTime((Date.now() - data.savedAt) / 1000);
  return true;
}

/** Shortest time away worth a "while you were away" note. */
const AWAY_NOTE_SEC = 30;

/**
 * The machine kept running while you were gone: run it forward, pay out what
 * it earned and say so.
 */
function makeUpTime(seconds: number) {
  if (viewOnly || seconds <= 0) return;
  const away = catchUp(solved, energy, speeds, seconds);
  revolutions += Math.floor(away.revolutions);
  score += away.cash;
  if (seconds >= AWAY_NOTE_SEC && away.cash >= 1) {
    toast(`While you were away (${formatDuration(seconds)}), your machine earned ${formatScore(away.cash)} pts.`);
  }
}

// A hidden tab stops animating, so make up that time when it comes back.
let hiddenAt: number | null = null;
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") {
    hiddenAt = Date.now();
    return;
  }
  if (hiddenAt === null) return;
  makeUpTime((Date.now() - hiddenAt) / 1000);
  hiddenAt = null;
  lastFrame = performance.now();
  addScore(0);
  updateBatteries();
  checkMilestones();
});

async function share() {
  const url = `${location.origin}${location.pathname}#m=${await encodeShare(pieces)}`;
  if (navigator.share && matchMedia("(pointer: coarse)").matches) {
    try {
      await navigator.share({ title: "My Gears machine", url });
      return;
    } catch {
      // Cancelled or unsupported: fall through to copying.
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    toast("Link copied. Anyone with it can watch your machine.");
  } catch {
    prompt("Copy this link to share your machine:", url);
  }
}

/** Swaps your own machine for a copy of the shared one. Progress beyond the machine starts fresh. */
function copySharedMachine() {
  let hasOwn = false;
  try {
    hasOwn = localStorage.getItem(SAVE_KEY) !== null;
  } catch {
    // no storage
  }
  if (hasOwn && !confirm("Replace your machine with a copy of this one? Your current machine will be gone.")) return;
  viewOnly = false;
  document.body.classList.remove("is-viewer");
  viewerBar.hidden = true;
  history.replaceState(null, "", location.pathname);
  for (const p of pieces) if (p.type === "crank") energy.set(p.id, crankCapacity(p.batteryLevel) / 2);
  score = STARTING_SCORE;
  revolutions = 0;
  unlocks.revealed.clear();
  unlocks.owned.clear();
  for (const id of blueprintsFor(pieces)) {
    unlocks.revealed.add(id);
    unlocks.owned.add(id);
  }
  saveGame();
  addScore(0);
  render();
  checkMilestones();
  toast("This machine is yours now. Keep building!");
}

shareBtn.addEventListener("click", () => void share());
copyMachineBtn.addEventListener("click", copySharedMachine);
setInterval(saveGame, AUTOSAVE_MS);
document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && saveGame());
window.addEventListener("pagehide", saveGame);
window.addEventListener("hashchange", () => location.reload());

async function start() {
  const code = new URLSearchParams(location.hash.slice(1)).get("m");
  const shared = code ? await decodeShare(code) : null;
  if (shared) {
    viewOnly = true;
    document.body.classList.add("is-viewer");
    viewerBar.hidden = false;
    loadMachine(shared);
  } else {
    if (code) history.replaceState(null, "", location.pathname);
    loadSave();
  }
  new ResizeObserver(handleResize).observe(svg);
  handleResize();
  fitView();
  render();
  addScore(0);
  checkMilestones();
  requestAnimationFrame(frame);
  if (code && !shared) toast("That link didn't hold a machine, so here's yours.");
}
void start();

// Exposed for debugging in the console.
Object.assign(window, {
  gears: { pieces, energy, unlocks, get revolutions() { return revolutions; }, get solved() { return solved; }, get speeds() { return speeds; }, MATERIALS },
});
