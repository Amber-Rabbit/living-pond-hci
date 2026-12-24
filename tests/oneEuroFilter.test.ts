import { test } from "node:test";
import assert from "node:assert/strict";
import { OneEuroFilter, OneEuroFilter3D } from "../src/filters/oneEuroFilter.ts";

// Deterministic PRNG so the tests are reproducible.
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(rand: () => number): number {
  const u = Math.max(rand(), 1e-12);
  const v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function rms(xs: number[]): number {
  return Math.sqrt(xs.reduce((a, b) => a + b * b, 0) / xs.length);
}

const FPS = 60;

test("first sample passes through unchanged", () => {
  const f = new OneEuroFilter({ minCutoff: 1, beta: 0.01 });
  assert.equal(f.filter(0.42, 0), 0.42);
});

test("suppresses jitter on a stationary noisy signal", () => {
  const rand = mulberry32(7);
  const f = new OneEuroFilter({ minCutoff: 0.8, beta: 0.007 });
  const rawErr: number[] = [];
  const filtErr: number[] = [];
  for (let i = 0; i < 600; i++) {
    const t = i / FPS;
    const raw = 0.5 + gaussian(rand) * 0.01;
    const out = f.filter(raw, t);
    if (i > 60) {
      rawErr.push(raw - 0.5);
      filtErr.push(out - 0.5);
    }
  }
  const ratio = rms(filtErr) / rms(rawErr);
  assert.ok(ratio < 0.35, `expected strong jitter suppression, RMS ratio=${ratio.toFixed(3)}`);
});

test("suppresses frame-to-frame jitter (derivative of noise)", () => {
  const rand = mulberry32(11);
  const f = new OneEuroFilter({ minCutoff: 0.8, beta: 0.007 });
  const raw: number[] = [];
  const out: number[] = [];
  for (let i = 0; i < 600; i++) {
    const r = 0.5 + gaussian(rand) * 0.01;
    raw.push(r);
    out.push(f.filter(r, i / FPS));
  }
  const diff = (xs: number[]) => xs.slice(101).map((v, i) => v - xs[i + 100]);
  assert.ok(rms(diff(out)) < 0.3 * rms(diff(raw)));
});

test("tracks a step response and settles near the target", () => {
  const f = new OneEuroFilter({ minCutoff: 1.0, beta: 0.5 });
  let out = 0;
  for (let i = 0; i < 60; i++) out = f.filter(0, i / FPS);
  let settledAt = -1;
  for (let i = 60; i < 180; i++) {
    out = f.filter(1, i / FPS);
    if (settledAt < 0 && out > 0.95) settledAt = (i - 60) / FPS;
  }
  assert.ok(settledAt >= 0 && settledAt < 0.8, `step should settle within 0.8 s, got ${settledAt}`);
  assert.ok(Math.abs(out - 1) < 0.01, `final value ${out} should be ~1`);
});

test("beta reduces lag during fast motion", () => {
  const run = (beta: number) => {
    const f = new OneEuroFilter({ minCutoff: 1.0, beta });
    let err = 0;
    const n = 120;
    for (let i = 0; i < n; i++) {
      const t = i / FPS;
      const target = 2 * t; // fast ramp
      err += Math.abs(target - f.filter(target, t));
    }
    return err / n;
  };
  assert.ok(run(1.0) < run(0.0), "higher beta should reduce tracking lag");
});

test("handles duplicate or non-increasing timestamps without NaN", () => {
  const f = new OneEuroFilter();
  f.filter(0.1, 1.0);
  const a = f.filter(0.2, 1.0);
  const b = f.filter(0.3, 0.5);
  assert.ok(Number.isFinite(a) && Number.isFinite(b));
});

test("reset clears state", () => {
  const f = new OneEuroFilter();
  f.filter(0.1, 0);
  f.filter(0.9, 1 / FPS);
  f.reset();
  assert.equal(f.value(), null);
  assert.equal(f.filter(0.33, 5), 0.33);
});

test("3D filter smooths each axis independently", () => {
  const rand = mulberry32(3);
  const f = new OneEuroFilter3D({ minCutoff: 0.8, beta: 0.007 });
  let rawSq = 0;
  let outSq = 0;
  for (let i = 0; i < 600; i++) {
    const raw = { x: 0.2 + gaussian(rand) * 0.01, y: 0.5 + gaussian(rand) * 0.01, z: 0.8 + gaussian(rand) * 0.01 };
    const o = f.filter(raw, i / FPS);
    if (i > 60) {
      rawSq += (raw.x - 0.2) ** 2 + (raw.y - 0.5) ** 2 + (raw.z - 0.8) ** 2;
      outSq += (o.x - 0.2) ** 2 + (o.y - 0.5) ** 2 + (o.z - 0.8) ** 2;
    }
  }
  assert.ok(Math.sqrt(outSq / rawSq) < 0.35);
  f.reset();
  assert.deepEqual(f.filter({ x: 1, y: 2, z: 3 }, 0), { x: 1, y: 2, z: 3 });
});

test("rejects non-positive cutoff frequencies", () => {
  assert.throws(() => new OneEuroFilter({ minCutoff: 0 }));
});
