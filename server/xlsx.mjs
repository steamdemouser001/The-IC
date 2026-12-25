import zlib from 'node:zlib';

const MAX_ENTRY_BYTES = 20 * 1024 * 1024;

export class XlsxError extends Error {
  constructor(message) {
    super(message);
    this.name = 'XlsxError';
  }
}

function decodeXml(text) {
  return String(text ?? '').replace(
    /&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi,
    (match, code) => {
      const lower = code.toLowerCase();
      if (lower === 'amp') return '&';
      if (lower === 'lt') return '<';
      if (lower === 'gt') return '>';
      if (lower === 'quot') return '"';
      if (lower === 'apos') return "'";
      if (lower.startsWith('#x')) {
        const value = Number.parseInt(lower.slice(2), 16);
        return Number.isFinite(value) ? String.fromCodePoint(value) : match;
      }
      if (lower.startsWith('#')) {
        const value = Number.parseInt(lower.slice(1), 10);
        return Number.isFinite(value) ? String.fromCodePoint(value) : match;
      }
      return match;
    },
  );
}

function parseAttrs(tag) {
  const attrs = {};
  const re = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match;
  while ((match = re.exec(tag))) {
    attrs[match[1]] = decodeXml(match[2] ?? match[3] ?? '');
  }
  return attrs;
}

function readZipEntries(buffer) {
  if (buffer.length < 22) {
    throw new XlsxError('文件不是有效的 xlsx 压缩包');
  }
  let eocd = -1;
  const minPos = Math.max(0, buffer.length - 22 - 65535);
  for (let offset = buffer.length - 22; offset >= minPos; offset -= 1) {
    if (buffer.readUInt32LE(offset) === 0x06054b50) {
      eocd = offset;
      break;
    }
  }
  if (eocd < 0) {
    throw new XlsxError('文件不是有效的 xlsx 压缩包');
  }
  const totalEntries = buffer.readUInt16LE(eocd + 10);
  const dirSize = buffer.readUInt32LE(eocd + 12);
  const dirOffset = buffer.readUInt32LE(eocd + 16);
  if (
    totalEntries === 0xffff ||
    dirSize === 0xffffffff ||
    dirOffset === 0xffffffff
  ) {
    throw new XlsxError('暂不支持 ZIP64 格式的 xlsx 文件');
  }
  if (dirOffset + dirSize > buffer.length) {
    throw new XlsxError('xlsx 文件目录损坏');
  }

  const entries = new Map();
  let offset = dirOffset;
  for (let index = 0; index < totalEntries; index += 1) {
    if (offset + 46 > buffer.length || buffer.readUInt32LE(offset) !== 0x02014b50) {
      throw new XlsxError('xlsx 文件目录损坏');
    }
    const method = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const uncompressedSize = buffer.readUInt32LE(offset + 24);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.toString(
      'utf8',
      offset + 46,
      offset + 46 + nameLength,
    );
    entries.set(name.replace(/\\/g, '/'), {
      method,
      compressedSize,
      uncompressedSize,
      localOffset,
    });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

function readEntry(buffer, entries, name) {
  const entry = entries.get(name);
  if (!entry) throw new XlsxError(`缺少 ${name}`);
  if (entry.uncompressedSize > MAX_ENTRY_BYTES) {
    throw new XlsxError('xlsx 内部文件过大');
  }
  const offset = entry.localOffset;
  if (offset + 30 > buffer.length || buffer.readUInt32LE(offset) !== 0x04034b50) {
    throw new XlsxError('xlsx 文件内容损坏');
  }
  const nameLength = buffer.readUInt16LE(offset + 26);
  const extraLength = buffer.readUInt16LE(offset + 28);
  const start = offset + 30 + nameLength + extraLength;
  const end = start + entry.compressedSize;
  if (start < 0 || end > buffer.length) {
    throw new XlsxError('xlsx 文件内容损坏');
  }
  const data = buffer.subarray(start, end);
  let output;
  if (entry.method === 0) {
    output = Buffer.from(data);
  } else if (entry.method === 8) {
    try {
      output = zlib.inflateRawSync(data, { maxOutputLength: MAX_ENTRY_BYTES });
    } catch {
      throw new XlsxError('xlsx 文件解压失败');
    }
  } else {
    throw new XlsxError(`不支持的 xlsx 压缩方式（${entry.method}）`);
  }
  if (output.length > MAX_ENTRY_BYTES) {
    throw new XlsxError('xlsx 内部文件过大');
  }
  return output.toString('utf8');
}

function resolveTarget(target) {
  const raw = String(target ?? '').replace(/\\/g, '/');
  if (!raw) return '';
  if (raw.startsWith('/')) return raw.slice(1);
  const parts = ['xl', ...raw.split('/')];
  const resolved = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') resolved.pop();
    else resolved.push(part);
  }
  return resolved.join('/');
}

function parseSharedStrings(xml) {
  const strings = [];
  const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  let siMatch;
  while ((siMatch = siRe.exec(xml))) {
    let text = '';
    const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
    let tMatch;
    while ((tMatch = tRe.exec(siMatch[1]))) {
      text += decodeXml(tMatch[1]);
    }
    strings.push(text);
  }
  return strings;
}

function columnIndexFromRef(ref) {
  const letters = /^([A-Z]+)/i.exec(String(ref ?? '').trim());
  if (!letters) return -1;
  let index = 0;
  for (const char of letters[1].toUpperCase()) {
    index = index * 26 + (char.charCodeAt(0) - 64);
  }
  return index - 1;
}

function parseSheet(xml, sharedStrings) {
  const rows = [];
  const rowRe = /<row\b([^>]*)>([\s\S]*?)<\/row>|<row\b([^>]*)\/>/g;
  let rowMatch;
  let fallbackRowNumber = 0;
  while ((rowMatch = rowRe.exec(xml))) {
    const rowAttrs = parseAttrs(rowMatch[1] ?? rowMatch[3] ?? '');
    const parsedRowNumber = Number(rowAttrs.r);
    fallbackRowNumber += 1;
    const rowNumber =
      Number.isInteger(parsedRowNumber) && parsedRowNumber > 0
        ? parsedRowNumber
        : fallbackRowNumber;
    const body = rowMatch[2] ?? '';
    const cells = [];
    const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let cellMatch;
    let sequentialColumn = 0;
    while ((cellMatch = cellRe.exec(body))) {
      const cellAttrs = parseAttrs(cellMatch[1]);
      const refColumn = columnIndexFromRef(cellAttrs.r);
      const column = refColumn >= 0 ? refColumn : sequentialColumn;
      sequentialColumn = column + 1;
      const inner = cellMatch[2] ?? '';
      const type = cellAttrs.t ?? '';
      let value = '';
      if (type === 's') {
        const vMatch = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(inner);
        const sharedIndex = vMatch ? Number(vMatch[1]) : -1;
        if (Number.isInteger(sharedIndex) && sharedIndex >= 0 && sharedIndex < sharedStrings.length) {
          value = sharedStrings[sharedIndex];
        }
      } else if (type === 'inlineStr') {
        const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
        let tMatch;
        while ((tMatch = tRe.exec(inner))) value += decodeXml(tMatch[1]);
      } else {
        const vMatch = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(inner);
        if (vMatch) value = decodeXml(vMatch[1]);
        else if (type === 'str') {
          const tMatch = /<t\b[^>]*>([\s\S]*?)<\/t>/.exec(inner);
          if (tMatch) value = decodeXml(tMatch[1]);
        }
      }
      while (cells.length <= column) cells.push('');
      cells[column] = value;
    }
    rows.push({ rowNumber, cells });
  }
  return rows;
}

/**
 * 解析 .xlsx 工作簿（仅依赖 Node 内置 zlib，不引入第三方表格库）。
 * 返回 [{ name, rows: [{ rowNumber, cells: string[] }] }]。
 */
export function parseXlsx(input) {
  const buffer = Buffer.isBuffer(input) ? input : Buffer.from(input);
  if (buffer.length > 20 * 1024 * 1024) {
    throw new XlsxError('xlsx 文件过大（最大 20MB）');
  }
  const entries = readZipEntries(buffer);
  if (!entries.has('xl/workbook.xml')) {
    throw new XlsxError('缺少工作簿信息，可能不是 xlsx 文件');
  }
  const workbookXml = readEntry(buffer, entries, 'xl/workbook.xml');

  let sharedStrings = [];
  if (entries.has('xl/sharedStrings.xml')) {
    sharedStrings = parseSharedStrings(
      readEntry(buffer, entries, 'xl/sharedStrings.xml'),
    );
  }

  const relationships = new Map();
  if (entries.has('xl/_rels/workbook.xml.rels')) {
    const relXml = readEntry(buffer, entries, 'xl/_rels/workbook.xml.rels');
    const relRe = /<Relationship\b[^>]*\/?>/g;
    let relMatch;
    while ((relMatch = relRe.exec(relXml))) {
      const attrs = parseAttrs(relMatch[0]);
      if (attrs.Id && attrs.Target && attrs.TargetMode !== 'External') {
        relationships.set(attrs.Id, resolveTarget(attrs.Target));
      }
    }
  }

  const sheets = [];
  const sheetRe = /<sheet\b[^>]*\/?>/g;
  let sheetMatch;
  let sheetIndex = 0;
  while ((sheetMatch = sheetRe.exec(workbookXml))) {
    sheetIndex += 1;
    const attrs = parseAttrs(sheetMatch[0]);
    const name = attrs.name || `Sheet${sheetIndex}`;
    const relId = attrs['r:id'] || Object.entries(attrs).find(([key]) => key.endsWith(':id'))?.[1];
    const path =
      (relId && relationships.get(relId)) ||
      `xl/worksheets/sheet${sheetIndex}.xml`;
    if (!entries.has(path)) continue;
    const sheetXml = readEntry(buffer, entries, path);
    sheets.push({ name, rows: parseSheet(sheetXml, sharedStrings) });
  }

  if (sheets.length === 0) {
    throw new XlsxError('工作簿中没有可读取的工作表');
  }
  return sheets;
}
