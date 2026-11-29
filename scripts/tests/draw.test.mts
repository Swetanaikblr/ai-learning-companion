import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanTitle, floodFill, hexToRgba, paperLines, pngSize } from "../../src/features/draw/canvas";

const blank = (w: number, h: number) => new Uint8ClampedArray(w * h * 4);
const set = (d: Uint8ClampedArray, w: number, x: number, y: number, c: number[]) => d.set(c, (y * w + x) * 4);
const get = (d: Uint8ClampedArray, w: number, x: number, y: number) => [...d.slice((y * w + x) * 4, (y * w + x) * 4 + 4)];

test("colours", () => {
  assert.deepEqual(hexToRgba("#3b82f6"), [59, 130, 246, 255]);
  assert.deepEqual(hexToRgba("#fff", 10), [255, 255, 255, 10]);
});

test("paint bucket fills inside a closed shape and stops at its outline", () => {
  const w = 10, h = 10, d = blank(w, h);
  // A black square outline from (2,2) to (7,7).
  for (let i = 2; i <= 7; i++) for (const [x, y] of [[i, 2], [i, 7], [2, i], [7, i]]) set(d, w, x, y, [0, 0, 0, 255]);
  const changed = floodFill(d, w, h, 4, 4, [255, 0, 0, 255]);
  assert.equal(changed, 16, "the 4x4 inside");
  assert.deepEqual(get(d, w, 4, 4), [255, 0, 0, 255]);
  assert.deepEqual(get(d, w, 0, 0), [0, 0, 0, 0], "outside untouched");
  assert.deepEqual(get(d, w, 2, 2), [0, 0, 0, 255], "outline untouched");
  assert.equal(floodFill(d, w, h, 4, 4, [255, 0, 0, 255]), 0, "same colour again does nothing");
  assert.equal(floodFill(d, w, h, 50, 50, [0, 255, 0, 255]), 0, "outside the canvas");
  assert.equal(floodFill(d, w, h, 0, 0, [0, 0, 255, 255]), 100 - 16 - 20, "the outside area");
});

test("paper styles", () => {
  assert.equal(paperLines("plain", 1600, 1000).length, 0);
  assert.ok(paperLines("lined", 1600, 1000).every(([, y1, , y2]) => y1 === y2));
  assert.ok(paperLines("dots", 200, 200).every(([x1, y1, x2, y2]) => x1 === x2 && y1 === y2));
});

test("titles and PNG size", () => {
  assert.equal(cleanTitle("  My\u0007  cat  "), "My cat");
  assert.equal(cleanTitle(""), "My drawing");
  assert.equal(cleanTitle("x".repeat(200)).length, 80);
  const png = new Uint8Array(24);
  png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  new DataView(png.buffer).setUint32(16, 1600);
  new DataView(png.buffer).setUint32(20, 1000);
  assert.deepEqual(pngSize(png), { width: 1600, height: 1000 });
});
