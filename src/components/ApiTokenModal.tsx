import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent, MouseEvent as ReactMouseEvent } from 'react';
import { ApiError, api } from '../api';
import type { ApiToken, ToastMessage } from '../types';
import { formatDateTime } from '../lib/format';
import {
  AlertIcon,
  BookIcon,
  CheckIcon,
  CloseIcon,
  CopyIcon,
  KeyIcon,
  PlusIcon,
  TrashIcon,
} from './Icons';

interface ApiTokenModalProps {
  onClose: () => void;
  onToast: (message: string, tone?: ToastMessage['tone']) => void;
}

function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return '操作失败，请稍后重试';
}

export function ApiTokenModal({ onClose, onToast }: ApiTokenModalProps) {
  const [tokens, setTokens] = useState<ApiToken[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createdToken, setCreatedToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const [confirmId, setConfirmId] = useState<number | null>(null);
  const [revokingId, setRevokingId] = useState<number | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const openedAtRef = useRef(Date.now());
  const inputRef = useRef<HTMLInputElement | null>(null);

  const loadTokens = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await api.apiTokens();
      setTokens(data.tokens);
    } catch (error) {
      setLoadError(getErrorMessage(error));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTokens();
  }, [loadTokens]);

  useEffect(() => {
    const timer = window.setTimeout(() => inputRef.current?.focus(), 40);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || creating || revokingId !== null) {
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [onClose, creating, revokingId]);

  const handleBackdropDown = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || creating || revokingId !== null) return;
    if (Date.now() - openedAtRef.current < 250) return;
    onClose();
  };

  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (creating) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setCreateError('请填写 Token 名称');
      inputRef.current?.focus();
      return;
    }
    setCreating(true);
    setCreateError(null);
    setActionError(null);
    try {
      const result = await api.createApiToken(trimmed);
      setTokens((previous) => [result.record, ...previous]);
      setCreatedToken(result.token);
      setCopied(false);
      setName('');
      onToast('已创建 API Token', 'success');
    } catch (error) {
      setCreateError(getErrorMessage(error));
    } finally {
      setCreating(false);
    }
  };

  const handleCopy = async () => {
    if (!createdToken) return;
    try {
      await navigator.clipboard.writeText(createdToken);
      setCopied(true);
      onToast('已复制 Token 到剪贴板', 'success');
    } catch {
      onToast('复制失败，请手动选择并复制 Token', 'warn');
    }
  };

  const handleRevoke = async (token: ApiToken) => {
    if (revokingId !== null) return;
    setRevokingId(token.id);
    setActionError(null);
    try {
      await api.revokeApiToken(token.id);
      setTokens((previous) => previous.filter((item) => item.id !== token.id));
      setConfirmId(null);
      onToast(`已吊销 API Token「${token.name}」`, 'success');
    } catch (error) {
      setActionError(getErrorMessage(error));
    } finally {
      setRevokingId(null);
    }
  };

  return (
    <div
      className="modal-backdrop modal-stack"
      onMouseDown={handleBackdropDown}
      role="presentation"
    >
      <div
        className="modal modal-token"
        role="dialog"
        aria-modal="true"
        aria-labelledby="token-modal-title"
        aria-describedby="token-modal-sub"
      >
        <div className="modal-head">
          <div>
            <h2 id="token-modal-title" className="modal-title">
              API 与令牌
            </h2>
            <p id="token-modal-sub" className="modal-sub">
              为脚本或自动化工具创建 API Token，通过
              <code> Authorization: Bearer &lt;token&gt; </code>
              调用 <code>/api/v1</code> 接口。
              <a
                className="token-wiki-link"
                href="/wiki?doc=api"
                target="_blank"
                rel="noreferrer"
              >
                <BookIcon size={12} />
                查看 API 文档
              </a>
            </p>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            disabled={creating || revokingId !== null}
            aria-label="关闭 API 与令牌"
          >
            <CloseIcon size={16} />
          </button>
        </div>

        <div className="token-body">
          <form className="token-create-row" onSubmit={handleCreate} noValidate>
            <input
              ref={inputRef}
              className={`input token-name-input${createError ? ' is-invalid' : ''}`}
              type="text"
              value={name}
              maxLength={40}
              placeholder="Token 名称，例如：Home Assistant / 批量脚本"
              disabled={creating}
              aria-label="Token 名称"
              aria-invalid={createError ? true : undefined}
              onChange={(event) => {
                setName(event.target.value);
                if (createError) setCreateError(null);
              }}
            />
            <button
              type="submit"
              className="btn btn-primary"
              disabled={creating || !name.trim()}
            >
              <PlusIcon size={14} />
              {creating ? '创建中…' : '创建 Token'}
            </button>
          </form>
          {createError && (
            <div className="form-error token-error" role="alert">
              <AlertIcon size={14} />
              <span>{createError}</span>
            </div>
          )}

          {createdToken && (
            <div className="token-created" role="status">
              <div className="token-created-head">
                <span className="token-created-title">
                  <CheckIcon size={14} />
                  新 Token 已生成
                </span>
                <span className="token-created-hint">仅显示这一次，请立即复制保存</span>
              </div>
              <div className="token-created-value">
                <code>{createdToken}</code>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => void handleCopy()}
                  title="复制完整 Token"
                >
                  {copied ? <CheckIcon size={13} /> : <CopyIcon size={13} />}
                  {copied ? '已复制' : '复制'}
                </button>
              </div>
              <p className="token-created-note">
                服务端只保存 Token 的 SHA-256 摘要，关闭后将无法再次查看完整内容；如遗失请吊销后重新创建。
              </p>
            </div>
          )}

          <div className="token-list-head">
            <span>已有 Token</span>
            {!loading && !loadError && (
              <span className="token-count">{tokens.length} / 20</span>
            )}
          </div>

          {actionError && (
            <div className="form-error token-error" role="alert">
              <AlertIcon size={14} />
              <span>{actionError}</span>
            </div>
          )}

          {loading ? (
            <div className="token-state">
              <span className="spinner" aria-hidden="true" />
              正在读取 Token 列表…
            </div>
          ) : loadError ? (
            <div className="token-state token-state-error" role="alert">
              <AlertIcon size={14} />
              <span>{loadError}</span>
              <button type="button" className="btn btn-sm" onClick={() => void loadTokens()}>
                重试
              </button>
            </div>
          ) : tokens.length === 0 ? (
            <div className="token-empty">
              <KeyIcon size={18} />
              <p>还没有 API Token。在上方输入名称后创建，用于调用外部 API。</p>
            </div>
          ) : (
            <ul className="token-list">
              {tokens.map((token) => {
                const confirming = confirmId === token.id;
                const revoking = revokingId === token.id;
                return (
                  <li className="token-item" key={token.id}>
                    <span className="token-item-icon" aria-hidden="true">
                      <KeyIcon size={15} />
                    </span>
                    <div className="token-item-main">
                      <span className="token-item-name">{token.name}</span>
                      <span className="token-item-meta">
                        <code>{token.prefix}…</code>
                        <span>创建于 {formatDateTime(token.createdAt)}</span>
                        <span>
                          {token.lastUsedAt
                            ? `最近使用 ${formatDateTime(token.lastUsedAt)}`
                            : '尚未使用'}
                        </span>
                      </span>
                    </div>
                    <div className="token-item-actions">
                      {confirming ? (
                        <>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => setConfirmId(null)}
                            disabled={revoking}
                          >
                            取消
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-danger-solid"
                            onClick={() => void handleRevoke(token)}
                            disabled={revoking}
                          >
                            {revoking ? '吊销中…' : '确认吊销'}
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          onClick={() => {
                            setActionError(null);
                            setConfirmId(token.id);
                          }}
                          disabled={revokingId !== null}
                          title="吊销后将立即失效"
                        >
                          <TrashIcon size={13} />
                          吊销
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          <div className="token-foot">
            <span>请求示例与完整接口列表见 Wiki · API 文档。</span>
            <a
              className="btn btn-sm"
              href="/wiki?doc=api"
              target="_blank"
              rel="noreferrer"
            >
              <BookIcon size={13} />
              打开 API 文档
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
