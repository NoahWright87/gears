import { describe, expect, it } from "vitest";
import { MAX_TEETH, MIN_TEETH } from "./geometry";
import { NOTE_COUNT, noteHz, noteIndex, noteName } from "./sound";

describe("chime pitch", () => {
  it("rings lower for bigger gears, across the whole range", () => {
    expect(noteIndex(MAX_TEETH)).toBe(0);
    expect(noteIndex(MIN_TEETH)).toBe(NOTE_COUNT - 1);
    for (let t = MIN_TEETH; t < MAX_TEETH; t++) expect(noteIndex(t + 1)).toBeLessThanOrEqual(noteIndex(t));
  });

  it("only plays notes of the C major pentatonic scale", () => {
    const cs = new Set(["C", "D", "E", "G", "A"]);
    for (let i = 0; i < NOTE_COUNT; i++) {
      expect(cs.has(noteName(i)[0])).toBe(true);
      // Every note is a whole number of semitones above C4.
      const semis = 12 * Math.log2(noteHz(i) / noteHz(0));
      expect(Math.abs(semis - Math.round(semis))).toBeLessThan(1e-9);
    }
    expect(noteName(0)).toBe("C4");
    expect(noteName(5)).toBe("C5");
    expect(noteHz(5)).toBeCloseTo(2 * noteHz(0), 6);
  });
});
