import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent, MouseEvent as ReactMouseEvent } from 'react';
import { ApiError, api } from '../api';
import type {
  AdminActivityItem,
  AdminCreateUserPayload,
  AdminOverview,
  AdminUser,
  AuthUser,
  BackupInfo,
  ToastMessage,
  UserRole,
} from '../types';
import {
  formatActivityTime,
  formatBytes,
  formatDateTime,
  formatDuration,
  formatFullDateTime,
  pad2,
} from '../lib/format';
import { Dropdown } from './Dropdown';
import {
  ActivityIcon,
  AlertIcon,
  ClockIcon,
  CloseIcon,
  DatabaseIcon,
  DownloadIcon,
  KeyIcon,
  PanelIcon,
  PlusIcon,
  RefreshIcon,
  ServerIcon,
  SetsIcon,
  ShieldIcon,
  TrashIcon,
  UserIcon,
  UsersIcon,
} from './Icons';

type AdminTab = 'overview' | 'users' | 'activity';
type RowActionType = 'reset' | 'role' | 'toggle' | 'delete';

interface AdminPanelModalProps {
  currentUser: AuthUser;
  onClose: () => void;
  onToast: (message: string, tone?: ToastMessage['tone']) => void;
}

const ROLE_OPTIONS = [
  { value: 'user', label: '普通用户' },
  { value: 'admin', label: '管理员' },
];

const USERNAME_RE = /^[A-Za-z0-9_.-]{3,24}$/;

const ACTION_LABELS: Record<string, string> = {
  create: '入库',
  update: '编辑',
  delete: '清空',
  move: '迁移',
  'set-create': '新建存储集',
  'set-update': '编辑存储集',
  'set-delete': '删除存储集',
  'category-create': '新增类型',
  'category-update': '编辑类型',
  'category-delete': '删除类型',
  import: '导入',
  undo: '撤销',
  redo: '重做',
  backup: '备份',
  'backup-create': '创建备份',
  user: '用户',
  'user-create': '新增用户',
  'user-update': '修改用户',
  'user-delete': '删除用户',
  'password-change': '修改密码',
  login: '登录',
  logout: '退出登录',
  seed: '初始化',
};

function actionLabel(action: string): string {
  return ACTION_LABELS[action] ?? action;
}

function actionKind(action: string): string {
  const normalized = action.toLowerCase();
  if (normalized.includes('delete') || normalized === '清空' || normalized === 'remove') {
    return 'delete';
  }
  if (
    normalized.includes('create') ||
    normalized === '入库' ||
    normalized === '新建' ||
    normalized === 'seed'
  ) {
    return 'create';
  }
  if (normalized.includes('update') || normalized === '编辑' || normalized === '修改') {
    return 'update';
  }
  if (normalized.includes('import') || normalized === '导入') return 'create';
  if (normalized.includes('move') || normalized === '迁移') return 'move';
  if (normalized.includes('set') || normalized.includes('category')) return 'set';
  return 'other';
}

function describeError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 403) {
      return error.message && error.message !== 'Forbidden' ? error.message : '需要管理员权限';
    }
    if (error.status === 401) return '登录状态已过期，请重新登录';
    return error.message;
  }
  if (error instanceof Error) return error.message;
  return '操作失败，请稍后重试';
}

function fieldOfError(error: unknown): string | undefined {
  return error instanceof ApiError ? error.field : undefined;
}

function userInitial(user: { displayName: string; username: string }): string {
  const source = (user.displayName.trim() || user.username.trim()).trim();
  if (!source) return '?';
  const first = Array.from(source)[0] ?? '?';
  return first.toUpperCase();
}

export function AdminPanelModal({ currentUser, onClose, onToast }: AdminPanelModalProps) {
  const [tab, setTab] = useState<AdminTab>('overview');

  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(true);
  const [overviewError, setOverviewError] = useState<string | null>(null);

  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(true);
  const [usersError, setUsersError] = useState<string | null>(null);

  const [activity, setActivity] = useState<AdminActivityItem[]>([]);
  const [loadingActivity, setLoadingActivity] = useState(true);
  const [activityError, setActivityError] = useState<string | null>(null);

  const [backups, setBackups] = useState<BackupInfo[]>([]);
  const [loadingBackups, setLoadingBackups] = useState(true);
  const [backupsError, setBackupsError] = useState<string | null>(null);

  const [backupBusy, setBackupBusy] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [createUsername, setCreateUsername] = useState('');
  const [createDisplayName, setCreateDisplayName] = useState('');
  const [createPassword, setCreatePassword] = useState('');
  const [createRole, setCreateRole] = useState<UserRole>('user');
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createFieldErrors, setCreateFieldErrors] = useState<Record<string, string>>({});

  const [pendingAction, setPendingAction] = useState<{
    id: number;
    type: RowActionType;
  } | null>(null);
  const [rowError, setRowError] = useState<{ id: number; message: string } | null>(null);
  const [resetUserId, setResetUserId] = useState<number | null>(null);
  const [resetPassword, setResetPassword] = useState('');
  const [resetError, setResetError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  const mountedRef = useRef(true);
  const openedAtRef = useRef(Date.now());
  const bodyRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  /* ----------------------------- 数据加载 ----------------------------- */

  const loadOverview = useCallback(async (silent = false) => {
    if (!silent) setLoadingOverview(true);
    setOverviewError(null);
    try {
      const { overview: data } = await api.adminOverview();
      if (!mountedRef.current) return;
      setOverview(data);
    } catch (error) {
      if (!mountedRef.current) return;
      setOverviewError(describeError(error));
    } finally {
      if (mountedRef.current) setLoadingOverview(false);
    }
  }, []);

  const loadUsers = useCallback(async (silent = false) => {
    if (!silent) setLoadingUsers(true);
    setUsersError(null);
    try {
      const { users: list } = await api.adminListUsers();
      if (!mountedRef.current) return;
      setUsers(list);
    } catch (error) {
      if (!mountedRef.current) return;
      setUsersError(describeError(error));
    } finally {
      if (mountedRef.current) setLoadingUsers(false);
    }
  }, []);

  const loadActivity = useCallback(async (silent = false) => {
    if (!silent) setLoadingActivity(true);
    setActivityError(null);
    try {
      const { activity: list } = await api.adminActivity(100);
      if (!mountedRef.current) return;
      setActivity(list);
    } catch (error) {
      if (!mountedRef.current) return;
      setActivityError(describeError(error));
    } finally {
      if (mountedRef.current) setLoadingActivity(false);
    }
  }, []);

  const loadBackups = useCallback(async (silent = false) => {
    if (!silent) setLoadingBackups(true);
    setBackupsError(null);
    try {
      const { backups: list } = await api.adminListBackups();
      if (!mountedRef.current) return;
      setBackups(list);
      setOverview((previous) =>
        previous ? { ...previous, backups: list.length } : previous,
      );
    } catch (error) {
      if (!mountedRef.current) return;
      setBackupsError(describeError(error));
    } finally {
      if (mountedRef.current) setLoadingBackups(false);
    }
  }, []);

  const refreshing = loadingOverview || loadingUsers || loadingActivity || loadingBackups;

  const loadAllData = useCallback(async () => {
    await Promise.all([loadOverview(), loadUsers(), loadActivity(), loadBackups()]);
  }, [loadOverview, loadUsers, loadActivity, loadBackups]);

  useEffect(() => {
    void loadAllData();
  }, [loadAllData]);

  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [tab]);

  const refreshStats = useCallback(() => {
    void Promise.all([loadUsers(true), loadOverview(true), loadActivity(true)]);
  }, [loadUsers, loadOverview, loadActivity]);

  /* ----------------------------- 关闭与快捷键 ----------------------------- */

  const closeBlocked = backupBusy || createBusy || pendingAction !== null;
  const closeBlockedRef = useRef(closeBlocked);
  closeBlockedRef.current = closeBlocked;

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      // 下拉菜单打开时先由菜单自己处理 Esc，避免误关面板
      if (document.querySelector('.dropdown-menu')) return;
      if (closeBlockedRef.current) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [onClose]);

  const handleBackdropDown = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;
    if (Date.now() - openedAtRef.current < 250) return;
    // 下拉菜单展开时，点击遮罩先只关闭下拉菜单
    if (document.querySelector('.dropdown-menu')) return;
    if (closeBlockedRef.current) return;
    onClose();
  };

  /* ----------------------------- 备份 ----------------------------- */

  const handleCreateBackup = async () => {
    if (backupBusy) return;
    setBackupBusy(true);
    setBackupsError(null);
    try {
      const { backup, backups: updated } = await api.adminCreateBackup();
      if (!mountedRef.current) return;
      setBackups(updated);
      setOverview((previous) =>
        previous ? { ...previous, backups: updated.length } : previous,
      );
      onToast(`已创建备份 ${backup.name}`, 'success');
    } catch (error) {
      if (!mountedRef.current) return;
      const message = describeError(error);
      setBackupsError(message);
      onToast(message, 'error');
    } finally {
      if (mountedRef.current) setBackupBusy(false);
    }
  };

  /* ----------------------------- 新增用户 ----------------------------- */

  const clearCreateField = (field: string) => {
    setCreateFieldErrors((previous) => {
      if (!previous[field]) return previous;
      const next = { ...previous };
      delete next[field];
      return next;
    });
    if (createError) setCreateError(null);
  };

  const handleCreateSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (createBusy) return;
    const username = createUsername.trim();
    const displayName = createDisplayName.replace(/\s+/g, ' ').trim();
    const errors: Record<string, string> = {};
    if (!username) errors.username = '请填写用户名';
    else if (!USERNAME_RE.test(username)) {
      errors.username = '用户名需为 3–24 位字母、数字、下划线、点或连字符';
    }
    if (displayName.length > 32) errors.displayName = '显示名称不能超过 32 个字符';
    if (!createPassword) errors.password = '请设置初始密码';
    else if (createPassword.length < 8) errors.password = '初始密码至少需要 8 位';
    if (Object.keys(errors).length > 0) {
      setCreateFieldErrors(errors);
      setCreateError(null);
      return;
    }

    setCreateBusy(true);
    setCreateError(null);
    setCreateFieldErrors({});
    try {
      const payload: AdminCreateUserPayload = {
        username,
        password: createPassword,
        role: createRole,
      };
      if (displayName) payload.displayName = displayName;
      const { user: created } = await api.adminCreateUser(payload);
      if (!mountedRef.current) return;
      setUsers((previous) => {
        if (previous.some((item) => item.id === created.id)) {
          return previous.map((item) => (item.id === created.id ? created : item));
        }
        return [...previous, created];
      });
      setCreateUsername('');
      setCreateDisplayName('');
      setCreatePassword('');
      setCreateRole('user');
      setCreateOpen(false);
      onToast(`已创建用户 @${created.username}`, 'success');
      refreshStats();
    } catch (error) {
      if (!mountedRef.current) return;
      const message = describeError(error);
      const field = fieldOfError(error);
      if (field && ['username', 'displayName', 'password', 'role'].includes(field)) {
        setCreateFieldErrors({ [field]: message });
      } else {
        setCreateError(message);
      }
    } finally {
      if (mountedRef.current) setCreateBusy(false);
    }
  };

  /* ----------------------------- 用户操作 ----------------------------- */

  const replaceUser = (updated: AdminUser) => {
    setUsers((previous) => previous.map((item) => (item.id === updated.id ? updated : item)));
  };

  const openResetForm = (user: AdminUser) => {
    if (pendingAction) return;
    setRowError(null);
    setConfirmDeleteId(null);
    if (resetUserId === user.id) {
      setResetUserId(null);
      setResetPassword('');
      setResetError(null);
      return;
    }
    setResetUserId(user.id);
    setResetPassword('');
    setResetError(null);
  };

  const closeResetForm = () => {
    if (pendingAction) return;
    setResetUserId(null);
    setResetPassword('');
    setResetError(null);
  };

  const handleResetSubmit = async (event: FormEvent<HTMLFormElement>, user: AdminUser) => {
    event.preventDefault();
    if (pendingAction) return;
    if (resetPassword.length < 8) {
      setResetError('新密码至少需要 8 位');
      return;
    }
    setPendingAction({ id: user.id, type: 'reset' });
    setRowError(null);
    setResetError(null);
    try {
      const { user: updated } = await api.adminUpdateUser(user.id, { password: resetPassword });
      if (!mountedRef.current) return;
      replaceUser(updated);
      setResetUserId(null);
      setResetPassword('');
      setResetError(null);
      setConfirmDeleteId(null);
      onToast(`已重置 @${updated.username} 的密码`, 'success');
      refreshStats();
    } catch (error) {
      if (!mountedRef.current) return;
      const message = describeError(error);
      if (fieldOfError(error) === 'password') setResetError(message);
      else setRowError({ id: user.id, message });
    } finally {
      if (mountedRef.current) setPendingAction(null);
    }
  };

  const handleToggleRole = async (user: AdminUser) => {
    if (pendingAction) return;
    const nextRole: UserRole = user.role === 'admin' ? 'user' : 'admin';
    setPendingAction({ id: user.id, type: 'role' });
    setRowError(null);
    setConfirmDeleteId(null);
    try {
      const { user: updated } = await api.adminUpdateUser(user.id, { role: nextRole });
      if (!mountedRef.current) return;
      replaceUser(updated);
      setResetUserId(null);
      onToast(
        nextRole === 'admin'
          ? `已将 @${updated.username} 设为管理员`
          : `已将 @${updated.username} 设为普通用户`,
        'success',
      );
      refreshStats();
    } catch (error) {
      if (!mountedRef.current) return;
      setRowError({ id: user.id, message: describeError(error) });
    } finally {
      if (mountedRef.current) setPendingAction(null);
    }
  };

  const handleToggleDisabled = async (user: AdminUser) => {
    if (pendingAction || user.id === currentUser.id) return;
    const nextDisabled = !user.disabled;
    setPendingAction({ id: user.id, type: 'toggle' });
    setRowError(null);
    setConfirmDeleteId(null);
    try {
      const { user: updated } = await api.adminUpdateUser(user.id, { disabled: nextDisabled });
      if (!mountedRef.current) return;
      replaceUser(updated);
      onToast(
        nextDisabled ? `已停用 @${updated.username}` : `已启用 @${updated.username}`,
        'success',
      );
      refreshStats();
    } catch (error) {
      if (!mountedRef.current) return;
      setRowError({ id: user.id, message: describeError(error) });
    } finally {
      if (mountedRef.current) setPendingAction(null);
    }
  };

  const handleDeleteClick = async (user: AdminUser) => {
    if (pendingAction || user.id === currentUser.id) return;
    if (confirmDeleteId !== user.id) {
      setConfirmDeleteId(user.id);
      setResetUserId(null);
      setRowError(null);
      return;
    }
    setPendingAction({ id: user.id, type: 'delete' });
    setConfirmDeleteId(null);
    setRowError(null);
    try {
      const { removed } = await api.adminDeleteUser(user.id);
      if (!mountedRef.current) return;
      setUsers((previous) => previous.filter((item) => item.id !== removed.id));
      onToast(`已删除用户 @${removed.username} 及其仓位数据`, 'success');
      refreshStats();
    } catch (error) {
      if (!mountedRef.current) return;
      setRowError({ id: user.id, message: describeError(error) });
    } finally {
      if (mountedRef.current) setPendingAction(null);
    }
  };

  const activeAdmins = useMemo(
    () => users.filter((user) => user.role === 'admin' && !user.disabled).length,
    [users],
  );
  const anyBusy = pendingAction !== null;

  /* ----------------------------- 标签页内容 ----------------------------- */

  const renderOverview = () => (
    <div className="admin-pane">
      {overviewError && overview && (
        <div className="admin-inline-error" role="alert">
          <span>{overviewError}</span>
          <button type="button" className="btn btn-sm" onClick={() => void loadOverview()}>
            重试
          </button>
        </div>
      )}

      {loadingOverview && !overview && !overviewError && (
        <div className="admin-loading" role="status">
          <span className="spinner" aria-hidden="true" />
          正在读取系统概览…
        </div>
      )}

      {overviewError && !overview && (
        <div className="admin-error" role="alert">
          <AlertIcon size={18} />
          <p>{overviewError}</p>
          <button type="button" className="btn btn-sm" onClick={() => void loadOverview()}>
            重新加载
          </button>
        </div>
      )}

      {overview && (
        <section className="admin-section">
          <div className="admin-section-head">
            <div>
              <h3>系统概览</h3>
              <p className="admin-section-note">实时反映服务器上的用户、容量与运行状态。</p>
            </div>
          </div>

          <div className="admin-stats">
            <div className="admin-stat">
              <div className="admin-stat-top">
                <span className="admin-stat-icon">
                  <UsersIcon size={14} />
                </span>
                <span className="admin-stat-label">用户总数</span>
              </div>
              <div className="admin-stat-value">{overview.users.total}</div>
              <div className="admin-stat-meta">
                启用 {overview.users.active} · 停用 {overview.users.disabled} · 管理员{' '}
                {overview.users.admins}
              </div>
            </div>

            <div className="admin-stat">
              <div className="admin-stat-top">
                <span className="admin-stat-icon">
                  <SetsIcon size={14} />
                </span>
                <span className="admin-stat-label">存储集总数</span>
              </div>
              <div className="admin-stat-value">{overview.sets}</div>
              <div className="admin-stat-meta">全局共 {overview.categories} 种元器件类型</div>
            </div>

            <div className="admin-stat">
              <div className="admin-stat-top">
                <span className="admin-stat-icon">
                  <PanelIcon size={14} />
                </span>
                <span className="admin-stat-label">占用仓位</span>
              </div>
              <div className="admin-stat-value">
                {overview.occupiedSlots}
                <small> / {overview.totalSlots}</small>
              </div>
              <div className="admin-stat-meta">
                占用率{' '}
                {overview.totalSlots > 0
                  ? Math.round((overview.occupiedSlots / overview.totalSlots) * 100)
                  : 0}
                %
              </div>
            </div>

            <div className="admin-stat">
              <div className="admin-stat-top">
                <span className="admin-stat-icon">
                  <DatabaseIcon size={14} />
                </span>
                <span className="admin-stat-label">数据库大小</span>
              </div>
              <div className="admin-stat-value">{formatBytes(overview.dbSizeBytes)}</div>
              <div className="admin-stat-meta">SQLite 数据存储文件</div>
            </div>

            <div className="admin-stat">
              <div className="admin-stat-top">
                <span className="admin-stat-icon">
                  <DownloadIcon size={14} />
                </span>
                <span className="admin-stat-label">备份数量</span>
              </div>
              <div className="admin-stat-value">{overview.backups}</div>
              <div className="admin-stat-meta">可在下方创建与下载</div>
            </div>

            <div className="admin-stat">
              <div className="admin-stat-top">
                <span className="admin-stat-icon">
                  <ClockIcon size={14} />
                </span>
                <span className="admin-stat-label">运行时长</span>
              </div>
              <div className="admin-stat-value is-compact">
                {formatDuration(overview.uptimeSeconds)}
              </div>
              <div className="admin-stat-meta">自最近一次服务启动起持续运行</div>
            </div>

            <div className="admin-stat">
              <div className="admin-stat-top">
                <span className="admin-stat-icon">
                  <ServerIcon size={14} />
                </span>
                <span className="admin-stat-label">Node 版本</span>
              </div>
              <div className="admin-stat-value is-compact">{overview.nodeVersion || '—'}</div>
              <div className="admin-stat-meta">服务端 Node.js 运行时</div>
            </div>

            <div className="admin-stat">
              <div className="admin-stat-top">
                <span className="admin-stat-icon">
                  <ActivityIcon size={14} />
                </span>
                <span className="admin-stat-label">服务启动时间</span>
              </div>
              <div
                className="admin-stat-value is-compact"
                title={formatFullDateTime(overview.startedAt)}
              >
                {formatDateTime(overview.startedAt)}
              </div>
              <div className="admin-stat-meta">服务器最近一次启动时间</div>
            </div>
          </div>
        </section>
      )}

      <section className="admin-section">
        <div className="admin-section-head">
          <div>
            <h3>数据备份</h3>
            <p className="admin-section-note">
              系统级数据备份，可随时下载保存，用于迁移或恢复服务器数据。
            </p>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => void handleCreateBackup()}
            disabled={backupBusy}
            title="立即创建一份新的数据备份"
          >
            {backupBusy ? (
              <>
                <span className="spinner" aria-hidden="true" />
                备份中…
              </>
            ) : (
              <>
                <DatabaseIcon size={14} />
                立即备份
              </>
            )}
          </button>
        </div>

        {backupsError && (
          <div className="admin-inline-error" role="alert">
            <span>{backupsError}</span>
            <button type="button" className="btn btn-sm" onClick={() => void loadBackups()}>
              重试
            </button>
          </div>
        )}

        {loadingBackups && backups.length === 0 && !backupsError && (
          <div className="admin-loading admin-loading-sm" role="status">
            <span className="spinner" aria-hidden="true" />
            正在读取备份列表…
          </div>
        )}

        {!loadingBackups && !backupsError && backups.length === 0 && (
          <div className="admin-empty admin-empty-sm">
            <DatabaseIcon size={20} />
            <p>暂无备份</p>
            <p className="admin-empty-sub">点击「立即备份」创建第一份数据备份。</p>
          </div>
        )}

        {backups.length > 0 && (
          <ul className="admin-backup-list" aria-label="备份列表">
            {backups.map((backup) => (
              <li key={backup.name} className="admin-backup-row">
                <span className="admin-backup-icon" aria-hidden="true">
                  <DatabaseIcon size={15} />
                </span>
                <div className="admin-backup-main">
                  <span className="admin-backup-name" title={backup.name}>
                    {backup.name}
                  </span>
                  <span className="admin-backup-meta">
                    {formatBytes(backup.sizeBytes)} ·{' '}
                    <span title={formatFullDateTime(backup.createdAt)}>
                      {formatDateTime(backup.createdAt)}
                    </span>
                  </span>
                </div>
                <a
                  className="btn btn-sm"
                  href={`/api/admin/backups/${encodeURIComponent(backup.name)}/download`}
                  download
                  aria-label={`下载备份 ${backup.name}`}
                  title={`下载 ${backup.name}`}
                >
                  <DownloadIcon size={14} />
                  下载
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );

  const renderUsers = () => (
    <div className="admin-pane">
      <div className="admin-users-toolbar">
        <div className="admin-pane-heading">
          <h3>用户管理</h3>
          <p className="admin-section-note">
            共 {users.length} 位用户，每位用户拥有相互隔离的个人仓位库。
          </p>
        </div>
        <button
          type="button"
          className={`btn btn-sm${createOpen ? '' : ' btn-primary'}`}
          aria-expanded={createOpen}
          aria-controls="admin-create-form"
          onClick={() => {
            setCreateOpen((value) => !value);
            setCreateError(null);
            setCreateFieldErrors({});
          }}
        >
          {createOpen ? <CloseIcon size={13} /> : <PlusIcon size={14} />}
          {createOpen ? '收起表单' : '新增用户'}
        </button>
      </div>

      {createOpen && (
        <form
          id="admin-create-form"
          className="admin-create-card"
          onSubmit={handleCreateSubmit}
          noValidate
        >
          <div className="admin-create-head">
            <span className="admin-create-title">新增用户</span>
            <span className="admin-create-hint">用户名创建后不可修改，初始密码至少 8 位</span>
          </div>

          <div className="admin-create-grid">
            <label className="field" htmlFor="admin-create-username">
              <span className="field-label">
                用户名
                <em className="required">必填</em>
              </span>
              <input
                id="admin-create-username"
                className={`input${createFieldErrors.username ? ' is-invalid' : ''}`}
                type="text"
                value={createUsername}
                autoComplete="off"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                placeholder="3–24 位字母、数字、_ . -"
                maxLength={24}
                disabled={createBusy}
                aria-invalid={createFieldErrors.username ? true : undefined}
                aria-describedby={
                  createFieldErrors.username ? 'admin-create-username-error' : undefined
                }
                onChange={(event) => {
                  setCreateUsername(event.target.value);
                  clearCreateField('username');
                }}
              />
              {createFieldErrors.username ? (
                <span className="field-error" id="admin-create-username-error" role="alert">
                  {createFieldErrors.username}
                </span>
              ) : (
                <span className="field-hint">登录时使用，支持字母、数字及 _ . - 字符。</span>
              )}
            </label>

            <label className="field" htmlFor="admin-create-display-name">
              <span className="field-label">
                显示名称
                <span className="optional">选填</span>
              </span>
              <input
                id="admin-create-display-name"
                className={`input${createFieldErrors.displayName ? ' is-invalid' : ''}`}
                type="text"
                value={createDisplayName}
                autoComplete="off"
                placeholder="如：张工 / Lab A"
                maxLength={32}
                disabled={createBusy}
                aria-invalid={createFieldErrors.displayName ? true : undefined}
                aria-describedby={
                  createFieldErrors.displayName ? 'admin-create-display-error' : undefined
                }
                onChange={(event) => {
                  setCreateDisplayName(event.target.value);
                  clearCreateField('displayName');
                }}
              />
              {createFieldErrors.displayName ? (
                <span className="field-error" id="admin-create-display-error" role="alert">
                  {createFieldErrors.displayName}
                </span>
              ) : (
                <span className="field-hint">显示在界面右上角，留空时显示用户名。</span>
              )}
            </label>

            <label className="field" htmlFor="admin-create-password">
              <span className="field-label">
                初始密码
                <em className="required">至少 8 位</em>
              </span>
              <input
                id="admin-create-password"
                className={`input${createFieldErrors.password ? ' is-invalid' : ''}`}
                type="password"
                value={createPassword}
                autoComplete="new-password"
                placeholder="设置登录密码"
                maxLength={128}
                disabled={createBusy}
                aria-invalid={createFieldErrors.password ? true : undefined}
                aria-describedby={
                  createFieldErrors.password ? 'admin-create-password-error' : undefined
                }
                onChange={(event) => {
                  setCreatePassword(event.target.value);
                  clearCreateField('password');
                }}
              />
              {createFieldErrors.password ? (
                <span className="field-error" id="admin-create-password-error" role="alert">
                  {createFieldErrors.password}
                </span>
              ) : (
                <span className="field-hint">建议混合字母、数字与符号。</span>
              )}
            </label>

            <div className="field">
              <span className="field-label">
                角色
                <span className="optional">默认为普通用户</span>
              </span>
              <Dropdown
                id="admin-create-role"
                value={createRole}
                options={ROLE_OPTIONS}
                ariaLabel="新用户角色"
                disabled={createBusy}
                onChange={(value) => {
                  setCreateRole(value === 'admin' ? 'admin' : 'user');
                  clearCreateField('role');
                }}
              />
              {createFieldErrors.role ? (
                <span className="field-error" role="alert">
                  {createFieldErrors.role}
                </span>
              ) : (
                <span className="field-hint">管理员可访问管理面板并管理所有用户。</span>
              )}
            </div>
          </div>

          {createError && (
            <div className="form-error" role="alert">
              {createError}
            </div>
          )}

          <div className="admin-create-actions">
            <button
              type="button"
              className="btn btn-sm"
              disabled={createBusy}
              onClick={() => {
                setCreateOpen(false);
                setCreateError(null);
                setCreateFieldErrors({});
              }}
            >
              取消
            </button>
            <button type="submit" className="btn btn-sm btn-primary" disabled={createBusy}>
              {createBusy ? (
                <>
                  <span className="spinner" aria-hidden="true" />
                  创建中…
                </>
              ) : (
                <>
                  <PlusIcon size={14} />
                  创建用户
                </>
              )}
            </button>
          </div>
        </form>
      )}

      {usersError && (
        <div
          className={users.length > 0 ? 'admin-inline-error' : 'admin-error'}
          role="alert"
        >
          {users.length > 0 ? (
            <>
              <span>{usersError}</span>
              <button type="button" className="btn btn-sm" onClick={() => void loadUsers()}>
                重试
              </button>
            </>
          ) : (
            <>
              <AlertIcon size={18} />
              <p>{usersError}</p>
              <button type="button" className="btn btn-sm" onClick={() => void loadUsers()}>
                重新加载
              </button>
            </>
          )}
        </div>
      )}

      {loadingUsers && users.length === 0 && !usersError && (
        <div className="admin-loading" role="status">
          <span className="spinner" aria-hidden="true" />
          正在加载用户列表…
        </div>
      )}

      {!loadingUsers && !usersError && users.length === 0 && (
        <div className="admin-empty">
          <UsersIcon size={20} />
          <p>暂无用户</p>
          <p className="admin-empty-sub">点击「新增用户」创建第一个账号。</p>
        </div>
      )}

      {users.length > 0 && (
        <ul className="admin-user-list" aria-label="用户列表">
          {users.map((user) => {
            const isSelf = user.id === currentUser.id;
            const busyType = pendingAction?.id === user.id ? pendingAction.type : null;
            const isLastActiveAdmin =
              user.role === 'admin' && !user.disabled && activeAdmins <= 1;
            const roleDisabled = anyBusy || isSelf || isLastActiveAdmin;
            const roleTitle = isSelf
              ? '不能修改当前登录账号的角色'
              : isLastActiveAdmin
                ? '至少需要保留一位启用的管理员'
                : user.role === 'admin'
                  ? '设为普通用户'
                  : '设为管理员';
            const toggleDisabled = anyBusy || isSelf;
            const toggleTitle = isSelf
              ? '不能停用当前登录账号'
              : user.disabled
                ? '启用该账号'
                : '停用该账号，并使其现有会话失效';
            const deleteDisabled = anyBusy || isSelf;
            const deleteTitle = isSelf
              ? '不能删除当前登录账号'
              : '删除该用户及其全部仓位数据';
            const resetOpen = resetUserId === user.id;

            return (
              <li
                key={user.id}
                className={`admin-user-card${user.disabled ? ' is-disabled' : ''}`}
              >
                <div className="admin-user-top">
                  <span
                    className={`admin-user-avatar${user.role === 'admin' ? ' is-admin' : ''}`}
                    aria-hidden="true"
                  >
                    {userInitial(user)}
                  </span>
                  <div className="admin-user-identity">
                    <div className="admin-user-name-row">
                      <span className="admin-user-name">
                        {user.displayName.trim() || user.username}
                      </span>
                      <span
                        className={`admin-tag${user.role === 'admin' ? ' admin-tag-admin' : ''}`}
                      >
                        {user.role === 'admin' ? (
                          <>
                            <ShieldIcon size={10} />
                            管理员
                          </>
                        ) : (
                          '普通用户'
                        )}
                      </span>
                      {isSelf && <span className="admin-tag admin-tag-self">当前账号</span>}
                      {user.disabled && (
                        <span className="admin-tag admin-tag-disabled">已停用</span>
                      )}
                    </div>
                    <span className="admin-user-handle">@{user.username}</span>
                  </div>
                  <div className="admin-user-metrics">
                    <div className="admin-metric">
                      <b>{user.setCount}</b>
                      <span>存储集</span>
                    </div>
                    <div className="admin-metric">
                      <b>{user.occupiedCount}</b>
                      <span>占用仓位</span>
                    </div>
                    <div className="admin-metric">
                      <b>{user.activeSessions}</b>
                      <span>活跃会话</span>
                    </div>
                  </div>
                </div>

                <div className="admin-user-meta">
                  <span
                    title={
                      user.lastLoginAt ? formatFullDateTime(user.lastLoginAt) : '该用户尚未登录'
                    }
                  >
                    <ClockIcon size={12} />
                    最近登录：{user.lastLoginAt ? formatDateTime(user.lastLoginAt) : '从未登录'}
                  </span>
                  <span title={formatFullDateTime(user.createdAt)}>
                    创建于 {formatDateTime(user.createdAt)}
                  </span>
                </div>

                {rowError?.id === user.id && (
                  <div className="admin-row-error" role="alert">
                    {rowError.message}
                  </div>
                )}

                {resetOpen && (
                  <form
                    className="admin-reset-form"
                    onSubmit={(event) => void handleResetSubmit(event, user)}
                    noValidate
                  >
                    <label htmlFor={`admin-reset-${user.id}`}>新密码</label>
                    <input
                      id={`admin-reset-${user.id}`}
                      className={`input${resetError ? ' is-invalid' : ''}`}
                      type="password"
                      value={resetPassword}
                      autoComplete="new-password"
                      autoFocus
                      maxLength={128}
                      placeholder="输入新密码（至少 8 位）"
                      disabled={anyBusy}
                      aria-invalid={resetError ? true : undefined}
                      aria-describedby={
                        resetError ? `admin-reset-error-${user.id}` : undefined
                      }
                      onChange={(event) => {
                        setResetPassword(event.target.value);
                        if (resetError) setResetError(null);
                      }}
                    />
                    <button
                      type="submit"
                      className="btn btn-sm btn-primary"
                      disabled={anyBusy}
                    >
                      {busyType === 'reset' ? '保存中…' : '确认重置'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={closeResetForm}
                      disabled={anyBusy}
                    >
                      取消
                    </button>
                    {resetError && (
                      <span
                        className="admin-reset-error"
                        id={`admin-reset-error-${user.id}`}
                        role="alert"
                      >
                        {resetError}
                      </span>
                    )}
                  </form>
                )}

                {confirmDeleteId === user.id && (
                  <div className="admin-delete-warn" role="alert">
                    <span>
                      再次点击「确认删除？」将永久删除该用户，并同时清除其全部存储集与仓位数据。
                    </span>
                    <button
                      type="button"
                      className="admin-link-btn"
                      onClick={() => setConfirmDeleteId(null)}
                      disabled={anyBusy}
                    >
                      取消
                    </button>
                  </div>
                )}

                <div className="admin-user-actions">
                  <button
                    type="button"
                    className={`btn btn-sm${resetOpen ? ' is-active' : ''}`}
                    onClick={() => openResetForm(user)}
                    disabled={anyBusy}
                    aria-expanded={resetOpen}
                  >
                    <KeyIcon size={13} />
                    {busyType === 'reset' ? '处理中…' : resetOpen ? '取消重置' : '重置密码'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => void handleToggleRole(user)}
                    disabled={roleDisabled}
                    title={roleTitle}
                  >
                    <ShieldIcon size={13} />
                    {busyType === 'role'
                      ? '处理中…'
                      : user.role === 'admin'
                        ? '设为普通用户'
                        : '设为管理员'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => void handleToggleDisabled(user)}
                    disabled={toggleDisabled}
                    title={toggleTitle}
                  >
                    {busyType === 'toggle'
                      ? '处理中…'
                      : user.disabled
                        ? '启用账号'
                        : '停用账号'}
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm${
                      confirmDeleteId === user.id ? ' btn-danger-solid' : ' btn-danger'
                    }`}
                    onClick={() => void handleDeleteClick(user)}
                    disabled={deleteDisabled}
                    title={deleteTitle}
                  >
                    <TrashIcon size={13} />
                    {busyType === 'delete'
                      ? '删除中…'
                      : confirmDeleteId === user.id
                        ? '确认删除？'
                        : '删除'}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );

  const renderActivity = () => (
    <div className="admin-pane">
      <div className="admin-users-toolbar">
        <div className="admin-pane-heading">
          <h3>操作日志</h3>
          <p className="admin-section-note">
            最近 {activity.length} 条全局操作记录（最多显示 100 条）。
          </p>
        </div>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => void loadActivity()}
          disabled={loadingActivity}
        >
          <RefreshIcon size={13} className={loadingActivity ? 'admin-spin' : undefined} />
          刷新日志
        </button>
      </div>

      {activityError && activity.length > 0 && (
        <div className="admin-inline-error" role="alert">
          <span>{activityError}</span>
          <button type="button" className="btn btn-sm" onClick={() => void loadActivity()}>
            重试
          </button>
        </div>
      )}

      {activityError && activity.length === 0 && (
        <div className="admin-error" role="alert">
          <AlertIcon size={18} />
          <p>{activityError}</p>
          <button type="button" className="btn btn-sm" onClick={() => void loadActivity()}>
            重新加载
          </button>
        </div>
      )}

      {loadingActivity && activity.length === 0 && !activityError && (
        <div className="admin-loading" role="status">
          <span className="spinner" aria-hidden="true" />
          正在加载操作日志…
        </div>
      )}

      {!loadingActivity && !activityError && activity.length === 0 && (
        <div className="admin-empty">
          <ActivityIcon size={20} />
          <p>暂无操作记录</p>
          <p className="admin-empty-sub">用户在仓位库中的操作会记录在这里。</p>
        </div>
      )}

      {activity.length > 0 && (
        <ul className="admin-activity-list" aria-label="操作日志">
          {activity.map((item) => (
            <li key={item.id} className="admin-activity-row">
              <time
                className="admin-activity-time"
                dateTime={item.createdAt}
                title={formatFullDateTime(item.createdAt)}
              >
                {formatActivityTime(item.createdAt)}
              </time>
              <div className="admin-activity-main">
                <div className="admin-activity-head">
                  <span
                    className="admin-activity-user"
                    title={item.userId !== null ? `用户 ID：${item.userId}` : '系统用户'}
                  >
                    <UserIcon size={12} />
                    {item.username || '未知用户'}
                  </span>
                  {item.setName && (
                    <span className="admin-activity-set" title={`存储集：${item.setName}`}>
                      <SetsIcon size={12} />
                      {item.setName}
                    </span>
                  )}
                  {item.position !== null && (
                    <span className="admin-activity-pos" title="仓位编号">
                      #{pad2(item.position)}
                    </span>
                  )}
                  <span className="admin-action-tag" data-kind={actionKind(item.action)}>
                    {actionLabel(item.action)}
                  </span>
                </div>
                <p className="admin-activity-summary">{item.summary}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  return (
    <div
      className="modal-backdrop modal-stack admin-backdrop"
      onMouseDown={handleBackdropDown}
      role="presentation"
    >
      <div
        className="modal admin-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="admin-panel-title"
      >
        <div className="modal-head admin-head">
          <div className="admin-head-title">
            <span className="admin-head-icon" aria-hidden="true">
              <ShieldIcon size={18} />
            </span>
            <div>
              <h2 id="admin-panel-title" className="modal-title">
                管理面板
              </h2>
              <p className="modal-sub">用户账号、系统运行状态、数据备份与全局操作日志。</p>
            </div>
          </div>
          <div className="admin-head-actions">
            <button
              type="button"
              className={`btn btn-sm admin-refresh-btn${refreshing ? ' is-loading' : ''}`}
              onClick={() => void loadAllData()}
              disabled={refreshing}
              title="刷新全部数据"
            >
              <RefreshIcon size={14} />
              <span>刷新</span>
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={onClose}
              disabled={closeBlocked}
              aria-label="关闭管理面板"
              title={closeBlocked ? '操作进行中，请稍候' : '关闭管理面板'}
            >
              <CloseIcon size={16} />
            </button>
          </div>
        </div>

        <div className="admin-tabs" role="tablist" aria-label="管理面板分区">
          <button
            type="button"
            role="tab"
            id="admin-tab-overview"
            aria-selected={tab === 'overview'}
            aria-controls="admin-tabpanel"
            className={`admin-tab${tab === 'overview' ? ' is-active' : ''}`}
            onClick={() => setTab('overview')}
          >
            <PanelIcon size={15} />
            系统概览
          </button>
          <button
            type="button"
            role="tab"
            id="admin-tab-users"
            aria-selected={tab === 'users'}
            aria-controls="admin-tabpanel"
            className={`admin-tab${tab === 'users' ? ' is-active' : ''}`}
            onClick={() => setTab('users')}
          >
            <UsersIcon size={15} />
            用户管理
          </button>
          <button
            type="button"
            role="tab"
            id="admin-tab-activity"
            aria-selected={tab === 'activity'}
            aria-controls="admin-tabpanel"
            className={`admin-tab${tab === 'activity' ? ' is-active' : ''}`}
            onClick={() => setTab('activity')}
          >
            <ActivityIcon size={15} />
            操作日志
          </button>
        </div>

        <div
          ref={bodyRef}
          className="admin-body"
          id="admin-tabpanel"
          role="tabpanel"
          aria-labelledby={`admin-tab-${tab}`}
          tabIndex={0}
        >
          {tab === 'overview' && renderOverview()}
          {tab === 'users' && renderUsers()}
          {tab === 'activity' && renderActivity()}
        </div>
      </div>
    </div>
  );
}
