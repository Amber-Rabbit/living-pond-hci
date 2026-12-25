/**
 * Importance-sample a moonlit sand-art master into GPU grain attributes.
 *
 * Bright champagne-gold strokes and Sobel edges receive most of the grains;
 * a small ambient share keeps the obsidian field from going empty. Sampling
 * runs once per artwork (and yields on idle for background gardens) so the
 * 65k-grain field never needs a per-frame CPU loop.
 */

export type GardenId = "lotus" | "pavilion" | "moongate" | "skiff" | "koi";

export const GARDEN_FILES: Record<GardenId, string> = {
  lotus: "sand-gardens/01-lotus-moonlight.jpg",
  pavilion: "sand-gardens/02-pavilion-stars.jpg",
  moongate: "sand-gardens/03-moongate-bamboo.jpg",
  skiff: "sand-gardens/04-skiff-peaks.jpg",
  koi: "sand-gardens/05-fist-koi.jpg",
};

export const GARDEN_ORDER: GardenId[] = ["lotus", "pavilion", "moongate", "skiff"];

export const ART_WIDTH = 8;
export const ART_HEIGHT = 4.5;
const SAMPLE_W = 1024;
const SAMPLE_H = 576;
const DARK_CUTOFF = 0.035;
const AMBIENT_SHARE = 0.025;

export interface GrainCloud {
  id: GardenId;
  count: number;
  positions: Float32Array;
  colors: Float32Array;
  look: Float32Array; // lum, motion
  seeds: Float32Array;
}

export function particleBudget(
  width = typeof window === "undefined" ? 1280 : window.innerWidth,
  dpr = typeof window === "undefined" ? 2 : window.devicePixelRatio || 1,
): number {
  const mobile = width < 768;
  const lowDpr = dpr > 0 && dpr < 1;
  return mobile || lowDpr ? 36_000 : 65_000;
}

export function luminance(r: number, g: number, b: number): number {
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

/** Lift crushed champagne gold so moonlit ivory stays readable on obsidian. */
export function liftGold(r: number, g: number, b: number): [number, number, number] {
  let bb = b;
  if (bb > r && bb > g) bb = Math.min(bb, Math.max(r, g));
  return [r / 255, g / 255, bb / 255];
}

function yieldIdle(): Promise<void> {
  return new Promise((resolve) => {
    const idle = window.requestIdleCallback;
    if (idle) idle(() => resolve(), { timeout: 40 });
    else requestAnimationFrame(() => resolve());
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Unable to load ${src}`));
    img.src = src;
  });
}

function binarySearchCdf(cdf: Float64Array, n: number, target: number): number {
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cdf[mid] < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Per-garden relief so lotus water, pavilion eaves and moon-gate depth read in 3D. */
export function gardenDepth(id: GardenId, u: number, v: number, lum: number): number {
  if (id === "lotus") {
    if (Math.hypot((u - 0.82) / 0.13, (v - 0.18) / 0.17) < 1.2 || (u > 0.58 && v < 0.34)) {
      return -0.28 + (1 - Math.min(1, lum)) * 0.18;
    }
    if (v < 0.4) return -0.2 + lum * 0.08;
    if (u < 0.64 && v > 0.4) return 0.08 + Math.min(1, (v - 0.4) / 0.6) * 0.22;
    if (u > 0.5 && v > 0.38) return (0.52 - v) * 0.05;
    return -0.05;
  }
  if (id === "pavilion") {
    if (v < 0.36) return -0.28 + lum * 0.12;
    if (v > 0.62 || (u < 0.3 && v > 0.28)) return 0.1 + Math.min(1, (v - 0.28) / 0.72) * 0.18;
    return -0.02 + (0.5 - v) * 0.04;
  }
  if (id === "moongate") {
    if (u < 0.4) return 0.12 + (0.4 - u) * 0.4;
    if (u > 0.5 && u < 0.84 && v > 0.28 && v < 0.74) return -0.22 + lum * 0.1;
    if (v > 0.78) return 0.06;
    return -0.02;
  }
  if (id === "skiff") {
    if (Math.hypot((u - 0.8) / 0.1, (v - 0.16) / 0.14) < 1.15) return -0.28;
    if (u < 0.46 && v > 0.5) return 0.1 + Math.min(1, (v - 0.5) / 0.5) * 0.18;
    if (v > 0.58) return 0.02 + (v - 0.58) * 0.08;
    if (v > 0.28) return -0.18 + (v - 0.28) * 0.28;
    return -0.24;
  }
  return lum > 0.42 ? 0.1 + lum * 0.08 : lum > 0.12 ? 0.01 : -0.16;
}

/**
 * Motion class packed into look.y:
 * 0 structure · 1 water shimmer · 2 mist/sky drift · 3 firefly sparkle
 */
export function gardenMotion(id: GardenId, u: number, v: number, lum: number, ambient: boolean): number {
  if (ambient) return id === "koi" ? 3 : 2;
  if (id === "lotus") {
    if (Math.hypot((u - 0.82) / 0.12, (v - 0.18) / 0.16) < 1.05 || (u < 0.62 && v > 0.42 && lum > 0.07)) return 0;
    if (u > 0.56 && v > 0.4) return 1;
    if (v < 0.42 || lum < 0.12) return 2;
    return 0;
  }
  if (id === "pavilion") {
    if (v < 0.34 && lum < 0.55) return 2.4;
    return v > 0.6 ? 1 : 0;
  }
  if (id === "moongate") {
    if (u > 0.5 && u < 0.84 && v > 0.3 && v < 0.72 && lum < 0.38) return 2;
    return v > 0.8 ? 1 : 0;
  }
  if (id === "skiff") {
    if (Math.hypot((u - 0.8) / 0.09, (v - 0.16) / 0.13) < 1.05 || (u < 0.42 && v > 0.52 && lum > 0.16)) return 0;
    if (v > 0.56) return 1;
    if (v > 0.26 && v < 0.58) return 2;
    return 0;
  }
  return lum < 0.46 ? 3 : 0;
}

const cache = new Map<string, Promise<GrainCloud>>();

export function artworkUrl(id: GardenId): string {
  return new URL(GARDEN_FILES[id], document.baseURI).href;
}

export async function sampleArtwork(
  id: GardenId,
  count: number,
  idle = false,
): Promise<GrainCloud> {
  const key = `${id}:${count}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const pending = sampleArtworkUncached(id, count, idle).catch((err) => {
    cache.delete(key);
    throw err;
  });
  cache.set(key, pending);
  return pending;
}

async function sampleArtworkUncached(id: GardenId, count: number, idle: boolean): Promise<GrainCloud> {
  const img = await loadImage(artworkUrl(id));
  if (idle) await yieldIdle();

  const canvas = document.createElement("canvas");
  canvas.width = SAMPLE_W;
  canvas.height = SAMPLE_H;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Sand artwork canvas unavailable");
  ctx.drawImage(img, 0, 0, SAMPLE_W, SAMPLE_H);
  const pixels = ctx.getImageData(0, 0, SAMPLE_W, SAMPLE_H).data;
  const nPix = SAMPLE_W * SAMPLE_H;
  const lum = new Float32Array(nPix);
  const edge = new Float32Array(nPix);

  for (let i = 0; i < nPix; i++) {
    const o = i * 4;
    lum[i] = luminance(pixels[o], pixels[o + 1], pixels[o + 2]);
  }
  if (idle) await yieldIdle();

  const edges: number[] = [];
  for (let y = 1; y < SAMPLE_H - 1; y++) {
    for (let x = 1; x < SAMPLE_W - 1; x++) {
      const i = y * SAMPLE_W + x;
      const gx =
        -lum[i - SAMPLE_W - 1] + lum[i - SAMPLE_W + 1] - 2 * lum[i - 1] + 2 * lum[i + 1] - lum[i + SAMPLE_W - 1] + lum[i + SAMPLE_W + 1];
      const gy =
        -lum[i - SAMPLE_W - 1] - 2 * lum[i - SAMPLE_W] - lum[i - SAMPLE_W + 1] + lum[i + SAMPLE_W - 1] + 2 * lum[i + SAMPLE_W] + lum[i + SAMPLE_W + 1];
      const mag = Math.hypot(gx, gy);
      edge[i] = mag;
      edges.push(mag);
    }
    if (idle && y % 72 === 0) await yieldIdle();
  }
  edges.sort((a, b) => a - b);
  const edgeNorm = Math.max(1e-5, edges[Math.floor(edges.length * 0.98)] ?? 1);
  if (idle) await yieldIdle();

  const bright: number[] = [];
  const dark: number[] = [];
  const cdf = new Float64Array(nPix);
  let mass = 0;
  let brightCount = 0;
  for (let i = 0; i < nPix; i++) {
    if (lum[i] < DARK_CUTOFF) {
      dark.push(i);
      continue;
    }
    const e = Math.min(1, edge[i] / edgeNorm);
    mass += lum[i] ** 1.35 + 0.55 * e;
    bright[brightCount] = i;
    cdf[brightCount] = mass;
    brightCount++;
  }
  if (brightCount === 0 || dark.length === 0) {
    throw new Error(`Sand artwork ${id} sampling found no sand`);
  }

  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const look = new Float32Array(count * 2);
  const seeds = new Float32Array(count);
  const ambientCount = Math.round(count * AMBIENT_SHARE);

  for (let i = 0; i < count; i++) {
    const ambient = i < ambientCount;
    const pix = ambient ? dark[(Math.random() * dark.length) | 0] : bright[binarySearchCdf(cdf, brightCount, Math.random() * mass)];
    const px = pix % SAMPLE_W;
    const py = (pix / SAMPLE_W) | 0;
    const u = (px + Math.random()) / SAMPLE_W;
    const v = (py + Math.random()) / SAMPLE_H;
    const o = pix * 4;
    let r = pixels[o];
    let g = pixels[o + 1];
    let b = pixels[o + 2];
    let L = lum[pix];
    const spark = ambient && i % 5 === 0;
    if (ambient) {
      r = Math.max(r, spark ? 168 : 42);
      g = Math.max(g, spark ? 132 : 34);
      b = Math.min(Math.max(b, spark ? 78 : 22), Math.max(r, g));
      L = spark ? 0.22 : 0.05;
    }
    const [cr, cg, cb] = liftGold(r, g, b);
    positions[i * 3] = (u - 0.5) * ART_WIDTH;
    positions[i * 3 + 1] = (0.5 - v) * ART_HEIGHT;
    positions[i * 3 + 2] = gardenDepth(id, u, v, L);
    colors[i * 3] = cr;
    colors[i * 3 + 1] = cg;
    colors[i * 3 + 2] = cb;
    look[i * 2] = L;
    look[i * 2 + 1] = gardenMotion(id, u, v, L, ambient);
    seeds[i] = Math.random();
    if (idle && i > 0 && i % 8000 === 0) await yieldIdle();
  }

  return { id, count, positions, colors, look, seeds };
}

export function preloadArtwork(id: GardenId): void {
  const img = new Image();
  img.decoding = "async";
  img.src = artworkUrl(id);
}
