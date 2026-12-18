import { useEffect } from 'react';
import type { ToastMessage } from '../types';
import { CloseIcon } from './Icons';

interface ToastProps {
  toast: ToastMessage;
  onDismiss: () => void;
}

export function Toast({ toast, onDismiss }: ToastProps) {
  useEffect(() => {
    const timer = window.setTimeout(onDismiss, toast.duration ?? 4200);
    return () => window.clearTimeout(timer);
  }, [toast.id, toast.duration, onDismiss]);

  return (
    <div
      className={`toast toast-${toast.tone ?? 'default'}`}
      role="status"
      aria-live="polite"
    >
      <i className="toast-dot" aria-hidden="true" />
      <span className="toast-message">{toast.message}</span>
      {toast.actionLabel && toast.onAction && (
        <button
          type="button"
          className="toast-action"
          onClick={() => {
            const action = toast.onAction;
            onDismiss();
            action?.();
          }}
        >
          {toast.actionLabel}
        </button>
      )}
      <button
        type="button"
        className="toast-close"
        aria-label="关闭提示"
        onClick={onDismiss}
      >
        <CloseIcon size={12} />
      </button>
    </div>
  );
}
