export const DEG = Math.PI / 180;

export const clamp = (v: number, min: number, max: number): number => (v < min ? min : v > max ? max : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** smoothstep(0,1,x), comme FMath::SmoothStep d'Unreal */
export function smoothstep01(x: number): number {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
}

/** Générateur pseudo-aléatoire déterministe (mulberry32): même graine, même suite */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const rand = (min: number, max: number): number => min + Math.random() * (max - min);

/** Rapproche `current` de `target` d'au plus `maxDelta` (en norme 2D) */
export function moveToward2D(
  cx: number, cy: number, tx: number, ty: number, maxDelta: number,
): [number, number] {
  const dx = tx - cx;
  const dy = ty - cy;
  const dist = Math.hypot(dx, dy);
  if (dist <= maxDelta || dist < 1e-6) return [tx, ty];
  const k = maxDelta / dist;
  return [cx + dx * k, cy + dy * k];
}

export function moveToward(current: number, target: number, maxDelta: number): number {
  const d = target - current;
  return Math.abs(d) <= maxDelta ? target : current + Math.sign(d) * maxDelta;
}

/** Distance du point p au segment [a,b], et paramètre t (0..1) du point le plus proche */
export function segmentPointDistance(
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  px: number, py: number, pz: number,
): { dist: number; t: number } {
  const abx = bx - ax;
  const aby = by - ay;
  const abz = bz - az;
  const len2 = abx * abx + aby * aby + abz * abz;
  let t = 0;
  if (len2 > 1e-9) {
    t = clamp(((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / len2, 0, 1);
  }
  const cx = ax + abx * t - px;
  const cy = ay + aby * t - py;
  const cz = az + abz * t - pz;
  return { dist: Math.hypot(cx, cy, cz), t };
}
