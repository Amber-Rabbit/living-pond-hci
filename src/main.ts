import "./style.css";
import { SandGardenScene } from "./sand/sandGardenScene";
import { GestureController, type GestureState, type GestureStatus } from "./hci/gestureController";
import { SwipeDetector } from "./hci/swipeDetector";
import { isPreviewXray } from "./hci/handXray";
import { HandXrayPreview } from "./hci/handXrayPreview";

const stage = document.getElementById("stage")!;
const statusEl = document.getElementById("status")!;
const gestureBtn = document.getElementById("gesture-toggle") as HTMLButtonElement;
const stillBtn = document.getElementById("still-toggle") as HTMLButtonElement;
const xrayHost = document.getElementById("xray-pip")!;
const videoHost = document.getElementById("gesture-video-host")!;
const cursor = document.getElementById("cursor")!;
const fallbackNote = document.getElementById("fallback-note")!;
const pills = Array.from(document.querySelectorAll<HTMLButtonElement>(".pill"));

const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
const previewXray = isPreviewXray();
const xray = new HandXrayPreview(xrayHost);

const garden = new SandGardenScene(stage, {
  reducedMotion: motionQuery.matches,
  onFallback: () => {
    fallbackNote.hidden = false;
  },
  onGarden: (index) => syncPills(index),
});
motionQuery.addEventListener("change", (e) => garden.setReducedMotion(e.matches));

function syncPills(index: number) {
  for (const pill of pills) {
    const on = Number(pill.dataset.garden) === index;
    pill.setAttribute("aria-pressed", String(on));
  }
}

for (const pill of pills) {
  pill.addEventListener("click", () => {
    const index = Number(pill.dataset.garden);
    const dir = index >= garden.gardenIndex ? 1 : -1;
    garden.setGarden(index, dir);
    syncPills(index);
  });
}

let still = motionQuery.matches;
function applyStill() {
  garden.setStillWater(still);
  stillBtn.setAttribute("aria-pressed", String(still));
}
applyStill();
stillBtn.addEventListener("click", () => {
  still = !still;
  applyStill();
});

window.addEventListener("keydown", (e) => {
  const tag = (e.target as HTMLElement)?.tagName;
  if (tag === "BUTTON" && (e.key === " " || e.key === "Enter")) return;
  if (e.key.toLowerCase() === "s") {
    still = !still;
    applyStill();
    e.preventDefault();
    return;
  }
  if (garden.handleKey(e.key, true)) e.preventDefault();
  if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "1" || e.key === "2" || e.key === "3" || e.key === "4") {
    syncPills(garden.gardenIndex);
  }
});
window.addEventListener("keyup", (e) => {
  if (garden.handleKey(e.key, false)) e.preventDefault();
});

const swipe = new SwipeDetector(1.12, 1100);
let spaceHeld = false;

function attachHiddenVideo() {
  const video = gestures.preview;
  if (video && !videoHost.contains(video)) videoHost.appendChild(video);
}

const gestures = new GestureController({
  onStatus: (s: GestureStatus, detail?: string) => {
    const labels: Record<GestureStatus, string> = {
      off: "Camera off · mouse, touch and keyboard active",
      loading: "Loading local hand model… · 正在本地开启手势",
      on: "Gesture on · 本地推理，绝不上传画面",
      denied: "Camera permission declined · mouse, touch and keyboard still work",
      error: "Could not start gesture mode · mouse, touch and keyboard still work",
      unsupported: "Camera not supported here · mouse, touch and keyboard still work",
    };
    statusEl.textContent = labels[s];
    if (detail && (s === "error" || s === "denied")) console.info("[gesture]", detail);
    const on = s === "on";
    gestureBtn.setAttribute("aria-pressed", String(on));
    gestureBtn.textContent = on ? "Turn off Hand Gesture · 关闭手势" : "Enable Hand Gesture · 开启手势交互";
    gestureBtn.disabled = s === "loading";
    if (on) {
      attachHiddenVideo();
      xray.activate();
      xray.update({ present: false, gesture: "NONE", landmarks: null, mirrored: true });
    } else if (!previewXray) {
      xray.deactivate();
      videoHost.replaceChildren();
      cursor.hidden = true;
      garden.input.zoom = 1;
      if (!spaceHeld) garden.input.gathering = false;
      swipe.reset();
    }
  },
  onState: (g: GestureState) => {
    if (!gestures.enabled) return;
    if (!g.present) {
      cursor.hidden = true;
      garden.input.active = false;
      if (!spaceHeld) garden.input.gathering = false;
      swipe.reset();
      xray.update({ present: false, gesture: "NONE", landmarks: null, mirrored: true });
      return;
    }
    garden.input.x = g.palm.x;
    garden.input.y = g.palm.y;
    garden.input.active = g.gesture === "PALM_GLIDE" || g.gesture === "PINCH_ZOOM";
    cursor.hidden = false;
    cursor.style.left = `${g.palm.x * 100}%`;
    cursor.style.top = `${g.palm.y * 100}%`;
    cursor.dataset.gesture = g.gesture;

    const fist = g.gesture === "FIST_GATHER" || spaceHeld;
    garden.input.gathering = fist;

    if (g.gesture === "PINCH_ZOOM") {
      garden.input.zoom = 0.78 + g.zoom * 0.6;
    }

    const dir = swipe.update(g.palm.x, performance.now(), g.gesture === "PALM_GLIDE");
    if (dir !== 0) {
      garden.stepGarden(dir);
      syncPills(garden.gardenIndex);
    }
    xray.update({
      present: true,
      gesture: g.gesture,
      landmarks: g.landmarks,
      mirrored: true,
      swipe: dir,
    });
  },
});

window.addEventListener("keydown", (e) => {
  if (e.code === "Space") spaceHeld = true;
});
window.addEventListener("keyup", (e) => {
  if (e.code === "Space") spaceHeld = false;
});

gestureBtn.addEventListener("click", async () => {
  if (gestures.enabled) gestures.disable();
  else await gestures.enable();
});

window.addEventListener("pagehide", () => {
  gestures.dispose();
  garden.dispose();
  xray.dispose();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden && gestures.enabled) gestures.disable();
});

if (previewXray) xray.showSample();

declare global {
  interface Window {
    __sandGardens?: {
      garden: SandGardenScene;
      showKoi: () => void;
      hideKoi: () => void;
      xray: HandXrayPreview;
    };
  }
}

window.__sandGardens = {
  garden,
  showKoi: () => {
    garden.input.gathering = true;
  },
  hideKoi: () => {
    garden.input.gathering = false;
  },
  xray,
};
