// WAV files for the natural voice (pure; used by the server and tests).

/** A WAV header for 16-bit mono PCM. */
export function wavFromPcm(pcm: Uint8Array, rate = 24000) {
  const header = new ArrayBuffer(44);
  const v = new DataView(header);
  const text = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF");
  v.setUint32(4, 36 + pcm.length, true);
  text(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  text(36, "data");
  v.setUint32(40, pcm.length, true);
  const out = new Uint8Array(44 + pcm.length);
  out.set(new Uint8Array(header), 0);
  out.set(pcm, 44);
  return out;
}

/** The model's audio as a WAV file: some models send WAV, others raw PCM ("audio/L16;rate=24000"). */
export function toWav(bytes: Uint8Array, mimeType: string) {
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) return bytes;
  const rate = Number(/rate=(\d+)/i.exec(mimeType)?.[1] ?? 24000);
  return wavFromPcm(bytes, rate);
}
