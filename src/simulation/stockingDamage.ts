/**
 * Authoritative, strictly monotonic stocking damage buffer & UV-remap utilities.
 * Decoupled from DOM/Three.js so strict tear permanence can be verified via `node:test`.
 *
 * Mask channel encoding (1024x1536 RGBA):
 * - R: intact optical density (255 = intact, 40..180 = ladder run, 0 = open hole)
 * - G: structural fabric presence (255 = intact/run, 0 = open hole)
 * - B: frayed loose fiber / stretched thread halo (0 = smooth, 255 = max fray)
 * - A: 255
 */

export interface SnagNode {
  u: number;
  v: number;
  rx: number;
  ry: number;
  seed: number;
}

export interface RunEdge {
  fromU: number;
  fromV: number;
  toU: number;
  toV: number;
}

export interface StockingDamageSnapshot {
  legIndex: 0 | 1;
  buffer: Uint8ClampedArray;
  snagGraph: SnagNode[];
  runEdges: RunEdge[];
  damageVersion: number;
}

export function createIntactDamageBuffer(width: number, height: number): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < buf.length; i += 4) {
    buf[i] = 255;
    buf[i + 1] = 255;
    buf[i + 2] = 0;
    buf[i + 3] = 255;
  }
  return buf;
}

/**
 * Strictly monotonic damage merge:
 * - R (intact density) and G (structural presence) can ONLY decrease or stay equal: min(prev, delta)
 * - B (fray/halo) can ONLY increase or stay equal: max(prev, delta)
 *
 * Guarantees mathematically that overlapping runs, yarn bridges, or subsequent tears
 * can NEVER overwrite a previously opened hole (G=0) back to intact!
 */
export function mergeDamageMonotonic(
  target: Uint8ClampedArray,
  delta: Uint8ClampedArray
): boolean {
  const len = Math.min(target.length, delta.length);
  let changed = false;
  for (let i = 0; i < len; i += 4) {
    const prevR = target[i];
    const prevG = target[i + 1];
    const prevB = target[i + 2];

    const dR = delta[i];
    const dG = delta[i + 1];
    const dB = delta[i + 2];

    const nextR = dR < prevR ? dR : prevR;
    const nextG = dG < prevG ? dG : prevG;
    const nextB = dB > prevB ? dB : prevB;

    if (nextR !== prevR || nextG !== prevG || nextB !== prevB) {
      target[i] = nextR;
      target[i + 1] = nextG;
      target[i + 2] = nextB;
      changed = true;
    }
    target[i + 3] = 255;
  }
  return changed;
}

/**
 * Deterministic 0..100 integrity percentage computed directly from the authoritative damage buffer.
 */
export function computeIntegrityFromBuffer(
  buf: Uint8ClampedArray,
  width: number,
  height: number,
  stride = 16
): number {
  const yStart = Math.floor(height * 0.08);
  const yEnd = Math.floor(height * 0.94);
  let sum = 0;
  let count = 0;
  for (let y = yStart; y < yEnd; y += stride) {
    const rowOff = y * width;
    for (let x = 0; x < width; x += stride) {
      sum += buf[(rowOff + x) * 4] / 255;
      count++;
    }
  }
  const pct = (sum / Math.max(1, count)) * 100;
  return pct < 0 ? 0 : pct > 100 ? 100 : pct;
}

/**
 * Remaps an existing damage buffer vertically when the stocking's normalized V domain changes
 * (e.g., expanding coverage from thigh-high to high-waist), preserving all previous tears in place
 * while filling newly exposed vertical bands with intact nylon (255, 255, 0, 255).
 * Note: Canvas row y=0 corresponds to v=1 (top) and y=height-1 corresponds to v=0 (bottom).
 */
export function remapDamageMaskVertical(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  oldVRange: [number, number],
  newVRange: [number, number]
): Uint8ClampedArray {
  const dst = createIntactDamageBuffer(width, height);
  const oldSpan = oldVRange[1] - oldVRange[0];
  const newSpan = newVRange[1] - newVRange[0];
  if (Math.abs(oldSpan) < 1e-6 || Math.abs(newSpan) < 1e-6) {
    dst.set(src);
    return dst;
  }

  for (let y = 0; y < height; y++) {
    const vNormNew = 1 - y / Math.max(1, height - 1);
    const worldV = newVRange[0] + vNormNew * newSpan;
    const vNormOld = (worldV - oldVRange[0]) / oldSpan;
    if (vNormOld < 0 || vNormOld > 1) continue;
    const srcY = Math.max(0, Math.min(height - 1, Math.round((1 - vNormOld) * (height - 1))));
    const srcRow = srcY * width * 4;
    const dstRow = y * width * 4;
    dst.set(src.subarray(srcRow, srcRow + width * 4), dstRow);
  }
  return dst;
}

export class LegDamageStore {
  readonly width: number;
  readonly height: number;
  buffer: Uint8ClampedArray;
  snagGraph: SnagNode[] = [];
  runEdges: RunEdge[] = [];

  constructor(width = 1024, height = 1536) {
    this.width = width;
    this.height = height;
    this.buffer = createIntactDamageBuffer(width, height);
  }

  mergeDelta(delta: Uint8ClampedArray): boolean {
    return mergeDamageMonotonic(this.buffer, delta);
  }

  cloneBuffer(): Uint8ClampedArray {
    return new Uint8ClampedArray(this.buffer);
  }

  restore(buffer: Uint8ClampedArray, snagGraph: SnagNode[], runEdges: RunEdge[]): void {
    this.buffer.set(buffer);
    this.snagGraph = snagGraph.map((n) => ({ ...n }));
    this.runEdges = runEdges.map((e) => ({ ...e }));
  }

  reset(): void {
    for (let i = 0; i < this.buffer.length; i += 4) {
      this.buffer[i] = 255;
      this.buffer[i + 1] = 255;
      this.buffer[i + 2] = 0;
      this.buffer[i + 3] = 255;
    }
    this.snagGraph = [];
    this.runEdges = [];
  }

  computeIntegrity(): number {
    if (this.snagGraph.length === 0) return 100;
    return computeIntegrityFromBuffer(this.buffer, this.width, this.height);
  }
}
