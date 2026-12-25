/**
 * Hand X-ray helpers — landmark projection, MediaPipe bone connections,
 * bilingual gesture badges, and a sample open-palm pose for preview harnesses.
 *
 * Drawing stays on a 2D canvas of mirrored landmarks only. Raw webcam frames
 * are never part of this module.
 */

export interface HandPoint {
  x: number;
  y: number;
}

export type XrayGesture = "NONE" | "PALM_GLIDE" | "FIST_GATHER" | "PINCH_ZOOM";

/** MediaPipe 21-point hand skeleton. */
export const HAND_CONNECTIONS: ReadonlyArray<readonly [number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [0, 17], [17, 18], [18, 19], [19, 20],
];

export const FINGERTIPS = [4, 8, 12, 16, 20] as const;
export const KNUCKLES = [5, 9, 13, 17] as const;

export const XRAY_BONE = "#F6EFE0";
export const XRAY_GOLD = "#D9B36C";
export const XRAY_AMBER = "#E0B15A";

/**
 * Project a normalized landmark into canvas pixels.
 * `mirror` flips x so a selfie-camera hand matches the visitor's movement.
 */
export function projectLandmark(
  point: HandPoint,
  width: number,
  height: number,
  mirror = false,
): HandPoint {
  const x = mirror ? 1 - point.x : point.x;
  return {
    x: x * width,
    y: point.y * height,
  };
}

export function projectLandmarks(
  landmarks: HandPoint[] | null | undefined,
  width: number,
  height: number,
  mirror = false,
): HandPoint[] {
  if (!landmarks || landmarks.length < 21) return [];
  return landmarks.slice(0, 21).map((p) => projectLandmark(p, width, height, mirror));
}

export function boneSegments(
  landmarks: HandPoint[] | null | undefined,
  width: number,
  height: number,
  mirror = false,
): Array<{ from: HandPoint; to: HandPoint; a: number; b: number }> {
  const pts = projectLandmarks(landmarks, width, height, mirror);
  if (pts.length < 21) return [];
  return HAND_CONNECTIONS.map(([a, b]) => ({ from: pts[a], to: pts[b], a, b }));
}

export interface GestureBadgeInput {
  present: boolean;
  gesture: XrayGesture;
  swipe?: -1 | 0 | 1;
}

/** Compact bilingual PIP badge, e.g. `FIST · 双鲤聚沙`. */
export function formatGestureBadge(input: GestureBadgeInput): string {
  if (input.swipe === -1 || input.swipe === 1) return "SWIPE · 换景";
  if (!input.present) return "WAITING · 请伸出手";
  switch (input.gesture) {
    case "PALM_GLIDE":
      return "OPEN PALM · 轻拂";
    case "FIST_GATHER":
      return "FIST · 双鲤聚沙";
    case "PINCH_ZOOM":
      return "PINCH · 景深微调";
    default:
      return "WAITING · 请伸出手";
  }
}

/**
 * Anatomically plausible open-palm sample in camera space (unmirrored).
 * Used by `?previewXray=1` so the PIP can be screenshotted without a camera.
 */
export const SAMPLE_OPEN_PALM: HandPoint[] = [
  { x: 0.50, y: 0.86 }, // 0 wrist
  { x: 0.40, y: 0.76 }, // 1 thumb CMC
  { x: 0.32, y: 0.68 }, // 2
  { x: 0.25, y: 0.60 }, // 3
  { x: 0.19, y: 0.52 }, // 4 thumb tip
  { x: 0.41, y: 0.62 }, // 5 index MCP
  { x: 0.39, y: 0.48 }, // 6
  { x: 0.38, y: 0.36 }, // 7
  { x: 0.37, y: 0.24 }, // 8 index tip
  { x: 0.50, y: 0.60 }, // 9 middle MCP
  { x: 0.50, y: 0.44 }, // 10
  { x: 0.50, y: 0.30 }, // 11
  { x: 0.50, y: 0.16 }, // 12 middle tip
  { x: 0.59, y: 0.62 }, // 13 ring MCP
  { x: 0.61, y: 0.48 }, // 14
  { x: 0.62, y: 0.36 }, // 15
  { x: 0.63, y: 0.25 }, // 16 ring tip
  { x: 0.67, y: 0.66 }, // 17 pinky MCP
  { x: 0.71, y: 0.55 }, // 18
  { x: 0.74, y: 0.46 }, // 19
  { x: 0.77, y: 0.37 }, // 20 pinky tip
];

export function isPreviewXray(search = typeof location === "undefined" ? "" : location.search): boolean {
  try {
    return new URLSearchParams(search).get("previewXray") === "1";
  } catch {
    return false;
  }
}
