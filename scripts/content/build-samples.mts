// Writes the sample documents as real files (PDF / scanned PDF / TXT) to
// content/samples/dist, ready to upload through /admin/content/upload.
// Run with: npm run content:samples

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { buildSampleFile, loadSampleManifest, samplesDir } from "./samples.mjs";

const outDir = path.join(samplesDir, "dist");
await mkdir(outDir, { recursive: true });

for (const entry of await loadSampleManifest()) {
  const file = await buildSampleFile(entry);
  await writeFile(path.join(outDir, file.fileName), file.bytes);
  const scope = `Class ${entry.gradeId} · ${entry.subjectCode}${entry.chapter ? ` · chapter ${entry.chapter.number} (${entry.chapter.title})` : ""}`;
  console.log(`${file.fileName.padEnd(36)} ${String(file.bytes.byteLength).padStart(7)} bytes  ${scope}`);
}
console.log(`\nWrote ${outDir}`);
