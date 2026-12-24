import { test } from "node:test";
import assert from "node:assert/strict";
import { GestureStateMachine, extractFeatures } from "../src/hci/gestureController.ts";
import type { NormalizedLandmark } from "@mediapipe/tasks-vision";

test("no hand -> NONE", () => {
  const m = new GestureStateMachine();
  assert.equal(m.update(false, 1, 1), "NONE");
});

test("open palm -> PALM_GLIDE", () => {
  const m = new GestureStateMachine(3);
  assert.equal(m.update(true, 1.0, 0.95), "PALM_GLIDE");
});

test("debounce: a one-frame blip does not switch gesture", () => {
  const m = new GestureStateMachine(3);
  m.update(true, 1.0, 0.95);
  m.update(true, 0.1, 0.95); // single pinch frame
  assert.equal(m.state, "PALM_GLIDE");
  m.update(true, 1.0, 0.95);
  assert.equal(m.state, "PALM_GLIDE");
});

test("sustained fist -> FIST_GATHER, sustained pinch -> PINCH_ZOOM", () => {
  const m = new GestureStateMachine(3);
  m.update(true, 1.0, 0.95);
  for (let i = 0; i < 4; i++) m.update(true, 1.0, 0.1);
  assert.equal(m.state, "FIST_GATHER");
  for (let i = 0; i < 4; i++) m.update(true, 0.15, 0.6);
  assert.equal(m.state, "PINCH_ZOOM");
});

test("hysteresis: pinch stays active between enter and exit thresholds", () => {
  const m = new GestureStateMachine(2);
  m.update(true, 1.0, 0.95);
  for (let i = 0; i < 3; i++) m.update(true, 0.2, 0.9);
  assert.equal(m.state, "PINCH_ZOOM");
  for (let i = 0; i < 5; i++) m.update(true, 0.4, 0.9); // between 0.32 and 0.48
  assert.equal(m.state, "PINCH_ZOOM");
  for (let i = 0; i < 3; i++) m.update(true, 0.8, 0.9);
  assert.equal(m.state, "PALM_GLIDE");
});

test("losing the hand resets to NONE", () => {
  const m = new GestureStateMachine();
  m.update(true, 1, 1);
  assert.equal(m.update(false, 1, 1), "NONE");
});

function hand(curl: boolean, pinchClose: boolean): NormalizedLandmark[] {
  const lm: NormalizedLandmark[] = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.8, z: 0, visibility: 1 }));
  lm[0] = { x: 0.5, y: 0.9, z: 0, visibility: 1 };
  const xs = [0.42, 0.47, 0.52, 0.57];
  const mcps = [5, 9, 13, 17];
  mcps.forEach((m, i) => (lm[m] = { x: xs[i], y: 0.7, z: 0, visibility: 1 }));
  [6, 10, 14, 18].forEach((m, i) => (lm[m] = { x: xs[i], y: 0.6, z: 0, visibility: 1 }));
  [8, 12, 16, 20].forEach((m, i) => (lm[m] = { x: xs[i], y: curl ? 0.66 : 0.45, z: 0, visibility: 1 }));
  lm[2] = { x: 0.4, y: 0.78, z: 0, visibility: 1 };
  lm[3] = { x: 0.38, y: 0.72, z: 0, visibility: 1 };
  lm[4] = pinchClose ? { x: 0.46, y: 0.47, z: 0, visibility: 1 } : { x: 0.34, y: 0.64, z: 0, visibility: 1 };
  if (pinchClose) lm[8] = { x: 0.45, y: 0.47, z: 0, visibility: 1 };
  return lm;
}

test("feature extraction: open palm is more open than a fist", () => {
  const open = extractFeatures(hand(false, false));
  const fist = extractFeatures(hand(true, false));
  assert.ok(open.openness > 0.8, `open=${open.openness}`);
  assert.ok(fist.openness < 0.35, `fist=${fist.openness}`);
});

test("feature extraction: pinch distance shrinks when thumb meets index", () => {
  const open = extractFeatures(hand(false, false));
  const pinched = extractFeatures(hand(false, true));
  assert.ok(pinched.pinch < 0.32, `pinched=${pinched.pinch}`);
  assert.ok(open.pinch > pinched.pinch);
});
