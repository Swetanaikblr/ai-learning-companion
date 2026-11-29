"use client";

// Small sounds made with the Web Audio API (no audio files to host or download).

let context: AudioContext | null = null;
function audio() {
  if (typeof window === "undefined") return null;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  context ??= new Ctor();
  if (context.state === "suspended") void context.resume();
  return context;
}

/** A school-bell "ding-ding" (two bright, ringing strikes). */
export function playBell(strikes = 3) {
  const ctx = audio();
  if (!ctx) return;
  for (let s = 0; s < strikes; s++) {
    const start = ctx.currentTime + s * 0.45;
    for (const [freq, gain] of [[880, 0.28], [1760, 0.12], [2640, 0.06]] as const) {
      const osc = ctx.createOscillator();
      const amp = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      amp.gain.setValueAtTime(0, start);
      amp.gain.linearRampToValueAtTime(gain, start + 0.01);
      amp.gain.exponentialRampToValueAtTime(0.0001, start + 1.4);
      osc.connect(amp).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 1.5);
    }
  }
}

/** A short burst of applause (many quick claps of filtered noise) and a happy chime. */
export function playApplause(seconds = 2.2) {
  const ctx = audio();
  if (!ctx) return;
  const claps = Math.round(seconds * 22);
  for (let i = 0; i < claps; i++) {
    const at = ctx.currentTime + Math.random() * seconds;
    const length = 0.06;
    const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * length), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let j = 0; j < data.length; j++) data[j] = (Math.random() * 2 - 1) * Math.exp(-j / (data.length / 6));
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = 1200 + Math.random() * 1400;
    const amp = ctx.createGain();
    amp.gain.value = 0.25 * (1 - (at - ctx.currentTime) / (seconds * 1.4));
    src.connect(filter).connect(amp).connect(ctx.destination);
    src.start(at);
  }
  // rising "ta-da" chime
  [523, 659, 784, 1047].forEach((freq, i) => {
    const start = ctx.currentTime + i * 0.12;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.value = freq;
    amp.gain.setValueAtTime(0.15, start);
    amp.gain.exponentialRampToValueAtTime(0.0001, start + 0.6);
    osc.connect(amp).connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.65);
  });
}

/** An alarm-clock "beep-beep-beep-beep" for a few seconds. Returns a function that stops it. */
export function playAlarm(seconds = 6) {
  const ctx = audio();
  if (!ctx) return () => {};
  const master = ctx.createGain();
  master.gain.value = 0.22;
  master.connect(ctx.destination);
  const start = ctx.currentTime;
  for (let t = 0; t < seconds; t += 1) {
    for (let b = 0; b < 4; b++) {
      const at = start + t + b * 0.12;
      const osc = ctx.createOscillator();
      const amp = ctx.createGain();
      osc.type = "square";
      osc.frequency.value = 1180;
      amp.gain.setValueAtTime(0, at);
      amp.gain.linearRampToValueAtTime(0.5, at + 0.005);
      amp.gain.setValueAtTime(0.5, at + 0.07);
      amp.gain.linearRampToValueAtTime(0, at + 0.08);
      osc.connect(amp).connect(master);
      osc.start(at);
      osc.stop(at + 0.09);
    }
  }
  return () => {
    master.gain.cancelScheduledValues(ctx.currentTime);
    master.gain.setValueAtTime(0, ctx.currentTime);
    master.disconnect();
  };
}

/** A friendly two-tone "bee-boop" for reminders. */
export function playBeep() {
  const ctx = audio();
  if (!ctx) return;
  [[880, 0], [1320, 0.18]].forEach(([freq, delay]) => {
    const at = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    amp.gain.setValueAtTime(0, at);
    amp.gain.linearRampToValueAtTime(0.25, at + 0.02);
    amp.gain.exponentialRampToValueAtTime(0.0001, at + 0.35);
    osc.connect(amp).connect(ctx.destination);
    osc.start(at);
    osc.stop(at + 0.4);
  });
}
