import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent, MouseEvent as ReactMouseEvent } from 'react';
import type { Slot } from '../types';
import { pad2, positionToCoord } from '../lib/format';
import { CloseIcon } from './Icons';

interface MoveSlotModalProps {
  slots: Slot[];
  source: Slot;
  currentSetName: string;
  submitting: boolean;
  error: string | null;
  onSubmit: (targetPosition: number) => void;
  onClearError: () => void;
  onClose: () => void;
}

export function MoveSlotModal({
  slots,
  source,
  currentSetName,
  submitting,
  error,
  onSubmit,
  onClearError,
  onClose,
}: MoveSlotModalProps) {
  const orderedEmpties = useMemo(() => {
    const empties = slots
      .filter((slot) => !slot.occupied)
      .sort((a, b) => a.position - b.position);
    return [
      ...empties.filter((slot) => slot.position > source.position),
      ...empties.filter((slot) => slot.position <= source.position),
    ];
  }, [slots, source.position]);

  const [position, setPosition] = useState<number | null>(
    () => orderedEmpties[0]?.position ?? null,
  );
  const openedAtRef = useRef(Date.now());

  useEffect(() => {
    if (position === null || !orderedEmpties.some((slot) => slot.position === position)) {
      setPosition(orderedEmpties[0]?.position ?? null);
    }
  }, [orderedEmpties, position]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !submitting) {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, submitting]);

  const handleBackdropDown = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || submitting) return;
    if (Date.now() - openedAtRef.current < 250) return;
    onClose();
  };

  const choosePosition = (next: number) => {
    setPosition(next);
    onClearError();
  };

  const cyclePosition = () => {
    if (orderedEmpties.length <= 1 || position === null) return;
    const index = orderedEmpties.findIndex((slot) => slot.position === position);
    const next = orderedEmpties[(index + 1) % orderedEmpties.length];
    if (next) choosePosition(next.position);
  };

  const coord = position !== null ? positionToCoord(position) : null;
  const sourceCoord = positionToCoord(source.position);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting || position === null) return;
    onSubmit(position);
  };

  return (
    <div className="modal-backdrop" onMouseDown={handleBackdropDown} role="presentation">
      <div
        className="modal modal-quick"
        role="dialog"
        aria-modal="true"
        aria-labelledby="move-slot-title"
      >
        <div className="modal-head">
          <div>
            <h2 id="move-slot-title" className="modal-title">
              迁移元器件
            </h2>
            <p className="modal-sub">
              将仓位 #{pad2(source.position)}「{source.name}」迁移到存储集「{currentSetName}」的指定空仓位，原仓位将变为空位。
            </p>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            disabled={submitting}
            aria-label="关闭迁移元器件"
          >
            <CloseIcon size={16} />
          </button>
        </div>

        {orderedEmpties.length === 0 || position === null ? (
          <div className="modal-empty">
            <p className="modal-empty-title">没有可用的空仓位</p>
            <p>当前存储集 100 个仓位均已占用，无法迁移。请先清空一个仓位，或切换到其它存储集。</p>
            <button type="button" className="btn" onClick={onClose}>
              知道了
            </button>
          </div>
        ) : (
          <form className="slot-form" onSubmit={handleSubmit}>
            <div className="form-scroll move-scroll">
              {error && (
                <div className="form-error" role="alert">
                  {error}
                </div>
              )}

              <div className="move-summary">
                <span className="move-summary-label">迁出仓位</span>
                <span className="move-source-chip">
                  #{pad2(source.position)} · {source.name}
                </span>
                <span className="move-arrow" aria-hidden="true">
                  →
                </span>
                <span className="move-summary-label">目标仓位</span>
                <span className="select-wrap quick-pos-select">
                  <select
                    id="move-slot-target"
                    className="select"
                    aria-label="目标仓位"
                    value={position}
                    disabled={submitting}
                    onChange={(event) => choosePosition(Number(event.target.value))}
                  >
                    {orderedEmpties.map((slot) => {
                      const slotCoord = positionToCoord(slot.position);
                      return (
                        <option key={slot.position} value={slot.position}>
                          #{pad2(slot.position)} · 第 {slotCoord.row} 行 / 第 {slotCoord.col} 列
                        </option>
                      );
                    })}
                  </select>
                </span>
                <button
                  type="button"
                  className="btn btn-sm quick-pos-next"
                  disabled={submitting || orderedEmpties.length <= 1}
                  onClick={cyclePosition}
                  title="切换到下一个空仓位"
                >
                  下一空位
                </button>
              </div>

              <p className="move-coord">
                迁出位置：第 {sourceCoord.row} 行 / 第 {sourceCoord.col} 列
                {coord ? ` · 目标位置：第 ${coord.row} 行 / 第 ${coord.col} 列` : ''} · 共{' '}
                {orderedEmpties.length} 个空位可选
              </p>
            </div>

            <div className="form-actions">
              <button type="button" className="btn" onClick={onClose} disabled={submitting}>
                取消
              </button>
              <button
                type="submit"
                className="btn btn-primary form-submit"
                disabled={submitting || position === null}
              >
                {submitting ? '迁移中…' : '确认迁移'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
