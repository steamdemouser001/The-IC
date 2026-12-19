import type { CategoryDef, Slot } from '../types';
import { STATUS_META, getCategoryMeta } from '../data/meta';
import { pad2, positionToCoord } from './format';

export type SearchMode = 'fuzzy' | 'regex';
export type SearchScope = 'current' | 'all';

export interface SearchEntry {
  slot: Slot;
  setId: number;
  setName: string;
}

export interface SearchResult {
  slot: Slot;
  setId: number;
  setName: string;
  score: number;
}

export interface SearchOutcome {
  results: SearchResult[];
  error: string | null;
}

export interface HighlightRange {
  start: number;
  end: number;
}

interface SearchField {
  key: string;
  raw: string;
  norm: string;
  weight: number;
}

/**
 * 归一化搜索文本：统一全半角/大小写，并把常用电子单位变成可混输的别名。
 * 例如 10kΩ → 10kohm、1µF → 1uf，因而输入 10kohm / 1uf 也能命中。
 */
export function normalizeSearchText(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[µμ]/g, 'u')
    .replace(/[ωΩ]/g, 'ohm')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildFields(entry: SearchEntry, categories: CategoryDef[]): SearchField[] {
  const { slot, setName } = entry;
  const { row, col } = positionToCoord(slot.position);
  const category = slot.category ? getCategoryMeta(categories, slot.category) : null;

  const rawFields: Array<{ key: string; raw: string; weight: number }> = [
    { key: 'name', raw: slot.occupied ? slot.name : '', weight: 10 },
    { key: 'value', raw: slot.occupied ? slot.value : '', weight: 8 },
    { key: 'package', raw: slot.occupied ? slot.package : '', weight: 8 },
    { key: 'tags', raw: slot.occupied ? slot.tags.join(' ') : '', weight: 6 },
    {
      key: 'spec',
      raw: slot.occupied
        ? [slot.voltage, slot.tolerance].filter(Boolean).join(' ')
        : '',
      weight: 6,
    },
    { key: 'positionPadded', raw: `#${pad2(slot.position)}`, weight: 8 },
    { key: 'positionBare', raw: pad2(slot.position), weight: 8 },
    { key: 'positionExact', raw: String(slot.position), weight: 8 },
    {
      key: 'coord',
      raw: `第${row}行 第${col}列 ${row}-${col} R${row}C${col}`,
      weight: 4,
    },
    { key: 'set', raw: setName, weight: 4 },
    {
      key: 'status',
      raw: slot.occupied
        ? STATUS_META[slot.status].label
        : '空位 空仓位 空闲 未使用 empty',
      weight: 5,
    },
  ];

  if (slot.occupied && category) {
    rawFields.push({
      key: 'category',
      raw: `${category.label} ${category.short} ${category.en} ${category.pinyin}`,
      weight: 6,
    });
  }
  if (slot.occupied && slot.note) {
    rawFields.push({ key: 'note', raw: slot.note, weight: 3 });
  }

  return rawFields
    .filter((field) => field.raw.trim().length > 0)
    .map((field) => ({
      ...field,
      norm: normalizeSearchText(field.raw),
    }));
}

function fieldMatchScore(token: string, text: string): number {
  if (!text) return 0;
  if (text === token) return 140;

  const index = text.indexOf(token);
  if (index !== -1) {
    const atBoundary =
      index === 0 || /[\s·,，、/()（）\-_]/.test(text[index - 1] ?? '');
    let score =
      (atBoundary ? 92 : 68) +
      Math.min(22, (token.length / Math.max(text.length, 1)) * 24);
    if (index === 0) score += 8;
    return score;
  }

  // 子序列模糊匹配：允许漏字/缩写，例如 10k 匹配 100k 的排序会低于直接命中
  let tokenIndex = 0;
  let first = -1;
  let last = -1;
  let gaps = 0;
  for (let i = 0; i < text.length && tokenIndex < token.length; i += 1) {
    if (text[i] === token[tokenIndex]) {
      if (first === -1) first = i;
      else gaps += i - last - 1;
      last = i;
      tokenIndex += 1;
    }
  }
  if (tokenIndex === token.length) {
    const span = last - first + 1;
    return Math.max(
      1,
      22 + Math.min(18, (token.length / Math.max(span, 1)) * 18) - Math.min(8, gaps * 0.5),
    );
  }
  return 0;
}

function runFuzzy(
  entries: SearchEntry[],
  rawQuery: string,
  categories: CategoryDef[],
): SearchOutcome {
  const tokens = rawQuery
    .split(/\s+/)
    .map((token) => normalizeSearchText(token))
    .filter(Boolean);
  if (tokens.length === 0) return { results: [], error: null };

  const digits = rawQuery.replace(/^#/, '');
  const numericQuery = /^\d{1,3}$/.test(digits) ? Number(digits) : null;

  const results: SearchResult[] = [];

  for (const entry of entries) {
    const { slot } = entry;
    const fields = buildFields(entry, categories);
    let total = 0;
    let matchedAll = true;

    for (const token of tokens) {
      let best = 0;
      for (const field of fields) {
        const score = fieldMatchScore(token, field.norm);
        if (score <= 0) continue;
        const weighted = score * (field.weight / 10);
        if (weighted > best) best = weighted;
      }
      if (best <= 0) {
        matchedAll = false;
        break;
      }
      total += best;
    }

    if (!matchedAll) continue;

    if (numericQuery !== null) {
      if (numericQuery === slot.position) {
        total += 1200;
      } else if (
        pad2(slot.position).startsWith(digits) ||
        String(slot.position).startsWith(digits)
      ) {
        total += 70;
      }
    }

    results.push({
      slot,
      setId: entry.setId,
      setName: entry.setName,
      score: total,
    });
  }

  results.sort(
    (a, b) =>
      b.score - a.score ||
      a.setId - b.setId ||
      a.slot.position - b.slot.position,
  );
  return { results, error: null };
}

function runRegex(
  entries: SearchEntry[],
  rawQuery: string,
  categories: CategoryDef[],
): SearchOutcome {
  let regex: RegExp;
  try {
    regex = new RegExp(rawQuery, 'i');
  } catch (error) {
    const message = error instanceof Error ? error.message : '语法错误';
    return {
      results: [],
      error: `正则表达式无效：${message}`,
    };
  }

  const results: SearchResult[] = [];
  for (const entry of entries) {
    const fields = buildFields(entry, categories);
    let score = 0;
    let matched = false;
    for (const field of fields) {
      if (!regex.test(field.raw)) continue;
      matched = true;
      score += field.weight * 5;
      const substring = field.raw.match(regex);
      if (substring && substring[0].length > 0) {
        score += Math.min(20, substring[0].length * 2);
      }
    }
    if (!matched) continue;
    results.push({
      slot: entry.slot,
      setId: entry.setId,
      setName: entry.setName,
      score,
    });
  }

  results.sort(
    (a, b) =>
      b.score - a.score ||
      a.setId - b.setId ||
      a.slot.position - b.slot.position,
  );
  return { results, error: null };
}

export function runSearch(
  entries: SearchEntry[],
  rawQuery: string,
  mode: SearchMode,
  categories: CategoryDef[] = [],
): SearchOutcome {
  const query = rawQuery.trim();
  if (!query) return { results: [], error: null };
  return mode === 'regex'
    ? runRegex(entries, query, categories)
    : runFuzzy(entries, query, categories);
}

function mergeRanges(ranges: HighlightRange[]): HighlightRange[] {
  if (ranges.length <= 1) return ranges;
  const sorted = [...ranges].sort((a, b) => a.start - b.start || b.end - a.end);
  const merged: HighlightRange[] = [];
  for (const range of sorted) {
    const last = merged[merged.length - 1];
    if (last && range.start <= last.end) {
      if (range.end > last.end) last.end = range.end;
    } else {
      merged.push({ ...range });
    }
  }
  return merged;
}

/**
 * 计算下拉结果中需要高亮的字符区间；正则非法或模糊模式下的单位别名不强制高亮。
 */
export function getHighlightRanges(
  text: string,
  rawQuery: string,
  mode: SearchMode,
): HighlightRange[] {
  const query = rawQuery.trim();
  if (!text || !query) return [];
  const ranges: HighlightRange[] = [];

  if (mode === 'regex') {
    let regex: RegExp;
    try {
      regex = new RegExp(query, 'gi');
    } catch {
      return [];
    }
    let match: RegExpExecArray | null;
    let guard = 0;
    while ((match = regex.exec(text)) !== null && guard < 200) {
      guard += 1;
      if (match[0].length === 0) {
        regex.lastIndex = match.index + 1;
        if (regex.lastIndex > text.length) break;
        continue;
      }
      ranges.push({ start: match.index, end: match.index + match[0].length });
    }
  } else {
    const lowerText = text.toLowerCase();
    for (const rawToken of query.split(/\s+/)) {
      const token = rawToken.toLowerCase();
      if (!token) continue;
      let from = 0;
      let guard = 0;
      while (guard < 30) {
        guard += 1;
        const index = lowerText.indexOf(token, from);
        if (index === -1) break;
        ranges.push({ start: index, end: index + token.length });
        from = index + token.length;
      }
    }
  }

  return mergeRanges(ranges);
}
