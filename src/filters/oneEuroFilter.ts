/**
 * One-Euro Adaptive Low-Pass Filter
 * Casiez, Roussel & Vogel (CHI 2012): "1€ Filter: A Simple Speed-based
 * Low-pass Filter for Noisy Input in Interactive Systems".
 *
 * The cutoff frequency adapts to the signal speed:
 *   cutoff = minCutoff + beta * |dx/dt|
 * Slow motion -> low cutoff -> strong jitter suppression.
 * Fast motion -> high cutoff -> low latency tracking.
 *
 * Timestamps are in seconds.
 */

export interface OneEuroOptions {
  /** Minimum cutoff frequency (Hz). Lower = smoother at rest. Default 1.0 */
  minCutoff?: number;
  /** Speed coefficient. Higher = less lag during fast motion. Default 0.0 */
  beta?: number;
  /** Cutoff frequency (Hz) for the derivative estimate. Default 1.0 */
  dCutoff?: number;
}

/** Exponential smoothing factor for a cutoff frequency and sample period. */
export function smoothingFactor(dt: number, cutoff: number): number {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / dt);
}

class LowPass {
  private y: number | null = null;
  private s = 0;

  filter(x: number, alpha: number): number {
    this.s = this.y === null ? x : alpha * x + (1 - alpha) * this.s;
    this.y = x;
    return this.s;
  }

  last(): number | null {
    return this.y === null ? null : this.s;
  }

  reset(): void {
    this.y = null;
    this.s = 0;
  }
}

/** 1-D One-Euro filter. */
export class OneEuroFilter {
  minCutoff: number;
  beta: number;
  dCutoff: number;
  private x = new LowPass();
  private dx = new LowPass();
  private lastTime: number | null = null;

  constructor(opts: OneEuroOptions = {}) {
    this.minCutoff = opts.minCutoff ?? 1.0;
    this.beta = opts.beta ?? 0.0;
    this.dCutoff = opts.dCutoff ?? 1.0;
    if (this.minCutoff <= 0 || this.dCutoff <= 0) {
      throw new RangeError("Cutoff frequencies must be > 0");
    }
  }

  /**
   * Filter a sample.
   * @param value raw sample
   * @param timestamp seconds (monotonic)
   */
  filter(value: number, timestamp: number): number {
    let dt = 1 / 60;
    if (this.lastTime !== null && timestamp > this.lastTime) {
      dt = timestamp - this.lastTime;
    }
    this.lastTime = timestamp;

    const prev = this.x.last();
    const dxRaw = prev === null ? 0 : (value - prev) / dt;
    const dxHat = this.dx.filter(dxRaw, smoothingFactor(dt, this.dCutoff));

    const cutoff = this.minCutoff + this.beta * Math.abs(dxHat);
    return this.x.filter(value, smoothingFactor(dt, cutoff));
  }

  /** Current filtered value, or null before the first sample. */
  value(): number | null {
    return this.x.last();
  }

  reset(): void {
    this.x.reset();
    this.dx.reset();
    this.lastTime = null;
  }
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** 3-D One-Euro filter: three independent 1-D filters sharing parameters. */
export class OneEuroFilter3D {
  private fx: OneEuroFilter;
  private fy: OneEuroFilter;
  private fz: OneEuroFilter;

  constructor(opts: OneEuroOptions = {}) {
    this.fx = new OneEuroFilter(opts);
    this.fy = new OneEuroFilter(opts);
    this.fz = new OneEuroFilter(opts);
  }

  filter(v: Vec3, timestamp: number): Vec3 {
    return {
      x: this.fx.filter(v.x, timestamp),
      y: this.fy.filter(v.y, timestamp),
      z: this.fz.filter(v.z, timestamp),
    };
  }

  reset(): void {
    this.fx.reset();
    this.fy.reset();
    this.fz.reset();
  }
}
