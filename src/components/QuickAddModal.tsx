import { useEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import type { CategoryDef, FieldOptions, Slot, SlotPayload } from '../types';
import { pad2, positionToCoord } from '../lib/format';
import { CloseIcon } from './Icons';
import { Dropdown } from './Dropdown';
import { SlotForm } from './SlotForm';

interface QuickAddModalProps {
  slots: Slot[];
  categories: CategoryDef[];
  fieldOptions: FieldOptions;
  currentSetName: string;
  initialPosition: number | null;
  submitting: boolean;
  error: string | null;
  onSubmit: (position: number, payload: SlotPayload) => void;
  onClearError: () => void;
  onManageCategories: () => void;
  onClose: () => void;
}

export function QuickAddModal({
  slots,
  categories,
  fieldOptions,
  currentSetName,
  initialPosition,
  submitting,
  error,
  onSubmit,
  onClearError,
  onManageCategories,
  onClose,
}: QuickAddModalProps) {
  const empties = useMemo(
    () => slots.filter((slot) => !slot.occupied).sort((a, b) => a.position - b.position),
    [slots],
  );

  const pickPosition = (preferred: number | null): number | null => {
    if (preferred !== null && empties.some((slot) => slot.position === preferred)) {
      return preferred;
    }
    return empties[0]?.position ?? null;
  };

  const [position, setPosition] = useState<number | null>(() => pickPosition(initialPosition));
  const openedAtRef = useRef(Date.now());

  useEffect(() => {
    if (position === null || !empties.some((slot) => slot.position === position)) {
      setPosition(empties[0]?.position ?? null);
    }
  }, [empties, position]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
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

  const coord = position !== null ? positionToCoord(position) : null;

  const choosePosition = (next: number) => {
    setPosition(next);
    onClearError();
  };

  const cyclePosition = () => {
    if (empties.length <= 1 || position === null) return;
    const index = empties.findIndex((slot) => slot.position === position);
    const next = empties[(index + 1) % empties.length];
    if (next) choosePosition(next.position);
  };

  return (
    <div className="modal-backdrop" onMouseDown={handleBackdropDown} role="presentation">
      <div
        className="modal modal-quick"
        role="dialog"
        aria-modal="true"
        aria-labelledby="quick-add-title"
      >
        <div className="modal-head">
          <div>
            <h2 id="quick-add-title" className="modal-title">
              快速入库
            </h2>
            <p className="modal-sub">
              加入存储集「{currentSetName}」的空仓位，保存后自动定位到该格。
            </p>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            disabled={submitting}
            aria-label="关闭快速入库"
          >
            <CloseIcon size={16} />
          </button>
        </div>

        {empties.length === 0 || position === null ? (
          <div className="modal-empty">
            <p className="modal-empty-title">当前存储集已满</p>
            <p>100 个仓位全部被占用。请先清空一个仓位，或切换到其它存储集。</p>
            <button type="button" className="btn" onClick={onClose}>
              知道了
            </button>
          </div>
        ) : (
          <>
            <div className="quick-pos-row">
              <label className="quick-pos-label" htmlFor="quick-add-position">
                入库仓位
              </label>
              <div className="quick-pos-select">
                <Dropdown
                  id="quick-add-position"
                  value={String(position)}
                  options={empties.map((slot) => {
                    const slotCoord = positionToCoord(slot.position);
                    return {
                      value: String(slot.position),
                      label: `#${pad2(slot.position)} · 第 ${slotCoord.row} 行 / 第 ${slotCoord.col} 列`,
                    };
                  })}
                  ariaLabel="入库仓位"
                  disabled={submitting}
                  onChange={(value) => choosePosition(Number(value))}
                />
              </div>
              <button
                type="button"
                className="btn btn-sm quick-pos-next"
                disabled={submitting || empties.length <= 1}
                onClick={cyclePosition}
                title="切换到下一个空仓位"
              >
                下一空位
              </button>
              {coord && (
                <span className="quick-pos-meta">
                  {empties.length} 个空位可选 · 当前第 {coord.row} 行 / 第 {coord.col} 列
                </span>
              )}
            </div>

            <SlotForm
              categories={categories}
              fieldOptions={fieldOptions}
              submitLabel="确认入库"
              submitting={submitting}
              error={error}
              autoFocusName
              onSubmit={(payload) => onSubmit(position, payload)}
              onCancel={onClose}
              onManageCategories={onManageCategories}
            />
          </>
        )}
      </div>
    </div>
  );
}
