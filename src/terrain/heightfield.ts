import { CFG } from '../config';
import { mulberry32, smoothstep01 } from '../math';

/**
 * Hauteur du terrain, port fidèle de UGradientNoiseHeightCalculator (Unreal).
 * Module pur (sans Three.js): testable et utilisable par la logique de jeu.
 */

function grad(ix: number, iy: number): [number, number] {
  // 2D -> 1D, puis hash de Hugo Elias (arithmétique entière 32 bits, comme en C++)
  let n = (ix + Math.imul(iy, 11111)) | 0;
  n = (n << 13) ^ n;
  const inner = (Math.imul(Math.imul(n, n), 15731) + 789221) | 0;
  n = (Math.imul(n, inner) + 1376312589) | 0;
  n >>= 16;

  // Vecteurs de style Perlin
  n &= 7;
  const gx = (n & 1) * 2 - 1;
  const gy = (n >> 1) * 2 - 1;
  if (n >= 6) return [0, gx];
  if (n >= 4) return [gx, 0];
  return [gx, gy];
}

function noise(px: number, py: number): number {
  const ix = Math.floor(px);
  const iy = Math.floor(py);
  const fx = px - ix;
  const fy = py - iy;

  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);

  const dot = (cx: number, cy: number): number => {
    const [gx, gy] = grad(ix + cx, iy + cy);
    return gx * (fx - cx) + gy * (fy - cy);
  };

  const a = dot(0, 0) + (dot(1, 0) - dot(0, 0)) * ux;
  const b = dot(0, 1) + (dot(1, 1) - dot(0, 1)) * ux;
  return a + (b - a) * uy;
}

/** Hauteur d'un point d'espace « chunk » (chunk + uv), identique à CalculateHeight d'Unreal */
export function noiseHeight(pointX: number, pointY: number, heightScale: number = CFG.terrain.heightScale): number {
  let valS = noise(pointX * 0.5, pointY * 0.5) + 0.5;
  valS = 1 - Math.abs(valS - 0.5) * 2;
  valS = valS ** 2;

  let valM = noise(pointX * 0.26, pointY * 0.26) + 0.5;
  valM = 1 - Math.abs(valM - 0.5) * 2;
  valM = valM ** 2;

  const valB = smoothstep01(noise(pointX * 0.2, pointY * 0.2) + 0.5);

  const val = valS * 0.01 + valM * 0.19 + valB * 0.8;
  return (val * 1.3 - 0.3) * heightScale;
}

/** Hauteur du sommet (ix, iy) du maillage du chunk (cx, cy) */
export function vertexHeight(
  cx: number, cy: number, ix: number, iy: number,
  resolution: number = CFG.terrain.resolution,
  heightScale: number = CFG.terrain.heightScale,
): number {
  return noiseHeight(cx + ix / resolution, cy + iy / resolution, heightScale);
}

/**
 * Hauteur du sol en (x, y), identique à la surface du maillage affiché: même triangulation que les
 * chunks (diagonale de i10 à i01). Fonctionne même si le chunk n'est pas chargé.
 */
export function groundHeight(
  x: number, y: number,
  chunkSize: number = CFG.terrain.chunkSize,
  resolution: number = CFG.terrain.resolution,
  heightScale: number = CFG.terrain.heightScale,
): number {
  const cx = Math.floor(x / chunkSize);
  const cy = Math.floor(y / chunkSize);
  const step = chunkSize / resolution;
  const fx = (x - cx * chunkSize) / step;
  const fy = (y - cy * chunkSize) / step;
  const ix = Math.min(Math.max(Math.floor(fx), 0), resolution - 1);
  const iy = Math.min(Math.max(Math.floor(fy), 0), resolution - 1);
  const tx = Math.min(Math.max(fx - ix, 0), 1);
  const ty = Math.min(Math.max(fy - iy, 0), 1);

  const h00 = vertexHeight(cx, cy, ix, iy, resolution, heightScale);
  const h10 = vertexHeight(cx, cy, ix + 1, iy, resolution, heightScale);
  const h01 = vertexHeight(cx, cy, ix, iy + 1, resolution, heightScale);
  const h11 = vertexHeight(cx, cy, ix + 1, iy + 1, resolution, heightScale);

  if (tx + ty <= 1) {
    return h00 + tx * (h10 - h00) + ty * (h01 - h00);
  }
  return h11 + (1 - tx) * (h01 - h11) + (1 - ty) * (h10 - h11);
}

export interface ShrineSite {
  cx: number;
  cy: number;
  x: number;
  y: number;
}

/**
 * Balise éventuelle d'un chunk. Déterministe: un même chunk donne toujours le même résultat, donc le monde
 * reste cohérent quand on s'éloigne puis qu'on revient.
 */
export function shrineForChunk(cx: number, cy: number): ShrineSite | null {
  const t = CFG.terrain;
  if (Math.max(Math.abs(cx), Math.abs(cy)) < t.shrineMinChunkDistance) return null;

  const seed = (Math.imul(cx, 73856093) ^ Math.imul(cy, 19349663) ^ Math.imul(t.shrineSeed, 83492791)) >>> 0;
  const random = mulberry32(seed);
  if (random() >= t.shrineChance) return null;

  const fx = 0.25 + random() * 0.5;
  const fy = 0.25 + random() * 0.5;
  return { cx, cy, x: (cx + fx) * t.chunkSize, y: (cy + fy) * t.chunkSize };
}
