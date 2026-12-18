import { useEffect, useRef, useState } from 'react';
import type { FormEvent, MouseEvent as ReactMouseEvent } from 'react';
import type { StorageSet } from '../types';
import { CloseIcon, TrashIcon } from './Icons';

interface SetDialogProps {
  mode: 'create' | 'rename';
  set: StorageSet | null;
  setsCount: number;
  suggestedName: string;
  submitting: boolean;
  error: string | null;
  onSubmit: (name: string, note: string) => void;
  onDelete: () => void;
  onClose: () => void;
}

export function SetDialog({
  mode,
  set,
  setsCount,
  suggestedName,
  submitting,
  error,
  onSubmit,
  onDelete,
  onClose,
}: SetDialogProps) {
  const [name, setName] = useState(mode === 'create' ? suggestedName : set?.name ?? '');
  const [note, setNote] = useState(mode === 'create' ? '' : set?.note ?? '');
  const [localError, setLocalError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const openedAtRef = useRef(Date.now());

  useEffect(() => {
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 40);
    return () => window.clearTimeout(timer);
  }, []);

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

  const canDelete =
    mode === 'rename' &&
    set !== null &&
    setsCount > 1 &&
    set.occupied === 0;

  const handleBackdropDown = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || submitting) return;
    if (Date.now() - openedAtRef.current < 250) return;
    onClose();
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    const trimmed = name.replace(/\s+/g, ' ').trim();
    if (!trimmed) {
      setLocalError('请填写存储集名称');
      inputRef.current?.focus();
      return;
    }
    if (trimmed.length > 24) {
      setLocalError('存储集名称不能超过 24 个字符');
      return;
    }
    setLocalError(null);
    onSubmit(trimmed, note.trim());
  };

  const displayError = localError ?? error;

  return (
    <div
      className="modal-backdrop"
      onMouseDown={handleBackdropDown}
      role="presentation"
    >
      <div
        className="modal modal-sm"
        role="dialog"
        aria-modal="true"
        aria-labelledby="set-dialog-title"
      >
        <div className="modal-head">
          <div>
            <h2 id="set-dialog-title" className="modal-title">
              {mode === 'create' ? '新建存储集' : '管理当前存储集'}
            </h2>
            <p className="modal-sub">
              {mode === 'create'
                ? '创建一个新的 10 × 10 仓位画布，创建后自动切换过去。'
                : '修改名称或备注不会影响仓位中的元器件数据。'}
            </p>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            disabled={submitting}
            aria-label="关闭对话框"
          >
            <CloseIcon size={16} />
          </button>
        </div>

        <form className="set-form" onSubmit={handleSubmit} noValidate>
          <div className="set-form-body">
            {displayError && (
              <div className="form-error" role="alert">
                {displayError}
              </div>
            )}

            <label className="field" htmlFor="set-name-input">
              <span className="field-label">
                存储集名称
                <em className="required">必填</em>
              </span>
              <input
                ref={inputRef}
                id="set-name-input"
                className="input"
                type="text"
                value={name}
                maxLength={24}
                placeholder="例如：抽屉 A / 电源项目 / 备用阻容"
                autoComplete="off"
                disabled={submitting}
                onChange={(event) => {
                  setName(event.target.value);
                  setLocalError(null);
                }}
              />
              <span className="field-hint">最多 24 个字符，名称不能与已有存储集重复。</span>
            </label>

            <label className="field" htmlFor="set-note-input">
              <span className="field-label">
                备注
                <span className="optional">选填</span>
              </span>
              <input
                id="set-note-input"
                className="input"
                type="text"
                value={note}
                maxLength={80}
                placeholder="例如：存放 0603/0805 阻容，位于左数第二个抽屉"
                autoComplete="off"
                disabled={submitting}
                onChange={(event) => setNote(event.target.value)}
              />
            </label>

            {mode === 'rename' && set && (
              <div className="set-danger-zone">
                <div className="set-danger-title">删除存储集</div>
                {canDelete ? (
                  confirmDelete ? (
                    <div className="set-delete-confirm">
                      <p>
                        确定删除空存储集「{set.name}」？此操作不可撤销。
                      </p>
                      <div className="set-delete-actions">
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={submitting}
                          onClick={() => setConfirmDelete(false)}
                        >
                          取消
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-danger-solid"
                          disabled={submitting}
                          onClick={() => onDelete()}
                        >
                          确认删除
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="set-delete-row">
                      <p>该存储集为空，可以安全删除；其中的历史操作记录将不再展示。</p>
                      <button
                        type="button"
                        className="btn btn-sm btn-danger"
                        disabled={submitting}
                        onClick={() => setConfirmDelete(true)}
                      >
                        <TrashIcon size={14} />
                        删除此存储集
                      </button>
                    </div>
                  )
                ) : (
                  <p className="set-delete-hint">
                    {setsCount <= 1
                      ? '至少需要保留一个存储集，当前存储集不可删除。'
                      : `存储集内仍有 ${set.occupied} 个元器件，全部清空后才能删除。`}
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="form-actions">
            <button
              type="button"
              className="btn"
              onClick={onClose}
              disabled={submitting}
            >
              取消
            </button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting
                ? '处理中…'
                : mode === 'create'
                  ? '创建并切换'
                  : '保存修改'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
