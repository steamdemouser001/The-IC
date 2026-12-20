import path from 'node:path';
import { HttpError } from './db.mjs';
import { parseXlsx, XlsxError } from './xlsx.mjs';

const MAX_IMPORT_ROWS = 500;
const BUILTIN_CATEGORY_KEYS = new Set([
  'resistor',
  'capacitor',
  'diode',
  'transistor',
  'led',
  'ferrite',
  'ic',
  'connector',
  'inductor',
  'crystal',
  'switch',
  'battery',
  'sensor',
  'module',
  'fuse',
  'antenna',
  'other',
]);

const FIELD_SYNONYMS = {
  position: ['位置', '仓位', '仓位号', '仓位编号', '位号', '编号', 'position', 'pos', 'slot', 'location'],
  package: ['封装', '封装大小', '封装规格', 'package', 'footprint'],
  voltage: ['耐压', '耐压大小v', '耐压大小', '耐压(v)', '耐压值', 'voltage', 'workingvoltage'],
  tolerance: ['误差', '精度', '误差范围', 'tolerance', 'accuracy'],
  resistance: ['阻值大小', '阻值', '电阻值', '电阻', 'resistance', 'ohm'],
  capacitance: ['容值大小', '容值', '电容值', '电容', 'capacitance', 'farad'],
  category: ['类别', '类型', '分类', '器件类别', '元器件类型', 'category', 'type'],
  name: ['名称', '型号', '元器件名称', '器件名称', '元件名称', '主标识', 'name', 'model', 'part', 'partnumber'],
  value: ['参数/型号', '参数型号', '参数', '规格', '描述', 'value', 'spec', 'description'],
  quantity: ['数量', '库存', '库存数量', '个数', '件数', 'quantity', 'qty', 'count', 'stock'],
  status: ['状态', '库存状态', 'status'],
  tags: ['标签', 'tags', 'tag', 'label'],
  note: ['备注', '说明', '备注信息', 'note', 'remark', 'remarks', 'comment'],
};

const PACKAGE_MAP = {
  '201': '0201',
  '402': '0402',
  '603': '0603',
  '805': '0805',
  1206: '1206',
  sod323: 'SOD-323',
  'sod-323': 'SOD-323',
  sot23: 'SOT-23',
  'sot-23': 'SOT-23',
  sop8: 'SOP-8',
  'sop-8': 'SOP-8',
  sma: 'SMA',
  smb: 'SMB',
  smc: 'SMC',
  to220: 'TO-220',
  'to-220': 'TO-220',
};

const STATUS_MAP = {
  ok: 'ok',
  在库: 'ok',
  正常: 'ok',
  充足: 'ok',
  有货: 'ok',
  正常库存: 'ok',
  low: 'low',
  低库存: 'low',
  余量偏低: 'low',
  偏低: 'low',
  out: 'out',
  缺货: 'out',
  已用尽: 'out',
  用尽: 'out',
  无货: 'out',
  reserved: 'reserved',
  预留: 'reserved',
};

function normalizeHeader(raw) {
  return String(raw ?? '')
    .replace(/\uFEFF/g, '')
    .trim()
    .toLowerCase()
    .replace(/[\s\u00a0]+/g, '')
    .replace(/[()（）_\-/／:：]/g, '');
}

const SYNONYM_LOOKUP = new Map();
for (const [field, synonyms] of Object.entries(FIELD_SYNONYMS)) {
  for (const synonym of synonyms) {
    SYNONYM_LOOKUP.set(normalizeHeader(synonym), field);
  }
}

function textOf(value) {
  return String(value ?? '').trim();
}

function cellAt(cells, index) {
  if (index === undefined || index === null || index < 0) return '';
  return textOf(cells[index]);
}

function detectColumns(headerCells) {
  const columns = {};
  headerCells.forEach((cell, index) => {
    const field = SYNONYM_LOOKUP.get(normalizeHeader(cell));
    if (field && columns[field] === undefined) columns[field] = index;
  });
  return columns;
}

function isBlankRow(cells) {
  return !cells.some((cell) => String(cell ?? '').trim() !== '');
}

function trimNumber(value) {
  if (!Number.isFinite(value)) return '';
  return String(Number(value.toPrecision(12)));
}

function formatOhm(ohms) {
  if (!Number.isFinite(ohms) || ohms < 0) return '';
  if (ohms === 0) return '0Ω';
  if (ohms >= 1_000_000) return `${trimNumber(ohms / 1_000_000)}MΩ`;
  if (ohms >= 1_000) return `${trimNumber(ohms / 1_000)}kΩ`;
  return `${trimNumber(ohms)}Ω`;
}

function formatFarad(pf) {
  if (!Number.isFinite(pf) || pf < 0) return '';
  if (pf >= 1_000_000) return `${trimNumber(pf / 1_000_000)}µF`;
  if (pf >= 1_000) return `${trimNumber(pf / 1_000)}nF`;
  return `${trimNumber(pf)}pF`;
}

function parseResistorName(raw) {
  const text = textOf(raw).replace(/，/g, '.');
  if (!text) return { name: '', issue: '缺少阻值，无法生成电阻名称' };
  if (/^[+-]?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(text)) {
    const value = Number(text);
    if (Number.isFinite(value) && value >= 0) return { name: formatOhm(value), issue: null };
  }
  const compact = text.toLowerCase().replace(/\s+/g, '').replace(/ω|Ω/g, 'ω').replace(/ohms?/g, '');
  const match = /^(\d+(?:\.\d+)?)(r|k|m)?(?:ω)?$/i.exec(compact);
  if (match) {
    const base = Number(match[1]);
    const unit = (match[2] ?? '').toLowerCase();
    if (Number.isFinite(base)) {
      const multiplier = unit === 'k' ? 1_000 : unit === 'm' ? 1_000_000 : 1;
      return { name: formatOhm(base * multiplier), issue: null };
    }
  }
  return { name: text, issue: `阻值「${text}」无法识别，请手动修改名称` };
}

function parseCapacitanceName(raw) {
  const text = textOf(raw).replace(/，/g, '.');
  if (!text) return { name: '', issue: '缺少容值，无法生成电容名称' };
  if (/^[+-]?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(text)) {
    const value = Number(text);
    if (Number.isFinite(value) && value >= 0) return { name: formatFarad(value), issue: null };
  }
  const compact = text.toLowerCase().replace(/\s+/g, '').replace(/μ/g, 'µ');
  const match = /^(\d+(?:\.\d+)?)(pf|nf|µf|uf|mf)$/.exec(compact);
  if (match) {
    const base = Number(match[1]);
    const unit = match[2];
    if (Number.isFinite(base)) {
      const multiplier =
        unit === 'pf' ? 1 : unit === 'nf' ? 1_000 : unit === 'mf' ? 1_000_000_000 : 1_000_000;
      return { name: formatFarad(base * multiplier), issue: null };
    }
  }
  return { name: text, issue: `容值「${text}」无法识别，请手动修改名称` };
}

function normalizePackage(raw) {
  const text = textOf(raw);
  if (!text) return '';
  const lower = text.toLowerCase();
  if (PACKAGE_MAP[lower]) return PACKAGE_MAP[lower];
  if (/^\d{3}$/.test(text)) return `0${text}`;
  if (/^[a-z0-9._-]+$/i.test(text)) return text.toUpperCase();
  return text;
}

function normalizeVoltage(raw) {
  const text = textOf(raw);
  if (!text) return '';
  const match = /^(\d+(?:\.\d+)?)\s*([kKmMuU])?\s*[vV]?$/.exec(text);
  if (match) {
    const unit = match[2] ? match[2].toLowerCase() : '';
    return `${trimNumber(Number(match[1]))}${unit}V`;
  }
  const prefixed = /^(\d+(?:\.\d+)?)\s*([kKmMuU])[vV]$/.exec(text);
  if (prefixed) {
    return `${trimNumber(Number(prefixed[1]))}${prefixed[2].toLowerCase()}V`;
  }
  return text;
}

function normalizeTolerance(raw) {
  const text = textOf(raw);
  if (!text) return '';
  const percentText = text.replace(/％/g, '%');
  const percentMatch = /^[±+\-]?\s*(\d+(?:\.\d+)?)\s*%$/.exec(percentText);
  if (percentMatch) return `±${trimNumber(Number(percentMatch[1]))}%`;
  if (/^[+-]?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(percentText)) {
    const numeric = Number(percentText);
    if (Number.isFinite(numeric)) {
      const pct = Math.abs(numeric) <= 1 ? numeric * 100 : numeric;
      const rounded = Math.round(pct * 10000) / 10000;
      return `±${trimNumber(rounded)}%`;
    }
  }
  return text;
}

function normalizeModelName(raw) {
  let text = textOf(raw);
  if (!text) return '';
  text = text.replace(/^(\d+(?:\.\d+)?)\s*[rR]\s*(?=[\u4e00-\u9fff])/, '$1Ω ');
  text = text.replace(/\s+/g, ' ').trim();
  if (/^[a-z0-9][a-z0-9._-]*$/i.test(text)) text = text.toUpperCase();
  text = text.replace(/([\u4e00-\u9fff])(led)\b/gi, (_match, prefix) => `${prefix} LED`);
  text = text.replace(/([\u4e00-\u9fff])LED/g, '$1 LED');
  text = text.replace(/\s+/g, ' ').trim();
  return text;
}

function inferCategory(name, packageRaw) {
  const lower = name.toLowerCase();
  const pkg = packageRaw.toLowerCase();
  if (lower.includes('led')) return 'led';
  if (lower.includes('磁珠') || lower.includes('ferrite')) return 'ferrite';
  if (/(4148|4007|二极管|diode|^m7$|^1n)/i.test(lower)) return 'diode';
  if (/(mos|三极管|transistor|^ao\d|^irf|^2n|s8050|s8550)/i.test(lower)) return 'transistor';
  if (/(^tl\d|^lm\d|^ne555|^ams|^stm|^esp|^atmega|^stc|芯片|^ic\d|^op\d|基准源)/i.test(lower)) {
    return 'ic';
  }
  if (/(排针|排母|连接器|接插件|connector|header|socket|端子)/i.test(lower)) return 'connector';
  if (/(晶振|crystal|oscillator)/i.test(lower)) return 'crystal';
  if (/(电感|inductor|磁环|线圈)/i.test(lower)) return 'inductor';
  if (/(保险丝|fuse)/i.test(lower)) return 'fuse';
  if (/(天线|antenna)/i.test(lower)) return 'antenna';
  if (pkg.includes('sot-23') && /^(ao|si|ir)/.test(lower)) return 'transistor';
  return 'other';
}

function parsePosition(raw) {
  const text = textOf(raw);
  if (!text) return { value: '', issue: '缺少仓位位置' };
  if (!/^\d{1,3}$/.test(text)) {
    return { value: text, issue: `位置「${text}」不是 1–100 的整数` };
  }
  const numeric = Number(text);
  if (!Number.isInteger(numeric) || numeric < 1 || numeric > 100) {
    return { value: text, issue: `位置「${text}」超出 1–100 范围` };
  }
  return { value: String(numeric), issue: null };
}

function parseQuantity(raw) {
  const text = textOf(raw);
  if (!text) return { value: '1', issue: null };
  if (!/^\d+$/.test(text)) {
    return { value: text, issue: `数量「${text}」必须是 0–99999 的整数` };
  }
  const numeric = Number(text);
  if (!Number.isInteger(numeric) || numeric < 0 || numeric > 99999) {
    return { value: text, issue: `数量「${text}」必须在 0–99999 之间` };
  }
  return { value: String(numeric), issue: null };
}

function parseStatus(raw, quantity) {
  const text = textOf(raw);
  if (!text) {
    const qty = Number(quantity);
    return { value: Number.isFinite(qty) && qty === 0 ? 'out' : 'ok', issue: null };
  }
  const mapped = STATUS_MAP[text.toLowerCase()] ?? STATUS_MAP[text];
  if (mapped) return { value: mapped, issue: null };
  return { value: '', issue: `状态「${text}」无法识别，请手动选择` };
}

function parseTagsText(raw) {
  const text = textOf(raw);
  if (!text) return '';
  return text
    .split(/[,，;；]+/)
    .map((tag) => tag.trim())
    .filter(Boolean)
    .join(', ');
}

function normalizeCategoryLookup(categories) {
  const lookup = new Map();
  for (const category of categories ?? []) {
    if (!category || typeof category !== 'object') continue;
    if (category.key) {
      lookup.set(String(category.key).toLowerCase(), category.key);
      lookup.set(normalizeHeader(category.key), category.key);
    }
    if (category.label) {
      lookup.set(String(category.label).toLowerCase(), category.key);
      lookup.set(normalizeHeader(category.label), category.key);
    }
    if (category.short) {
      lookup.set(String(category.short).toLowerCase(), category.key);
      lookup.set(normalizeHeader(category.short), category.key);
    }
  }
  for (const key of BUILTIN_CATEGORY_KEYS) {
    if (!lookup.has(key)) lookup.set(key, key);
  }
  return lookup;
}

function decodeText(buffer) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer).replace(/^\uFEFF/, '');
  } catch {
    try {
      return new TextDecoder('gb18030').decode(buffer).replace(/^\uFEFF/, '');
    } catch {
      return buffer.toString('utf8').replace(/^\uFEFF/, '');
    }
  }
}

function detectDelimiter(text) {
  const line = text.split(/\r?\n/).find((row) => row.trim() !== '') ?? '';
  let commas = 0;
  let tabs = 0;
  let semicolons = 0;
  let inQuotes = false;
  for (const char of line) {
    if (char === '"') inQuotes = !inQuotes;
    else if (!inQuotes) {
      if (char === ',') commas += 1;
      else if (char === '\t') tabs += 1;
      else if (char === ';') semicolons += 1;
    }
  }
  if (tabs > commas && tabs > semicolons) return '\t';
  if (semicolons > commas && semicolons > tabs) return ';';
  return ',';
}

function parseCsvText(text) {
  const delimiter = detectDelimiter(text);
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (inQuotes) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"') {
      inQuotes = true;
    } else if (char === delimiter) {
      row.push(field);
      field = '';
    } else if (char === '\r' || char === '\n') {
      if (char === '\r' && text[index + 1] === '\n') index += 1;
      row.push(field);
      field = '';
      rows.push({ rowNumber: rows.length + 1, cells: row });
      row = [];
    } else {
      field += char;
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push({ rowNumber: rows.length + 1, cells: row });
  }
  return rows;
}

function findHeaderRow(rows) {
  for (let index = 0; index < Math.min(rows.length, 10); index += 1) {
    if (!isBlankRow(rows[index].cells)) {
      return { index, columns: detectColumns(rows[index].cells) };
    }
  }
  return { index: -1, columns: {} };
}

function isOptionsColumns(columns) {
  return (
    columns.position === undefined &&
    columns.category === undefined &&
    columns.name === undefined &&
    columns.value === undefined &&
    columns.resistance === undefined &&
    columns.capacitance === undefined &&
    (columns.package !== undefined ||
      columns.voltage !== undefined ||
      columns.tolerance !== undefined)
  );
}

function classifyColumns(columns) {
  if (isOptionsColumns(columns)) return 'options';
  if (columns.resistance !== undefined && columns.position !== undefined) return 'resistor';
  if (columns.capacitance !== undefined && columns.position !== undefined) return 'capacitor';
  if (
    columns.name !== undefined &&
    columns.position !== undefined &&
    columns.category === undefined &&
    columns.value === undefined
  ) {
    return 'other';
  }
  if (columns.position !== undefined || columns.category !== undefined || columns.name !== undefined) {
    return 'generic';
  }
  if (isOptionsColumns(columns)) return 'options';
  return 'unknown';
}

function baseRow(sourceSheet, sourceRow) {
  return {
    sourceSheet,
    sourceRow,
    position: '',
    category: '',
    name: '',
    value: '',
    package: '',
    voltage: '',
    tolerance: '',
    quantity: '1',
    status: 'ok',
    tags: '',
    note: '',
    issues: [],
  };
}

function pushIssue(row, issue) {
  if (issue && !row.issues.includes(issue)) row.issues.push(issue);
}

function convertRow(row, columns, sheetType, categoryLookup) {
  const positionInfo = parsePosition(cellAt(row.cells, columns.position));
  row.position = positionInfo.value;
  if (positionInfo.issue) pushIssue(row, positionInfo.issue);

  const quantityInfo = parseQuantity(cellAt(row.cells, columns.quantity));
  row.quantity = quantityInfo.value;
  if (quantityInfo.issue) pushIssue(row, quantityInfo.issue);

  const statusInfo = parseStatus(cellAt(row.cells, columns.status), row.quantity);
  row.status = statusInfo.value;
  if (statusInfo.issue) pushIssue(row, statusInfo.issue);

  row.package = normalizePackage(cellAt(row.cells, columns.package));
  row.voltage = normalizeVoltage(cellAt(row.cells, columns.voltage));
  row.tolerance = normalizeTolerance(cellAt(row.cells, columns.tolerance));
  row.note = cellAt(row.cells, columns.note);
  row.tags = parseTagsText(cellAt(row.cells, columns.tags));

  if (sheetType === 'resistor') {
    row.category = 'resistor';
    const valueInfo = parseResistorName(cellAt(row.cells, columns.resistance));
    row.name = valueInfo.name;
    if (valueInfo.issue) pushIssue(row, valueInfo.issue);
    row.value = cellAt(row.cells, columns.value);
  } else if (sheetType === 'capacitor') {
    row.category = 'capacitor';
    const valueInfo = parseCapacitanceName(cellAt(row.cells, columns.capacitance));
    row.name = valueInfo.name;
    if (valueInfo.issue) pushIssue(row, valueInfo.issue);
    row.value = cellAt(row.cells, columns.value);
  } else if (sheetType === 'other') {
    const name = normalizeModelName(cellAt(row.cells, columns.name));
    row.name = name;
    if (!name) pushIssue(row, '缺少型号或名称');
    row.category = inferCategory(name, row.package);
    row.value = cellAt(row.cells, columns.value);
  } else {
    const rawCategory = cellAt(row.cells, columns.category);
    if (!rawCategory) {
      pushIssue(row, '缺少元器件类别');
    } else {
      const key =
        categoryLookup.get(rawCategory.toLowerCase()) ??
        categoryLookup.get(normalizeHeader(rawCategory)) ??
        '';
      if (key) {
        row.category = key;
      } else {
        pushIssue(row, `类别「${rawCategory}」无法识别，请手动选择`);
      }
    }
    const name = cellAt(row.cells, columns.name);
    row.name = name;
    if (!name) pushIssue(row, '缺少元器件名称');
    row.value = cellAt(row.cells, columns.value);
  }

  if (!row.name && !row.issues.some((issue) => issue.includes('名称'))) {
    pushIssue(row, '缺少元器件名称');
  }
  if (!row.category && !row.issues.some((issue) => issue.includes('类别'))) {
    pushIssue(row, '缺少元器件类别');
  }
  if (!row.position && !row.issues.some((issue) => issue.includes('仓位') || issue.includes('位置'))) {
    pushIssue(row, '缺少仓位位置');
  }
}

function optionsFromRows(rows, columns, options) {
  for (const entry of rows) {
    const pkg = normalizePackage(cellAt(entry.cells, columns.package));
    const voltage = normalizeVoltage(cellAt(entry.cells, columns.voltage));
    const tolerance = normalizeTolerance(cellAt(entry.cells, columns.tolerance));
    if (pkg) options.package.add(pkg);
    if (voltage) options.voltage.add(voltage);
    if (tolerance) options.tolerance.add(tolerance);
  }
}

function fallbackRow(entry, sourceSheet) {
  const row = baseRow(sourceSheet, entry.rowNumber);
  const cells = entry.cells.map(textOf);
  const nonEmpty = cells.filter(Boolean);
  let position = '';
  for (const cell of nonEmpty) {
    if (/^\d{1,3}$/.test(cell)) {
      const numeric = Number(cell);
      if (numeric >= 1 && numeric <= 100) {
        position = String(numeric);
        break;
      }
    }
  }
  const textCells = nonEmpty.filter((cell) => !/^\d+(?:\.\d+)?$/.test(cell));
  row.position = position;
  row.name = textCells[0] ?? '';
  row.note = nonEmpty.length > 0 ? `原始数据：${nonEmpty.join(' | ')}`.slice(0, 500) : '';
  row.category = '';
  row.issues.push('未能识别表格列结构，请手动核对并填写字段');
  return row;
}

/**
 * 识别上传的 .xlsx / .csv 文件，返回预览行（保留无法识别的原始行供前端标红修改）。
 */
export function parseImportFile({ fileName, buffer, categories }) {
  const safeName = path.basename(String(fileName ?? '')).slice(0, 200);
  const lowerName = safeName.toLowerCase();
  if (!lowerName.endsWith('.xlsx') && !lowerName.endsWith('.csv')) {
    throw new HttpError(400, '仅支持导入 .xlsx 或 .csv 文件');
  }
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new HttpError(400, '上传的文件为空');
  }

  let sheets;
  if (lowerName.endsWith('.xlsx')) {
    try {
      sheets = parseXlsx(buffer);
    } catch (error) {
      if (error instanceof XlsxError) {
        throw new HttpError(400, `无法解析 Excel 文件：${error.message}`);
      }
      throw error;
    }
  } else {
    const text = decodeText(buffer);
    if (!text.trim()) throw new HttpError(400, 'CSV 文件为空');
    sheets = [{ name: safeName, rows: parseCsvText(text) }];
  }

  const categoryLookup = normalizeCategoryLookup(categories);
  const options = { package: new Set(), voltage: new Set(), tolerance: new Set() };
  const rows = [];
  const sheetSummaries = [];
  let mergedSheets = 0;
  let genericSheets = 0;
  let unknownSheets = 0;

  for (const sheet of sheets) {
    const allRows = sheet.rows.filter((entry) => !isBlankRow(entry.cells));
    if (allRows.length === 0) continue;
    const { index: headerIndex, columns } = findHeaderRow(allRows);
    const sheetType = classifyColumns(columns);
    const dataRows = allRows.slice(headerIndex + 1);
    sheetSummaries.push({ name: sheet.name, type: sheetType, rows: dataRows.length });

    if (sheetType === 'options') {
      optionsFromRows(dataRows, columns, options);
      continue;
    }
    if (dataRows.length === 0) continue;

    if (sheetType === 'resistor' || sheetType === 'capacitor' || sheetType === 'other') {
      mergedSheets += 1;
    } else if (sheetType === 'generic') {
      genericSheets += 1;
    } else {
      unknownSheets += 1;
    }

    for (const entry of dataRows) {
      if (sheetType === 'unknown') {
        rows.push(fallbackRow(entry, sheet.name));
        continue;
      }
      const row = { ...baseRow(sheet.name, entry.rowNumber), cells: entry.cells };
      convertRow(row, columns, sheetType, categoryLookup);
      delete row.cells;
      rows.push(row);
    }
  }

  if (rows.length === 0) {
    throw new HttpError(400, '文件中没有可导入的数据行');
  }
  if (rows.length > MAX_IMPORT_ROWS) {
    throw new HttpError(400, `单次导入最多支持 ${MAX_IMPORT_ROWS} 行，请拆分文件后重试`);
  }

  const format =
    unknownSheets > 0
      ? 'unknown'
      : mergedSheets > 0 && genericSheets > 0
        ? 'mixed'
        : mergedSheets > 0
          ? 'merged'
          : genericSheets > 0
            ? 'generic'
            : 'unknown';

  return {
    fileName: safeName,
    format,
    sheets: sheetSummaries,
    rows: rows.map((row, index) => ({ key: `r${index + 1}`, ...row })),
    fieldOptions: {
      package: [...options.package],
      voltage: [...options.voltage],
      tolerance: [...options.tolerance],
    },
  };
}

/** 兼容 /api/import/preview 的错误响应：将解析异常转成 HttpError。 */
export function parseImportBuffer(fileName, buffer, categories) {
  try {
    return parseImportFile({ fileName, buffer, categories });
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, `无法解析导入文件：${error?.message ?? '未知错误'}`);
  }
}
