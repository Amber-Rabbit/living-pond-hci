import "./style.css";
import { LivingPondScene } from "./pond/livingPondScene";
import { GestureController, type GestureState, type GestureStatus } from "./hci/gestureController";

const stage = document.getElementById("stage")!;
const statusEl = document.getElementById("status")!;
const gestureBtn = document.getElementById("gesture-toggle") as HTMLButtonElement;
const stillBtn = document.getElementById("still-toggle") as HTMLButtonElement;
const gestureLabel = document.getElementById("gesture-name")!;
const previewBox = document.getElementById("preview")!;
const cursor = document.getElementById("cursor")!;
const fallbackNote = document.getElementById("fallback-note")!;

const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

const pond = new LivingPondScene(stage, {
  reducedMotion: motionQuery.matches,
  onFallback: () => {
    fallbackNote.hidden = false;
  },
});
motionQuery.addEventListener("change", (e) => pond.setReducedMotion(e.matches));

// Still Water: on by default when the OS asks for reduced motion.
let still = motionQuery.matches;
function applyStill() {
  pond.setStillWater(still);
  stillBtn.setAttribute("aria-pressed", String(still));
  stillBtn.textContent = still ? "Still Water · on" : "Still Water · off";
}
applyStill();
stillBtn.addEventListener("click", () => {
  still = !still;
  applyStill();
});

// Keyboard: first-class controls.
window.addEventListener("keydown", (e) => {
  const tag = (e.target as HTMLElement)?.tagName;
  if (tag === "BUTTON" && (e.key === " " || e.key === "Enter")) return;
  if (pond.handleKey(e.key)) e.preventDefault();
});

// ------------------------------------------------------------- gestures
let lastRippleGesture = "";
const gestures = new GestureController({
  onStatus: (s: GestureStatus, detail?: string) => {
    const labels: Record<GestureStatus, string> = {
      off: "Gesture mode off · mouse, touch and keyboard active",
      loading: "Loading local hand model…",
      on: "Gesture mode on · running locally in your browser",
      denied: "Camera permission declined · mouse, touch and keyboard still work",
      error: "Could not start gesture mode · mouse, touch and keyboard still work",
      unsupported: "Camera not supported here · mouse, touch and keyboard still work",
    };
    statusEl.textContent = labels[s];
    if (detail && (s === "error" || s === "denied")) console.info("[gesture]", detail);
    const on = s === "on";
    gestureBtn.setAttribute("aria-pressed", String(on));
    gestureBtn.textContent = on ? "Turn off Gesture Mode" : "Gesture Mode (local, opt-in)";
    gestureBtn.disabled = s === "loading";
    previewBox.hidden = !on;
    if (on && gestures.preview && !previewBox.contains(gestures.preview)) previewBox.appendChild(gestures.preview);
    if (!on) {
      cursor.hidden = true;
      gestureLabel.textContent = "—";
      pond.input.zoom = 0.5;
      if (pond.input.mode === "gather") pond.input.mode = "follow";
    }
  },
  onState: (g: GestureState) => {
    if (!gestures.enabled) return;
    if (!g.present) {
      gestureLabel.textContent = "no hand";
      cursor.hidden = true;
      if (pond.input.mode === "gather") pond.input.mode = "follow";
      return;
    }
    const nx = g.palm.x * 2 - 1;
    const ny = -(g.palm.y * 2 - 1);
    pond.input.x = nx;
    pond.input.y = ny;
    pond.input.active = true;
    cursor.hidden = false;
    cursor.style.left = `${g.palm.x * 100}%`;
    cursor.style.top = `${g.palm.y * 100}%`;
    cursor.dataset.gesture = g.gesture;

    switch (g.gesture) {
      case "PALM_GLIDE":
        pond.input.mode = "follow";
        gestureLabel.textContent = "Palm glide · 掌游";
        break;
      case "FIST_GATHER":
        pond.input.mode = "gather";
        gestureLabel.textContent = "Fist gather · 握聚";
        break;
      case "PINCH_ZOOM":
        pond.input.mode = "follow";
        pond.input.zoom = g.zoom;
        gestureLabel.textContent = "Pinch zoom · 捏合缩放";
        break;
      default:
        gestureLabel.textContent = "…";
    }
    if (g.gesture !== lastRippleGesture && g.gesture !== "NONE") {
      pond.rippleAtNdc(nx, ny, 0.8);
      lastRippleGesture = g.gesture;
    }
  },
});

gestureBtn.addEventListener("click", async () => {
  if (gestures.enabled) gestures.disable();
  else await gestures.enable();
});

// Release camera + GPU resources when leaving the page.
window.addEventListener("pagehide", () => {
  gestures.dispose();
  pond.dispose();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden && gestures.enabled) gestures.disable();
});
