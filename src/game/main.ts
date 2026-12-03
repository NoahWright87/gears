/**
 * The game page: camera, input, rendering, the animation loop and the
 * (temporary, pre-power) economy. Geometry and placement rules live in
 * model.ts and placement.ts.
 */
import "../game-chrome";
import { START_TEETH, gearOutline } from "./geometry";
import { MATERIALS, MAX_TIER, material } from "./materials";
import { initialPhases, solve, type Piece, type Solved, type SolvedGear } from "./model";
import { applyPlacement, findPlacement, type Candidate } from "./placement";

// --- Tuning ---------------------------------------------------------------

const STARTING_SCORE = 500;

const INITIAL_SPEED = 0.3; // degrees per frame (at 60 fps) for the driver
const SPEED_INCREMENT = 0.2;
const INITIAL_SPEED_COST = 250;
const SPEED_COST_MULTIPLIER = 1.5;

const INITIAL_MATERIAL_COST = 500;
const MATERIAL_COST_MULTIPLIER = 3;

const INITIAL_LAYER_COST = 5000;
const LAYER_COST_MULTIPLIER = 4;

const MIN_ZOOM = 0.05;
const MAX_ZOOM = 4;
/** Screen pixels a mouse must move with the button down before it pans instead of placing. */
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
const speedBtn = byId("speedBtn");
const speedBtnLabel = byId("speedBtnLabel");
const speedCostEl = byId("speedTooltipCost");
const qualityBtn = byId("qualityBtn");
const qualityBtnLabel = byId("qualityBtnLabel");
const qualityCostEl = byId("qualityTooltipCost");
const layerDisplay = byId("layerDisplay");
const layerUpBtn = byId("layerUpBtn");
const layerDownBtn = byId("layerDownBtn");
const layerCostEl = byId("layerTooltipCost");
const fitBtn = byId("fitBtn");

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
let speedLevel = 1;
let rotationSpeed = INITIAL_SPEED;
let speedCost = INITIAL_SPEED_COST;
let tier = 0;
let materialCost = INITIAL_MATERIAL_COST;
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
    group.setAttribute("class", cls);
    group.setAttribute("transform", gearTransform(g));

    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", gearOutline(g.teeth, g.z));
    path.setAttribute("fill-rule", "evenodd");
    path.setAttribute("class", "gear-path");
    path.style.fill = materialPaint(g.tier);
    path.style.stroke = material(g.tier).stroke;
    group.appendChild(path);

    gearContainer.appendChild(group);
    gearEls.set(g.id, group);
  }
}

function updateButtons() {
  speedBtnLabel.textContent = `Lvl ${speedLevel}`;
  speedCostEl.textContent = formatScore(speedCost);
  speedBtn.classList.toggle("disabled", score < speedCost);

  qualityBtnLabel.textContent = material(tier).name;
  if (tier >= MAX_TIER) {
    qualityCostEl.textContent = "";
    qualityBtn.classList.add("disabled");
  } else {
    qualityCostEl.textContent = formatScore(materialCost);
    qualityBtn.classList.toggle("disabled", score < materialCost);
  }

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
  previewGear.style.fill = materialPaint(tier);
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

  solved = applyPlacement(pieces, solved, angles, c, nextId++, tier);
  render();
}

// --- Input ----------------------------------------------------------------

type Pointer = { x: number; y: number; startX: number; startY: number; type: string };
const pointers = new Map<number, Pointer>();
/** The pointer currently previewing a placement (mouse button or one finger). */
let placingId: number | null = null;
/** Set once a press turns into a pan or pinch, so lifting doesn't place. */
let gestureMoved = false;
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
    if (e.pointerType !== "mouse" && placingId !== null) showPreviewAt(previewPoint(pointers.get(e.pointerId)!));
  } else if (pointers.size === 2) {
    // A second finger: pan and pinch, never place.
    gestureMoved = true;
    placingId = null;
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
      showPreviewAt(toWorld(s.x, s.y));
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
  if (e.pointerId === placingId) showPreviewAt(previewPoint(ptr));
});

function endPointer(e: PointerEvent, cancelled: boolean) {
  const ptr = pointers.get(e.pointerId);
  if (!ptr) return;
  pointers.delete(e.pointerId);
  if (pointers.size < 2) pinch = null;
  if (e.pointerId === placingId) {
    placingId = null;
    if (!cancelled && !gestureMoved) placeAt(previewPoint(ptr));
    if (ptr.type === "mouse" && lastMouse) showPreviewAt(toWorld(lastMouse.x, lastMouse.y));
    else hidePreview();
  }
  if (pointers.size === 0) gestureMoved = false;
}

svg.addEventListener("pointerup", (e) => endPointer(e, false));
svg.addEventListener("pointercancel", (e) => endPointer(e, true));
svg.addEventListener("pointerleave", (e) => {
  if (e.pointerType === "mouse" && !pointers.has(e.pointerId)) {
    lastMouse = null;
    hidePreview();
  }
});

svg.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    const s = screenPoint(e.clientX, e.clientY);
    zoomAt(s.x, s.y, Math.exp(-e.deltaY * 0.0015));
    if (lastMouse) showPreviewAt(toWorld(lastMouse.x, lastMouse.y));
  },
  { passive: false },
);

// --- Upgrades and layers --------------------------------------------------

function buySpeed() {
  if (score < speedCost) return;
  addScore(-speedCost);
  speedLevel++;
  rotationSpeed += SPEED_INCREMENT;
  speedCost *= SPEED_COST_MULTIPLIER;
  updateButtons();
}

function buyMaterial() {
  if (tier >= MAX_TIER || score < materialCost) return;
  addScore(-materialCost);
  tier++;
  materialCost *= MATERIAL_COST_MULTIPLIER;
  updateButtons();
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
  updateButtons();
  hidePreview();
  render();
}

speedBtn.addEventListener("click", buySpeed);
qualityBtn.addEventListener("click", buyMaterial);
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
    const delta = rotationSpeed * g.ratio * dt;
    angles.set(g.id, ((angles.get(g.id) ?? 0) + delta) % 360);
    let t = (turned.get(g.id) ?? 0) + Math.abs(delta);
    if (t >= 360) {
      t -= 360;
      const points = Math.floor(g.teeth ** 1.5 * material(g.tier).earnMultiplier * (g.z + 1));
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
