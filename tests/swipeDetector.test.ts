import { test } from "node:test";
import assert from "node:assert/strict";
import { SwipeDetector } from "../src/hci/swipeDetector.ts";
import { gardenDepth, gardenMotion, luminance, liftGold, particleBudget } from "../src/sand/importanceSample.ts";

test("swipe detector ignores the first sample", () => {
  const s = new SwipeDetector(1.0, 800);
  assert.equal(s.update(0.2, 0, true), 0);
});

test("fast rightward palm travel fires +1 once, then cools down", () => {
  const s = new SwipeDetector(1.0, 800);
  s.update(0.2, 0, true);
  assert.equal(s.update(0.55, 100, true), 1);
  assert.equal(s.update(0.9, 180, true), 0);
});

test("slow drift does not count as a swipe", () => {
  const s = new SwipeDetector(1.12, 800);
  s.update(0.5, 0, true);
  assert.equal(s.update(0.52, 200, true), 0);
});

test("disabled palm pose never fires", () => {
  const s = new SwipeDetector(1.0, 800);
  s.update(0.2, 0, false);
  assert.equal(s.update(0.8, 80, false), 0);
});

test("luminance weights green most heavily", () => {
  assert.ok(luminance(0, 255, 0) > luminance(255, 0, 0));
  assert.ok(luminance(255, 255, 255) > 0.99);
});

test("liftGold keeps champagne warmer than cool blue", () => {
  const [r, g, b] = liftGold(210, 170, 90);
  assert.ok(r > b && g > b);
});

test("particle budget drops on mobile and low-DPR viewports", () => {
  assert.equal(particleBudget(1280, 2), 65_000);
  assert.equal(particleBudget(1280, 1), 65_000);
  assert.equal(particleBudget(390, 3), 36_000);
  assert.equal(particleBudget(1280, 0.75), 36_000);
});

test("garden depth and motion stay finite for each master", () => {
  for (const id of ["lotus", "pavilion", "moongate", "skiff", "koi"] as const) {
    const z = gardenDepth(id, 0.5, 0.5, 0.4);
    const m = gardenMotion(id, 0.5, 0.5, 0.4, false);
    assert.ok(Number.isFinite(z) && Number.isFinite(m));
  }
});
