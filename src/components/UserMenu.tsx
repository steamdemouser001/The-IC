import { useEffect, useId, useRef, useState } from 'react';
import type { AuthUser } from '../types';
import { FloatingMenu } from './FloatingMenu';
import {
  ChevronDownIcon,
  KeyIcon,
  LogoutIcon,
  ServerIcon,
  ShieldIcon,
} from './Icons';

interface UserMenuProps {
  user: AuthUser;
  onChangePassword: () => void;
  onOpenTokens: () => void;
  onOpenAdmin: () => void;
  onLogout: () => void;
}

function firstChar(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '?';
  const first = Array.from(trimmed)[0] ?? '?';
  return first.toUpperCase();
}

export function UserMenu({
  user,
  onChangePassword,
  onOpenTokens,
  onOpenAdmin,
  onLogout,
}: UserMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (rootRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [open]);

  const isAdmin = user.role === 'admin';
  const displayName = user.displayName?.trim() || user.username;
  const initial = firstChar(displayName || user.username);

  const runAction = (action: () => void) => {
    setOpen(false);
    action();
  };

  return (
    <div className={`user-menu${open ? ' is-open' : ''}`} ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className={`user-menu-trigger${isAdmin ? ' is-admin' : ''}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`账号菜单：${displayName}（@${user.username}）${isAdmin ? '，管理员' : ''}`}
        title={`${displayName} · @${user.username}`}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="user-menu-avatar" aria-hidden="true">
          {initial}
        </span>
        <span className="user-menu-name">{displayName}</span>
        {isAdmin && (
          <span className="user-menu-role-tag" title="管理员">
            <ShieldIcon size={11} />
            <span>管理员</span>
          </span>
        )}
        <ChevronDownIcon size={13} className="user-menu-chevron" />
      </button>

      <FloatingMenu
        open={open}
        anchorRef={rootRef}
        menuRef={menuRef}
        className="user-menu-pop"
        minWidth={252}
        maxHeight={320}
      >
        <div className="user-menu-panel" id={menuId} role="menu" aria-label="账号菜单">
          <div className="user-menu-head">
            <span className="user-menu-avatar user-menu-avatar-lg" aria-hidden="true">
              {initial}
            </span>
            <div className="user-menu-identity">
              <span className="user-menu-display">{displayName}</span>
              <span className="user-menu-handle">@{user.username}</span>
            </div>
            <span className={`user-menu-role${isAdmin ? ' is-admin' : ''}`}>
              {isAdmin ? '管理员' : '普通用户'}
            </span>
          </div>

          <div className="user-menu-sep" role="separator" />

          <button
            type="button"
            role="menuitem"
            className="user-menu-item"
            onClick={() => runAction(onChangePassword)}
          >
            <KeyIcon size={15} />
            修改密码
          </button>

          <button
            type="button"
            role="menuitem"
            className="user-menu-item"
            onClick={() => runAction(onOpenTokens)}
          >
            <ServerIcon size={15} />
            API 与令牌
          </button>

          {isAdmin && (
            <button
              type="button"
              role="menuitem"
              className="user-menu-item"
              onClick={() => runAction(onOpenAdmin)}
            >
              <ShieldIcon size={15} />
              管理面板
            </button>
          )}

          <div className="user-menu-sep" role="separator" />

          <button
            type="button"
            role="menuitem"
            className="user-menu-item is-danger"
            onClick={() => runAction(onLogout)}
          >
            <LogoutIcon size={15} />
            退出登录
          </button>
        </div>
      </FloatingMenu>
    </div>
  );
}
