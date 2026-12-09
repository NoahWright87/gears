/**
 * Saving and sharing (docs/game-design.md §8).
 *
 * A local save is plain JSON in localStorage: the machine plus progress
 * (cash, batteries, blueprints). A share code holds only the machine, packed
 * into short tuples, deflated and base64url-encoded so it fits in a link.
 * Both are checked on the way in; anything that doesn't load cleanly is
 * dropped rather than shown as an error.
 */
import { solve, type Attach, type Piece } from "./model";
import type { BlueprintId } from "./unlocks";
import { BLUEPRINTS } from "./unlocks";

export const SAVE_KEY = "gears.save";
const SAVE_VERSION = 1;
const SHARE_VERSION = 1;

export type SaveData = {
  pieces: Piece[];
  score: number;
  revolutions: number;
  /** Battery charge per crank id. */
  energy: Array<[number, number]>;
  revealed: BlueprintId[];
  owned: BlueprintId[];
  /** Each network's speed when saved, by network id. */
  speeds: number[];
  /** When it was saved (ms since 1970), so time away can be made up. */
  savedAt: number;
};

// --- Validation -------------------------------------------------------------

const TYPES: Piece["type"][] = ["gear", "crank", "windmill", "chime", "lamp"];
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isInt = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;
const isBlueprint = (v: unknown): v is BlueprintId => BLUEPRINTS.some((b) => b.id === v);

function checkAttach(a: unknown): Attach | null {
  if (!a || typeof a !== "object") return null;
  const r = a as Record<string, unknown>;
  if (r.kind === "free" && isNum(r.x) && isNum(r.y)) return { kind: "free", x: r.x, y: r.y };
  if (r.kind === "mesh" && isInt(r.parent) && isNum(r.angle)) return { kind: "mesh", parent: r.parent, angle: r.angle };
  if (r.kind === "axle" && isInt(r.parent)) return { kind: "axle", parent: r.parent };
  return null;
}

/** Rebuilds a piece list from untrusted data, or null if anything is off. */
export function checkPieces(raw: unknown): Piece[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 5000) return null;
  const seen = new Set<number>();
  const out: Piece[] = [];
  for (const r of raw as Array<Record<string, unknown>>) {
    if (!r || typeof r !== "object") return null;
    const type = r.type as Piece["type"];
    const attach = checkAttach(r.attach);
    if (!TYPES.includes(type) || !attach || !isInt(r.id) || seen.has(r.id)) return null;
    if (!isInt(r.teeth) || r.teeth < 3 || r.teeth > 400 || !isInt(r.z) || r.z > 200 || !isInt(r.tier) || r.tier > 7) return null;
    // A parent must come first (§8), which also rules out loops.
    if (attach.kind !== "free" && !seen.has(attach.parent)) return null;
    const base = { id: r.id, teeth: r.teeth, z: r.z, tier: r.tier, attach };
    if (type === "crank") {
      out.push({ ...base, type, tapLevel: isInt(r.tapLevel) ? r.tapLevel : 0, batteryLevel: isInt(r.batteryLevel) ? r.batteryLevel : 0 });
    } else if (type === "windmill") {
      out.push({ ...base, type, level: isInt(r.level) ? r.level : 0 });
    } else {
      out.push({ ...base, type });
    }
    seen.add(r.id);
  }
  try {
    solve(out);
  } catch {
    return null;
  }
  return out;
}

// --- Local save -------------------------------------------------------------

export function serialize(data: SaveData): string {
  return JSON.stringify({ v: SAVE_VERSION, ...data });
}

export function deserialize(text: string | null): SaveData | null {
  if (!text) return null;
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!raw || raw.v !== SAVE_VERSION) return null;
  const pieces = checkPieces(raw.pieces);
  if (!pieces) return null;
  const ids = new Set(pieces.map((p) => p.id));
  const energy = Array.isArray(raw.energy)
    ? (raw.energy as unknown[]).filter(
        (e): e is [number, number] => Array.isArray(e) && ids.has(e[0] as number) && isNum(e[1]) && e[1] >= 0,
      )
    : [];
  const list = (v: unknown) => (Array.isArray(v) ? v.filter(isBlueprint) : []);
  return {
    pieces,
    score: isNum(raw.score) && raw.score >= 0 ? raw.score : 0,
    revolutions: isNum(raw.revolutions) && raw.revolutions >= 0 ? raw.revolutions : 0,
    energy,
    revealed: list(raw.revealed),
    owned: list(raw.owned),
    speeds: Array.isArray(raw.speeds) ? raw.speeds.map((v) => (isNum(v) && v >= 0 ? v : 0)) : [],
    savedAt: isNum(raw.savedAt) ? raw.savedAt : Date.now(),
  };
}

// --- Share codes ------------------------------------------------------------

const round = (v: number, places: number) => Number(v.toFixed(places));

/**
 * One piece as a tuple: [type, teeth, z, tier, attach, ...extra]. Parents are
 * referred to by index in the list, so ids don't need storing.
 * attach is [0, x, y] (free), [1, parent, angle] (mesh) or [2, parent] (axle).
 */
type Packed = [number, number, number, number, number[], ...number[]];

export function pack(pieces: readonly Piece[]): Packed[] {
  const index = new Map(pieces.map((p, i) => [p.id, i]));
  return pieces.map((p) => {
    const a = p.attach;
    const at =
      a.kind === "free"
        ? [0, round(a.x, 1), round(a.y, 1)]
        : a.kind === "mesh"
          ? [1, index.get(a.parent)!, round(a.angle, 5)]
          : [2, index.get(a.parent)!];
    const extra = p.type === "crank" ? [p.tapLevel, p.batteryLevel] : p.type === "windmill" ? [p.level] : [];
    return [TYPES.indexOf(p.type), p.teeth, p.z, p.tier, at, ...extra] as Packed;
  });
}

export function unpack(raw: unknown): Piece[] | null {
  if (!Array.isArray(raw)) return null;
  const objs = raw.map((t, i) => {
    if (!Array.isArray(t) || !Array.isArray(t[4])) return null;
    const [type, teeth, z, tier, at, e1, e2] = t as [number, number, number, number, number[], number?, number?];
    const attach =
      at[0] === 0
        ? { kind: "free", x: at[1], y: at[2] }
        : at[0] === 1
          ? { kind: "mesh", parent: at[1], angle: at[2] }
          : at[0] === 2
            ? { kind: "axle", parent: at[1] }
            : null;
    return { id: i, type: TYPES[type], teeth, z, tier, attach, tapLevel: e1, batteryLevel: e2, level: e1 };
  });
  if (objs.some((o) => o === null)) return null;
  return checkPieces(objs);
}

const toB64Url = (bytes: Uint8Array) => {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const fromB64Url = (s: string) => {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0)) as Uint8Array<ArrayBuffer>;
};

async function pipe(bytes: Uint8Array<ArrayBuffer>, stream: CompressionStream | DecompressionStream) {
  const out = new Blob([bytes]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

/** A short, URL-safe code for the machine. */
export async function encodeShare(pieces: readonly Piece[]): Promise<string> {
  const json = JSON.stringify([SHARE_VERSION, pack(pieces)]);
  return toB64Url(await pipe(new TextEncoder().encode(json), new CompressionStream("deflate-raw")));
}

/** The machine in a share code, or null if the code is damaged. */
export async function decodeShare(code: string): Promise<Piece[] | null> {
  try {
    const bytes = await pipe(fromB64Url(code), new DecompressionStream("deflate-raw"));
    const raw = JSON.parse(new TextDecoder().decode(bytes));
    if (!Array.isArray(raw) || raw[0] !== SHARE_VERSION) return null;
    return unpack(raw[1]);
  } catch {
    return null;
  }
}

/** Blueprints a copied machine needs so every piece in it can be used. */
export function blueprintsFor(pieces: readonly Piece[]): BlueprintId[] {
  const need = new Set<BlueprintId>();
  for (const p of pieces) {
    if (p.type === "windmill" || p.type === "chime" || p.type === "lamp") need.add(p.type);
    if (p.attach.kind === "axle" && p.type === "gear") need.add("extendAxle");
    if (p.type === "crank" && (p.tapLevel || p.batteryLevel)) need.add("crankUpgrades");
  }
  return [...need];
}
