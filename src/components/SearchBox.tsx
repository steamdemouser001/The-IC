import {
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {
  FocusEvent as ReactFocusEvent,
  KeyboardEvent as ReactKeyboardEvent,
  ReactNode,
} from 'react';
import type {
  CategoryDef,
  SearchCommitTarget,
  SearchTarget,
  Slot,
  StorageSet,
} from '../types';
import { STATUS_META, getCategoryMeta } from '../data/meta';
import { formatQty, pad2, positionToCoord } from '../lib/format';
import {
  getHighlightRanges,
  runSearch,
  type SearchEntry,
  type SearchMode,
  type SearchResult,
  type SearchScope,
} from '../lib/search';
import { CategoryIcon, EnterIcon, SearchIcon } from './Icons';

interface SearchBoxProps {
  sets: StorageSet[];
  currentSetId: number | null;
  currentSetName: string;
  slotsBySet: Record<number, Slot[]>;
  categories: CategoryDef[];
  suspended: boolean;
  onPreview: (target: SearchTarget | null) => void;
  onCommit: (target: SearchCommitTarget) => void;
  onSearchingChange: (searching: boolean) => void;
}

function Highlighted({
  text,
  query,
  mode,
}: {
  text: string;
  query: string;
  mode: SearchMode;
}) {
  const ranges = getHighlightRanges(text, query, mode);
  if (ranges.length === 0) return <>{text}</>;
  const nodes: ReactNode[] = [];
  let cursor = 0;
  ranges.forEach((range, index) => {
    if (range.start > cursor) {
      nodes.push(text.slice(cursor, range.start));
    }
    nodes.push(<mark key={`${range.start}-${index}`}>{text.slice(range.start, range.end)}</mark>);
    cursor = range.end;
  });
  if (cursor < text.length) nodes.push(text.slice(cursor));
  return <>{nodes}</>;
}

const FUZZY_EXAMPLES = ['10k', '0603 电容', 'SOT-23', '空位'];
const REGEX_EXAMPLES = ['^10k', '0603|0805', 'LED$', 'AO34.*'];

export function SearchBox({
  sets,
  currentSetId,
  currentSetName,
  slotsBySet,
  categories,
  suspended,
  onPreview,
  onCommit,
  onSearchingChange,
}: SearchBoxProps) {
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState<SearchMode>('fuzzy');
  const [scope, setScope] = useState<SearchScope>('current');
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);

  const entries = useMemo<SearchEntry[]>(() => {
    if (scope === 'current') {
      if (currentSetId === null) return [];
      return (slotsBySet[currentSetId] ?? []).map((slot) => ({
        slot,
        setId: currentSetId,
        setName: currentSetName,
      }));
    }
    const all: SearchEntry[] = [];
    for (const set of sets) {
      for (const slot of slotsBySet[set.id] ?? []) {
        all.push({ slot, setId: set.id, setName: set.name });
      }
    }
    return all;
  }, [scope, currentSetId, currentSetName, sets, slotsBySet]);

  const { results, error } = useMemo(
    () => runSearch(entries, query, mode, categories),
    [entries, query, mode, categories],
  );

  const trimmed = query.trim();
  const clampedIndex =
    results.length === 0 ? -1 : Math.min(Math.max(activeIndex, 0), results.length - 1);
  const activeResult: SearchResult | null =
    clampedIndex >= 0 ? results[clampedIndex] ?? null : null;
  const activeSetId = activeResult?.setId ?? null;
  const activePosition = activeResult?.slot.position ?? null;
  const activeKey = activeResult ? `${activeResult.setId}:${activeResult.slot.position}` : null;

  // 结果数量变化时修正当前高亮项
  useEffect(() => {
    if (results.length === 0) {
      if (activeIndex !== 0) setActiveIndex(0);
    } else if (activeIndex > results.length - 1) {
      setActiveIndex(results.length - 1);
    }
  }, [results.length, activeIndex]);

  // 预览：下拉打开时，随当前高亮项移动并放大画布；跨集结果会通知上层切换存储集
  useEffect(() => {
    if (!open || activeSetId === null || activePosition === null) {
      onPreview(null);
      return;
    }
    const timer = window.setTimeout(() => {
      onPreview({ setId: activeSetId, position: activePosition });
    }, 100);
    return () => window.clearTimeout(timer);
  }, [open, activeKey, activeSetId, activePosition, onPreview]);

  useEffect(() => {
    onSearchingChange(open);
  }, [open, onSearchingChange]);

  // 让高亮项始终保持在结果列表可视范围内
  useEffect(() => {
    if (!open || !activeResult) return;
    const list = listRef.current;
    if (!list) return;
    const item = list.querySelector<HTMLElement>(`[data-idx="${clampedIndex}"]`);
    if (!item) return;
    const listRect = list.getBoundingClientRect();
    const itemRect = item.getBoundingClientRect();
    if (itemRect.top < listRect.top) {
      list.scrollTop -= listRect.top - itemRect.top + 4;
    } else if (itemRect.bottom > listRect.bottom) {
      list.scrollTop += itemRect.bottom - listRect.bottom + 4;
    }
  }, [open, clampedIndex, activeResult]);

  // 点击搜索区域外时关闭下拉
  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown, true);
    return () => document.removeEventListener('pointerdown', handlePointerDown, true);
  }, [open]);

  // 全局快捷键：/ 或 Ctrl/⌘ + K 聚焦搜索
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (suspended || event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const isCommandK =
        (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k';
      const isSlash =
        event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey;
      if (!isCommandK && !isSlash) return;
      event.preventDefault();
      inputRef.current?.focus();
      if (query.trim()) inputRef.current?.select();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [query, suspended]);

  const focusInput = () => {
    window.requestAnimationFrame(() => inputRef.current?.focus());
  };

  const commit = (result: SearchResult) => {
    setOpen(false);
    inputRef.current?.blur();
    onCommit({ setId: result.setId, slot: result.slot });
  };

  const moveActive = (delta: number) => {
    if (results.length === 0) return;
    setActiveIndex((previous) => {
      const base = previous < 0 || previous >= results.length ? 0 : previous;
      return (base + delta + results.length) % results.length;
    });
  };

  const handleInputChange = (value: string) => {
    setQuery(value);
    setActiveIndex(0);
    setOpen(true);
  };

  const handleInputKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    // 中文输入法组词期间不响应方向键 / 回车
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (results.length > 0) {
        setOpen(true);
        moveActive(1);
      }
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (results.length > 0) {
        setOpen(true);
        moveActive(-1);
      }
    } else if (event.key === 'Enter') {
      if (open && activeResult) {
        event.preventDefault();
        commit(activeResult);
      }
    } else if (event.key === 'Escape') {
      if (open) {
        event.preventDefault();
        setOpen(false);
        inputRef.current?.blur();
      }
    }
  };

  const handleBlur = (event: ReactFocusEvent<HTMLDivElement>) => {
    const next = event.relatedTarget as Node | null;
    if (!next || !rootRef.current?.contains(next)) {
      setOpen(false);
    }
  };

  const switchMode = (next: SearchMode) => {
    if (next === mode) return;
    setMode(next);
    setActiveIndex(0);
    setOpen(true);
    focusInput();
  };

  const switchScope = (next: SearchScope) => {
    if (next === scope) return;
    setScope(next);
    setActiveIndex(0);
    setOpen(true);
    focusInput();
  };

  const applyExample = (example: string) => {
    setQuery(example);
    setActiveIndex(0);
    setOpen(true);
    focusInput();
  };

  const clearQuery = () => {
    setQuery('');
    setActiveIndex(0);
    setOpen(true);
    focusInput();
  };

  const placeholder =
    mode === 'regex'
      ? scope === 'all'
        ? '正则搜索所有存储集，如 ^10k|0603$'
        : '正则搜索当前集，如 ^10k|0603$'
      : scope === 'all'
        ? '搜索所有存储集：元件 / 参数 / 封装 / 仓位…'
        : '搜索当前集：元件 / 参数 / 封装 / 仓位…';

  const examples = mode === 'fuzzy' ? FUZZY_EXAMPLES : REGEX_EXAMPLES;
  const listboxId = 'search-listbox';

  return (
    <div
      className="search-wrap"
      ref={rootRef}
      onBlur={handleBlur}
      role="search"
      aria-label="搜索仓位"
    >
      <div className={`search-box${open ? ' is-open' : ''}`}>
        <SearchIcon size={16} className="search-icon" />
        <input
          ref={inputRef}
          className="search-input"
          type="text"
          value={query}
          placeholder={placeholder}
          aria-label="搜索元件、参数、封装或仓位"
          role="combobox"
          aria-expanded={open}
          aria-controls={open ? listboxId : undefined}
          aria-autocomplete="list"
          aria-activedescendant={
            open && activeResult
              ? `search-opt-${activeResult.setId}-${activeResult.slot.position}`
              : undefined
          }
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          maxLength={160}
          onChange={(event) => handleInputChange(event.target.value)}
          onFocus={() => setOpen(true)}
          onKeyDown={handleInputKeyDown}
        />
        {query && (
          <button
            type="button"
            className="search-clear"
            aria-label="清空搜索"
            title="清空搜索"
            onMouseDown={(event) => event.preventDefault()}
            onClick={clearQuery}
          >
            ×
          </button>
        )}
        <div className="search-mode" role="group" aria-label="搜索匹配模式">
          <button
            type="button"
            className={mode === 'fuzzy' ? 'is-active' : ''}
            aria-pressed={mode === 'fuzzy'}
            onClick={() => switchMode('fuzzy')}
            title="模糊搜索：空格分词、缩写与子序列匹配"
          >
            模糊
          </button>
          <button
            type="button"
            className={mode === 'regex' ? 'is-active' : ''}
            aria-pressed={mode === 'regex'}
            onClick={() => switchMode('regex')}
            title="正则搜索：不区分大小写的 JavaScript 正则表达式"
          >
            正则
          </button>
        </div>
      </div>

      {open && (
        <div className="search-pop">
          <div className="search-pop-head">
            <div className="search-scope" role="group" aria-label="搜索范围">
              <button
                type="button"
                className={scope === 'current' ? 'is-active' : ''}
                aria-pressed={scope === 'current'}
                onClick={() => switchScope('current')}
                title="只在当前存储集中搜索"
              >
                当前集
              </button>
              <button
                type="button"
                className={scope === 'all' ? 'is-active' : ''}
                aria-pressed={scope === 'all'}
                onClick={() => switchScope('all')}
                title="在所有存储集中搜索，选中结果会自动切换存储集"
              >
                所有集
              </button>
            </div>
            <div className="search-pop-meta">
              {!trimmed ? (
                <span>{scope === 'all' ? `全部 ${sets.length} 个存储集` : currentSetName}</span>
              ) : error ? (
                <span>表达式有误</span>
              ) : (
                <span>
                  找到 <b>{results.length}</b> 个仓位
                </span>
              )}
            </div>
          </div>

          {!trimmed ? (
            <div className="search-guide">
              <p className="search-guide-title">
                {scope === 'all'
                  ? `在全部 ${sets.length} 个存储集中搜索，共 ${entries.length} 个仓位`
                  : `在当前存储集「${currentSetName}」中搜索，共 ${entries.length} 个仓位`}
              </p>
              <p className="search-guide-text">
                {mode === 'fuzzy'
                  ? '模糊模式：支持名称、参数、封装、仓位号、标签和备注，空格分隔多个关键词，例如「0603 10k」。'
                  : '正则模式：匹配任意字段文本，不区分大小写，例如「^10k|0603$」「LED$」。'}
              </p>
              <div className="search-guide-examples">
                <span>试试</span>
                {examples.map((example) => (
                  <button
                    key={example}
                    type="button"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => applyExample(example)}
                  >
                    {example}
                  </button>
                ))}
              </div>
            </div>
          ) : error ? (
            <div className="search-error" role="alert">
              <strong>正则表达式无法解析</strong>
              <p>{error}</p>
              <p className="search-error-hint">
                示例：<code>^10k</code>、<code>0603|0805</code>、<code>LED$</code>
              </p>
            </div>
          ) : results.length === 0 ? (
            <div className="search-empty">
              <strong>没有找到匹配的仓位</strong>
              <p>
                {mode === 'fuzzy'
                  ? '试试更短的关键词、检查错别字，或切换到「所有集」范围与正则模式。'
                  : '检查括号与转义符，或切换到模糊模式搜索。'}
              </p>
            </div>
          ) : (
            <ul
              className="search-list"
              id={listboxId}
              role="listbox"
              aria-label="搜索结果"
              ref={listRef}
            >
              {results.map((result, index) => {
                const slot = result.slot;
                const active = index === clampedIndex;
                const coord = positionToCoord(slot.position);
                const title = slot.occupied ? slot.name : '空仓位';
                const parts: string[] = [];
                if (slot.occupied) {
                  if (slot.value && slot.value !== slot.name) parts.push(slot.value);
                  if (slot.package) parts.push(slot.package);
                  if (slot.voltage) parts.push(slot.voltage);
                  parts.push(`×${formatQty(slot.quantity)}`);
                } else {
                  parts.push(`第 ${coord.row} 行 / 第 ${coord.col} 列 · 可入库`);
                }

                return (
                  <li
                    key={`${result.setId}:${slot.position}`}
                    id={`search-opt-${result.setId}-${slot.position}`}
                    role="option"
                    aria-selected={active}
                    data-idx={index}
                    className={`search-item${active ? ' is-active' : ''}`}
                    onMouseEnter={() => {
                      if (!active) setActiveIndex(index);
                    }}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => commit(result)}
                  >
                    <span className="search-pos" data-status={slot.status}>
                      {pad2(slot.position)}
                    </span>
                    <span className="search-cat">
                      <CategoryIcon
                        icon={
                          slot.category
                            ? getCategoryMeta(categories, slot.category).icon
                            : 'other'
                        }
                        size={15}
                      />
                    </span>
                    <span className="search-main">
                      <span className="search-title">
                        <span className="search-title-text">
                          <Highlighted text={title} query={trimmed} mode={mode} />
                        </span>
                        {!slot.occupied && <span className="search-empty-tag">可入库</span>}
                      </span>
                      <span className="search-meta">
                        {scope === 'all' && (
                          <>
                            <span className="search-set">
                              <Highlighted
                                text={result.setName}
                                query={trimmed}
                                mode={mode}
                              />
                            </span>
                            <span className="search-sep">·</span>
                          </>
                        )}
                        {parts.map((part, partIndex) => (
                          <span className="search-meta-part" key={`${part}-${partIndex}`}>
                            {partIndex > 0 && <span className="search-sep"> · </span>}
                            <Highlighted text={part} query={trimmed} mode={mode} />
                          </span>
                        ))}
                      </span>
                    </span>
                    <span className="search-side">
                      <span className="search-status" data-status={slot.status}>
                        {STATUS_META[slot.status].label}
                      </span>
                      <span
                        className={`search-enter${active ? ' is-visible' : ''}`}
                        aria-hidden="true"
                      >
                        <EnterIcon size={14} />
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}

          <div className="search-pop-foot">
            {trimmed && results.length > 0 ? (
              <>
                <span>
                  <kbd>↑</kbd>
                  <kbd>↓</kbd> 切换
                </span>
                <span>
                  <kbd>Enter</kbd> 定位
                </span>
              </>
            ) : (
              <span>↑↓ 选择 · Enter 定位 · Esc 关闭</span>
            )}
            <span className="spacer" />
            <span>
              {scope === 'all'
                ? '所有集 · 选中自动切换存储集'
                : mode === 'regex'
                  ? '当前集 · 正则不区分大小写'
                  : '当前集 · 模糊匹配'}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
