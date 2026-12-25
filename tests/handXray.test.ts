import { test } from "node:test";
import assert from "node:assert/strict";
import {
  HAND_CONNECTIONS,
  SAMPLE_OPEN_PALM,
  boneSegments,
  formatGestureBadge,
  isPreviewXray,
  projectLandmark,
  projectLandmarks,
} from "../src/hci/handXray.ts";

test("MediaPipe skeleton has 21 connections covering every fingertip", () => {
  assert.equal(HAND_CONNECTIONS.length, 21);
  const used = new Set(HAND_CONNECTIONS.flat());
  for (let i = 0; i < 21; i++) assert.ok(used.has(i), `landmark ${i} missing from bones`);
  for (const tip of [4, 8, 12, 16, 20]) {
    assert.ok(HAND_CONNECTIONS.some(([a, b]) => a === tip || b === tip));
  }
});

test("projectLandmark mirrors selfie x and scales into canvas pixels", () => {
  const p = projectLandmark({ x: 0.25, y: 0.5 }, 176, 96, true);
  assert.equal(p.x, 0.75 * 176);
  assert.equal(p.y, 0.5 * 96);
  const raw = projectLandmark({ x: 0.25, y: 0.5 }, 176, 96, false);
  assert.equal(raw.x, 0.25 * 176);
});

test("projectLandmarks returns 21 mirrored points and ignores short inputs", () => {
  const pts = projectLandmarks(SAMPLE_OPEN_PALM, 160, 120, true);
  assert.equal(pts.length, 21);
  assert.ok(Math.abs(pts[0].x - (1 - SAMPLE_OPEN_PALM[0].x) * 160) < 1e-9);
  assert.equal(projectLandmarks(SAMPLE_OPEN_PALM.slice(0, 8), 160, 120, true).length, 0);
  assert.equal(projectLandmarks(null, 160, 120, true).length, 0);
});

test("bone segments follow HAND_CONNECTIONS after projection", () => {
  const bones = boneSegments(SAMPLE_OPEN_PALM, 176, 96, true);
  assert.equal(bones.length, HAND_CONNECTIONS.length);
  const wrist = projectLandmark(SAMPLE_OPEN_PALM[0], 176, 96, true);
  const thumb = projectLandmark(SAMPLE_OPEN_PALM[1], 176, 96, true);
  assert.deepEqual(bones[0], { from: wrist, to: thumb, a: 0, b: 1 });
});

test("gesture badge labels stay bilingual and compact", () => {
  assert.equal(formatGestureBadge({ present: false, gesture: "NONE" }), "WAITING · 请伸出手");
  assert.equal(formatGestureBadge({ present: true, gesture: "PALM_GLIDE" }), "OPEN PALM · 轻拂");
  assert.equal(formatGestureBadge({ present: true, gesture: "FIST_GATHER" }), "FIST · 双鲤聚沙");
  assert.equal(formatGestureBadge({ present: true, gesture: "PINCH_ZOOM" }), "PINCH · 景深微调");
  assert.equal(formatGestureBadge({ present: true, gesture: "PALM_GLIDE", swipe: 1 }), "SWIPE · 换景");
  assert.equal(formatGestureBadge({ present: true, gesture: "FIST_GATHER", swipe: -1 }), "SWIPE · 换景");
});

test("previewXray query is opt-in and does not affect the default URL", () => {
  assert.equal(isPreviewXray(""), false);
  assert.equal(isPreviewXray("?previewXray=1"), true);
  assert.equal(isPreviewXray("?previewXray=0"), false);
});
