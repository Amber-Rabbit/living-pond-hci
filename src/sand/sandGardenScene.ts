/**
 * Moonlit Sand Gardens — full-viewport GPU grain field.
 *
 * 65,000 importance-sampled grains (36,000 on mobile / low-DPR) morph between
 * four Jiangnan masters and a fist-to-koi veil. Morphing, swirl dispersion,
 * water shimmer, firefly breath, silk-koi undulation and palm repulsion all
 * run in the vertex shader so the CPU never walks the grain buffer per frame.
 */
import * as THREE from "three";
import {
  ART_HEIGHT,
  ART_WIDTH,
  GARDEN_ORDER,
  particleBudget,
  preloadArtwork,
  sampleArtwork,
  type GardenId,
  type GrainCloud,
} from "./importanceSample";
import { sandFrag, sandVert } from "./sandShaders";

export interface SandInput {
  /** Pointer in [0,1] screen space, y down. */
  x: number;
  y: number;
  active: boolean;
  gathering: boolean;
  /** 0.78 .. 1.38, 1 = framed contain. */
  zoom: number;
}

export interface SandGardenOptions {
  reducedMotion?: boolean;
  onFallback?: (reason: string) => void;
  onReady?: () => void;
  onGarden?: (index: number) => void;
}

const STAGE = "#04070A";
const FOV = 40;

function containDistance(viewW: number, viewH: number, fovDeg: number): number {
  const fov = THREE.MathUtils.degToRad(fovDeg);
  const aspect = viewW / Math.max(1, viewH);
  const distH = ART_HEIGHT * 0.5 / Math.tan(fov * 0.5);
  const distW = ART_WIDTH * 0.5 / (Math.tan(fov * 0.5) * aspect);
  return Math.max(distH, distW) * 1.06;
}

function brushFromScreen(x: number, y: number, viewW: number, viewH: number): { x: number; y: number } {
  const artAspect = ART_WIDTH / ART_HEIGHT;
  const viewAspect = viewW / Math.max(1, viewH);
  let u = x;
  let v = y;
  if (viewAspect > artAspect) {
    const t = artAspect / viewAspect;
    u = (x - (1 - t) * 0.5) / t;
  } else {
    const t = viewAspect / artAspect;
    v = (y - (1 - t) * 0.5) / t;
  }
  return { x: (u - 0.5) * ART_WIDTH, y: (0.5 - v) * ART_HEIGHT };
}

export class SandGardenScene {
  readonly canvas: HTMLCanvasElement;
  readonly particleCount: number;
  input: SandInput = { x: 0.5, y: 0.55, active: false, gathering: false, zoom: 1 };
  stillWater = false;
  reducedMotion: boolean;
  gardenIndex = 0;
  koiReady = false;

  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private geometry: THREE.BufferGeometry | null = null;
  private material: THREE.ShaderMaterial | null = null;
  private clouds: (GrainCloud | null)[] = [null, null, null, null];
  private morphDir = 1;
  private morphStart = -10;
  private gather = 0;
  private lastNow = performance.now();
  private time = 0;
  private raf = 0;
  private disposed = false;
  private paused = false;
  private resizeObs?: ResizeObserver;
  private fallback: CanvasFallback | null = null;
  private viewW = 1;
  private viewH = 1;
  private onGarden?: (index: number) => void;
  private pendingGarden: { index: number; dir: number } | null = null;

  constructor(container: HTMLElement, opts: SandGardenOptions = {}) {
    this.container = container;
    this.onGarden = opts.onGarden;
    this.reducedMotion = opts.reducedMotion ?? window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    this.stillWater = this.reducedMotion;
    this.particleCount = particleBudget();
    this.canvas = document.createElement("canvas");
    this.canvas.setAttribute("aria-hidden", "true");
    container.appendChild(this.canvas);
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 80);

    try {
      this.renderer = new THREE.WebGLRenderer({
        canvas: this.canvas,
        antialias: false,
        alpha: false,
        powerPreference: "high-performance",
      });
      if (!this.renderer.getContext()) throw new Error("No WebGL context");
    } catch (e) {
      this.renderer = null;
      this.canvas.remove();
      opts.onFallback?.(String(e));
      this.fallback = new CanvasFallback(container);
      this.bindInput();
      void this.fallback.show("lotus");
      opts.onReady?.();
      return;
    }

    this.renderer.setClearColor(new THREE.Color(STAGE), 1);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.buildEmpty();
    this.bindInput();
    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(container);
    this.resize();
    document.addEventListener("visibilitychange", this.onVisibility);
    this.loop();
    void this.boot(opts);
  }

  get usingFallback() {
    return this.fallback !== null;
  }

  private async boot(opts: SandGardenOptions) {
    try {
      const lotus = await sampleArtwork("lotus", this.particleCount, false);
      if (this.disposed) return;
      this.clouds[0] = lotus;
      this.applyCloud(lotus, true);
      document.body.dataset.sandReady = "lotus";
      opts.onReady?.();
    } catch (e) {
      opts.onFallback?.(String(e));
    }
    for (const id of GARDEN_ORDER.slice(1)) preloadArtwork(id);
    preloadArtwork("koi");
    void this.warmRest();
  }

  private async warmRest() {
    for (let i = 1; i < GARDEN_ORDER.length; i++) {
      if (this.disposed) return;
      try {
        const cloud = await sampleArtwork(GARDEN_ORDER[i], this.particleCount, true);
        if (this.disposed) return;
        this.clouds[i] = cloud;
        if (this.pendingGarden?.index === i) {
          const pending = this.pendingGarden;
          this.pendingGarden = null;
          this.beginMorph(pending.index, pending.dir);
        }
      } catch {
        /* keep the current garden if a later master fails */
      }
    }
    if (this.disposed) return;
    try {
      const koi = await sampleArtwork("koi", this.particleCount, true);
      if (this.disposed || !this.geometry) return;
      this.geometry.getAttribute("aKoiPos").array.set(koi.positions);
      this.geometry.getAttribute("aKoiCol").array.set(koi.colors);
      this.geometry.getAttribute("aKoiLook").array.set(koi.look);
      this.geometry.getAttribute("aKoiPos").needsUpdate = true;
      this.geometry.getAttribute("aKoiCol").needsUpdate = true;
      this.geometry.getAttribute("aKoiLook").needsUpdate = true;
      this.koiReady = true;
      document.body.dataset.sandKoi = "ready";
      if (this.material) this.material.uniforms.uKoiArt.value = 1;
    } catch {
      this.koiReady = false;
    }
  }

  private buildEmpty() {
    const n = this.particleCount;
    const g = new THREE.BufferGeometry();
    const zeros3 = () => new Float32Array(n * 3);
    const zeros2 = () => new Float32Array(n * 2);
    g.setAttribute("position", new THREE.BufferAttribute(zeros3(), 3));
    g.setAttribute("aPosFrom", new THREE.BufferAttribute(zeros3(), 3));
    g.setAttribute("aPosTo", new THREE.BufferAttribute(zeros3(), 3));
    g.setAttribute("aColFrom", new THREE.BufferAttribute(zeros3(), 3));
    g.setAttribute("aColTo", new THREE.BufferAttribute(zeros3(), 3));
    g.setAttribute("aKoiPos", new THREE.BufferAttribute(zeros3(), 3));
    g.setAttribute("aKoiCol", new THREE.BufferAttribute(zeros3(), 3));
    g.setAttribute("aLookFrom", new THREE.BufferAttribute(zeros2(), 2));
    g.setAttribute("aLookTo", new THREE.BufferAttribute(zeros2(), 2));
    g.setAttribute("aKoiLook", new THREE.BufferAttribute(zeros2(), 2));
    g.setAttribute("aSeed", new THREE.BufferAttribute(new Float32Array(n), 1));
    this.geometry = g;

    const pr = Math.min(window.devicePixelRatio || 1, 1.75);
    this.material = new THREE.ShaderMaterial({
      vertexShader: sandVert,
      fragmentShader: sandFrag,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uMorph: { value: 1 },
        uDir: { value: 1 },
        uPixelRatio: { value: pr },
        uStill: { value: this.stillWater ? 1 : 0 },
        uGather: { value: 0 },
        uArtwork: { value: 1 },
        uKoiArt: { value: 0 },
        uBrush: { value: new THREE.Vector2() },
        uBrushOn: { value: 0 },
        uPointScale: { value: n < 50_000 ? 1.38 : 1.18 },
      },
    });
    const points = new THREE.Points(g, this.material);
    points.frustumCulled = false;
    this.scene.add(points);
  }

  private applyCloud(cloud: GrainCloud, snap: boolean) {
    if (!this.geometry) return;
    const set = (name: string, data: Float32Array) => {
      const attr = this.geometry!.getAttribute(name) as THREE.BufferAttribute;
      (attr.array as Float32Array).set(data);
      attr.needsUpdate = true;
    };
    set("aPosTo", cloud.positions);
    set("aColTo", cloud.colors);
    set("aLookTo", cloud.look);
    set("aSeed", cloud.seeds);
    set("position", cloud.positions);
    if (snap) {
      set("aPosFrom", cloud.positions);
      set("aColFrom", cloud.colors);
      set("aLookFrom", cloud.look);
      this.morphStart = -10;
      if (this.material) this.material.uniforms.uMorph.value = 1;
    }
  }

  private beginMorph(index: number, dir: number) {
    const next = this.clouds[index];
    if (!next || !this.geometry || !this.material) {
      this.pendingGarden = { index, dir };
      return;
    }
    const copy = (from: string, to: string) => {
      const a = this.geometry!.getAttribute(from) as THREE.BufferAttribute;
      const b = this.geometry!.getAttribute(to) as THREE.BufferAttribute;
      (b.array as Float32Array).set(a.array as Float32Array);
      b.needsUpdate = true;
    };
    copy("aPosTo", "aPosFrom");
    copy("aColTo", "aColFrom");
    copy("aLookTo", "aLookFrom");
    this.applyCloud(next, false);
    this.gardenIndex = index;
    this.morphDir = dir >= 0 ? 1 : -1;
    this.morphStart = this.time;
    this.material.uniforms.uDir.value = this.morphDir;
    this.material.uniforms.uMorph.value = 0;
    this.onGarden?.(index);
    void this.fallback?.show(GARDEN_ORDER[index]);
  }

  setGarden(index: number, dir = 1) {
    const i = ((index % 4) + 4) % 4;
    if (i === this.gardenIndex && !this.pendingGarden) return;
    this.beginMorph(i, dir);
  }

  stepGarden(dir: number) {
    this.setGarden(this.gardenIndex + dir, dir);
  }

  setStillWater(on: boolean) {
    this.stillWater = on;
    this.fallback?.setStill(on);
  }

  setReducedMotion(on: boolean) {
    this.reducedMotion = on;
  }

  handleKey(key: string, down: boolean): boolean {
    if (key === " " || key === "Spacebar") {
      this.input.gathering = down;
      return true;
    }
    if (!down) return false;
    if (key === "ArrowRight") {
      this.stepGarden(1);
      return true;
    }
    if (key === "ArrowLeft") {
      this.stepGarden(-1);
      return true;
    }
    if (key === "1") this.setGarden(0, -1);
    else if (key === "2") this.setGarden(1, 1);
    else if (key === "3") this.setGarden(2, 1);
    else if (key === "4") this.setGarden(3, 1);
    else if (key === "+" || key === "=") this.input.zoom = Math.min(1.38, this.input.zoom + 0.06);
    else if (key === "-" || key === "_") this.input.zoom = Math.max(0.78, this.input.zoom - 0.06);
    else return false;
    return true;
  }

  private bindInput() {
    const el: HTMLElement = this.renderer ? this.canvas : this.fallback!.canvas;
    el.style.touchAction = "none";
    let holding = false;
    const point = (ev: PointerEvent) => {
      const r = el.getBoundingClientRect();
      this.input.x = (ev.clientX - r.left) / Math.max(1, r.width);
      this.input.y = (ev.clientY - r.top) / Math.max(1, r.height);
      this.input.active = true;
    };
    el.addEventListener("pointermove", (ev) => point(ev));
    el.addEventListener("pointerdown", (ev) => {
      holding = true;
      point(ev);
      this.input.gathering = true;
      el.setPointerCapture?.(ev.pointerId);
    });
    const release = () => {
      holding = false;
      this.input.gathering = false;
    };
    el.addEventListener("pointerup", release);
    el.addEventListener("pointercancel", release);
    el.addEventListener("pointerleave", (ev) => {
      if (!holding && ev.pointerType === "mouse") this.input.active = false;
    });
    el.addEventListener(
      "wheel",
      (ev) => {
        ev.preventDefault();
        this.input.zoom = THREE.MathUtils.clamp(this.input.zoom + (ev.deltaY > 0 ? -0.06 : 0.06), 0.78, 1.38);
      },
      { passive: false },
    );
  }

  private resize() {
    const w = Math.max(1, this.container.clientWidth || window.innerWidth);
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.viewW = w;
    this.viewH = h;
    this.fallback?.resize();
    if (!this.renderer) return;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.renderer.setSize(w, h, false);
    this.canvas.style.width = "100%";
    this.canvas.style.height = "100%";
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.material) {
      this.material.uniforms.uPixelRatio.value = Math.min(window.devicePixelRatio || 1, 1.75);
      const density = this.particleCount < 50_000 ? 1.42 : 1.22;
      this.material.uniforms.uPointScale.value = density * Math.max(1, h / 640);
    }
  }

  private onVisibility = () => {
    if (document.hidden) {
      this.paused = true;
      cancelAnimationFrame(this.raf);
    } else if (this.paused && !this.disposed) {
      this.paused = false;
      this.lastNow = performance.now();
      this.loop();
    }
  };

  private loop = () => {
    if (this.disposed || this.paused || !this.renderer || !this.material) return;
    this.raf = requestAnimationFrame(this.loop);
    const now = performance.now();
    const dt = Math.min((now - this.lastNow) / 1000, 0.05);
    this.lastNow = now;
    this.time += dt;

    const morphDur = this.stillWater || this.reducedMotion ? 0.45 : 1.4;
    const morphT = this.morphStart < 0 ? 1 : THREE.MathUtils.clamp((this.time - this.morphStart) / morphDur, 0, 1);
    this.material.uniforms.uMorph.value = morphT;
    this.material.uniforms.uTime.value = this.time;
    this.material.uniforms.uStill.value = this.stillWater || this.reducedMotion ? 1 : 0;

    const wantGather = this.input.gathering && this.koiReady ? 1 : 0;
    this.gather += (wantGather - this.gather) * Math.min(1, dt * 2.8);
    this.material.uniforms.uGather.value = this.gather;
    this.material.uniforms.uArtwork.value = 1;

    if (this.input.active) {
      const b = brushFromScreen(this.input.x, this.input.y, this.viewW, this.viewH);
      (this.material.uniforms.uBrush.value as THREE.Vector2).set(b.x, b.y);
      this.material.uniforms.uBrushOn.value = 1;
    } else {
      this.material.uniforms.uBrushOn.value = 0;
    }

    const zoom = THREE.MathUtils.clamp(this.input.zoom, 0.78, 1.38);
    const dist = containDistance(this.viewW, this.viewH, FOV) / zoom;
    const parallaxX = this.input.active ? (this.input.x - 0.5) * 0.42 : 0;
    const parallaxY = this.input.active ? (0.5 - this.input.y) * 0.18 : 0;
    this.camera.position.set(parallaxX, parallaxY, dist);
    this.camera.lookAt(0, 0, 0);
    this.renderer.render(this.scene, this.camera);
  };

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    document.removeEventListener("visibilitychange", this.onVisibility);
    this.resizeObs?.disconnect();
    this.fallback?.dispose();
    if (this.renderer) {
      this.geometry?.dispose();
      this.material?.dispose();
      this.renderer.dispose();
      this.canvas.remove();
    }
  }
}

class CanvasFallback {
  canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private container: HTMLElement;
  private img: HTMLImageElement | null = null;
  private still = false;

  constructor(container: HTMLElement) {
    this.container = container;
    this.canvas = document.createElement("canvas");
    this.canvas.setAttribute("aria-hidden", "true");
    container.appendChild(this.canvas);
    this.ctx = this.canvas.getContext("2d")!;
    this.resize();
  }

  async show(id: GardenId) {
    const img = new Image();
    img.decoding = "async";
    img.src = new URL(`sand-gardens/${id === "lotus" ? "01-lotus-moonlight" : id === "pavilion" ? "02-pavilion-stars" : id === "moongate" ? "03-moongate-bamboo" : id === "skiff" ? "04-skiff-peaks" : "05-fist-koi"}.jpg`, document.baseURI).href;
    await img.decode().catch(() => undefined);
    this.img = img;
    this.paint();
  }

  setStill(on: boolean) {
    this.still = on;
    this.paint();
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    this.canvas.width = Math.max(1, this.container.clientWidth) * dpr;
    this.canvas.height = Math.max(1, this.container.clientHeight) * dpr;
    this.canvas.style.width = "100%";
    this.canvas.style.height = "100%";
    this.paint();
  }

  private paint() {
    const { ctx, canvas } = this;
    ctx.fillStyle = STAGE;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (!this.img) return;
    const artAspect = 16 / 9;
    const viewAspect = canvas.width / canvas.height;
    let dw = canvas.width;
    let dh = canvas.height;
    if (viewAspect > artAspect) dw = canvas.height * artAspect;
    else dh = canvas.width / artAspect;
    const dx = (canvas.width - dw) / 2;
    const dy = (canvas.height - dh) / 2;
    ctx.globalAlpha = this.still ? 0.92 : 1;
    ctx.drawImage(this.img, dx, dy, dw, dh);
    ctx.globalAlpha = 1;
  }

  dispose() {
    this.canvas.remove();
  }
}
