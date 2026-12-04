/**
 * The game page: camera, input, rendering, the gear popover and the
 * animation loop. Geometry and placement rules live in model.ts and
 * placement.ts; cash numbers in economy.ts.
 */
import "../game-chrome";
import { BASE_SPEED, earnPerTurn, rpm, upgradeCost } from "./economy";
import { START_TEETH, gearOutline } from "./geometry";
import { MATERIALS, material } from "./materials";
import { gearAt, initialPhases, solve, type Piece, type Solved, type SolvedGear } from "./model";
import { applyPlacement, findPlacement, type Candidate } from "./placement";

// --- Tuning ---------------------------------------------------------------

const STARTING_SCORE = 500;

const INITIAL_LAYER_COST = 5000;
const LAYER_COST_MULTIPLIER = 4;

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
const layerCostEl = byId("layerTooltipCost");
const fitBtn = byId("fitBtn");
const buildItems = [...document.querySelectorAll<HTMLButtonElement>(".build-item")];
const popover = byId("gearPopover");
const popSwatch = byId("popSwatch");
const popTitle = byId("popTitle");
const popClose = byId("popClose");
const popTeeth = byId("popTeeth");
const popSpeed = byId("popSpeed");
const popEarns = byId("popEarns");
const popUpgrade = byId<HTMLButtonElement>("popUpgrade");
const popMaxed = byId("popMaxed");
const popNext = byId("popNext");
const popNextSwatch = byId("popNextSwatch");
const popCost = byId("popCost");

// --- State ----------------------------------------------------------------

const pieces: Piece[] = [
  { id: 0, type: "gear", teeth: START_TEETH, z: 0, tier: 0, attach: { kind: "free", x: 0, y: 0 }, driver: true },
];
let nextId = 1;
let solved: Solved = solve(pieces);
/** Current rotation of each gear, in degrees. */
const angles = initialPhases(solved);
/** Degrees turned since the gear last paid out. */
const turned = new Map<number, number>();

let score = STARTING_SCORE;
/** What the build menu will place. Only gears exist so far. */
let buildPiece = "gear";
/** Gear whose popover is open. */
let selectedId: number | null = null;
/** Gear under the mouse. */
let hoveredId: number | null = null;
let viewLayer = 0;
let maxLayer = 0;
let layerCost = INITIAL_LAYER_COST;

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

function spawnFloatingText(x: number, y: number, text: string, isCost = false) {
  const el = document.createElementNS(SVG_NS, "text");
  el.setAttribute("x", String(x));
  el.setAttribute("y", String(y));
  el.setAttribute("font-size", (20 / cam.zoom).toFixed(2));
  el.setAttribute("class", `floating-score${isCost ? " cost" : ""}`);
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

// --- Camera ---------------------------------------------------------------

function applyCamera() {
  closePopover();
  cameraGroup.setAttribute("transform", `translate(${cam.x.toFixed(2)} ${cam.y.toFixed(2)}) scale(${cam.zoom})`);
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

const gearEls = new Map<number, SVGGElement>();

function gearTransform(g: SolvedGear) {
  return `translate(${g.x.toFixed(2)} ${g.y.toFixed(2)}) rotate(${(angles.get(g.id) ?? 0).toFixed(2)})`;
}

/** Rebuilds the gear elements. Call after the machine or the viewed layer changes. */
function render() {
  gearContainer.replaceChildren();
  gearEls.clear();
  const visible = solved.list.filter((g) => g.z <= viewLayer + 1).sort((a, b) => a.z - b.z);
  for (const g of visible) {
    const group = document.createElementNS(SVG_NS, "g");
    let cls = `gear-group layer-${Math.min(g.z, 3)}`;
    if (g.z < viewLayer) cls += " layer-below";
    else if (g.z > viewLayer) cls += " layer-above";
    if (g.id === selectedId) cls += " is-selected";
    if (g.id === hoveredId) cls += " is-hovered";
    group.setAttribute("class", cls);
    group.setAttribute("transform", gearTransform(g));

    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", gearOutline(g.teeth, g.z));
    path.setAttribute("fill-rule", "evenodd");
    path.setAttribute("class", "gear-path");
    paintGear(path, g.tier);
    group.appendChild(path);

    gearContainer.appendChild(group);
    gearEls.set(g.id, group);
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

  layerDisplay.textContent = `L${String(viewLayer).padStart(2, "0")}`;
  layerDownBtn.classList.toggle("disabled", viewLayer === 0);
  const arrow = layerUpBtn.querySelector(".hud-btn__arrow")!;
  if (viewLayer < maxLayer) {
    arrow.textContent = "↑";
    layerUpBtn.setAttribute("aria-label", "Next layer");
    layerCostEl.textContent = "";
    layerUpBtn.classList.remove("disabled");
  } else {
    arrow.textContent = "+";
    layerUpBtn.setAttribute("aria-label", `Buy layer ${maxLayer + 1}`);
    layerCostEl.textContent = formatScore(layerCost);
    layerUpBtn.classList.toggle("disabled", score < layerCost);
  }
}

// --- Placement ------------------------------------------------------------

function hidePreview() {
  previewGroup.style.opacity = "0";
}

/** Shows where a gear would go for this world point; returns the candidate or null. */
function showPreviewAt(p: { x: number; y: number }): Candidate | null {
  const c = findPlacement(solved, angles, p, viewLayer);
  if (!c) {
    hidePreview();
    return null;
  }
  previewGear.setAttribute("d", gearOutline(c.teeth, c.z));
  previewGear.setAttribute("transform", `translate(${c.x} ${c.y}) rotate(${c.angle})`);
  previewGear.style.fill = materialPaint(0);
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

function placeAt(p: { x: number; y: number }) {
  const c = findPlacement(solved, angles, p, viewLayer);
  if (!c) return;
  if (score < c.cost) {
    spawnFloatingText(c.x, c.y, "Too expensive!", true);
    return;
  }
  addScore(-c.cost);
  spawnFloatingText(c.x, c.y, `-${formatScore(c.cost)}`, true);

  solved = applyPlacement(pieces, solved, angles, c, nextId++, 0);
  render();
}

// --- Gear popover ---------------------------------------------------------

function swatch(el: HTMLElement, tier: number) {
  const m = material(tier);
  el.style.background = m.texture ? `center / cover url("${m.texture.href}")` : m.fill;
}

function openPopover(id: number) {
  markGear(selectedId, "is-selected", false);
  selectedId = id;
  markGear(selectedId, "is-selected", true);
  hidePreview();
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
  const g = selectedId !== null ? solved.byId.get(selectedId) : undefined;
  if (!g) return closePopover();
  const powered = solved.networks[g.network].powered;
  swatch(popSwatch, g.tier);
  popTitle.textContent = `${material(g.tier).name} gear`;
  popTeeth.textContent = String(g.teeth);
  popSpeed.textContent = powered ? `${rpm(g.ratio).toFixed(1)} rpm` : "Still";
  popEarns.textContent = formatScore(earnPerTurn(g.teeth, g.z, g.tier));
  const cost = upgradeCost(g.teeth, g.z, g.tier);
  popUpgrade.hidden = cost === null;
  popMaxed.hidden = cost !== null;
  if (cost === null) return;
  popNext.textContent = material(g.tier + 1).name;
  swatch(popNextSwatch, g.tier + 1);
  popCost.textContent = formatScore(cost);
  popUpgrade.classList.toggle("disabled", score < cost);
  popUpgrade.setAttribute("aria-disabled", String(score < cost));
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

function upgradeSelected() {
  const g = selectedId !== null ? solved.byId.get(selectedId) : undefined;
  if (!g) return;
  const cost = upgradeCost(g.teeth, g.z, g.tier);
  if (cost === null || score < cost) return;
  const piece = pieces.find((p) => p.id === g.id)!;
  piece.tier = g.tier = g.tier + 1;
  const path = gearEls.get(g.id)?.querySelector<SVGPathElement>(".gear-path");
  if (path) paintGear(path, g.tier);
  spawnFloatingText(g.x, g.y, material(g.tier).name);
  addScore(-cost);
}

popUpgrade.addEventListener("click", upgradeSelected);
popClose.addEventListener("click", closePopover);
window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closePopover();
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
    pressedGear = gestureMoved ? null : (gearAt(solved, toWorld(s.x, s.y), viewLayer)?.id ?? null);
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
  const over = gearAt(solved, toWorld(s.x, s.y), viewLayer);
  setHovered(over?.id ?? null);
  if (over) hidePreview();
  else showPreviewAt(toWorld(s.x, s.y));
}

/** A press that didn't drag: open a gear, dismiss the popover, or build. */
function tap(ptr: Pointer) {
  if (pressedGear !== null) {
    if (pressedGear === selectedId) closePopover();
    else openPopover(pressedGear);
    return;
  }
  if (selectedId !== null) {
    closePopover();
    return;
  }
  if (buildPiece === "gear") placeAt(previewPoint(ptr));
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
  buildPiece = item.dataset.piece ?? "gear";
  for (const b of buildItems) {
    const on = b === item;
    b.classList.toggle("is-selected", on);
    b.setAttribute("aria-pressed", String(on));
  }
}

function changeLayer(delta: number) {
  const target = viewLayer + delta;
  if (target < 0) return;
  if (target > maxLayer) {
    if (score < layerCost) return;
    addScore(-layerCost);
    maxLayer++;
    layerCost *= LAYER_COST_MULTIPLIER;
  }
  viewLayer = target;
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

// Cheat: hold X to multiply funds by 10.
let xHeld = false;
window.addEventListener("keydown", (e) => {
  if (e.key.toLowerCase() !== "x" || xHeld) return;
  xHeld = true;
  addScore(score * 9);
});
window.addEventListener("keyup", (e) => {
  if (e.key.toLowerCase() === "x") xHeld = false;
});

// --- Animation ------------------------------------------------------------

let lastFrame = performance.now();
function frame(now: number) {
  const dt = Math.min(100, now - lastFrame) / (1000 / 60);
  lastFrame = now;
  for (const g of solved.list) {
    if (!solved.networks[g.network].powered) continue;
    const delta = BASE_SPEED * g.ratio * dt;
    angles.set(g.id, ((angles.get(g.id) ?? 0) + delta) % 360);
    let t = (turned.get(g.id) ?? 0) + Math.abs(delta);
    if (t >= 360) {
      t -= 360;
      const points = earnPerTurn(g.teeth, g.z, g.tier);
      addScore(points);
      if (g.z === viewLayer) spawnFloatingText(g.x, g.y, `+${formatScore(points)}`);
    }
    turned.set(g.id, t);
    gearEls.get(g.id)?.setAttribute("transform", gearTransform(g));
  }
  requestAnimationFrame(frame);
}

// --- Start ----------------------------------------------------------------

new ResizeObserver(handleResize).observe(svg);
handleResize();
fitView();
render();
addScore(0);
requestAnimationFrame(frame);

// Exposed for debugging in the console.
Object.assign(window, { gears: { pieces, get solved() { return solved; }, MATERIALS } });
