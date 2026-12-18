/**
 * 初始仓位数据，来自工作目录中的《合并表.xlsx》。
 * 原表只包含封装、耐压、误差、阻值/容值、型号和位置，没有数量字段；
 * 导入时数量统一记为 1，可在页面中随时修正。
 */

function formatOhm(ohms) {
  if (ohms === 0) return '0Ω';
  if (ohms >= 1_000_000) return `${Number((ohms / 1_000_000).toFixed(2))}MΩ`;
  if (ohms >= 1_000) return `${Number((ohms / 1_000).toFixed(2))}kΩ`;
  return `${ohms}Ω`;
}

function formatFarad(pf) {
  if (pf >= 1_000_000) return `${Number((pf / 1_000_000).toFixed(2))}µF`;
  if (pf >= 1_000) return `${Number((pf / 1_000).toFixed(2))}nF`;
  return `${pf}pF`;
}

const RESISTORS = [
  [1, '0603', '16V', '±1%', 0],
  [3, '0603', '16V', '±1%', 1],
  [4, '0603', '16V', '±1%', 1000],
  [5, '0603', '16V', '±1%', 1500],
  [6, '0603', '16V', '±1%', 10000],
  [7, '0603', '16V', '±1%', 22000],
  [8, '0603', '16V', '±1%', 33000],
  [9, '0603', '16V', '±1%', 4700],
  [10, '0603', '16V', '±1%', 100000],
  [11, '0603', '16V', '±1%', 120000],
  [12, '0603', '16V', '±1%', 510000],
  [13, '0603', '16V', '±1%', 560000],
  [14, '0603', '16V', '±1%', 1000000],
  [15, '0603', '16V', '±1%', 6800],
  [16, '0603', '16V', '±1%', 24000],
  [17, '0603', '16V', '±1%', 56000],
  [18, '0603', '16V', '±1%', 3300],
  [19, '0603', '16V', '±1%', 820000],
  [20, '0603', '16V', '±1%', 150000],
  [2, '0805', '16V', '±1%', 0],
  [61, '0603', '16V', '±1%', 100],
  [62, '0603', '16V', '±1%', 330],
  [63, '1206', '16V', '±1%', 68],
];

const CAPACITORS = [
  [21, '0603', '16V', '±1%', 12],
  [22, '0603', '16V', '±1%', 4700],
  [25, '0603', '16V', '±1%', 100000],
  [27, '0603', '16V', '±1%', 1000000],
  [28, '0603', '16V', '±1%', 4700000],
  [29, '0603', '16V', '±1%', 10000000],
  [30, '0603', '16V', '±1%', 22000000],
  [81, '0603', '25V', '±1%', 1000000],
  [31, '0603', '50V', '±1%', 10000000],
  [23, '0805', '16V', '±1%', 10000],
  [24, '0805', '16V', '±1%', 22000],
  [26, '0805', '16V', '±1%', 100000],
];

const OTHERS = [
  { position: 41, category: 'diode', name: '1N4148WS', value: '开关二极管', package: 'SOD-323' },
  { position: 42, category: 'transistor', name: 'AO3400', value: 'N 沟道 MOSFET', package: 'SOT-23' },
  { position: 43, category: 'led', name: '翠绿 LED', value: '翠绿', package: '0805' },
  { position: 44, category: 'led', name: '红色 LED', value: '红色', package: '0805' },
  { position: 45, category: 'led', name: '蓝色 LED', value: '蓝色', package: '0603' },
  { position: 46, category: 'diode', name: 'M7', value: '整流二极管', package: 'SMA' },
  { position: 47, category: 'ferrite', name: '600Ω 磁珠', value: '600Ω', package: '0603' },
  { position: 48, category: 'led', name: '翠绿 LED', value: '翠绿', package: '0603' },
  { position: 49, category: 'ic', name: 'TL431', value: '可调基准源', package: 'SOT-23' },
];

function base(extra) {
  return {
    value: '',
    package: '',
    voltage: '',
    tolerance: '',
    quantity: 1,
    status: 'ok',
    note: '',
    tags: [],
    ...extra,
  };
}

export const SEED_SLOTS = [
  ...RESISTORS.map(([position, pkg, voltage, tolerance, ohms]) =>
    base({
      position,
      category: 'resistor',
      name: formatOhm(ohms),
      package: pkg,
      voltage,
      tolerance,
    }),
  ),
  ...CAPACITORS.map(([position, pkg, voltage, tolerance, pf]) =>
    base({
      position,
      category: 'capacitor',
      name: formatFarad(pf),
      package: pkg,
      voltage,
      tolerance,
    }),
  ),
  ...OTHERS.map((item) => base(item)),
].sort((a, b) => a.position - b.position);
