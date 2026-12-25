/**
 * Gesture controller — lazy-loaded MediaPipe Hand Landmarker.
 *
 * Privacy-by-Design:
 *  - The camera is OFF by default. Nothing is requested until the visitor
 *    explicitly calls `enable()` from a user gesture (button click).
 *  - Inference runs 100% locally in the browser (WASM). No frame, landmark or
 *    derived signal is uploaded anywhere.
 *  - `disable()` / `dispose()` stop every MediaStreamTrack, detach the video,
 *    and close the landmarker so the camera indicator turns off.
 *
 * Pipeline:
 *  camera frame -> HandLandmarker (21 landmarks) -> feature extraction
 *  (palm centroid, pinch distance, hand openness) -> One-Euro filters
 *  -> hysteresis state machine -> 3 semantic gestures.
 */
import { OneEuroFilter, OneEuroFilter3D } from "../filters/oneEuroFilter.ts";
import type { HandLandmarker as HandLandmarkerType, NormalizedLandmark } from "@mediapipe/tasks-vision";

export type GestureName = "NONE" | "PALM_GLIDE" | "FIST_GATHER" | "PINCH_ZOOM";
export type GestureStatus = "off" | "loading" | "on" | "denied" | "error" | "unsupported";

export interface GestureState {
  /** Whether a hand is currently visible. */
  present: boolean;
  gesture: GestureName;
  /** Mirrored palm centroid in [0,1] screen space (x right, y down). */
  palm: { x: number; y: number };
  /** Filtered pinch distance, normalized by palm size (small = pinched). */
  pinch: number;
  /** Filtered hand openness in [0,1] (0 = fist, 1 = open palm). */
  openness: number;
  /** 0..1 zoom factor derived from pinch while PINCH_ZOOM is active. */
  zoom: number;
  /** Raw 21 landmarks (mirrored x) for optional debug overlay. */
  landmarks: { x: number; y: number }[] | null;
}

export interface GestureControllerOptions {
  /** URL of the hand_landmarker.task model. Default: Google-hosted public model. */
  modelAssetPath?: string;
  /** URL of the MediaPipe WASM runtime folder. Default: same-origin ./mediapipe/wasm */
  wasmPath?: string;
  onState?: (s: GestureState) => void;
  onStatus?: (s: GestureStatus, detail?: string) => void;
  /** Frames a candidate gesture must persist before switching (debounce). */
  stableFrames?: number;
}

export const DEFAULT_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

// Hysteresis thresholds (enter / exit) on normalized features.
const PINCH_ENTER = 0.32;
const PINCH_EXIT = 0.48;
const FIST_ENTER = 0.35;
const FIST_EXIT = 0.5;

const TIPS = [8, 12, 16, 20];
const PIPS = [6, 10, 14, 18];

function dist(a: NormalizedLandmark, b: NormalizedLandmark): number {
  return Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));
}

/** Pure feature extraction from 21 hand landmarks (exported for tests). */
export function extractFeatures(lm: NormalizedLandmark[]) {
  const palmIdx = [0, 5, 9, 13, 17];
  let px = 0, py = 0, pz = 0;
  for (const i of palmIdx) { px += lm[i].x; py += lm[i].y; pz += lm[i].z ?? 0; }
  const palm = { x: px / 5, y: py / 5, z: pz / 5 };
  // Palm size: wrist -> middle MCP, stable across finger poses.
  const size = Math.max(dist(lm[0], lm[9]), 1e-4);
  const pinch = dist(lm[4], lm[8]) / size;
  // Openness: for each finger compare tip-to-wrist vs pip-to-wrist.
  let open = 0;
  for (let k = 0; k < 4; k++) {
    const tip = dist(lm[TIPS[k]], lm[0]);
    const pip = Math.max(dist(lm[PIPS[k]], lm[0]), 1e-4);
    // ratio ~1.6 extended, ~0.9 curled
    open += Math.min(1, Math.max(0, (tip / pip - 0.95) / 0.6));
  }
  return { palm, size, pinch, openness: open / 4 };
}

/** Hysteresis state machine with frame debounce (exported for tests). */
export class GestureStateMachine {
  state: GestureName = "NONE";
  private candidate: GestureName = "NONE";
  private count = 0;
  private stableFrames: number;

  constructor(stableFrames = 3) {
    this.stableFrames = stableFrames;
  }

  update(present: boolean, pinch: number, openness: number): GestureName {
    if (!present) {
      this.state = "NONE";
      this.candidate = "NONE";
      this.count = 0;
      return this.state;
    }
    let next: GestureName;
    // Keep the current state until its exit threshold is crossed.
    if (this.state === "PINCH_ZOOM" && pinch < PINCH_EXIT) next = "PINCH_ZOOM";
    else if (this.state === "FIST_GATHER" && openness < FIST_EXIT && pinch >= PINCH_ENTER) next = "FIST_GATHER";
    else if (pinch < PINCH_ENTER) next = "PINCH_ZOOM";
    else if (openness < FIST_ENTER) next = "FIST_GATHER";
    else next = "PALM_GLIDE";

    if (next === this.state) {
      this.candidate = next;
      this.count = 0;
    } else if (next === this.candidate) {
      this.count++;
      if (this.count >= this.stableFrames || this.state === "NONE") {
        this.state = next;
        this.count = 0;
      }
    } else {
      this.candidate = next;
      this.count = 1;
      if (this.state === "NONE") this.state = next;
    }
    return this.state;
  }

  reset(): void {
    this.state = "NONE";
    this.candidate = "NONE";
    this.count = 0;
  }
}

export class GestureController {
  private opts: GestureControllerOptions;
  private landmarker: HandLandmarkerType | null = null;
  private stream: MediaStream | null = null;
  private video: HTMLVideoElement | null = null;
  private raf = 0;
  private running = false;
  private lastVideoTime = -1;
  status: GestureStatus = "off";

  private palmFilter = new OneEuroFilter3D({ minCutoff: 1.05, beta: 0.045 });
  private pinchFilter = new OneEuroFilter({ minCutoff: 1.35, beta: 0.06 });
  private openFilter = new OneEuroFilter({ minCutoff: 1.25, beta: 0.045 });
  private fsm: GestureStateMachine;

  state: GestureState = {
    present: false, gesture: "NONE", palm: { x: 0.5, y: 0.5 },
    pinch: 1, openness: 1, zoom: 0.5, landmarks: null,
  };

  constructor(opts: GestureControllerOptions = {}) {
    this.opts = opts;
    this.fsm = new GestureStateMachine(opts.stableFrames ?? 3);
  }

  get enabled(): boolean {
    return this.running;
  }

  /** The preview element (mirrored), available while enabled. */
  get preview(): HTMLVideoElement | null {
    return this.video;
  }

  static isSupported(): boolean {
    return typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia;
  }

  private setStatus(s: GestureStatus, detail?: string) {
    this.status = s;
    this.opts.onStatus?.(s, detail);
  }

  /** Must be called from a user gesture. Requests the camera only now. */
  async enable(): Promise<boolean> {
    if (this.running) return true;
    if (!GestureController.isSupported()) {
      this.setStatus("unsupported", "Camera API unavailable");
      return false;
    }
    this.setStatus("loading");
    try {
      // 1. Lazy-load the vision runtime only when the visitor opts in.
      const vision = await import("@mediapipe/tasks-vision");
      const wasmPath = this.opts.wasmPath ?? new URL("mediapipe/wasm", document.baseURI).href;
      const fileset = await vision.FilesetResolver.forVisionTasks(wasmPath);
      if (!this.landmarker) {
        this.landmarker = await vision.HandLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: this.opts.modelAssetPath ?? DEFAULT_MODEL_URL, delegate: "GPU" },
          runningMode: "VIDEO",
          numHands: 1,
          minHandDetectionConfidence: 0.6,
          minTrackingConfidence: 0.6,
        });
      }
      // 2. Ask for the camera (user-facing), low resolution is enough.
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      const video = document.createElement("video");
      video.playsInline = true;
      video.muted = true;
      video.autoplay = true;
      video.srcObject = this.stream;
      await video.play();
      this.video = video;
      this.running = true;
      this.lastVideoTime = -1;
      this.palmFilter.reset();
      this.pinchFilter.reset();
      this.openFilter.reset();
      this.fsm.reset();
      this.setStatus("on");
      this.loop();
      return true;
    } catch (err) {
      this.stopTracks();
      const name = (err as DOMException)?.name ?? "";
      this.setStatus(name === "NotAllowedError" || name === "SecurityError" ? "denied" : "error", String(err));
      return false;
    }
  }

  private loop = () => {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.loop);
    const v = this.video;
    if (!v || !this.landmarker || v.readyState < 2 || v.currentTime === this.lastVideoTime) return;
    this.lastVideoTime = v.currentTime;
    const nowMs = performance.now();
    let result;
    try {
      result = this.landmarker.detectForVideo(v, nowMs);
    } catch {
      return;
    }
    const t = nowMs / 1000;
    const hand = result.landmarks?.[0];
    if (hand && hand.length >= 21) {
      const f = extractFeatures(hand);
      // Mirror x so moving your hand right moves the cursor right.
      const palm = this.palmFilter.filter({ x: 1 - f.palm.x, y: f.palm.y, z: f.palm.z }, t);
      const pinch = this.pinchFilter.filter(f.pinch, t);
      const openness = this.openFilter.filter(f.openness, t);
      const gesture = this.fsm.update(true, pinch, openness);
      const zoom = Math.min(1, Math.max(0, (pinch - PINCH_ENTER * 0.4) / (PINCH_EXIT * 1.6)));
      this.state = {
        present: true,
        gesture,
        palm: { x: Math.min(1, Math.max(0, palm.x)), y: Math.min(1, Math.max(0, palm.y)) },
        pinch, openness, zoom,
        landmarks: hand.map((p) => ({ x: 1 - p.x, y: p.y })),
      };
    } else {
      this.fsm.update(false, 1, 1);
      this.state = { ...this.state, present: false, gesture: "NONE", landmarks: null };
    }
    this.opts.onState?.(this.state);
  };

  private stopTracks() {
    if (this.stream) {
      for (const track of this.stream.getTracks()) track.stop();
      this.stream = null;
    }
    if (this.video) {
      this.video.pause();
      this.video.srcObject = null;
      this.video = null;
    }
  }

  /** Turn the camera off and release all media resources. */
  disable(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.stopTracks();
    this.fsm.reset();
    this.state = { ...this.state, present: false, gesture: "NONE", landmarks: null };
    this.opts.onState?.(this.state);
    if (this.status === "on" || this.status === "loading") this.setStatus("off");
  }

  /** Full teardown, including the landmarker. */
  dispose(): void {
    this.disable();
    this.landmarker?.close();
    this.landmarker = null;
  }
}
