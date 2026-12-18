import { useEffect, useRef } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import type { FieldOptions, Slot, SlotPayload } from '../types';
import { CATEGORY_META } from '../data/meta';
import { pad2, positionToCoord, slotToPayload } from '../lib/format';
import { CloseIcon } from './Icons';
import { SlotForm } from './SlotForm';

interface EditSlotModalProps {
  slot: Slot;
  fieldOptions: FieldOptions;
  currentSetName: string;
  submitting: boolean;
  error: string | null;
  onSubmit: (payload: SlotPayload) => void;
  onClose: () => void;
}

export function EditSlotModal({
  slot,
  fieldOptions,
  currentSetName,
  submitting,
  error,
  onSubmit,
  onClose,
}: EditSlotModalProps) {
  const openedAtRef = useRef(Date.now());
  const coord = positionToCoord(slot.position);
  const categoryMeta = slot.category ? CATEGORY_META[slot.category] : CATEGORY_META.other;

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

  return (
    <div className="modal-backdrop" onMouseDown={handleBackdropDown} role="presentation">
      <div
        className="modal modal-quick"
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-slot-title"
      >
        <div className="modal-head">
          <div>
            <h2 id="edit-slot-title" className="modal-title">
              编辑仓位 #{pad2(slot.position)}
            </h2>
            <p className="modal-sub">
              修改存储集「{currentSetName}」中的元器件信息，保存后立即更新画布。
            </p>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            disabled={submitting}
            aria-label="关闭编辑仓位"
          >
            <CloseIcon size={16} />
          </button>
        </div>

        <div className="quick-pos-row">
          <span className="quick-pos-label">当前仓位</span>
          <span className="quick-pos-meta quick-pos-meta-inline">
            #{pad2(slot.position)} · 第 {coord.row} 行 / 第 {coord.col} 列 · {categoryMeta.label}
            {slot.name ? ` · ${slot.name}` : ''}
          </span>
        </div>

        <SlotForm
          initial={slotToPayload(slot)}
          fieldOptions={fieldOptions}
          submitLabel="保存修改"
          submitting={submitting}
          error={error}
          autoFocusName
          onSubmit={onSubmit}
          onCancel={onClose}
        />
      </div>
    </div>
  );
}
