import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { ApiError, api } from '../api';
import type { AuthUser } from '../types';
import { AlertIcon, BrandMark, LockIcon, UserIcon } from './Icons';

interface LoginScreenProps {
  onLogin: (user: AuthUser) => void;
  notice?: string | null;
}

type AuthMode = 'login' | 'register';
type ShowcaseStatus = 'ok' | 'low' | 'out' | 'reserved' | 'empty';
type FieldKey = 'username' | 'displayName' | 'password' | 'confirmPassword';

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
  const [mode, setMode] = useState<AuthMode>('login');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorField, setErrorField] = useState<FieldKey | null>(null);
  const usernameRef = useRef<HTMLInputElement | null>(null);
  const displayNameRef = useRef<HTMLInputElement | null>(null);
  const passwordRef = useRef<HTMLInputElement | null>(null);
  const confirmRef = useRef<HTMLInputElement | null>(null);

  const isRegister = mode === 'register';

  const clearError = () => {
    if (error) setError(null);
    if (errorField) setErrorField(null);
  };

  const fail = (message: string, field: FieldKey | null) => {
    setError(message);
    setErrorField(field);
    if (field === 'username') usernameRef.current?.focus();
    else if (field === 'displayName') displayNameRef.current?.focus();
    else if (field === 'password') passwordRef.current?.focus();
    else if (field === 'confirmPassword') confirmRef.current?.focus();
  };

  const switchMode = (next: AuthMode) => {
    if (submitting || next === mode) return;
    setMode(next);
    setError(null);
    setErrorField(null);
    setPassword('');
    setConfirmPassword('');
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;

    const trimmedUsername = username.trim();
    if (!trimmedUsername) {
      fail('请输入用户名', 'username');
      return;
    }
    if (isRegister && trimmedUsername.length < 3) {
      fail('用户名需为 3–24 个字符', 'username');
      return;
    }
    if (!password) {
      fail(isRegister ? '请设置密码' : '请输入密码', 'password');
      return;
    }
    if (isRegister) {
      if (password.length < 8) {
        fail('密码长度需为 8–128 个字符', 'password');
        return;
      }
      if (!confirmPassword) {
        fail('请再次输入密码', 'confirmPassword');
        return;
      }
      if (confirmPassword !== password) {
        fail('两次输入的密码不一致', 'confirmPassword');
        return;
      }
    }

    setSubmitting(true);
    setError(null);
    setErrorField(null);
    try {
      const { user } = isRegister
        ? await api.register(trimmedUsername, password, displayName.trim() || undefined)
        : await api.login(trimmedUsername, password);
      onLogin(user);
    } catch (caught) {
      const message =
        caught instanceof Error
          ? caught.message
          : isRegister
            ? '注册失败，请稍后重试'
            : '登录失败，请稍后重试';
      const field = caught instanceof ApiError ? caught.field : undefined;
      if (field === 'username' || field === 'displayName' || field === 'password') {
        fail(message, field);
      } else {
        fail(message, null);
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
            <div className="login-tabs" role="tablist" aria-label="登录或注册">
              <button
                type="button"
                role="tab"
                aria-selected={!isRegister}
                className={`login-tab${!isRegister ? ' is-active' : ''}`}
                onClick={() => switchMode('login')}
                disabled={submitting}
              >
                登录
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={isRegister}
                className={`login-tab${isRegister ? ' is-active' : ''}`}
                onClick={() => switchMode('register')}
                disabled={submitting}
              >
                注册
              </button>
            </div>

            <div className="login-heading">
              <h1 className="login-title">
                {isRegister ? '创建你的仓位库账号' : '登录到你的仓位库'}
              </h1>
              <p className="login-lead">
                {isRegister
                  ? '注册后自动登录，并获得一个独立的 10 × 10 仓位库，数据与其他账号完全隔离。'
                  : '使用已注册的账号登录，继续管理属于你的 10 × 10 元器件仓位。'}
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
                    placeholder={isRegister ? '3–24 位字母、数字、点、下划线或短横线' : '请输入用户名'}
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

              {isRegister && (
                <div className="login-field">
                  <label className="login-field-label" htmlFor="login-display-name">
                    显示名称 <span className="login-field-optional">选填</span>
                  </label>
                  <div className="login-input-wrap">
                    <UserIcon size={15} className="login-input-icon" />
                    <input
                      ref={displayNameRef}
                      id="login-display-name"
                      className={`input login-input${
                        errorField === 'displayName' ? ' has-error' : ''
                      }`}
                      type="text"
                      value={displayName}
                      autoComplete="nickname"
                      maxLength={32}
                      placeholder="例如：实验室主理人（默认使用用户名）"
                      disabled={submitting}
                      aria-invalid={errorField === 'displayName' ? true : undefined}
                      onChange={(event) => {
                        setDisplayName(event.target.value);
                        clearError();
                      }}
                    />
                  </div>
                </div>
              )}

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
                    autoComplete={isRegister ? 'new-password' : 'current-password'}
                    placeholder={isRegister ? '请设置密码（至少 8 位）' : '请输入密码'}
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

              {isRegister && (
                <div className="login-field">
                  <label className="login-field-label" htmlFor="login-confirm">
                    确认密码
                  </label>
                  <div className="login-input-wrap">
                    <LockIcon size={15} className="login-input-icon" />
                    <input
                      ref={confirmRef}
                      id="login-confirm"
                      className={`input login-input${
                        errorField === 'confirmPassword' ? ' has-error' : ''
                      }`}
                      type="password"
                      value={confirmPassword}
                      autoComplete="new-password"
                      placeholder="请再次输入密码"
                      disabled={submitting}
                      aria-invalid={errorField === 'confirmPassword' ? true : undefined}
                      aria-describedby={
                        errorField === 'confirmPassword' && error ? 'login-error' : undefined
                      }
                      onChange={(event) => {
                        setConfirmPassword(event.target.value);
                        clearError();
                      }}
                    />
                  </div>
                </div>
              )}

              <button
                type="submit"
                className="btn btn-primary btn-block login-submit"
                disabled={submitting}
              >
                {submitting ? (
                  <>
                    <span className="spinner" aria-hidden="true" />
                    {isRegister ? '正在注册…' : '正在登录…'}
                  </>
                ) : isRegister ? (
                  '注册并登录'
                ) : (
                  '登录'
                )}
              </button>
            </form>
          </div>

          <p className="login-foot">
            账号数据彼此独立 · 登录状态将保持 7 天
            <br />
            <a className="login-foot-link" href="/wiki?doc=import" target="_blank" rel="noreferrer">
              查看 Wiki 文档（API / 导入说明）
            </a>
          </p>
        </section>
      </div>
    </div>
  );
}
