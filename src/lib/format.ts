import type {
  CategoryDef,
  InventoryStats,
  Slot,
  SlotPayload,
  StorageSet,
} from '../types';
import { STATUS_META, getCategoryMeta } from '../data/meta';

export const pad2 = (value: number): string => String(value).padStart(2, '0');

export function positionToCoord(position: number): { row: number; col: number } {
  return {
    row: Math.floor((position - 1) / 10) + 1,
    col: ((position - 1) % 10) + 1,
  };
}

export function makeEmptySlot(position: number): Slot {
  return {
    position,
    occupied: false,
    category: null,
    name: '',
    value: '',
    package: '',
    voltage: '',
    tolerance: '',
    quantity: 0,
    status: 'empty',
    note: '',
    tags: [],
    updatedAt: null,
  };
}

export function makeEmptySlots(count = 100): Slot[] {
  return Array.from({ length: count }, (_, index) => makeEmptySlot(index + 1));
}

export function slotToPayload(slot: Slot): SlotPayload {
  return {
    category: slot.category ?? 'other',
    name: slot.name,
    value: slot.value,
    package: slot.package,
    voltage: slot.voltage,
    tolerance: slot.tolerance,
    quantity: slot.quantity,
    status: slot.status === 'empty' ? 'out' : slot.status,
    note: slot.note,
    tags: [...slot.tags],
  };
}

export function formatSpecLine(slot: Slot): string {
  return [slot.package, slot.voltage, slot.tolerance].filter(Boolean).join(' · ');
}

export function formatQty(value: number): string {
  return value.toLocaleString('zh-CN');
}

export function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(
    date.getHours(),
  )}:${pad2(date.getMinutes())}`;
}

export function formatActivityTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const now = new Date();
  const hhmm = `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (sameDay) return hhmm;
  if (date.getFullYear() === now.getFullYear()) {
    return `${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${hhmm}`;
  }
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function formatFullDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(
    date.getHours(),
  )}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) {
    return '—';
  }
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  const precision = value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toFixed(precision)} ${units[unitIndex]}`;
}

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) {
    return '—';
  }
  const total = Math.floor(seconds);
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (days > 0) return `${days} 天 ${hours} 小时`;
  if (hours > 0) return `${hours} 小时 ${minutes} 分`;
  if (minutes > 0) return `${minutes} 分 ${secs} 秒`;
  return `${secs} 秒`;
}

export function parseTagsInput(input: string): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const raw of input.split(/[,，;；]+/)) {
    const tag = raw.trim();
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    tags.push(tag);
  }
  return tags;
}

export function describeSlot(slot: Slot, categories: CategoryDef[]): string {
  const coord = positionToCoord(slot.position);
  if (!slot.occupied) {
    return `仓位 ${pad2(slot.position)}，第 ${coord.row} 行第 ${coord.col} 列，空位，点击加入元器件`;
  }
  const category = slot.category
    ? getCategoryMeta(categories, slot.category).label
    : '元器件';
  const spec = formatSpecLine(slot);
  return [
    `仓位 ${pad2(slot.position)}`,
    `第 ${coord.row} 行第 ${coord.col} 列`,
    category,
    slot.name,
    spec,
    `${STATUS_META[slot.status].label}，数量 ${slot.quantity}`,
  ]
    .filter(Boolean)
    .join('，');
}

export function computeStats(slots: Slot[], categories: CategoryDef[]): InventoryStats {
  const byStatus: InventoryStats['byStatus'] = {
    ok: 0,
    low: 0,
    out: 0,
    reserved: 0,
    empty: 0,
  };
  const byCategory: Record<string, number> = {};
  for (const category of categories) byCategory[category.key] = 0;

  let occupied = 0;
  for (const slot of slots) {
    byStatus[slot.status] += 1;
    if (slot.occupied) {
      occupied += 1;
      if (slot.category) byCategory[slot.category] = (byCategory[slot.category] ?? 0) + 1;
    }
  }
  return {
    occupied,
    empty: slots.length - occupied,
    total: slots.length,
    byStatus,
    byCategory,
  };
}

export function suggestSetName(sets: StorageSet[]): string {
  const names = new Set(sets.map((set) => set.name.trim().toLowerCase()));
  const base = '新存储集';
  if (!names.has(base.toLowerCase())) return base;
  for (let index = 2; index < 1000; index += 1) {
    const candidate = `${base} ${index}`;
    if (!names.has(candidate.toLowerCase())) return candidate;
  }
  return `${base} ${Date.now()}`;
}
