import path from 'node:path';
import { parseXlsx, XlsxError } from './xlsx.mjs';

const MAX_BOM_ROWS = 1000;

export class BomInputError extends Error {
  constructor(message) {
    super(message);
    this.name = 'BomInputError';
  }
}

/* ------------------------------ 表头识别 ------------------------------ */

const FIELD_SYNONYMS = {
  designator: [
    'designator',
    'designators',
    'ref',
    'refs',
    'reference',
    'references',
    'reference designator',
    'reference designators',
    '位号',
    '标号',
    '元件位号',
  ],
  comment: ['comment', '值', '参数', '名称', '器件名称', '元件名称', '标称值', 'name', 'part', 'partname'],
  value: ['value', '规格', '阻容值', '阻值', '容值', '规格型号'],
  footprint: ['footprint', 'package', '封装', '封装规格', '封装大小', 'pcb footprint'],
  quantity: ['qty', 'quantity', '数量', '个数', '用量', 'count', 'pcs', '用量(pcs)'],
  mpn: [
    'mpn',
    'part number',
    'partnumber',
    'part #',
    'part#',
    'manufacturer part number',
    'manufacturer part',
    'mfr part #',
    'manufacturer #',
    '型号',
    '器件型号',
    '料号',
    '物料编码',
    '制造商型号',
  ],
  lcsc: [
    'lcsc',
    'lcsc part',
    'lcsc part #',
    'lcsc part#',
    'lcsc part number',
    'lcscpart',
    'lcsc编号',
    '立创编号',
    '立创商品编号',
    'jlcpcb part #',
    'jlcpcb part',
    'jlcpcb part number',
    'supplier part',
    '供应商编号',
    '商品编号',
  ],
  description: ['description', 'desc', '描述', '备注', 'remark', 'remarks'],
  dnp: ['dnp', 'do not populate', '不贴', '不焊接', 'nc', 'no populate'],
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
    const key = normalizeHeader(synonym);
    if (!SYNONYM_LOOKUP.has(key)) SYNONYM_LOOKUP.set(key, field);
  }
}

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

const textOf = (value) => String(value ?? '').trim();

const cellAt = (cells, index) => {
  if (index === undefined || index === null || index < 0) return '';
  return textOf(cells[index]);
};

function detectColumns(headerCells) {
  const columns = {};
  headerCells.forEach((cell, index) => {
    const field = SYNONYM_LOOKUP.get(normalizeHeader(cell));
    if (field && columns[field] === undefined) columns[field] = index;
  });
  return columns;
}

function mappedCount(columns) {
  return Object.keys(columns).length;
}

function isUsableHeader(columns) {
  const count = mappedCount(columns);
  if (count < 2) return false;
  return (
    columns.quantity !== undefined ||
    columns.comment !== undefined ||
    columns.value !== undefined ||
    columns.mpn !== undefined ||
    columns.lcsc !== undefined ||
    columns.designator !== undefined
  );
}

function isBlankRow(cells) {
  return !cells.some((cell) => textOf(cell) !== '');
}

function findHeaderRow(rows) {
  let best = { index: -1, columns: {}, cells: [], score: -1 };
  const limit = Math.min(rows.length, 15);
  for (let index = 0; index < limit; index += 1) {
    if (isBlankRow(rows[index].cells)) continue;
    const columns = detectColumns(rows[index].cells);
    if (!isUsableHeader(columns)) continue;
    // 更完整的表头优先；同分取更靠前的行
    const score = mappedCount(columns);
    if (score > best.score) {
      best = { index, columns, cells: rows[index].cells, score };
    }
  }
  return best;
}

/* ------------------------------ 文本 / CSV ------------------------------ */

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

/* ------------------------------ 数值与封装规范化 ------------------------------ */

function normalizeText(raw) {
  return String(raw ?? '')
    .replace(/\uFEFF/g, '')
    .trim()
    .replace(/(\d)m(?=Ω|ω|ohm|\s|$)/g, '$1milli')
    .toLowerCase()
    .replace(/[\s\u00a0]+/g, ' ')
    .trim();
}

function unitNormalize(raw) {
  return String(raw ?? '')
    .toLowerCase()
    .replace(/[μµ]/g, 'u')
    .replace(/[ωΩ]/g, 'ω')
    .replace(/ohms?/g, 'ω')
    .replace(/[\s\u00a0]+/g, '')
    .trim();
}

const QUALIFIER_PATTERNS = [
  /^±?\d+(?:\.\d+)?%$/,
  /^\d+(?:\.\d+)?[kKmMuU]?[vV]$/,
  /^\d+\/\d+(?:\.\d+)?[wW]$/,
  /^\d+(?:\.\d+)?[wW]$/,
  /^0?(?:201|402|603|805|1206|1210|1812|2512)$/,
  /^(?:X5R|X6S|X7R|X7S|X8R|NP0|NPO|C0G|Y5V|Z5U)$/i,
  /^(?:DNP|NC)$/i,
];

function isQualifierToken(token) {
  return QUALIFIER_PATTERNS.some((pattern) => pattern.test(token));
}

/** 去掉 BOM 参数里常见的误差 / 耐压 / 功率 / 封装等附加 token，只保留主数值。 */
function stripQualifiers(raw) {
  const tokens = String(raw ?? '')
    .replace(/，/g, ',')
    .trim()
    .split(/\s+/);
  const kept = [];
  for (const token of tokens) {
    if (!token) continue;
    if (isQualifierToken(token)) continue;
    const parts = token.split('/');
    for (const part of parts) {
      const piece = part.trim();
      if (!piece) continue;
      if (isQualifierToken(piece)) continue;
      kept.push(piece);
    }
  }
  return kept.join(' ');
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

function formatHenry(nh) {
  if (!Number.isFinite(nh) || nh < 0) return '';
  if (nh >= 1_000_000) return `${trimNumber(nh / 1_000_000)}mH`;
  if (nh >= 1_000) return `${trimNumber(nh / 1_000)}µH`;
  return `${trimNumber(nh)}nH`;
}

/** 解析电阻阻值（含 R/K/M 后缀、4R7 写法、Ω/ohm 单位），返回欧姆数。 */
function parseResistance(raw) {
  const cleaned = stripQualifiers(raw).replace(/\s+/g, '');
  if (!cleaned) return null;
  const text = cleaned
    .replace(/[Ωω]/g, 'Ω')
    .replace(/ohms?/gi, 'Ω')
    .replace(/,/g, '.');
  // 仅纯数字或带 Ω 后缀：不带后缀的纯数字按欧姆处理
  if (/^\d+(?:\.\d+)?Ω?$/.test(text)) {
    const ohms = Number(text.replace(/Ω$/, ''));
    return Number.isFinite(ohms) ? { ohms, display: formatOhm(ohms) } : null;
  }
  let match = /^(\d+)([rRkKmM])(\d+)Ω?$/.exec(text);
  if (match) {
    const base = Number(`${match[1]}.${match[3]}`);
    const unit = match[2];
    const multiplier = unit === 'M' ? 1_000_000 : unit === 'm' ? 0.001 : /k/i.test(unit) ? 1_000 : 1;
    if (Number.isFinite(base)) {
      const ohms = base * multiplier;
      return { ohms, display: formatOhm(ohms) };
    }
  }
  match = /^(\d+(?:\.\d+)?)([rRkKmM])Ω?$/.exec(text);
  if (match) {
    const base = Number(match[1]);
    const unit = match[2];
    const multiplier = unit === 'M' ? 1_000_000 : unit === 'm' ? 0.001 : /k/i.test(unit) ? 1_000 : 1;
    if (Number.isFinite(base)) {
      const ohms = base * multiplier;
      return { ohms, display: formatOhm(ohms) };
    }
  }
  match = /^(\d+(?:\.\d+)?)Ω$/.exec(text);
  if (match) {
    const ohms = Number(match[1]);
    return Number.isFinite(ohms) ? { ohms, display: formatOhm(ohms) } : null;
  }
  return null;
}

/** 解析电容容值（pF / nF / µF / mF，含 4u7 写法），返回 pF 数。 */
function parseCapacitance(raw) {
  const cleaned = stripQualifiers(raw).replace(/\s+/g, '').replace(/[μµ]/g, 'u').replace(/,/g, '.');
  if (!cleaned) return null;
  const text = cleaned.toLowerCase().replace(/farad(s)?$/i, 'f');
  let match = /^(\d+(?:\.\d+)?)(p|n|u|m)f$/.exec(text);
  if (match) {
    const base = Number(match[1]);
    const unit = match[2];
    const multiplier =
      unit === 'p' ? 1 : unit === 'n' ? 1_000 : unit === 'm' ? 1_000_000_000 : 1_000_000;
    if (Number.isFinite(base)) {
      const pf = base * multiplier;
      return { pf, display: formatFarad(pf) };
    }
  }
  match = /^(\d+)(p|n|u|m)(\d+)f?$/.exec(text);
  if (match) {
    const base = Number(`${match[1]}.${match[3]}`);
    const unit = match[2];
    const multiplier =
      unit === 'p' ? 1 : unit === 'n' ? 1_000 : unit === 'm' ? 1_000_000_000 : 1_000_000;
    if (Number.isFinite(base)) {
      const pf = base * multiplier;
      return { pf, display: formatFarad(pf) };
    }
  }
  return null;
}

/** 解析电感量（nH / µH / mH），返回 nH 数。 */
function parseInductance(raw) {
  const cleaned = stripQualifiers(raw).replace(/\s+/g, '').replace(/[μµ]/g, 'u').replace(/,/g, '.');
  if (!cleaned) return null;
  const text = cleaned.toLowerCase().replace(/henry|henries/g, 'h');
  let match = /^(\d+(?:\.\d+)?)(n|u|m)h$/.exec(text);
  if (match) {
    const base = Number(match[1]);
    const unit = match[2];
    const multiplier = unit === 'n' ? 1 : unit === 'u' ? 1_000 : 1_000_000;
    if (Number.isFinite(base)) {
      const nh = base * multiplier;
      return { nh, display: formatHenry(nh) };
    }
  }
  match = /^(\d+)(n|u|m)(\d+)h?$/.exec(text);
  if (match) {
    const base = Number(`${match[1]}.${match[3]}`);
    const unit = match[2];
    const multiplier = unit === 'n' ? 1 : unit === 'u' ? 1_000 : 1_000_000;
    if (Number.isFinite(base)) {
      const nh = base * multiplier;
      return { nh, display: formatHenry(nh) };
    }
  }
  return null;
}

/** 生成用于匹配的规范化键：文本键与数值类型键。 */
function typedKeys(raw) {
  const keys = [];
  const res = parseResistance(raw);
  if (res) keys.push(`res:${trimNumber(res.ohms)}`);
  const cap = parseCapacitance(raw);
  if (cap) keys.push(`cap:${trimNumber(cap.pf)}`);
  const ind = parseInductance(raw);
  if (ind) keys.push(`ind:${trimNumber(ind.nh)}`);
  return keys;
}

function addTextKeys(target, raw) {
  const text = normalizeText(raw);
  if (!text) return;
  target.texts.add(text);
  target.keys.add(`t:${text}`);
  const compact = unitNormalize(raw);
  if (compact) target.keys.add(`u:${compact}`);
  for (const key of typedKeys(raw)) target.keys.add(key);
  for (const token of String(raw).split(/[\s,，;；:：=]+/)) {
    const piece = token.trim();
    if (!piece || piece === String(raw)) continue;
    const tokenText = normalizeText(piece);
    if (tokenText) target.keys.add(`t:${tokenText}`);
    for (const key of typedKeys(piece)) target.keys.add(key);
  }
}

function extractVoltage(raw) {
  const text = String(raw ?? '').replace(/\u00a0/g, ' ');
  const match = /\b(\d+(?:\.\d+)?)\s*([kKmM]?)\s*[vV](?![a-z])/.exec(text);
  if (!match) return '';
  return `${trimNumber(Number(match[1]))}${match[2].toLowerCase()}v`;
}

function extractTolerance(raw) {
  const text = String(raw ?? '').replace(/％/g, '%');
  const match = /(?:±|\+-|\+\/-\s*-?)?\s*(\d+(?:\.\d+)?)\s*%/.exec(text);
  if (!match) return '';
  return `${trimNumber(Number(match[1]))}%`;
}

function normalizeSlotVoltage(raw) {
  const match = /^(\d+(?:\.\d+)?)\s*([kKmM])?\s*[vV]$/.exec(String(raw ?? '').trim());
  if (!match) return '';
  return `${trimNumber(Number(match[1]))}${(match[2] ?? '').toLowerCase()}v`;
}

function normalizeSlotTolerance(raw) {
  const text = String(raw ?? '').replace(/％/g, '%').trim();
  const percent = /^±?\s*(\d+(?:\.\d+)?)\s*%$/.exec(text);
  if (percent) return `${trimNumber(Number(percent[1]))}%`;
  return '';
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

/** 从各种封装写法（C0603 / R_0603_1608Metric / SOT-23-3）中提取可比较的封装键。 */
function footprintKey(raw) {
  const text = textOf(raw);
  if (!text) return '';
  const lower = text.toLowerCase();
  const compact = lower.replace(/^[a-z]{1,3}(?=\d{3,4}$)/, '');
  if (PACKAGE_MAP[compact]) return PACKAGE_MAP[compact].toLowerCase();
  const chip = /(?:^|[^0-9])(0201|0402|0603|0805|1206|1210|1812|2512)(?:[^0-9]|$)/.exec(lower);
  if (chip) return chip[1];
  const named = /(sod[-_]?323|sod[-_]?123|sot[-_]?23|sot[-_]?223|sop[-_]?8|soic[-_]?8|tssop[-_]?\d+|qfn[-_]?\d+|sma|smb|smc|to[-_]?220|dip[-_]?\d+)/.exec(
    lower,
  );
  if (named) return named[1].replace(/[-_]/g, '');
  if (lower.length <= 16 && /^[a-z0-9._-]+$/.test(lower)) return lower.replace(/[-_\s]/g, '');
  return '';
}

/* ------------------------------ 单行解析 ------------------------------ */

function countDesignators(raw) {
  return String(raw ?? '')
    .split(/[,，;；\s]+/)
    .map((item) => item.trim())
    .filter(Boolean).length;
}

function normalizeDesignators(raw) {
  return String(raw ?? '')
    .split(/[,，;；\s]+/)
    .map((item) => item.trim())
    .filter(Boolean)
    .join(', ');
}

function looksLikeDnp(row, cells = []) {
  if (row.dnpFlag) return true;
  const text = `${row.comment} ${row.value} ${row.description} ${row.designators}`;
  if (/(?:\bDNP\b|不贴|不焊|do not populate)/i.test(text)) return true;
  return cells.some((cell) =>
    /^(?:dnp|不贴|不焊|不焊接|do not populate|no populate)$/i.test(textOf(cell)),
  );
}

function looksLikeTotalRow(row) {
  const text = `${row.comment} ${row.mpn} ${row.description} ${row.designators}`.trim().toLowerCase();
  if (!text) return false;
  return /^(total|合计|总计|total quantity|total qty)\b/.test(text) || /^合计|^总计/.test(text);
}

function parseQuantity(raw, designatorCount) {
  const text = textOf(raw);
  if (!text) {
    if (designatorCount > 0) return { value: designatorCount, issue: null };
    return { value: 1, issue: null };
  }
  let numeric = Number.NaN;
  if (/^\d+$/.test(text)) numeric = Number(text);
  else if (/^\d+\.0+$/.test(text)) numeric = Number(text);
  else if (/^\d+\.\d+$/.test(text)) {
    // 部分 BOM 导出为 12.00 之类的小数，仅在小数部分为 0 时接受
    const value = Number(text);
    if (Number.isInteger(value)) numeric = value;
  }
  if (!Number.isInteger(numeric) || numeric < 1 || numeric > 99999) {
    return { value: 1, issue: `数量「${text}」必须是 1–99999 的整数` };
  }
  return { value: numeric, issue: null };
}

function buildRow(entry, columns, headerRowNumber) {
  const cells = entry.cells;
  const raw = {
    sourceRow: entry.rowNumber ?? headerRowNumber,
    designators: normalizeDesignators(cellAt(cells, columns.designator)),
    comment: cellAt(cells, columns.comment),
    value: cellAt(cells, columns.value),
    footprint: textOf(cellAt(cells, columns.footprint)),
    quantityRaw: cellAt(cells, columns.quantity),
    mpn: cellAt(cells, columns.mpn),
    lcsc: cellAt(cells, columns.lcsc),
    description: cellAt(cells, columns.description),
    dnpFlag: (() => {
      const flag = cellAt(cells, columns.dnp).toLowerCase();
      if (!flag) return false;
      if (['no', 'n', '0', 'false', '否', '正常', ''].includes(flag)) return false;
      return true;
    })(),
  };
  return raw;
}

function rowIsEmpty(raw) {
  return (
    !raw.designators &&
    !raw.comment &&
    !raw.value &&
    !raw.footprint &&
    !raw.quantityRaw &&
    !raw.mpn &&
    !raw.lcsc &&
    !raw.description
  );
}

function parseBomSheet(rows, columns, headerCells, headerRowNumber) {
  const items = [];
  const headerTexts = headerCells.map((cell) => textOf(cell).toLowerCase());
  for (const entry of rows) {
    if (entry.rowNumber <= headerRowNumber) continue;
    if (isBlankRow(entry.cells)) continue;
    const rowLower = entry.cells.map((cell) => textOf(cell).toLowerCase());
    // 跳过重复表头
    if (
      rowLower.length > 1 &&
      rowLower.filter(Boolean).length === headerTexts.filter(Boolean).length &&
      headerTexts.every((text, index) => !text || rowLower[index] === text)
    ) {
      continue;
    }
    const raw = buildRow(entry, columns, headerRowNumber);
    if (rowIsEmpty(raw)) continue;
    const designatorCount = countDesignators(raw.designators);
    const comment = raw.comment || raw.value;
    const primary = comment || raw.mpn || raw.lcsc || raw.description;
    if (!primary && designatorCount === 0) continue;
    if (looksLikeTotalRow({ ...raw, comment })) continue;
    if (looksLikeDnp({ ...raw, comment }, entry.cells)) {
      items.push({ dnp: true });
      continue;
    }
    const issues = [];
    const quantityInfo = parseQuantity(raw.quantityRaw, designatorCount);
    if (quantityInfo.issue) issues.push(quantityInfo.issue);
    if (!comment && !raw.mpn && !raw.lcsc && !raw.description) {
      issues.push('缺少元器件名称 / 型号 / 编号');
    }
    const res = parseResistance(comment);
    const cap = parseCapacitance(comment);
    const ind = parseInductance(comment);
    const canonical = res?.display ?? cap?.display ?? ind?.display ?? '';
    const footprint = normalizePackage(raw.footprint);
    const fKey = footprintKey(raw.footprint);
    const voltage = extractVoltage(`${raw.comment} ${raw.value} ${raw.description}`);
    const tolerance = extractTolerance(`${raw.comment} ${raw.value} ${raw.description}`);
    items.push({
      dnp: false,
      sourceRow: raw.sourceRow,
      designators: raw.designators,
      comment: raw.comment || raw.value,
      value: raw.value,
      footprint,
      footprintKey: fKey,
      quantity: quantityInfo.value,
      mpn: raw.mpn,
      lcsc: raw.lcsc,
      description: raw.description,
      canonical,
      voltage,
      tolerance,
      issues,
    });
  }
  return items;
}

function mergeBomRows(rows) {
  const map = new Map();
  const merged = [];
  for (const row of rows) {
    if (row.issues.length > 0) {
      merged.push({ ...row, sourceRows: [row.sourceRow] });
      continue;
    }
    const id =
      normalizeText(row.lcsc) ||
      normalizeText(row.mpn) ||
      unitNormalize(row.canonical) ||
      normalizeText(row.comment) ||
      normalizeText(row.description);
    if (!id) {
      merged.push({ ...row, sourceRows: [row.sourceRow] });
      continue;
    }
    const key = JSON.stringify([id, row.footprintKey, row.voltage, row.tolerance, normalizeText(row.value)]);
    const existing = map.get(key);
    if (existing) {
      existing.quantity += row.quantity;
      if (row.designators) {
        const list = existing.designators ? existing.designators.split(', ') : [];
        for (const piece of row.designators.split(', ')) {
          if (piece && !list.includes(piece)) list.push(piece);
        }
        existing.designators = list.join(', ');
      }
      existing.sourceRows.push(row.sourceRow);
      continue;
    }
    const copy = { ...row, sourceRows: [row.sourceRow] };
    map.set(key, copy);
    merged.push(copy);
  }
  return merged;
}

/* ------------------------------ 库存匹配 ------------------------------ */

function buildSlotIndex(slot) {
  const all = { texts: new Set(), keys: new Set() };
  addTextKeys(all, slot.name);
  addTextKeys(all, slot.value);
  addTextKeys(all, slot.note);
  for (const tag of slot.tags ?? []) addTextKeys(all, tag);
  return {
    position: slot.position,
    name: slot.name,
    category: slot.category,
    package: slot.package,
    voltage: normalizeSlotVoltage(slot.voltage),
    tolerance: normalizeSlotTolerance(slot.tolerance),
    quantity: slot.quantity,
    status: slot.status,
    texts: all.texts,
    keys: all.keys,
    packageKey: footprintKey(slot.package),
  };
}

function buildQuery(row) {
  const all = { texts: new Set(), keys: new Set() };
  for (const raw of [row.comment, row.value, row.mpn, row.lcsc, row.description]) {
    addTextKeys(all, raw);
  }
  return all;
}

const ID_FIELDS = ['lcsc', 'mpn'];

function matchQuerySlot(query, idTexts, row, slotIndex) {
  let score = 0;
  const reasons = [];
  const caps = [];
  const add = (points, reason) => {
    score += points;
    if (reason && !reasons.includes(reason)) reasons.push(reason);
  };

  let idMatched = false;
  for (const id of idTexts) {
    if (slotIndex.keys.has(`t:${id}`)) {
      idMatched = true;
      break;
    }
  }
  if (idMatched) add(100, '型号/编号匹配');

  const typedHit = [...query.keys].some(
    (key) => /^(res|cap|ind):/.test(key) && slotIndex.keys.has(key),
  );
  if (typedHit) add(85, '数值匹配');

  const exactText = [...query.texts].some(
    (text) => text.length >= 2 && slotIndex.keys.has(`t:${text}`),
  );
  if (exactText) add(90, '名称匹配');

  if (!idMatched && !typedHit && !exactText) {
    const probes = [...query.texts].filter((text) => text.length >= 3);
    const contains = probes.some((probe) =>
      [...slotIndex.texts].some(
        (slotText) =>
          slotText.includes(probe) || (slotText.length >= 3 && probe.includes(slotText)),
      ),
    );
    if (contains) add(50, '名称包含匹配');
  }

  if (row.footprintKey && slotIndex.packageKey) {
    if (row.footprintKey === slotIndex.packageKey) add(20, '封装匹配');
    else {
      caps.push(35);
      if (!reasons.includes('封装不一致')) reasons.push('封装不一致');
    }
  }

  if (row.voltage && slotIndex.voltage) {
    if (row.voltage === slotIndex.voltage) add(15, '耐压匹配');
    else {
      caps.push(60);
      if (!reasons.includes('耐压不一致')) reasons.push('耐压不一致');
    }
  }

  if (row.tolerance && slotIndex.tolerance) {
    if (row.tolerance === slotIndex.tolerance) add(10, '误差匹配');
    else {
      caps.push(60);
      if (!reasons.includes('误差不一致')) reasons.push('误差不一致');
    }
  }

  if (caps.length > 0) score = Math.min(score, ...caps);
  if (score < 30) return null;
  return {
    position: slotIndex.position,
    name: slotIndex.name,
    category: slotIndex.category,
    package: slotIndex.package,
    voltage: slotIndex.voltage ? slotIndex.voltage.toUpperCase() : '',
    tolerance: slotIndex.tolerance ? `±${slotIndex.tolerance}` : '',
    quantity: slotIndex.quantity,
    status: slotIndex.status,
    score,
    reasons,
  };
}

function matchRow(row, slotIndexes) {
  const query = buildQuery(row);
  const idTexts = ID_FIELDS.map((field) => normalizeText(row[field])).filter((text) => text.length >= 2);
  const candidates = [];
  for (const slotIndex of slotIndexes) {
    const result = matchQuerySlot(query, idTexts, row, slotIndex);
    if (result) candidates.push(result);
  }
  candidates.sort(
    (a, b) => b.score - a.score || a.position - b.position,
  );
  const top = candidates[0];
  let status = 'unmatched';
  let matchPosition = null;
  if (top && top.score >= 80) {
    const second = candidates[1];
    if (!second || top.score - second.score >= 15) {
      status = 'matched';
      matchPosition = top.position;
    } else {
      status = 'ambiguous';
    }
  } else if (top && top.score >= 40) {
    status = 'ambiguous';
  }
  return {
    status,
    matchPosition,
    candidates: candidates.slice(0, 4),
  };
}

/* ------------------------------ 对外入口 ------------------------------ */

function readWorkbookRows({ fileName, buffer }) {
  const safeName = path.basename(String(fileName ?? '')).slice(0, 200);
  const lowerName = safeName.toLowerCase();
  if (!lowerName.endsWith('.xlsx') && !lowerName.endsWith('.csv')) {
    throw new BomInputError('仅支持 .xlsx 或 .csv 格式的 BOM 文件');
  }
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new BomInputError('上传的文件为空');
  }

  let sheets;
  if (lowerName.endsWith('.xlsx')) {
    try {
      sheets = parseXlsx(buffer);
    } catch (error) {
      if (error instanceof XlsxError) {
        throw new BomInputError(`无法解析 Excel 文件：${error.message}`);
      }
      throw error;
    }
  } else {
    const text = decodeText(buffer);
    if (!text.trim()) throw new BomInputError('CSV 文件为空');
    sheets = [{ name: safeName, rows: parseCsvText(text) }];
  }
  return { safeName, sheets };
}

/**
 * 解析 BOM 文件并匹配当前存储集的库存仓位（不写入数据库）。
 * @param {{ fileName: string, buffer: Buffer, slots: Array }} input
 */
export function parseBomBuffer({ fileName, buffer, slots }) {
  const { safeName, sheets } = readWorkbookRows({ fileName, buffer });

  let chosen = null;
  for (const sheet of sheets) {
    const nonBlank = sheet.rows.filter((entry) => !isBlankRow(entry.cells));
    if (nonBlank.length === 0) continue;
    const header = findHeaderRow(nonBlank);
    if (header.index >= 0) {
      chosen = { sheet, nonBlank, header };
      break;
    }
  }
  if (!chosen) {
    throw new BomInputError(
      '无法识别 BOM 表头，请确认文件包含 Comment / Value / Footprint / Qty / MPN / LCSC 等列',
    );
  }

  const { nonBlank, header } = chosen;
  const headerRow = nonBlank[header.index];
  const parsed = parseBomSheet(
    nonBlank,
    header.columns,
    headerRow.cells,
    headerRow.rowNumber,
  );
  const dnpCount = parsed.filter((item) => item.dnp).length;
  const usable = parsed.filter((item) => !item.dnp);

  if (usable.length === 0) {
    throw new BomInputError('BOM 文件中没有可扣减的元器件行');
  }
  if (usable.length > MAX_BOM_ROWS) {
    throw new BomInputError(`BOM 单次最多支持 ${MAX_BOM_ROWS} 行，请拆分文件后重试`);
  }

  const mergedRows = mergeBomRows(usable);
  const slotIndexes = (slots ?? [])
    .filter((slot) => slot && slot.occupied)
    .map((slot) => buildSlotIndex(slot));

  const rows = mergedRows.map((row, index) => {
    const base = {
      key: `b${index + 1}`,
      sourceRow: row.sourceRow,
      sourceRows: row.sourceRows,
      designators: row.designators,
      comment: row.comment,
      value: row.value,
      footprint: row.footprint,
      quantity: row.quantity,
      mpn: row.mpn,
      lcsc: row.lcsc,
      description: row.description,
      canonical: row.canonical,
      issues: row.issues,
    };
    if (row.issues.length > 0) {
      return {
        ...base,
        status: 'invalid',
        matchPosition: null,
        candidates: [],
      };
    }
    const match = matchRow(row, slotIndexes);
    return {
      ...base,
      status: match.status,
      matchPosition: match.matchPosition,
      candidates: match.candidates,
    };
  });

  const summary = {
    total: rows.length,
    matched: rows.filter((row) => row.status === 'matched').length,
    ambiguous: rows.filter((row) => row.status === 'ambiguous').length,
    unmatched: rows.filter((row) => row.status === 'unmatched').length,
    invalid: rows.filter((row) => row.status === 'invalid').length,
    dnp: dnpCount,
  };

  return {
    fileName: safeName,
    format: 'bom',
    rows,
    summary,
  };
}
