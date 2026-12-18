import { useEffect, useRef, useState } from 'react';
import type { StorageSet } from '../types';
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  EditIcon,
  PlusIcon,
  SetsIcon,
} from './Icons';

interface SetSwitcherProps {
  sets: StorageSet[];
  currentSetId: number | null;
  counts: Record<number, number>;
  disabled?: boolean;
  moving?: boolean;
  onSwitch: (setId: number) => void;
  onMove: (setId: number, direction: 'up' | 'down') => void;
  onCreate: () => void;
  onRename: () => void;
}

export function SetSwitcher({
  sets,
  currentSetId,
  counts,
  disabled = false,
  moving = false,
  onSwitch,
  onMove,
  onCreate,
  onRename,
}: SetSwitcherProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const current = sets.find((set) => set.id === currentSetId) ?? null;

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div className={`set-switcher${open ? ' is-open' : ''}`} ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className="set-trigger"
        disabled={disabled}
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={current ? `当前存储集：${current.name}，点击切换` : '切换存储集'}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="set-trigger-icon" aria-hidden="true">
          <SetsIcon size={15} />
        </span>
        <span className="set-trigger-text">
          <span className="set-trigger-label">存储集</span>
          <span className="set-trigger-name">{current ? current.name : '载入中…'}</span>
        </span>
        <ChevronDownIcon size={14} className="set-trigger-chevron" />
      </button>

      {open && (
        <div className="set-menu">
          <div className="set-menu-head">
            <span>存储集</span>
            <span className="set-menu-count">{sets.length} 个 · 可调顺序</span>
          </div>

          <ul className="set-list" aria-label="存储集列表">
            {sets.map((set, index) => {
              const active = set.id === currentSetId;
              const occupied = counts[set.id] ?? set.occupied ?? 0;
              const atTop = index === 0;
              const atBottom = index === sets.length - 1;
              return (
                <li key={set.id} className={`set-row${active ? ' is-active' : ''}`}>
                  <button
                    type="button"
                    className="set-item"
                    aria-current={active ? 'true' : undefined}
                    title={`切换到存储集「${set.name}」`}
                    onClick={() => {
                      onSwitch(set.id);
                      setOpen(false);
                    }}
                  >
                    <span className="set-item-check" aria-hidden="true">
                      {active && <CheckIcon size={14} />}
                    </span>
                    <span className="set-item-text">
                      <span className="set-item-name">{set.name}</span>
                      <span className="set-item-note">{set.note || '暂无备注'}</span>
                    </span>
                    <span className="set-item-count" aria-label={`已用 ${occupied} / 100`}>
                      <b>{occupied}</b>
                      <span>/100</span>
                    </span>
                  </button>
                  <span className="set-move" role="group" aria-label={`调整「${set.name}」的顺序`}>
                    <button
                      type="button"
                      className="set-move-btn"
                      disabled={moving || atTop}
                      aria-label={`上移存储集「${set.name}」`}
                      title={atTop ? '已在最前' : `上移「${set.name}」`}
                      onClick={() => onMove(set.id, 'up')}
                    >
                      <ChevronUpIcon size={14} />
                    </button>
                    <button
                      type="button"
                      className="set-move-btn"
                      disabled={moving || atBottom}
                      aria-label={`下移存储集「${set.name}」`}
                      title={atBottom ? '已在最后' : `下移「${set.name}」`}
                      onClick={() => onMove(set.id, 'down')}
                    >
                      <ChevronDownIcon size={14} />
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>

          <div className="set-menu-foot">
            <button
              type="button"
              className="set-foot-btn"
              onClick={() => {
                setOpen(false);
                onCreate();
              }}
            >
              <PlusIcon size={14} />
              新建存储集
            </button>
            <button
              type="button"
              className="set-foot-btn"
              disabled={!current}
              onClick={() => {
                setOpen(false);
                onRename();
              }}
            >
              <EditIcon size={14} />
              重命名当前
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
