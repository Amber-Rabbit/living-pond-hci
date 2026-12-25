/**
 * Floating Hand X-ray PIP — draws only the mirrored 21-point skeleton.
 * The canvas is allocated while the preview is active and redrawn when
 * landmarks update. There is no extra animation loop.
 */
import {
  FINGERTIPS,
  HAND_CONNECTIONS,
  KNUCKLES,
  SAMPLE_OPEN_PALM,
  XRAY_AMBER,
  XRAY_BONE,
  XRAY_GOLD,
  formatGestureBadge,
  projectLandmarks,
  type HandPoint,
  type XrayGesture,
} from "./handXray.ts";

export interface XrayFrame {
  present: boolean;
  gesture: XrayGesture;
  landmarks: HandPoint[] | null;
  /** True when landmarks are already mirrored into screen space. */
  mirrored?: boolean;
  swipe?: -1 | 0 | 1;
  nowMs?: number;
}

export class HandXrayPreview {
  readonly root: HTMLElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null;
  private badgeEl: HTMLElement;
  private hideBtn: HTMLButtonElement;
  private restoreBtn: HTMLButtonElement;
  private active = false;
  private minimized = false;
  private cssW = 176;
  private canvasCssH = 96;
  private lastFrame: XrayFrame | null = null;
  private swipeUntil = 0;
  private swipeDir: -1 | 0 | 1 = 0;

  constructor(host: HTMLElement) {
    this.root = host;
    this.root.classList.add("xray-pip");
    this.root.hidden = true;
    this.root.innerHTML = `
      <div class="xray-pip__card">
        <header class="xray-pip__head">
          <span>HAND X-RAY · 手部X光</span>
          <button type="button" class="xray-pip__hide" aria-label="Hide hand X-ray preview · 隐藏手部X光">×</button>
        </header>
        <canvas class="xray-pip__canvas" width="176" height="108" aria-hidden="true"></canvas>
        <p class="xray-pip__badge">WAITING · 请伸出手</p>
      </div>
      <button type="button" class="xray-pip__restore" hidden>X-RAY · 手部X光</button>
    `;
    this.canvas = this.root.querySelector(".xray-pip__canvas")!;
    this.ctx = this.canvas.getContext("2d");
    this.badgeEl = this.root.querySelector(".xray-pip__badge")!;
    this.hideBtn = this.root.querySelector(".xray-pip__hide")!;
    this.restoreBtn = this.root.querySelector(".xray-pip__restore")!;
    this.hideBtn.addEventListener("click", () => this.setMinimized(true));
    this.restoreBtn.addEventListener("click", () => this.setMinimized(false));
    this.syncSize();
    window.addEventListener("resize", this.onResize);
  }

  get visible(): boolean {
    return this.active && !this.minimized && !this.root.hidden;
  }

  /** Show the PIP. Allocates a crisp canvas backing store. */
  activate(): void {
    this.active = true;
    this.minimized = false;
    this.root.hidden = false;
    this.root.classList.remove("is-min");
    this.restoreBtn.hidden = true;
    this.syncSize();
    this.draw(this.lastFrame ?? { present: false, gesture: "NONE", landmarks: null });
  }

  /** Hide the PIP and drop the last frame so camera-off stays idle. */
  deactivate(): void {
    this.active = false;
    this.minimized = false;
    this.lastFrame = null;
    this.swipeDir = 0;
    this.swipeUntil = 0;
    this.root.hidden = true;
    this.root.classList.remove("is-min");
    this.restoreBtn.hidden = true;
    this.clearCanvas();
  }

  setMinimized(min: boolean): void {
    if (!this.active) return;
    this.minimized = min;
    this.root.classList.toggle("is-min", min);
    this.restoreBtn.hidden = !min;
    if (!min && this.lastFrame) this.draw(this.lastFrame);
  }

  update(frame: XrayFrame): void {
    if (!this.active) return;
    const now = frame.nowMs ?? performance.now();
    if (frame.swipe === -1 || frame.swipe === 1) {
      this.swipeDir = frame.swipe;
      this.swipeUntil = now + 720;
    } else if (now >= this.swipeUntil) {
      this.swipeDir = 0;
    }
    this.lastFrame = { ...frame, swipe: this.swipeDir, nowMs: now };
    this.badgeEl.textContent = formatGestureBadge({
      present: frame.present,
      gesture: frame.gesture,
      swipe: this.swipeDir,
    });
    if (!this.minimized) this.draw(this.lastFrame);
  }

  /** Draw a sample open palm without enabling the camera. */
  showSample(): void {
    this.activate();
    this.update({
      present: true,
      gesture: "PALM_GLIDE",
      landmarks: SAMPLE_OPEN_PALM,
      mirrored: false,
    });
  }

  dispose(): void {
    window.removeEventListener("resize", this.onResize);
    this.deactivate();
    this.root.replaceChildren();
  }

  private onResize = () => {
    if (!this.active) return;
    this.syncSize();
    if (this.lastFrame && !this.minimized) this.draw(this.lastFrame);
  };

  private syncSize(): void {
    const mobile = window.matchMedia("(max-width: 640px)").matches;
    this.cssW = mobile ? 132 : 176;
    this.canvasCssH = mobile ? 72 : 96;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.style.width = `${this.cssW}px`;
    this.canvas.style.height = `${this.canvasCssH}px`;
    this.canvas.width = Math.round(this.cssW * dpr);
    this.canvas.height = Math.round(this.canvasCssH * dpr);
    this.ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  private clearCanvas(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.restore();
  }

  private draw(frame: XrayFrame): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const w = this.cssW;
    const h = this.canvasCssH;
    ctx.clearRect(0, 0, w, h);
    this.drawReticle(ctx, w, h);

    const fist = frame.present && frame.gesture === "FIST_GATHER";
    const now = frame.nowMs ?? performance.now();
    const pulse = fist ? 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(now / 180)) : 1;

    const padX = 10;
    const padY = 8;
    const pts = projectLandmarks(frame.landmarks, w - padX * 2, h - padY * 2, frame.mirrored !== true)
      .map((p) => ({ x: p.x + padX, y: p.y + padY }));
    if (pts.length < 21) {
      this.drawIdleHint(ctx, w, h);
      if (frame.swipe === -1 || frame.swipe === 1) this.drawSwipeHint(ctx, w, frame.swipe);
      return;
    }

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.shadowColor = fist ? XRAY_AMBER : XRAY_GOLD;
    ctx.shadowBlur = fist ? 10 + 8 * pulse : 7;
    ctx.strokeStyle = fist ? XRAY_AMBER : XRAY_BONE;
    ctx.globalAlpha = fist ? 0.78 + 0.22 * pulse : 0.92;
    ctx.lineWidth = 2.05;
    ctx.beginPath();
    for (const [a, b] of HAND_CONNECTIONS) {
      ctx.moveTo(pts[a].x, pts[a].y);
      ctx.lineTo(pts[b].x, pts[b].y);
    }
    ctx.stroke();

    ctx.shadowBlur = 6;
    for (let i = 0; i < 21; i++) {
      const tip = (FINGERTIPS as readonly number[]).includes(i);
      const knuckle = (KNUCKLES as readonly number[]).includes(i);
      const r = tip ? 3.1 : knuckle ? 2.5 : 1.9;
      ctx.beginPath();
      ctx.fillStyle = tip ? "#FFF8EA" : XRAY_BONE;
      ctx.globalAlpha = tip ? 1 : 0.9;
      ctx.arc(pts[i].x, pts[i].y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    if (frame.swipe === -1 || frame.swipe === 1) this.drawSwipeHint(ctx, w, frame.swipe);
  }

  private drawReticle(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    ctx.save();
    ctx.strokeStyle = "rgba(217, 179, 108, 0.16)";
    ctx.lineWidth = 1;
    const step = 16;
    ctx.beginPath();
    for (let x = step; x < w; x += step) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, h);
    }
    for (let y = step; y < h; y += step) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(w, y + 0.5);
    }
    ctx.stroke();
    ctx.strokeStyle = "rgba(246, 239, 224, 0.22)";
    ctx.beginPath();
    ctx.moveTo(w * 0.5, 6);
    ctx.lineTo(w * 0.5, 14);
    ctx.moveTo(w * 0.5, h - 14);
    ctx.lineTo(w * 0.5, h - 6);
    ctx.moveTo(6, h * 0.5);
    ctx.lineTo(14, h * 0.5);
    ctx.moveTo(w - 14, h * 0.5);
    ctx.lineTo(w - 6, h * 0.5);
    ctx.stroke();
    ctx.restore();
  }

  private drawIdleHint(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    ctx.save();
    ctx.fillStyle = "rgba(246, 239, 224, 0.38)";
    ctx.font = "11px ui-sans-serif, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("伸出手 · show hand", w * 0.5, h * 0.54);
    ctx.restore();
  }

  private drawSwipeHint(
    ctx: CanvasRenderingContext2D,
    w: number,
    dir: -1 | 1,
  ): void {
    ctx.save();
    ctx.strokeStyle = XRAY_GOLD;
    ctx.fillStyle = XRAY_GOLD;
    ctx.lineWidth = 1.6;
    ctx.shadowColor = XRAY_GOLD;
    ctx.shadowBlur = 8;
    const cy = 14;
    const x0 = dir > 0 ? w * 0.28 : w * 0.72;
    const x1 = dir > 0 ? w * 0.72 : w * 0.28;
    ctx.beginPath();
    ctx.moveTo(x0, cy);
    ctx.lineTo(x1, cy);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x1, cy);
    ctx.lineTo(x1 - dir * 8, cy - 5);
    ctx.lineTo(x1 - dir * 8, cy + 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}
