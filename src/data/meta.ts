import type { CategoryDef, SlotDisplayStatus, SlotStatus } from '../types';

export const CATEGORY_ICON_PRESETS: Array<{ id: string; label: string }> = [
  { id: 'resistor', label: '电阻' },
  { id: 'capacitor', label: '电容' },
  { id: 'diode', label: '二极管' },
  { id: 'transistor', label: '三极管' },
  { id: 'led', label: 'LED' },
  { id: 'ferrite', label: '磁珠' },
  { id: 'ic', label: '芯片' },
  { id: 'connector', label: '连接器' },
  { id: 'inductor', label: '电感' },
  { id: 'crystal', label: '晶振' },
  { id: 'switch', label: '开关' },
  { id: 'battery', label: '电源' },
  { id: 'sensor', label: '传感器' },
  { id: 'module', label: '模块' },
  { id: 'fuse', label: '保险丝' },
  { id: 'antenna', label: '天线' },
  { id: 'other', label: '通用' },
];

export const BUILTIN_CATEGORIES: CategoryDef[] = [
  {
    key: 'resistor',
    label: '电阻',
    short: '电阻',
    icon: 'resistor',
    en: 'resistor',
    pinyin: 'dianzu',
    namePlaceholder: '如 10kΩ',
    valuePlaceholder: '如 精密薄膜电阻（选填）',
    valueUnits: ['Ω', 'kΩ', 'MΩ'],
    valueLabel: '阻值',
    order: 1,
    builtIn: true,
  },
  {
    key: 'capacitor',
    label: '电容',
    short: '电容',
    icon: 'capacitor',
    en: 'capacitor',
    pinyin: 'dianrong',
    namePlaceholder: '如 100nF',
    valuePlaceholder: '如 X7R 陶瓷电容（选填）',
    valueUnits: ['pF', 'nF', 'µF'],
    valueLabel: '容值',
    order: 2,
    builtIn: true,
  },
  {
    key: 'diode',
    label: '二极管',
    short: '二极管',
    icon: 'diode',
    en: 'diode',
    pinyin: 'erjiguan',
    namePlaceholder: '如 1N4148WS',
    valuePlaceholder: '如 开关二极管',
    order: 3,
    builtIn: true,
  },
  {
    key: 'transistor',
    label: '三极管 / MOS',
    short: '三极管',
    icon: 'transistor',
    en: 'transistor mosfet bjt',
    pinyin: 'sanjiguan',
    namePlaceholder: '如 AO3400',
    valuePlaceholder: '如 N 沟道 MOSFET',
    order: 4,
    builtIn: true,
  },
  {
    key: 'led',
    label: 'LED',
    short: 'LED',
    icon: 'led',
    en: 'led light emitting diode',
    pinyin: 'led',
    namePlaceholder: '如 红色 LED',
    valuePlaceholder: '如 红色 / 翠绿',
    order: 5,
    builtIn: true,
  },
  {
    key: 'ferrite',
    label: '磁珠',
    short: '磁珠',
    icon: 'ferrite',
    en: 'ferrite bead inductor',
    pinyin: 'cizhu',
    namePlaceholder: '如 600Ω 磁珠',
    valuePlaceholder: '如 600Ω@100MHz',
    order: 6,
    builtIn: true,
  },
  {
    key: 'ic',
    label: '芯片',
    short: '芯片',
    icon: 'ic',
    en: 'ic chip integrated circuit',
    pinyin: 'xinpian',
    namePlaceholder: '如 TL431',
    valuePlaceholder: '如 可调基准源',
    order: 7,
    builtIn: true,
  },
  {
    key: 'connector',
    label: '连接器',
    short: '连接器',
    icon: 'connector',
    en: 'connector header socket',
    pinyin: 'lianjieqi',
    namePlaceholder: '如 排针 1×4',
    valuePlaceholder: '如 2.54mm 直插',
    order: 8,
    builtIn: true,
  },
  {
    key: 'other',
    label: '其他',
    short: '其他',
    icon: 'other',
    en: 'other',
    pinyin: 'qita',
    namePlaceholder: '如 轻触开关',
    valuePlaceholder: '如 6×6×5mm',
    order: 9,
    builtIn: true,
  },
];

export function sortCategories(list: CategoryDef[]): CategoryDef[] {
  return [...list].sort(
    (a, b) => a.order - b.order || a.label.localeCompare(b.label, 'zh-CN'),
  );
}

export function normalizeCategories(raw: CategoryDef[] | undefined): CategoryDef[] {
  if (!Array.isArray(raw)) return BUILTIN_CATEGORIES;
  const seen = new Set<string>();
  const list: CategoryDef[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const key = typeof item.key === 'string' ? item.key.trim() : '';
    const label = typeof item.label === 'string' ? item.label.trim() : '';
    if (!key || !label || seen.has(key)) continue;
    seen.add(key);
    const valueUnits = Array.isArray(item.valueUnits)
      ? item.valueUnits.filter((unit): unit is string => typeof unit === 'string' && Boolean(unit))
      : undefined;
    list.push({
      key,
      label,
      short: typeof item.short === 'string' && item.short.trim() ? item.short.trim() : label,
      icon: typeof item.icon === 'string' && item.icon ? item.icon : 'other',
      en: typeof item.en === 'string' ? item.en : label,
      pinyin: typeof item.pinyin === 'string' ? item.pinyin : '',
      valueUnits: valueUnits && valueUnits.length > 0 ? valueUnits : undefined,
      valueLabel:
        typeof item.valueLabel === 'string' && item.valueLabel ? item.valueLabel : undefined,
      namePlaceholder:
        typeof item.namePlaceholder === 'string' && item.namePlaceholder
          ? item.namePlaceholder
          : '如 型号或名称',
      valuePlaceholder:
        typeof item.valuePlaceholder === 'string' && item.valuePlaceholder
          ? item.valuePlaceholder
          : '如 参数 / 型号（选填）',
      order: Number.isFinite(item.order) ? item.order : list.length + 1,
      builtIn: Boolean(item.builtIn),
    });
  }
  return list.length > 0 ? sortCategories(list) : BUILTIN_CATEGORIES;
}

export function getCategoryMeta(
  categories: CategoryDef[],
  key: string | null | undefined,
): CategoryDef {
  const list = categories.length > 0 ? categories : BUILTIN_CATEGORIES;
  if (key) {
    const found = list.find((category) => category.key === key);
    if (found) return found;
    return {
      key,
      label: key,
      short: key.length > 6 ? key.slice(0, 6) : key,
      icon: 'other',
      en: key,
      pinyin: '',
      namePlaceholder: '如 型号或名称',
      valuePlaceholder: '如 参数 / 型号（选填）',
      order: 9999,
      builtIn: false,
    };
  }
  return list.find((category) => category.key === 'other') ?? list[0];
}

export const STATUS_ORDER: SlotDisplayStatus[] = ['ok', 'low', 'out', 'reserved', 'empty'];

export const EDITABLE_STATUSES: SlotStatus[] = ['ok', 'low', 'out', 'reserved'];

export const STATUS_META: Record<
  SlotDisplayStatus,
  { label: string; hint: string }
> = {
  ok: { label: '在库', hint: '库存充足，状态正常' },
  low: { label: '低库存', hint: '余量偏低，建议尽快补货' },
  out: { label: '缺货', hint: '数量为 0 或等待补货' },
  reserved: { label: '预留', hint: '已为项目或订单预留' },
  empty: { label: '空位', hint: '当前没有存放元器件' },
};

export const PACKAGE_SUGGESTIONS = [
  '01005',
  '0201',
  '0402',
  '0603',
  '0805',
  '1206',
  '1210',
  '1812',
  '2010',
  '2512',
  'SOD-123',
  'SOD-323',
  'SOD-523',
  'SMA',
  'SMB',
  'SMC',
  'SOT-23',
  'SOT-23-5',
  'SOT-89',
  'SOT-223',
  'DIP-8',
  'DIP-16',
  'LQFP-48',
  'QFN-32',
  '2.54mm',
  '3.5mm',
];

export const VOLTAGE_OPTIONS = [
  '2.5V',
  '3.3V',
  '4V',
  '5V',
  '6.3V',
  '10V',
  '12V',
  '16V',
  '25V',
  '35V',
  '50V',
  '63V',
  '100V',
  '160V',
  '200V',
  '250V',
  '400V',
  '450V',
  '630V',
  '1000V',
];

export const TOLERANCE_OPTIONS = [
  '±0.01%',
  '±0.02%',
  '±0.05%',
  '±0.1%',
  '±0.25%',
  '±0.5%',
  '±1%',
  '±2%',
  '±5%',
  '±10%',
  '±20%',
  '±0.1pF',
  '±0.25pF',
  '±0.5pF',
  '±1pF',
];
