import { useEffect, useRef, useState } from 'react';
import type { FormEvent, MouseEvent as ReactMouseEvent } from 'react';
import { ApiError, api } from '../api';
import { CloseIcon } from './Icons';

interface ChangePasswordModalProps {
  onClose: () => void;
  onChanged: () => void;
}

type FieldKey = 'current' | 'next' | 'confirm';
type FieldErrors = Partial<Record<FieldKey, string>>;

function mapServerField(field: string | undefined): FieldKey | null {
  if (!field) return null;
  if (field === 'currentPassword' || field === 'current') return 'current';
  if (field === 'newPassword' || field === 'new' || field === 'password') return 'next';
  if (field === 'confirmPassword' || field === 'confirm') return 'confirm';
  return null;
}

export function ChangePasswordModal({ onClose, onChanged }: ChangePasswordModalProps) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const currentRef = useRef<HTMLInputElement | null>(null);
  const nextRef = useRef<HTMLInputElement | null>(null);
  const confirmRef = useRef<HTMLInputElement | null>(null);
  const openedAtRef = useRef(Date.now());

  useEffect(() => {
    const timer = window.setTimeout(() => {
      currentRef.current?.focus();
    }, 40);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || submitting) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [onClose, submitting]);

  const handleBackdropDown = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || submitting) return;
    if (Date.now() - openedAtRef.current < 250) return;
    onClose();
  };

  const clearFieldError = (key: FieldKey) => {
    setFieldErrors((previous) => {
      if (!previous[key]) return previous;
      const next = { ...previous };
      delete next[key];
      return next;
    });
    if (bannerError) setBannerError(null);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;

    const errors: FieldErrors = {};
    if (!currentPassword) errors.current = '请输入当前密码';
    if (!newPassword) errors.next = '请输入新密码';
    else if (newPassword.length < 8) errors.next = '新密码至少需要 8 位';
    if (!confirmPassword) errors.confirm = '请再次输入新密码';
    else if (confirmPassword !== newPassword) errors.confirm = '两次输入的新密码不一致';

    if (errors.current || errors.next || errors.confirm) {
      setFieldErrors(errors);
      setBannerError(null);
      if (errors.current) currentRef.current?.focus();
      else if (errors.next) nextRef.current?.focus();
      else confirmRef.current?.focus();
      return;
    }

    setSubmitting(true);
    setBannerError(null);
    setFieldErrors({});
    void (async () => {
      try {
        await api.changePassword(currentPassword, newPassword);
        onChanged();
      } catch (caught) {
        const message = caught instanceof Error ? caught.message : '修改密码失败，请稍后重试';
        const serverField = caught instanceof ApiError ? mapServerField(caught.field) : null;
        if (serverField) {
          setFieldErrors({ [serverField]: message });
          if (serverField === 'current') currentRef.current?.focus();
          else if (serverField === 'next') nextRef.current?.focus();
          else confirmRef.current?.focus();
        } else {
          setBannerError(message);
        }
        setSubmitting(false);
      }
    })();
  };

  return (
    <div
      className="modal-backdrop modal-stack"
      onMouseDown={handleBackdropDown}
      role="presentation"
    >
      <div
        className="modal modal-sm"
        role="dialog"
        aria-modal="true"
        aria-labelledby="change-password-title"
        aria-describedby="change-password-sub"
      >
        <div className="modal-head">
          <div>
            <h2 id="change-password-title" className="modal-title">
              修改密码
            </h2>
            <p id="change-password-sub" className="modal-sub">
              修改后请使用新密码登录，新密码至少 8 位，建议混合字母、数字与符号。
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
            {bannerError && (
              <div className="form-error" role="alert">
                {bannerError}
              </div>
            )}

            <label className="field" htmlFor="change-current-password">
              <span className="field-label">
                当前密码
                <em className="required">必填</em>
              </span>
              <input
                ref={currentRef}
                id="change-current-password"
                className={`input${fieldErrors.current ? ' is-invalid' : ''}`}
                type="password"
                value={currentPassword}
                autoComplete="current-password"
                placeholder="请输入当前使用的密码"
                disabled={submitting}
                aria-invalid={fieldErrors.current ? true : undefined}
                aria-describedby={fieldErrors.current ? 'change-current-error' : undefined}
                onChange={(event) => {
                  setCurrentPassword(event.target.value);
                  clearFieldError('current');
                }}
              />
              {fieldErrors.current && (
                <span className="field-error" id="change-current-error">
                  {fieldErrors.current}
                </span>
              )}
            </label>

            <label className="field" htmlFor="change-new-password">
              <span className="field-label">
                新密码
                <em className="required">至少 8 位</em>
              </span>
              <input
                ref={nextRef}
                id="change-new-password"
                className={`input${fieldErrors.next ? ' is-invalid' : ''}`}
                type="password"
                value={newPassword}
                autoComplete="new-password"
                placeholder="请设置新密码（至少 8 位）"
                disabled={submitting}
                aria-invalid={fieldErrors.next ? true : undefined}
                aria-describedby={fieldErrors.next ? 'change-next-error' : undefined}
                onChange={(event) => {
                  setNewPassword(event.target.value);
                  clearFieldError('next');
                }}
              />
              {fieldErrors.next && (
                <span className="field-error" id="change-next-error">
                  {fieldErrors.next}
                </span>
              )}
            </label>

            <label className="field" htmlFor="change-confirm-password">
              <span className="field-label">
                确认新密码
                <em className="required">必填</em>
              </span>
              <input
                ref={confirmRef}
                id="change-confirm-password"
                className={`input${fieldErrors.confirm ? ' is-invalid' : ''}`}
                type="password"
                value={confirmPassword}
                autoComplete="new-password"
                placeholder="请再次输入新密码"
                disabled={submitting}
                aria-invalid={fieldErrors.confirm ? true : undefined}
                aria-describedby={fieldErrors.confirm ? 'change-confirm-error' : undefined}
                onChange={(event) => {
                  setConfirmPassword(event.target.value);
                  clearFieldError('confirm');
                }}
              />
              {fieldErrors.confirm && (
                <span className="field-error" id="change-confirm-error">
                  {fieldErrors.confirm}
                </span>
              )}
            </label>
          </div>

          <div className="form-actions">
            <button type="button" className="btn" onClick={onClose} disabled={submitting}>
              取消
            </button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? '保存中…' : '保存新密码'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
