import type { Lod } from '../types';

export const GRID_COLS = 10;
export const BASE_CELL = 108;
export const BASE_GAP = 8;
/** 10×10 网格在 zoom=1 时的总边长（含间隙） */
export const GRID_SIZE = GRID_COLS * BASE_CELL + (GRID_COLS - 1) * BASE_GAP;

export const MIN_ZOOM = 0.32;
export const MAX_ZOOM = 3;
export const MAX_FIT_ZOOM = 1.35;

/** 缩放级别阈值：只在跨过阈值时切换信息层级，字号始终使用各层级的固定像素值。 */
export const LOD_STANDARD = 0.6;
export const LOD_DETAILED = 0.98;
export const LOD_FULL = 1.45;
/** 缩得更小时隐藏数量角标，避免在极小格子里拥挤 */
export const LOD_TINY = 0.46;

export function getLod(zoom: number): Lod {
  if (zoom < LOD_STANDARD) return 'compact';
  if (zoom < LOD_DETAILED) return 'standard';
  if (zoom < LOD_FULL) return 'detailed';
  return 'full';
}

export function clampZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}
