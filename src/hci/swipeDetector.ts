/**
 * Horizontal swipe detector for palm tracking.
 * Fires at most once per cooldown window when filtered palm velocity
 * crosses a threshold, so left/right garden changes stay crisp.
 */
export class SwipeDetector {
  private x = 0.5;
  private t = 0;
  private coolUntil = 0;
  private primed = false;
  readonly velocityThreshold: number;
  readonly cooldownMs: number;

  constructor(velocityThreshold = 1.12, cooldownMs = 1100) {
    this.velocityThreshold = velocityThreshold;
    this.cooldownMs = cooldownMs;
  }

  /**
   * @param x mirrored palm x in [0,1]
   * @param nowMs monotonic timestamp
   * @param enabled only consider swipes while the palm is open
   * @returns -1 swipe left, +1 swipe right, 0 none
   */
  update(x: number, nowMs: number, enabled: boolean): -1 | 0 | 1 {
    if (!this.primed) {
      this.x = x;
      this.t = nowMs;
      this.primed = true;
      return 0;
    }
    const dt = Math.max(0.016, (nowMs - this.t) / 1000);
    const vx = (x - this.x) / dt;
    this.x = x;
    this.t = nowMs;
    if (!enabled || nowMs < this.coolUntil) return 0;
    if (Math.abs(vx) < this.velocityThreshold) return 0;
    this.coolUntil = nowMs + this.cooldownMs;
    // Palm moving right (positive vx) advances to the next garden.
    return vx > 0 ? 1 : -1;
  }

  reset(): void {
    this.primed = false;
    this.coolUntil = 0;
  }
}
