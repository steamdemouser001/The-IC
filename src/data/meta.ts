import type { Category, SlotDisplayStatus, SlotStatus } from '../types';

export interface CategoryMeta {
  label: string;
  short: string;
  en: string;
  pinyin: string;
  namePlaceholder: string;
  valuePlaceholder: string;
  /** 该类别使用“数值 + 数量级单位”录入时的可选单位，首项为默认单位 */
  valueUnits?: string[];
  /** 带单位数值字段的标题，如“阻值”“容值” */
  valueLabel?: string;
}

export const CATEGORY_ORDER: Category[] = [
  'resistor',
  'capacitor',
  'diode',
  'transistor',
  'led',
  'ferrite',
  'ic',
  'connector',
  'other',
];

export const CATEGORY_META: Record<Category, CategoryMeta> = {
  resistor: {
    label: '电阻',
    short: '电阻',
    en: 'resistor',
    pinyin: 'dianzu',
    namePlaceholder: '如 10kΩ',
    valuePlaceholder: '如 精密薄膜电阻（选填）',
    valueUnits: ['Ω', 'kΩ', 'MΩ'],
    valueLabel: '阻值',
  },
  capacitor: {
    label: '电容',
    short: '电容',
    en: 'capacitor',
    pinyin: 'dianrong',
    namePlaceholder: '如 100nF',
    valuePlaceholder: '如 X7R 陶瓷电容（选填）',
    valueUnits: ['pF', 'nF', 'µF'],
    valueLabel: '容值',
  },
  diode: {
    label: '二极管',
    short: '二极管',
    en: 'diode',
    pinyin: 'erjiguan',
    namePlaceholder: '如 1N4148WS',
    valuePlaceholder: '如 开关二极管',
  },
  transistor: {
    label: '三极管 / MOS',
    short: '三极管',
    en: 'transistor mosfet bjt',
    pinyin: 'sanjiguan',
    namePlaceholder: '如 AO3400',
    valuePlaceholder: '如 N 沟道 MOSFET',
  },
  led: {
    label: 'LED',
    short: 'LED',
    en: 'led light emitting diode',
    pinyin: 'led',
    namePlaceholder: '如 红色 LED',
    valuePlaceholder: '如 红色 / 翠绿',
  },
  ferrite: {
    label: '磁珠',
    short: '磁珠',
    en: 'ferrite bead inductor',
    pinyin: 'cizhu',
    namePlaceholder: '如 600Ω 磁珠',
    valuePlaceholder: '如 600Ω@100MHz',
  },
  ic: {
    label: '芯片',
    short: '芯片',
    en: 'ic chip integrated circuit',
    pinyin: 'xinpian',
    namePlaceholder: '如 TL431',
    valuePlaceholder: '如 可调基准源',
  },
  connector: {
    label: '连接器',
    short: '连接器',
    en: 'connector header socket',
    pinyin: 'lianjieqi',
    namePlaceholder: '如 排针 1×4',
    valuePlaceholder: '如 2.54mm 直插',
  },
  other: {
    label: '其他',
    short: '其他',
    en: 'other',
    pinyin: 'qita',
    namePlaceholder: '如 轻触开关',
    valuePlaceholder: '如 6×6×5mm',
  },
};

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
