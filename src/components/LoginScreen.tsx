import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { ApiError, api } from '../api';
import type { AuthUser } from '../types';
import { AlertIcon, BrandMark, LockIcon, UserIcon } from './Icons';

interface LoginScreenProps {
  onLogin: (user: AuthUser) => void;
  notice?: string | null;
}

type ShowcaseStatus = 'ok' | 'low' | 'out' | 'reserved' | 'empty';
type FieldKey = 'username' | 'password';

const SHOWCASE_CHAR_TO_STATUS: Record<string, ShowcaseStatus> = {
  o: 'ok',
  l: 'low',
  r: 'reserved',
  x: 'out',
  '.': 'empty',
};

const SHOWCASE_ROWS = [
  '..ooooo...',
  '.ooooo.ll.',
  '.oo.oo.rr.',
  '..o.oo..r.',
  '....oo....',
  'xx..ll..oo',
  'x.llll.oo.',
  '..ll.ll...',
  '...l..l...',
  '......r...',
];

const SHOWCASE_CELLS: ShowcaseStatus[] = SHOWCASE_ROWS.flatMap((row) =>
  Array.from(row, (char) => SHOWCASE_CHAR_TO_STATUS[char] ?? 'empty'),
);

const SHOWCASE_LEGEND: Array<{ status: ShowcaseStatus; label: string }> = [
  { status: 'ok', label: '库存充足' },
  { status: 'low', label: '余量偏低' },
  { status: 'out', label: '已用尽' },
  { status: 'reserved', label: '预留' },
];

export function LoginScreen({ onLogin, notice }: LoginScreenProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorField, setErrorField] = useState<FieldKey | null>(null);
  const usernameRef = useRef<HTMLInputElement | null>(null);
  const passwordRef = useRef<HTMLInputElement | null>(null);

  const clearError = () => {
    if (error) setError(null);
    if (errorField) setErrorField(null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;

    const trimmedUsername = username.trim();
    if (!trimmedUsername) {
      setError('请输入用户名');
      setErrorField('username');
      usernameRef.current?.focus();
      return;
    }
    if (!password) {
      setError('请输入密码');
      setErrorField('password');
      passwordRef.current?.focus();
      return;
    }

    setSubmitting(true);
    setError(null);
    setErrorField(null);
    try {
      const { user } = await api.login(trimmedUsername, password);
      onLogin(user);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : '登录失败，请稍后重试';
      const field = caught instanceof ApiError ? caught.field : undefined;
      setError(message);
      if (field === 'username' || field === 'password') {
        setErrorField(field);
        if (field === 'username') usernameRef.current?.focus();
        else passwordRef.current?.focus();
      } else {
        setErrorField(null);
      }
      setSubmitting(false);
    }
  };

  return (
    <div className="login-screen">
      <div className="login-card">
        <aside className="login-showcase" aria-hidden="true">
          <div className="login-showcase-grid">
            {SHOWCASE_CELLS.map((status, index) => (
              <span key={index} className="login-cell" data-status={status} />
            ))}
          </div>

          <div className="login-showcase-copy">
            <span className="login-showcase-kicker">10 × 10 · 100 SLOTS</span>
            <h2>
              每一颗元器件，
              <br />
              都有它的位置。
            </h2>
            <p>
              用存储集整理电阻、电容、芯片与模块，库存状态一眼可见，
              每一次操作都可以随时撤销。
            </p>
          </div>

          <div className="login-showcase-legend">
            {SHOWCASE_LEGEND.map((item) => (
              <span className="login-legend-item" key={item.status}>
                <i className="login-legend-dot" data-status={item.status} />
                {item.label}
              </span>
            ))}
          </div>
        </aside>

        <section className="login-panel">
          <header className="login-brand">
            <span className="login-brand-mark" aria-hidden="true">
              <BrandMark size={18} />
            </span>
            <span className="login-brand-text">
              <span className="login-brand-name">THE IC</span>
              <span className="login-brand-sub">10 × 10 元器件仓位库 · 服务器版</span>
            </span>
          </header>

          <div className="login-form-wrap">
            <div className="login-heading">
              <h1 className="login-title">登录到你的仓位库</h1>
              <p className="login-lead">
                使用管理员为你创建的账号登录，继续管理属于你的 10 × 10 元器件仓位。
              </p>
            </div>

            {notice && (
              <div className="login-notice" role="status">
                <AlertIcon size={14} />
                <span>{notice}</span>
              </div>
            )}

            <form className="login-form" onSubmit={handleSubmit} noValidate>
              {error && (
                <div id="login-error" className="form-error login-error" role="alert">
                  <AlertIcon size={15} />
                  <span>{error}</span>
                </div>
              )}

              <div className="login-field">
                <label className="login-field-label" htmlFor="login-username">
                  用户名
                </label>
                <div className="login-input-wrap">
                  <UserIcon size={15} className="login-input-icon" />
                  <input
                    ref={usernameRef}
                    id="login-username"
                    className={`input login-input${errorField === 'username' ? ' has-error' : ''}`}
                    type="text"
                    value={username}
                    autoFocus
                    autoComplete="username"
                    autoCapitalize="off"
                    autoCorrect="off"
                    spellCheck={false}
                    placeholder="请输入用户名"
                    disabled={submitting}
                    aria-invalid={errorField === 'username' ? true : undefined}
                    aria-describedby={errorField === 'username' && error ? 'login-error' : undefined}
                    onChange={(event) => {
                      setUsername(event.target.value);
                      clearError();
                    }}
                  />
                </div>
              </div>

              <div className="login-field">
                <label className="login-field-label" htmlFor="login-password">
                  密码
                </label>
                <div className="login-input-wrap">
                  <LockIcon size={15} className="login-input-icon" />
                  <input
                    ref={passwordRef}
                    id="login-password"
                    className={`input login-input${errorField === 'password' ? ' has-error' : ''}`}
                    type="password"
                    value={password}
                    autoComplete="current-password"
                    placeholder="请输入密码"
                    disabled={submitting}
                    aria-invalid={errorField === 'password' ? true : undefined}
                    aria-describedby={errorField === 'password' && error ? 'login-error' : undefined}
                    onChange={(event) => {
                      setPassword(event.target.value);
                      clearError();
                    }}
                  />
                </div>
              </div>

              <button
                type="submit"
                className="btn btn-primary btn-block login-submit"
                disabled={submitting}
              >
                {submitting ? (
                  <>
                    <span className="spinner" aria-hidden="true" />
                    正在登录…
                  </>
                ) : (
                  '登录'
                )}
              </button>
            </form>
          </div>

          <p className="login-foot">账号由管理员创建和管理 · 登录状态将保持 7 天</p>
        </section>
      </div>
    </div>
  );
}
