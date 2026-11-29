// Drawing helpers for the sketchpad: colours, paper backgrounds and the paint
// bucket. Pure functions on pixel arrays (no DOM), so they can be unit-tested.

export const CANVAS = { width: 1600, height: 1000 } as const;

export const PALETTE = [
  "#111827", "#6b7280", "#ffffff", "#ef4444", "#f97316", "#facc15",
  "#84cc16", "#22c55e", "#14b8a6", "#06b6d4", "#3b82f6", "#6366f1",
  "#a855f7", "#ec4899", "#f9a8d4", "#92400e", "#d6a77a", "#fde68a",
] as const;

export const STICKERS = ["⭐", "❤️", "🌸", "🌈", "☀️", "🌙", "🐱", "🐶", "🦋", "🐠", "🌳", "🍎", "🚀", "🎈", "👑", "⚽"] as const;

export type Paper = "plain" | "lined" | "grid" | "dots";
export const PAPERS: { key: Paper; label: string }[] = [
  { key: "plain", label: "Plain" },
  { key: "lined", label: "Lined" },
  { key: "grid", label: "Grid" },
  { key: "dots", label: "Dots" },
];

export function hexToRgba(hex: string, alpha = 255): [number, number, number, number] {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h.padEnd(6, "0").slice(0, 6);
  const n = Number.parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, alpha];
}

/** Lines to draw for a paper style: [x1, y1, x2, y2] in canvas pixels (dots are zero-length). */
export function paperLines(paper: Paper, width: number, height: number): [number, number, number, number][] {
  const lines: [number, number, number, number][] = [];
  if (paper === "lined") for (let y = 80; y < height; y += 50) lines.push([0, y, width, y]);
  if (paper === "grid") {
    for (let x = 40; x < width; x += 40) lines.push([x, 0, x, height]);
    for (let y = 40; y < height; y += 40) lines.push([0, y, width, y]);
  }
  if (paper === "dots") for (let y = 40; y < height; y += 40) for (let x = 40; x < width; x += 40) lines.push([x, y, x, y]);
  return lines;
}

/**
 * Paint bucket: fills the area connected to (x, y) whose colour is within
 * `tolerance` of the clicked pixel. Transparent pixels count as the paper.
 * Edits `data` in place; returns how many pixels changed.
 */
export function floodFill(data: Uint8ClampedArray, width: number, height: number, x: number, y: number, fill: [number, number, number, number], tolerance = 48): number {
  x = Math.floor(x);
  y = Math.floor(y);
  if (x < 0 || y < 0 || x >= width || y >= height) return 0;
  const at = (y * width + x) * 4;
  const target = [data[at], data[at + 1], data[at + 2], data[at + 3]];
  // Treat every transparent pixel the same, whatever its stored colour.
  const transparentTarget = target[3] < 16;
  if (Math.abs(target[0] - fill[0]) + Math.abs(target[1] - fill[1]) + Math.abs(target[2] - fill[2]) + Math.abs(target[3] - fill[3]) === 0) return 0;

  const matches = (i: number) => {
    const a = data[i + 3];
    if (transparentTarget) return a < 16 + tolerance;
    if (a < 16) return false;
    return Math.abs(data[i] - target[0]) + Math.abs(data[i + 1] - target[1]) + Math.abs(data[i + 2] - target[2]) + Math.abs(a - target[3]) <= tolerance * 3;
  };
  const seen = new Uint8Array(width * height);
  const stack: number[] = [x, y];
  let changed = 0;
  while (stack.length) {
    const sy = stack.pop()!;
    let sx = stack.pop()!;
    // Walk left to the start of this run, then fill rightwards (scanline fill).
    while (sx > 0 && !seen[sy * width + sx - 1] && matches((sy * width + sx - 1) * 4)) sx--;
    let above = false;
    let below = false;
    for (; sx < width; sx++) {
      const p = sy * width + sx;
      if (seen[p] || !matches(p * 4)) break;
      seen[p] = 1;
      const i = p * 4;
      data[i] = fill[0];
      data[i + 1] = fill[1];
      data[i + 2] = fill[2];
      data[i + 3] = fill[3];
      changed++;
      if (sy > 0) {
        const up = p - width;
        const ok = !seen[up] && matches(up * 4);
        if (ok && !above) stack.push(sx, sy - 1);
        above = ok;
      }
      if (sy < height - 1) {
        const down = p + width;
        const ok = !seen[down] && matches(down * 4);
        if (ok && !below) stack.push(sx, sy + 1);
        below = ok;
      }
    }
  }
  return changed;
}

/** PNG width and height from the IHDR chunk. */
export function pngSize(b: Uint8Array) {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

export function cleanTitle(title: string | null | undefined) {
  return (title ?? "").replace(/[\u0000-\u001f]/g, "").replace(/\s+/g, " ").trim().slice(0, 80) || "My drawing";
}
