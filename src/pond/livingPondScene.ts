/**
 * The Living Pond — Three.js WebGL scene.
 *
 * Two luminous sculptural koi built from 9,600+ GPU particles:
 *   - Kohaku  (red-white  #C84333 / #FCFBF8)
 *   - Amber-Gold          #D8A852 / #FFF4D6
 * on a deep ink-jade Jiangnan canal stage (#061318 -> #0d252b).
 *
 * Input is first-class for mouse, touch and keyboard. Gesture input is just
 * another pointer source (see hci/gestureController.ts).
 * "Not every koi needs to become a dragon."
 */
import * as THREE from "three";

export type PointerMode = "wander" | "follow" | "gather";

export interface PondInput {
  /** Pointer in normalized device coords (-1..1, y up). */
  x: number;
  y: number;
  active: boolean;
  mode: PointerMode;
  /** 0..1 zoom from pinch (0.5 = neutral). */
  zoom: number;
}

const KOI_PARTICLES = 4800; // x2 koi = 9,600 particles

// ---------------------------------------------------------------- shaders
const koiVert = /* glsl */ `
  attribute float aU;       // 0 = nose, 1 = tail tip
  attribute float aSeed;
  attribute float aPart;    // 0 body, 1 fin, 2 tail
  attribute vec3 aColor;
  uniform float uTime;
  uniform float uAmp;
  uniform float uSize;
  uniform float uPixelRatio;
  uniform float uGather;
  varying vec3 vColor;
  varying float vGlow;
  varying float vSeed;

  void main() {
    vec3 p = position;
    // Organic sinusoidal body/tail undulation: amplitude grows toward the tail.
    float env = smoothstep(0.05, 1.0, aU);
    float wave = sin(aU * 7.0 - uTime * 5.2 + aSeed * 0.35);
    p.z += wave * env * env * uAmp;
    p.y += sin(aU * 5.0 - uTime * 3.1 + aSeed) * env * uAmp * 0.12;
    // fins flutter
    if (aPart > 0.5 && aPart < 1.5) {
      p.y += sin(uTime * 6.0 + aSeed * 9.0) * 0.025;
    }
    // fist gather: particles breathe inward slightly toward the spine
    p.yz *= mix(1.0, 0.82, uGather);

    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float twinkle = 0.75 + 0.25 * sin(uTime * 2.3 + aSeed * 40.0);
    gl_PointSize = uSize * uPixelRatio * twinkle * (9.0 / -mv.z);
    vColor = aColor;
    vGlow = 0.55 + 0.45 * env;
    vSeed = aSeed;
  }
`;

const koiFrag = /* glsl */ `
  precision mediump float;
  varying vec3 vColor;
  varying float vGlow;
  varying float vSeed;
  uniform float uOpacity;
  void main() {
    vec2 d = gl_PointCoord - 0.5;
    float r = length(d);
    if (r > 0.5) discard;
    float core = smoothstep(0.5, 0.0, r);
    float alpha = pow(core, 1.6) * uOpacity;
    vec3 col = vColor * (0.85 + 0.5 * core) ;
    gl_FragColor = vec4(col, alpha);
  }
`;

const waterVert = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorld;
  void main() {
    vUv = uv;
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

const waterFrag = /* glsl */ `
  precision highp float;
  #define MAX_RIPPLES 24
  uniform float uTime;
  uniform vec3 uDeep;
  uniform vec3 uShallow;
  uniform vec4 uRipples[MAX_RIPPLES]; // xy = center, z = start time, w = strength
  uniform float uMotion;
  varying vec2 vUv;
  varying vec3 vWorld;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }

  void main() {
    vec2 p = vWorld.xz;
    float t = uTime * uMotion;
    // gentle canal current
    float n = noise(p * 0.55 + vec2(t * 0.05, -t * 0.03)) * 0.6 + noise(p * 1.7 - vec2(t * 0.04, t * 0.06)) * 0.4;
    float vign = smoothstep(1.25, 0.05, length(vUv - 0.5) * 1.2);
    vec3 col = mix(uDeep, uShallow, vign * (0.7 + 0.3 * n));

    // moonlit sheen
    col += vec3(0.06, 0.11, 0.11) * pow(n, 2.0);

    // expanding ripples
    float rip = 0.0;
    for (int i = 0; i < MAX_RIPPLES; i++) {
      vec4 rp = uRipples[i];
      if (rp.w <= 0.0) continue;
      float age = uTime - rp.z;
      if (age < 0.0 || age > 4.0) continue;
      float d = distance(p, rp.xy);
      float radius = age * 1.35;
      float ring = exp(-pow((d - radius) * 5.0, 2.0));
      float ring2 = exp(-pow((d - radius * 0.72) * 6.0, 2.0)) * 0.5;
      float fade = (1.0 - age / 4.0) * exp(-age * 0.35);
      rip += (ring + ring2) * fade * rp.w;
    }
    col += vec3(0.55, 0.72, 0.70) * rip * 0.55;
    col += vec3(0.85, 0.66, 0.36) * rip * rip * 0.12;

    gl_FragColor = vec4(col, 1.0);
  }
`;

const moteVert = /* glsl */ `
  attribute float aSeed;
  attribute float aSize;
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uMotion;
  varying float vA;
  void main() {
    vec3 p = position;
    float t = uTime * uMotion;
    p.x += sin(t * 0.21 + aSeed * 17.0) * 0.6;
    p.z += cos(t * 0.17 + aSeed * 11.0) * 0.6;
    p.y += sin(t * 0.3 + aSeed * 5.0) * 0.15;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = aSize * uPixelRatio * (9.0 / -mv.z);
    vA = 0.35 + 0.65 * (0.5 + 0.5 * sin(uTime * 1.3 + aSeed * 30.0));
  }
`;

const moteFrag = /* glsl */ `
  precision mediump float;
  uniform vec3 uColor;
  varying float vA;
  void main() {
    float r = length(gl_PointCoord - 0.5);
    if (r > 0.5) discard;
    float a = pow(smoothstep(0.5, 0.0, r), 1.8) * vA;
    gl_FragColor = vec4(uColor, a * 0.8);
  }
`;

const petalVert = /* glsl */ `
  attribute float aSeed;
  uniform float uTime;
  uniform float uMotion;
  varying vec2 vUv;
  varying float vSeed;
  void main() {
    vUv = uv;
    vSeed = aSeed;
    float t = uTime * uMotion;
    vec3 c = position;
    #ifdef USE_INSTANCING
      c = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    #endif
    c.x += sin(t * 0.12 + aSeed * 20.0) * 0.8;
    c.z += mod(t * 0.08 + aSeed * 10.0, 14.0) - 7.0;
    float rot = t * 0.25 + aSeed * 6.28;
    vec2 q = vec2(position.x * cos(rot) - position.z * sin(rot), position.x * sin(rot) + position.z * cos(rot));
    vec3 p = c + vec3(q.x, sin(t * 0.7 + aSeed * 8.0) * 0.03, q.y);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const petalFrag = /* glsl */ `
  precision mediump float;
  varying vec2 vUv;
  varying float vSeed;
  void main() {
    vec2 d = (vUv - 0.5) * vec2(1.0, 1.6);
    float r = length(d);
    if (r > 0.5) discard;
    float a = smoothstep(0.5, 0.2, r) * 0.42;
    vec3 pink = mix(vec3(0.96, 0.86, 0.86), vec3(0.93, 0.72, 0.74), vSeed);
    gl_FragColor = vec4(pink, a);
  }
`;

// ---------------------------------------------------------- koi geometry
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Palette { base: THREE.Color; patch: THREE.Color; belly: THREE.Color; fin: THREE.Color; patchiness: number }

function buildKoi(seed: number, pal: Palette, count = KOI_PARTICLES) {
  const rnd = mulberry32(seed);
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const aU = new Float32Array(count);
  const aSeed = new Float32Array(count);
  const aPart = new Float32Array(count);
  const L = 2.6; // body length

  // width / height profile along the body (s: 0 nose -> 1 tail base)
  const width = (s: number) => 0.30 * Math.sin(Math.PI * Math.min(1, 0.12 + s * 0.88)) ** 0.7 * (1 - 0.55 * s) + 0.025;
  const height = (s: number) => 0.22 * Math.sin(Math.PI * Math.min(1, 0.15 + s * 0.85)) ** 0.8 * (1 - 0.5 * s) + 0.02;

  // patch centres for kohaku-like markings
  const patches = Array.from({ length: 4 }, () => ({ s: 0.08 + rnd() * 0.7, a: rnd() * Math.PI * 2, r: 0.26 + rnd() * 0.2 }));

  const nBody = Math.floor(count * 0.66);
  const nFin = Math.floor(count * 0.18);
  let i = 0;
  const put = (x: number, y: number, z: number, u: number, part: number, c: THREE.Color) => {
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    aU[i] = u; aSeed[i] = rnd(); aPart[i] = part;
    i++;
  };
  const tmp = new THREE.Color();

  for (; i < nBody;) {
    const s = rnd() ** 0.9;
    const a = rnd() * Math.PI * 2;
    // mostly surface, some inner volume for luminosity
    const rr = rnd() < 0.75 ? 0.92 + rnd() * 0.08 : Math.sqrt(rnd()) * 0.9;
    const w = width(s) * rr, h = height(s) * rr;
    const x = L * (0.5 - s);
    const y = Math.cos(a) * h;
    const z = Math.sin(a) * w;
    let isPatch = false;
    for (const p of patches) {
      const ds = (s - p.s) * 1.6;
      const da = Math.atan2(Math.sin(a - p.a), Math.cos(a - p.a)) * 0.25;
      if (Math.hypot(ds, da) < p.r && y > -h * 0.4) { isPatch = true; break; }
    }
    if (y < -h * 0.45) tmp.copy(pal.belly);
    else if (isPatch && rnd() < pal.patchiness) tmp.copy(pal.patch);
    else tmp.copy(pal.base);
    tmp.offsetHSL(0, 0, (rnd() - 0.5) * 0.06);
    put(x, y, z, s * 0.8, 0, tmp);
  }
  // pectoral + dorsal fins
  const finEnd = nBody + nFin;
  for (; i < finEnd;) {
    const kind = rnd();
    if (kind < 0.75) {
      const side = rnd() < 0.5 ? -1 : 1;
      const s = 0.2 + rnd() * 0.08;
      const t = rnd();
      const x = L * (0.5 - s) - t * 0.35;
      const z = side * (width(s) + t * 0.42 * (0.5 + rnd() * 0.5));
      const y = -0.04 - t * 0.05 + (rnd() - 0.5) * 0.02;
      tmp.copy(pal.fin).lerp(pal.base, 0.3);
      put(x, y, z, s * 0.8 + t * 0.1, 1, tmp);
    } else {
      const s = 0.3 + rnd() * 0.3;
      const t = rnd();
      const x = L * (0.5 - s) - t * 0.1;
      const y = height(s) + t * 0.2 * (1 - Math.abs(s - 0.45) * 2);
      tmp.copy(pal.fin);
      put(x, y, (rnd() - 0.5) * 0.02, s * 0.8, 1, tmp);
    }
  }
  // flowing tail
  for (; i < count;) {
    const t = rnd();
    const spread = 0.05 + t * 0.42;
    const z = (rnd() * 2 - 1) * spread;
    const fork = Math.abs(z) / spread; // forked tail
    const x = -L * 0.5 - t * (0.75 - 0.25 * (1 - fork)) - rnd() * 0.05;
    const y = (rnd() - 0.5) * 0.05 + Math.abs(z) * 0.15;
    tmp.copy(pal.fin).lerp(pal.base, 1 - t * 0.6);
    put(x, y, z, 0.8 + t * 0.2, 2, tmp);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("aColor", new THREE.BufferAttribute(col, 3));
  g.setAttribute("aU", new THREE.BufferAttribute(aU, 1));
  g.setAttribute("aSeed", new THREE.BufferAttribute(aSeed, 1));
  g.setAttribute("aPart", new THREE.BufferAttribute(aPart, 1));
  return g;
}

// ---------------------------------------------------------------- koi agent
class Koi {
  pos = new THREE.Vector3();
  vel = new THREE.Vector3();
  heading = 0;
  phase: number;
  mesh: THREE.Points;
  material: THREE.ShaderMaterial;
  wanderAngle: number;

  constructor(mesh: THREE.Points, material: THREE.ShaderMaterial, start: THREE.Vector3, phase: number) {
    this.mesh = mesh;
    this.material = material;
    this.pos.copy(start);
    this.phase = phase;
    this.wanderAngle = phase;
    this.heading = phase;
  }
}

export interface LivingPondOptions {
  reducedMotion?: boolean;
  onFallback?: (reason: string) => void;
}

export class LivingPondScene {
  readonly canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private koi: Koi[] = [];
  private waterMat!: THREE.ShaderMaterial;
  private moteMat!: THREE.ShaderMaterial;
  private petalMat!: THREE.ShaderMaterial;
  private ripples: { x: number; z: number; t: number; s: number }[] = [];
  private rippleCursor = 0;
  private lastNow = performance.now();
  private time = 0;
  private raf = 0;
  private disposed = false;
  input: PondInput = { x: 0, y: 0, active: false, mode: "wander", zoom: 0.5 };
  reducedMotion: boolean;
  stillWater = false;
  private ray = new THREE.Raycaster();
  private waterPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private target = new THREE.Vector3();
  private camScale = 1;
  private lastRipple = 0;
  private resizeObs?: ResizeObserver;
  private container: HTMLElement;
  fallback2d: CanvasFallback | null = null;
  particleCount = KOI_PARTICLES * 2;

  constructor(container: HTMLElement, opts: LivingPondOptions = {}) {
    this.container = container;
    this.reducedMotion = opts.reducedMotion ?? window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    this.canvas = document.createElement("canvas");
    this.canvas.setAttribute("aria-hidden", "true");
    container.appendChild(this.canvas);
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
    this.camera.position.set(0, 8.2, 6.2);
    this.camera.lookAt(0, 0, 0);

    try {
      this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: false, powerPreference: "high-performance" });
      if (!this.renderer.getContext()) throw new Error("No WebGL context");
    } catch (e) {
      this.renderer = null;
      this.canvas.remove();
      opts.onFallback?.(String(e));
      this.fallback2d = new CanvasFallback(container, this.reducedMotion);
      this.bindInput();
      return;
    }
    this.renderer.setClearColor(new THREE.Color("#061318"), 1);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.build();
    this.bindInput();
    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(container);
    this.resize();
    this.loop();
  }

  get usingFallback() { return this.fallback2d !== null; }

  private build() {
    const pr = Math.min(window.devicePixelRatio || 1, 2);
    // Water
    const ripples = Array.from({ length: 24 }, () => new THREE.Vector4(0, 0, -100, 0));
    this.waterMat = new THREE.ShaderMaterial({
      vertexShader: waterVert,
      fragmentShader: waterFrag,
      uniforms: {
        uTime: { value: 0 },
        uDeep: { value: new THREE.Color("#061318") },
        uShallow: { value: new THREE.Color("#0d252b") },
        uRipples: { value: ripples },
        uMotion: { value: 1 },
      },
    });
    const water = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), this.waterMat);
    water.rotation.x = -Math.PI / 2;
    water.position.y = -0.35;
    this.scene.add(water);

    // Koi
    const kohaku: Palette = {
      base: new THREE.Color("#FCFBF8"), patch: new THREE.Color("#C84333"),
      belly: new THREE.Color("#FCFBF8"), fin: new THREE.Color("#F6EDEA"), patchiness: 0.95,
    };
    const amber: Palette = {
      base: new THREE.Color("#D8A852"), patch: new THREE.Color("#FFF4D6"),
      belly: new THREE.Color("#FFF4D6"), fin: new THREE.Color("#E8C27A"), patchiness: 0.45,
    };
    const mk = (seed: number, pal: Palette, start: THREE.Vector3, phase: number) => {
      const mat = new THREE.ShaderMaterial({
        vertexShader: koiVert,
        fragmentShader: koiFrag,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 }, uAmp: { value: 0.16 }, uSize: { value: 5.2 },
          uPixelRatio: { value: pr }, uGather: { value: 0 }, uOpacity: { value: 0.85 },
        },
      });
      const pts = new THREE.Points(buildKoi(seed, pal), mat);
      pts.frustumCulled = false;
      this.scene.add(pts);
      this.koi.push(new Koi(pts, mat, start, phase));
    };
    mk(11, kohaku, new THREE.Vector3(-1.6, 0, 0.6), 0.4);
    mk(29, amber, new THREE.Vector3(1.8, 0, -0.8), 3.5);

    // Amber starlight motes
    const N = 420;
    const mp = new Float32Array(N * 3), ms = new Float32Array(N), mz = new Float32Array(N);
    const rnd = mulberry32(5);
    for (let i = 0; i < N; i++) {
      mp[i * 3] = (rnd() - 0.5) * 22;
      mp[i * 3 + 1] = -0.2 + rnd() * 2.2;
      mp[i * 3 + 2] = (rnd() - 0.5) * 16;
      ms[i] = rnd();
      mz[i] = 1.2 + rnd() * 3.2;
    }
    const mg = new THREE.BufferGeometry();
    mg.setAttribute("position", new THREE.BufferAttribute(mp, 3));
    mg.setAttribute("aSeed", new THREE.BufferAttribute(ms, 1));
    mg.setAttribute("aSize", new THREE.BufferAttribute(mz, 1));
    this.moteMat = new THREE.ShaderMaterial({
      vertexShader: moteVert, fragmentShader: moteFrag, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uPixelRatio: { value: pr }, uMotion: { value: 1 }, uColor: { value: new THREE.Color("#E9BE72") } },
    });
    const motes = new THREE.Points(mg, this.moteMat);
    motes.frustumCulled = false;
    this.scene.add(motes);

    // Soft lotus petals
    const P = 26;
    const petalGeo = new THREE.PlaneGeometry(0.2, 0.3);
    petalGeo.rotateX(-Math.PI / 2);
    const seeds = new Float32Array(P);
    for (let i = 0; i < P; i++) seeds[i] = rnd();
    petalGeo.setAttribute("aSeed", new THREE.InstancedBufferAttribute(seeds, 1));
    this.petalMat = new THREE.ShaderMaterial({
      vertexShader: petalVert, fragmentShader: petalFrag, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 }, uMotion: { value: 1 } },
    });
    const petals = new THREE.InstancedMesh(petalGeo, this.petalMat, P);
    const m = new THREE.Matrix4();
    for (let i = 0; i < P; i++) {
      m.makeTranslation((rnd() - 0.5) * 18, -0.25, (rnd() - 0.5) * 6);
      petals.setMatrixAt(i, m);
    }
    petals.frustumCulled = false;
    this.scene.add(petals);
  }

  // ------------------------------------------------------------- input
  private toNdc(ev: PointerEvent | MouseEvent) {
    const r = (this.renderer ? this.canvas : this.fallback2d!.canvas).getBoundingClientRect();
    return { x: ((ev.clientX - r.left) / r.width) * 2 - 1, y: -(((ev.clientY - r.top) / r.height) * 2 - 1) };
  }

  private bindInput() {
    const el: HTMLElement = this.renderer ? this.canvas : this.fallback2d!.canvas;
    el.style.touchAction = "none";
    let down = false;
    el.addEventListener("pointermove", (ev) => {
      const p = this.toNdc(ev);
      if (this.input.mode !== "gather" || down) {
        this.input.x = p.x; this.input.y = p.y;
      }
      this.input.active = true;
      if (this.input.mode === "wander") this.input.mode = "follow";
      if (down) this.maybeTrailRipple();
    });
    el.addEventListener("pointerdown", (ev) => {
      down = true;
      const p = this.toNdc(ev);
      this.input.x = p.x; this.input.y = p.y; this.input.active = true;
      this.input.mode = "follow";
      this.rippleAtNdc(p.x, p.y, 1.0);
    });
    const up = () => { down = false; };
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("pointerleave", (ev) => {
      down = false;
      if (ev.pointerType === "mouse") { this.input.active = false; this.input.mode = "wander"; }
    });
  }

  private maybeTrailRipple() {
    if (this.time - this.lastRipple > 0.12) {
      this.lastRipple = this.time;
      this.rippleAtNdc(this.input.x, this.input.y, 0.45);
    }
  }

  /** Keyboard controls: arrows move the pointer, Space ripple, G gather, W wander, S still water. */
  handleKey(key: string): boolean {
    const step = 0.08;
    const k = key.toLowerCase();
    if (key === "ArrowLeft") this.input.x -= step;
    else if (key === "ArrowRight") this.input.x += step;
    else if (key === "ArrowUp") this.input.y += step;
    else if (key === "ArrowDown") this.input.y -= step;
    else if (key === " " || k === "enter") this.rippleAtNdc(this.input.x, this.input.y, 1);
    else if (k === "g") this.input.mode = this.input.mode === "gather" ? "follow" : "gather";
    else if (k === "w" || key === "Escape") { this.input.mode = "wander"; this.input.active = false; }
    else if (k === "s") this.setStillWater(!this.stillWater);
    else if (key === "+" || key === "=") this.input.zoom = Math.min(1, this.input.zoom + 0.1);
    else if (key === "-" || key === "_") this.input.zoom = Math.max(0, this.input.zoom - 0.1);
    else return false;
    if (key.startsWith("Arrow")) {
      this.input.x = THREE.MathUtils.clamp(this.input.x, -1, 1);
      this.input.y = THREE.MathUtils.clamp(this.input.y, -1, 1);
      this.input.active = true;
      if (this.input.mode === "wander") this.input.mode = "follow";
    }
    return true;
  }

  setStillWater(on: boolean) { this.stillWater = on; }
  setReducedMotion(on: boolean) { this.reducedMotion = on; }

  rippleAtNdc(x: number, y: number, strength = 1) {
    const p = this.ndcToWater(x, y);
    this.addRipple(p.x, p.z, strength);
  }

  private ndcToWater(x: number, y: number) {
    this.ray.setFromCamera(new THREE.Vector2(x, y), this.camera);
    const hit = new THREE.Vector3();
    this.ray.ray.intersectPlane(this.waterPlane, hit);
    return hit ?? new THREE.Vector3();
  }

  addRipple(x: number, z: number, s: number) {
    if (this.fallback2d) { this.fallback2d.addRipple(x, z, s); return; }
    const slot = this.rippleCursor++ % 24;
    this.ripples[slot] = { x, z, t: this.time, s: this.motionScale() < 0.5 ? s * 0.5 : s };
    const arr = this.waterMat.uniforms.uRipples.value as THREE.Vector4[];
    arr[slot].set(x, z, this.time, this.ripples[slot].s);
  }

  private motionScale() { return this.reducedMotion || this.stillWater ? 0.15 : 1; }

  private resize() {
    const w = this.container.clientWidth || 1;
    const h = this.container.clientHeight || 1;
    if (!this.renderer) return;
    this.renderer.setSize(w, h, false);
    this.canvas.style.width = "100%";
    this.canvas.style.height = "100%";
    this.camera.aspect = w / h;
    // keep pond framed on portrait screens
    this.camera.fov = 42;
    const narrow = Math.max(1, 0.95 / this.camera.aspect);
    this.camScale = Math.min(narrow, 2.2);
    this.camera.position.set(0, 8.2, 6.2).multiplyScalar(this.camScale);
    this.camera.lookAt(0, 0, 0);
    this.camera.updateProjectionMatrix();
  }

  private loop = () => {
    if (this.disposed || !this.renderer) return;
    this.raf = requestAnimationFrame(this.loop);
    const now = performance.now();
    const dt = Math.min((now - this.lastNow) / 1000, 0.05);
    this.lastNow = now;
    const motion = this.motionScale();
    this.time += dt;
    const t = this.time;

    // pointer target on water
    if (this.input.active || this.input.mode !== "wander") {
      const p = this.ndcToWater(this.input.x, this.input.y);
      this.target.set(p.x, 0, p.z);
      if (this.input.mode === "follow" && this.input.active && motion > 0.5 && t - this.lastRipple > 0.35) {
        // occasional soft ripple under a gliding pointer
        this.lastRipple = t;
        this.addRipple(p.x, p.z, 0.25);
      }
    }

    this.updateKoi(dt, motion);

    for (const k of this.koi) {
      k.material.uniforms.uTime.value = t * (motion < 0.5 ? 0.35 : 1) + k.phase;
      const g = k.material.uniforms.uGather.value as number;
      k.material.uniforms.uGather.value = g + ((this.input.mode === "gather" ? 1 : 0) - g) * Math.min(1, dt * 4);
    }
    this.waterMat.uniforms.uTime.value = t;
    this.waterMat.uniforms.uMotion.value = motion;
    this.moteMat.uniforms.uTime.value = t;
    this.moteMat.uniforms.uMotion.value = motion;
    this.petalMat.uniforms.uTime.value = t;
    this.petalMat.uniforms.uMotion.value = motion;

    // zoom (pinch / +/-)
    const zoomTarget = 1 + (0.5 - this.input.zoom) * 0.9;
    const camDist = this.camera.position.length();
    const base = Math.hypot(8.2, 6.2) * this.camScale;
    const next = camDist + (base * zoomTarget - camDist) * Math.min(1, dt * 3);
    this.camera.position.setLength(next);

    this.renderer.render(this.scene, this.camera);
  };

  private updateKoi(dt: number, motion: number) {
    const speedScale = motion < 0.5 ? 0.4 : 1;
    for (let i = 0; i < this.koi.length; i++) {
      const k = this.koi[i];
      const desired = new THREE.Vector3();
      const mode = this.input.mode;
      if (mode === "wander" || !this.input.active && mode !== "gather") {
        // slow figure-eight wander, each koi on its own rhythm
        k.wanderAngle += dt * (0.22 + i * 0.05) * speedScale;
        const a = k.wanderAngle;
        const cx = Math.sin(a) * 3.4;
        const cz = Math.sin(a * 2 + k.phase) * 1.9;
        desired.set(cx - k.pos.x, 0, cz - k.pos.z).multiplyScalar(0.9);
      } else {
        // curious following: approach the pointer but keep a polite distance and circle it
        const to = new THREE.Vector3().subVectors(this.target, k.pos);
        const d = to.length();
        const offset = mode === "gather" ? 0.55 + i * 0.25 : 1.1 + i * 0.3;
        if (d > offset) desired.copy(to).multiplyScalar(mode === "gather" ? 1.4 : 0.8);
        else {
          // orbit
          desired.set(-to.z, 0, to.x).normalize().multiplyScalar(0.6);
          desired.addScaledVector(to, (d - offset) * 0.8);
        }
        // curiosity fades with distance so koi never rush
        desired.clampLength(0, mode === "gather" ? 1.8 : 1.3);
      }
      // boid separation
      const other = this.koi[1 - i];
      const sep = new THREE.Vector3().subVectors(k.pos, other.pos);
      const sd = sep.length();
      if (sd < 1.3 && sd > 1e-3) desired.addScaledVector(sep.normalize(), (1.3 - sd) * 1.6);

      k.vel.addScaledVector(desired, dt * 2.2 * speedScale);
      k.vel.multiplyScalar(Math.exp(-dt * 1.6));
      k.vel.clampLength(0, 2.2 * speedScale + 0.2);
      k.pos.addScaledVector(k.vel, dt);
      // soft bounds
      const lim = 6.5;
      if (Math.abs(k.pos.x) > lim) k.vel.x -= Math.sign(k.pos.x) * dt * 2;
      if (Math.abs(k.pos.z) > 4.5) k.vel.z -= Math.sign(k.pos.z) * dt * 2;

      if (k.vel.lengthSq() > 0.002) {
        const h = Math.atan2(-k.vel.z, k.vel.x);
        let diff = h - k.heading;
        diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        k.heading += diff * Math.min(1, dt * 3);
      }
      k.mesh.position.copy(k.pos);
      k.mesh.position.y = Math.sin(this.time * 0.8 + k.phase) * 0.04 * motion;
      k.mesh.rotation.set(0, k.heading, 0);
      // bank slightly into turns
      k.mesh.rotation.x = THREE.MathUtils.clamp(k.vel.length() * 0.05, 0, 0.12);
    }
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.resizeObs?.disconnect();
    this.fallback2d?.dispose();
    if (this.renderer) {
      this.scene.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose?.();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
        else mat?.dispose?.();
      });
      this.renderer.dispose();
      this.canvas.remove();
    }
  }
}

// ------------------------------------------------------ Canvas 2D fallback
/** Lightweight Canvas 2D pond used when WebGL is unavailable. */
export class CanvasFallback {
  canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private raf = 0;
  private t = 0;
  private ripples: { x: number; z: number; t: number; s: number }[] = [];
  private container: HTMLElement;
  private reduced: boolean;
  private obs: ResizeObserver;
  private koi = [
    { x: -1.5, z: 0.5, a: 0, h: 0, c1: "#FCFBF8", c2: "#C84333", ph: 0 },
    { x: 1.5, z: -0.6, a: 3, h: 0, c1: "#D8A852", c2: "#FFF4D6", ph: 2 },
  ];

  constructor(container: HTMLElement, reduced: boolean) {
    this.container = container;
    this.reduced = reduced;
    this.canvas = document.createElement("canvas");
    this.canvas.setAttribute("aria-hidden", "true");
    container.appendChild(this.canvas);
    this.ctx = this.canvas.getContext("2d")!;
    this.obs = new ResizeObserver(() => this.resize());
    this.obs.observe(container);
    this.resize();
    this.loop();
  }

  private resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = (this.container.clientWidth || 1) * dpr;
    this.canvas.height = (this.container.clientHeight || 1) * dpr;
    this.canvas.style.width = "100%";
    this.canvas.style.height = "100%";
  }

  addRipple(x: number, z: number, s: number) {
    this.ripples.push({ x, z, t: this.t, s });
    if (this.ripples.length > 24) this.ripples.shift();
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    this.t += this.reduced ? 0.004 : 0.016;
    const { ctx, canvas } = this;
    const w = canvas.width, h = canvas.height;
    const scale = Math.min(w, h) / 9;
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.max(w, h) * 0.7);
    g.addColorStop(0, "#0d252b");
    g.addColorStop(1, "#061318");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    const X = (x: number) => w / 2 + x * scale;
    const Z = (z: number) => h / 2 + z * scale;
    for (const r of this.ripples) {
      const age = this.t - r.t;
      if (age > 4) continue;
      ctx.strokeStyle = `rgba(150,190,185,${(1 - age / 4) * 0.5 * r.s})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(X(r.x), Z(r.z), age * 1.35 * scale, age * 1.35 * scale * 0.8, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (const k of this.koi) {
      k.a += this.reduced ? 0.003 : 0.01;
      const dx = Math.cos(k.a * 0.7 + k.ph) * 0.01;
      const dz = Math.sin(k.a + k.ph) * 0.008;
      k.x += dx;
      k.z += dz;
      k.h = Math.atan2(dz, dx);
      k.x = THREE.MathUtils.clamp(k.x, -4, 4);
      k.z = THREE.MathUtils.clamp(k.z, -3, 3);
      const head = k.h;
      ctx.save();
      ctx.translate(X(k.x), Z(k.z));
      ctx.rotate(head);
      for (let i = 0; i < 260; i++) {
        const s = i / 260;
        const px = (0.5 - s) * 2.4 * scale;
        const sway = Math.sin(s * 7 - this.t * 5 + k.ph) * s * s * 0.18 * scale;
        const py = (Math.random() - 0.5) * 0.45 * (1 - s * 0.6) * scale + sway;
        ctx.fillStyle = i % 5 === 0 ? k.c2 : k.c1;
        ctx.globalAlpha = 0.75;
        ctx.fillRect(px, py, 2, 2);
      }
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  };

  dispose() {
    cancelAnimationFrame(this.raf);
    this.obs.disconnect();
    this.canvas.remove();
  }
}
