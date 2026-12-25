import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import './styles.css';
import { ApiError, api, setUnauthorizedHandler } from './api';
import type {
  ActivityItem,
  AuthUser,
  BomCommitResponse,
  BootstrapData,
  CategoryDef,
  FieldOptions,
  HistoryState,
  ImportCommitResponse,
  InventoryStats,
  OptionField,
  SearchCommitTarget,
  SearchTarget,
  Slot,
  SlotPayload,
  StatusFilter,
  StorageSet,
  ToastMessage,
} from './types';
import {
  BUILTIN_CATEGORIES,
  normalizeCategories,
} from './data/meta';
import {
  computeStats,
  makeEmptySlot,
  makeEmptySlots,
  pad2,
  slotToPayload,
  suggestSetName,
} from './lib/format';
import { AdminPanelModal } from './components/AdminPanelModal';
import { ApiTokenModal } from './components/ApiTokenModal';
import { BomDeductModal } from './components/BomDeductModal';
import { CategoryManagerModal } from './components/CategoryManagerModal';
import { ChangePasswordModal } from './components/ChangePasswordModal';
import { EditSlotModal } from './components/EditSlotModal';
import { GridCanvas, type CanvasHandle } from './components/GridCanvas';
import { ImportModal } from './components/ImportModal';
import { Inspector } from './components/Inspector';
import { LoginScreen } from './components/LoginScreen';
import { MoveSlotModal } from './components/MoveSlotModal';
import { QuickAddModal } from './components/QuickAddModal';
import { SearchBox } from './components/SearchBox';
import { SetDialog } from './components/SetDialog';
import { SetSwitcher } from './components/SetSwitcher';
import { Toast } from './components/Toast';
import { UserMenu } from './components/UserMenu';
import { WikiPage } from './components/WikiPage';
import {
  BookIcon,
  BrandMark,
  GithubIcon,
  PanelIcon,
  PlusIcon,
  RedoIcon,
  UndoIcon,
  UploadIcon,
} from './components/Icons';
import { GITHUB_REPO_URL, WIKI_URL } from './lib/links';

const ACTIVE_SET_KEY = 'the-ic.activeSetId';
const EMPTY_SLOTS: Slot[] = [];
const OPTION_FIELDS: OptionField[] = ['package', 'voltage', 'tolerance'];
const EMPTY_FIELD_OPTIONS: FieldOptions = { package: [], voltage: [], tolerance: [] };
const EMPTY_HISTORY: HistoryState = {
  canUndo: false,
  canRedo: false,
  undoLabel: null,
  redoLabel: null,
  undoCount: 0,
  redoCount: 0,
};

function normalizeFieldOptions(raw: FieldOptions | undefined): FieldOptions {
  const result: FieldOptions = { package: [], voltage: [], tolerance: [] };
  if (!raw) return result;
  for (const field of OPTION_FIELDS) {
    const list = raw[field];
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (typeof item !== 'string') continue;
      const value = item.trim();
      if (value && !result[field].includes(value)) result[field].push(value);
    }
  }
  return result;
}

function normalizeSlotsBySet(raw: Record<string, Slot[]> | undefined): Record<number, Slot[]> {
  const normalized: Record<number, Slot[]> = {};
  for (const [key, list] of Object.entries(raw ?? {})) {
    normalized[Number(key)] = list;
  }
  return normalized;
}

const isNarrowViewport = (): boolean =>
  typeof window !== 'undefined' && window.matchMedia('(max-width: 1024px)').matches;

const isPhoneViewport = (): boolean =>
  typeof window !== 'undefined' && window.matchMedia('(max-width: 760px)').matches;

function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return '操作失败，请稍后重试';
}

function sortSets(list: StorageSet[]): StorageSet[] {
  return [...list].sort((a, b) => a.order - b.order || a.id - b.id);
}

function isWikiPath(): boolean {
  return (
    typeof window !== 'undefined' && /^\/wiki\/?$/i.test(window.location.pathname)
  );
}

function LoadingScreen({ label = '正在载入存储集与仓位数据…' }: { label?: string }) {
  return (
    <div className="state-screen" role="status">
      <span className="spinner spinner-lg" aria-hidden="true" />
      <p>{label}</p>
    </div>
  );
}

function ErrorScreen({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="state-screen" role="alert">
      <div className="state-icon" aria-hidden="true">
        !
      </div>
      <h2>无法读取仓位数据</h2>
      <p>{message}</p>
      <button type="button" className="btn btn-primary" onClick={onRetry}>
        重新加载
      </button>
    </div>
  );
}

function InventoryApp() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [loginNotice, setLoginNotice] = useState<string | null>(null);
  const [adminOpen, setAdminOpen] = useState(false);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [tokenOpen, setTokenOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [bomOpen, setBomOpen] = useState(false);

  const [sets, setSets] = useState<StorageSet[]>([]);
  const [slotsBySet, setSlotsBySet] = useState<Record<number, Slot[]>>({});
  const [categories, setCategories] = useState<CategoryDef[]>(BUILTIN_CATEGORIES);
  const [categoryManagerOpen, setCategoryManagerOpen] = useState(false);
  const [currentSetId, setCurrentSetId] = useState<number | null>(null);
  const [activity, setActivity] = useState<ActivityItem[]>([]);
  const [activityVersion, setActivityVersion] = useState(0);
  const [history, setHistory] = useState<HistoryState>(EMPTY_HISTORY);
  const [fieldOptions, setFieldOptions] = useState<FieldOptions>(EMPTY_FIELD_OPTIONS);
  const [historyBusy, setHistoryBusy] = useState(false);
  const [movingSet, setMovingSet] = useState(false);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [switching, setSwitching] = useState(false);

  const [selectedPos, setSelectedPos] = useState<number | null>(null);
  const [previewPos, setPreviewPos] = useState<number | null>(null);
  const [panelOpen, setPanelOpen] = useState<boolean>(() => !isNarrowViewport());
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [searching, setSearching] = useState(false);

  const [quickAdd, setQuickAdd] = useState<{ position: number | null; key: number } | null>(null);
  const [editModal, setEditModal] = useState<{ position: number; key: number } | null>(null);
  const [moveModal, setMoveModal] = useState<{ position: number; key: number } | null>(null);
  const [setDialog, setSetDialog] = useState<{ mode: 'create' | 'rename'; key: number } | null>(
    null,
  );
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [setDialogError, setSetDialogError] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const toastIdRef = useRef(0);
  const canvasRef = useRef<CanvasHandle>(null);
  const currentSetIdRef = useRef<number | null>(null);
  const setsRef = useRef<StorageSet[]>([]);
  const switchingTimerRef = useRef<number | null>(null);
  const userRef = useRef<AuthUser | null>(null);
  const loggingOutRef = useRef(false);

  /* ----------------------------- 派生数据 ----------------------------- */

  const counts = useMemo<Record<number, number>>(() => {
    const result: Record<number, number> = {};
    for (const set of sets) {
      const list = slotsBySet[set.id] ?? [];
      result[set.id] = list.reduce((sum, slot) => sum + (slot.occupied ? 1 : 0), 0);
    }
    return result;
  }, [sets, slotsBySet]);

  const setsWithCounts = useMemo<StorageSet[]>(
    () => sets.map((set) => ({ ...set, occupied: counts[set.id] ?? set.occupied })),
    [sets, counts],
  );
  setsRef.current = setsWithCounts;
  currentSetIdRef.current = currentSetId;

  const currentSet = useMemo(
    () => setsWithCounts.find((set) => set.id === currentSetId) ?? null,
    [setsWithCounts, currentSetId],
  );
  const currentSlots = currentSetId !== null ? slotsBySet[currentSetId] ?? EMPTY_SLOTS : EMPTY_SLOTS;
  const stats = useMemo<InventoryStats>(
    () => computeStats(currentSlots, categories),
    [currentSlots, categories],
  );
  const categoryUsage = useMemo<Record<string, number>>(() => {
    const counts: Record<string, number> = {};
    for (const list of Object.values(slotsBySet)) {
      for (const slot of list) {
        if (!slot.occupied || !slot.category) continue;
        counts[slot.category] = (counts[slot.category] ?? 0) + 1;
      }
    }
    return counts;
  }, [slotsBySet]);
  const selectedSlot = useMemo(
    () => (selectedPos !== null ? currentSlots.find((slot) => slot.position === selectedPos) ?? null : null),
    [currentSlots, selectedPos],
  );
  const editTargetSlot = useMemo(
    () => (editModal ? currentSlots.find((slot) => slot.position === editModal.position) ?? null : null),
    [currentSlots, editModal],
  );
  const moveSourceSlot = useMemo(
    () => (moveModal ? currentSlots.find((slot) => slot.position === moveModal.position) ?? null : null),
    [currentSlots, moveModal],
  );

  /* ----------------------------- Toast ----------------------------- */

  const showToast = useCallback(
    (input: string | Omit<ToastMessage, 'id'>, tone: ToastMessage['tone'] = 'default') => {
      toastIdRef.current += 1;
      const next: ToastMessage =
        typeof input === 'string'
          ? { id: toastIdRef.current, message: input, tone }
          : { id: toastIdRef.current, ...input };
      setToast(next);
    },
    [],
  );

  const dismissToast = useCallback(() => setToast(null), []);
  const refreshActivity = useCallback(() => setActivityVersion((value) => value + 1), []);

  /* ----------------------------- 认证与账号 ----------------------------- */

  const resetInventoryState = useCallback(() => {
    if (switchingTimerRef.current !== null) {
      window.clearTimeout(switchingTimerRef.current);
      switchingTimerRef.current = null;
    }
    setsRef.current = [];
    currentSetIdRef.current = null;
    setSets([]);
    setSlotsBySet({});
    setCategories(BUILTIN_CATEGORIES);
    setCategoryManagerOpen(false);
    setCurrentSetId(null);
    setActivity([]);
    setHistory(EMPTY_HISTORY);
    setFieldOptions(EMPTY_FIELD_OPTIONS);
    setHistoryBusy(false);
    setMovingSet(false);
    setLoading(true);
    setLoadError(null);
    setSwitching(false);
    setSelectedPos(null);
    setPreviewPos(null);
    setPanelOpen(!isNarrowViewport());
    setStatusFilter('all');
    setSearching(false);
    setQuickAdd(null);
    setEditModal(null);
    setMoveModal(null);
    setSetDialog(null);
    setSubmitting(false);
    setFormError(null);
    setSetDialogError(null);
    setAdminOpen(false);
    setChangePasswordOpen(false);
    setTokenOpen(false);
    setImportOpen(false);
    setToast(null);
  }, []);

  const handleUnauthorized = useCallback(() => {
    if (loggingOutRef.current) return;
    if (!userRef.current) return;
    userRef.current = null;
    setLoginNotice('登录状态已过期，请重新登录');
    resetInventoryState();
    setUser(null);
  }, [resetInventoryState]);

  useEffect(() => {
    setUnauthorizedHandler(handleUnauthorized);
    return () => setUnauthorizedHandler(null);
  }, [handleUnauthorized]);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  useEffect(() => {
    let cancelled = false;
    api
      .authMe()
      .then(({ user: me }) => {
        if (cancelled) return;
        userRef.current = me;
        setUser(me);
        setAuthChecking(false);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        userRef.current = null;
        setUser(null);
        setAuthChecking(false);
        if (!(error instanceof ApiError && error.status === 401)) {
          setLoginNotice(
            error instanceof ApiError && error.status === 0
              ? '无法连接到服务，请确认后端已启动后重试'
              : `无法验证登录状态：${getErrorMessage(error)}`,
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleLogin = useCallback(
    (nextUser: AuthUser) => {
      resetInventoryState();
      setLoginNotice(null);
      userRef.current = nextUser;
      setUser(nextUser);
    },
    [resetInventoryState],
  );

  const handleLogout = useCallback(async () => {
    if (loggingOutRef.current) return;
    loggingOutRef.current = true;
    try {
      await api.logout();
    } catch {
      /* 退出接口失败时也照常清理本地登录状态 */
    } finally {
      loggingOutRef.current = false;
    }
    userRef.current = null;
    setLoginNotice(null);
    resetInventoryState();
    setUser(null);
  }, [resetInventoryState]);

  const handlePasswordChanged = useCallback(() => {
    setChangePasswordOpen(false);
    showToast('密码已修改', 'success');
  }, [showToast]);

  /* ----------------------------- 初始载入与活动日志 ----------------------------- */

  const loadAll = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await api.bootstrap();
      if (!data.sets || data.sets.length === 0) {
        throw new Error('没有可用的存储集');
      }
      const normalized = normalizeSlotsBySet(data.slotsBySet);

      let storedId: number | null = null;
      try {
        const raw = window.localStorage.getItem(ACTIVE_SET_KEY);
        if (raw) storedId = Number(raw);
      } catch {
        storedId = null;
      }
      const sorted = sortSets(data.sets);
      const active = sorted.find((set) => set.id === storedId) ?? sorted[0];

      setSets(sorted);
      setSlotsBySet(normalized);
      setCategories(normalizeCategories(data.categories));
      setFieldOptions(normalizeFieldOptions(data.fieldOptions));
      setHistory(data.history ?? EMPTY_HISTORY);
      currentSetIdRef.current = active.id;
      setCurrentSetId(active.id);
      setSelectedPos(null);
      setPreviewPos(null);
      setEditModal(null);
      setMoveModal(null);
      setStatusFilter('all');
      setActivity([]);
      setActivityVersion((value) => value + 1);
      setLoading(false);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        return;
      }
      setLoadError(getErrorMessage(error));
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    void loadAll();
  }, [user, loadAll]);

  useEffect(() => {
    if (!user || loading || loadError || currentSetId === null) return;
    let cancelled = false;
    api
      .listActivity(currentSetId, 6)
      .then((list) => {
        if (!cancelled) setActivity(list);
      })
      .catch(() => {
        if (!cancelled) setActivity([]);
      });
    return () => {
      cancelled = true;
    };
  }, [currentSetId, activityVersion, loading, loadError, user]);

  /* ----------------------------- 存储集切换与管理 ----------------------------- */

  const showSwitching = useCallback(() => {
    if (switchingTimerRef.current !== null) window.clearTimeout(switchingTimerRef.current);
    setSwitching(true);
    switchingTimerRef.current = window.setTimeout(() => {
      setSwitching(false);
      switchingTimerRef.current = null;
    }, 320);
  }, []);

  useEffect(
    () => () => {
      if (switchingTimerRef.current !== null) window.clearTimeout(switchingTimerRef.current);
    },
    [],
  );

  const switchSet = useCallback((setId: number, options: { fit?: boolean } = {}) => {
    const { fit = true } = options;
    if (currentSetIdRef.current === setId) return;
    if (!setsRef.current.some((set) => set.id === setId)) return;

    currentSetIdRef.current = setId;
    setCurrentSetId(setId);
    setSelectedPos(null);
    setPreviewPos(null);
    setEditModal(null);
    setMoveModal(null);
    setFormError(null);
    setStatusFilter('all');
    setActivity([]);
    try {
      window.localStorage.setItem(ACTIVE_SET_KEY, String(setId));
    } catch {
      /* localStorage 不可用时忽略 */
    }
    if (fit) {
      showSwitching();
      canvasRef.current?.fit(false);
    }
  }, [showSwitching]);

  const handleSetSwitch = useCallback(
    (setId: number) => switchSet(setId, { fit: true }),
    [switchSet],
  );

  const openCreateSet = useCallback(() => {
    setSetDialogError(null);
    setFormError(null);
    setSubmitting(false);
    setSetDialog({ mode: 'create', key: Date.now() });
  }, []);

  const openRenameSet = useCallback(() => {
    setSetDialogError(null);
    setFormError(null);
    setSubmitting(false);
    setSetDialog({ mode: 'rename', key: Date.now() });
  }, []);

  const closeSetDialog = useCallback(() => {
    if (submitting) return;
    setSetDialog(null);
    setSetDialogError(null);
  }, [submitting]);

  const handleSetDialogSubmit = useCallback(
    async (name: string, note: string) => {
      if (!setDialog) return;
      setSubmitting(true);
      setSetDialogError(null);
      try {
        if (setDialog.mode === 'create') {
          const { set: created, history: nextHistory } = await api.createSet(name, note);
          setSets((previous) => sortSets([...previous, created]));
          setSlotsBySet((previous) => ({ ...previous, [created.id]: makeEmptySlots(created.total) }));
          setHistory(nextHistory);
          setSetDialog(null);
          currentSetIdRef.current = created.id;
          setCurrentSetId(created.id);
          setSelectedPos(null);
          setPreviewPos(null);
          setEditModal(null);
          setMoveModal(null);
          setStatusFilter('all');
          setActivity([]);
          try {
            window.localStorage.setItem(ACTIVE_SET_KEY, String(created.id));
          } catch {
            /* ignore */
          }
          canvasRef.current?.fit(false);
          showToast(`已创建并切换到存储集「${created.name}」`, 'success');
        } else if (currentSetId !== null) {
          const { set: updated, history: nextHistory } = await api.updateSet(currentSetId, {
            name,
            note,
          });
          setSets((previous) =>
            sortSets(previous.map((set) => (set.id === updated.id ? updated : set))),
          );
          setHistory(nextHistory);
          setSetDialog(null);
          refreshActivity();
          showToast(`存储集已保存为「${updated.name}」`, 'success');
        }
      } catch (error) {
        setSetDialogError(getErrorMessage(error));
      } finally {
        setSubmitting(false);
      }
    },
    [setDialog, currentSetId, refreshActivity, showToast],
  );

  const handleSetDelete = useCallback(async () => {
    if (!setDialog || setDialog.mode !== 'rename' || currentSetId === null) return;
    setSubmitting(true);
    setSetDialogError(null);
    try {
      const { removed, history: nextHistory } = await api.deleteSet(currentSetId);
      const remaining = sortSets(setsRef.current.filter((set) => set.id !== removed.id));
      if (remaining.length === 0) {
        throw new Error('至少需要保留一个存储集');
      }
      setsRef.current = remaining;
      setSets(remaining);
      setSlotsBySet((previous) => {
        const next = { ...previous };
        delete next[removed.id];
        return next;
      });
      setHistory(nextHistory);
      setSetDialog(null);
      switchSet(remaining[0].id, { fit: true });
      showToast(`已删除空存储集「${removed.name}」`, 'default');
    } catch (error) {
      setSetDialogError(getErrorMessage(error));
    } finally {
      setSubmitting(false);
    }
  }, [setDialog, currentSetId, switchSet, showToast]);

  const handleMoveSet = useCallback(
    async (setId: number, direction: 'up' | 'down') => {
      if (movingSet) return;
      setMovingSet(true);
      try {
        const { sets: updatedSets, history: nextHistory } = await api.moveSet(setId, direction);
        const sorted = sortSets(updatedSets);
        setsRef.current = sorted;
        setSets(sorted);
        setHistory(nextHistory);
      } catch (error) {
        showToast(getErrorMessage(error), 'warn');
      } finally {
        setMovingSet(false);
      }
    },
    [movingSet, showToast],
  );

  /* ----------------------------- 仓位更新 ----------------------------- */

  const updateSlotInSet = useCallback((setId: number, updated: Slot) => {
    setSlotsBySet((previous) => {
      const list = previous[setId];
      if (!list) return previous;
      return {
        ...previous,
        [setId]: list.map((slot) => (slot.position === updated.position ? updated : slot)),
      };
    });
  }, []);

  const rememberFieldOptions = useCallback((payload: SlotPayload) => {
    setFieldOptions((previous) => {
      let next: FieldOptions | null = null;
      for (const field of OPTION_FIELDS) {
        const value = payload[field].trim();
        if (!value || previous[field].includes(value)) continue;
        if (!next) next = normalizeFieldOptions(previous);
        next[field].push(value);
      }
      return next ?? previous;
    });
  }, []);

  /* ----------------------------- 元器件类型管理 ----------------------------- */

  const openCategoryManager = useCallback(() => setCategoryManagerOpen(true), []);
  const closeCategoryManager = useCallback(() => setCategoryManagerOpen(false), []);

  const handleCreateCategory = useCallback(
    async (label: string, icon: string) => {
      const { category, categories: nextCategories } = await api.createCategory(label, icon);
      setCategories(normalizeCategories(nextCategories));
      showToast(`已新增类型「${category.label}」`, 'success');
    },
    [showToast],
  );

  const handleUpdateCategoryIcon = useCallback(
    async (key: string, icon: string) => {
      const { category, categories: nextCategories } = await api.updateCategory(key, { icon });
      setCategories(normalizeCategories(nextCategories));
      showToast(`已更新「${category.label}」的图标`, 'success');
    },
    [showToast],
  );

  const handleDeleteCategory = useCallback(
    async (key: string) => {
      const { removed, categories: nextCategories } = await api.deleteCategory(key);
      setCategories(normalizeCategories(nextCategories));
      showToast(`已删除类型「${removed.label}」`, 'default');
    },
    [showToast],
  );

  const openQuickAdd = useCallback((position: number | null) => {
    setFormError(null);
    setSubmitting(false);
    setQuickAdd({ position, key: Date.now() });
  }, []);

  const closeQuickAdd = useCallback(() => {
    if (submitting) return;
    setQuickAdd(null);
    setFormError(null);
  }, [submitting]);

  const handleCellSelect = useCallback((slot: Slot) => {
    setPreviewPos(null);
    setFormError(null);
    setSelectedPos(slot.position);
    setPanelOpen(true);
    if (!slot.occupied) {
      setSubmitting(false);
      setQuickAdd({ position: slot.position, key: Date.now() });
    }
  }, []);

  const handleCanvasSelect = useCallback(
    (slot: Slot | null) => {
      if (!slot) {
        setSelectedPos(null);
        setPreviewPos(null);
        setFormError(null);
        if (isNarrowViewport()) setPanelOpen(false);
        return;
      }
      handleCellSelect(slot);
    },
    [handleCellSelect],
  );

  const openEditSlot = useCallback((slot: Slot) => {
    if (!slot.occupied) return;
    setPreviewPos(null);
    setFormError(null);
    setSubmitting(false);
    setSelectedPos(slot.position);
    setEditModal({ position: slot.position, key: Date.now() });
  }, []);

  const handleCellEdit = useCallback(
    (slot: Slot) => {
      openEditSlot(slot);
    },
    [openEditSlot],
  );

  const handleStartEdit = useCallback(() => {
    if (!selectedSlot || !selectedSlot.occupied) return;
    openEditSlot(selectedSlot);
  }, [selectedSlot, openEditSlot]);

  const closeEditModal = useCallback(() => {
    if (submitting) return;
    setEditModal(null);
    setFormError(null);
  }, [submitting]);

  const handleInspectorDeselect = useCallback(() => {
    setSelectedPos(null);
    setFormError(null);
    if (isNarrowViewport()) setPanelOpen(false);
  }, []);

  const handleClosePanel = useCallback(() => setPanelOpen(false), []);
  const togglePanel = useCallback(() => setPanelOpen((value) => !value), []);

  const handleQuickAddSubmit = useCallback(
    async (position: number, payload: SlotPayload) => {
      if (currentSetId === null) return;
      const setId = currentSetId;
      setSubmitting(true);
      setFormError(null);
      try {
        const { slot: created, history: nextHistory } = await api.createSlot(
          setId,
          position,
          payload,
        );
        setHistory(nextHistory);
        rememberFieldOptions(payload);
        updateSlotInSet(setId, created);
        setQuickAdd(null);
        setSelectedPos(position);
        setPreviewPos(null);
        setEditModal(null);
        setMoveModal(null);
        const narrow = isNarrowViewport();
        setPanelOpen(!narrow);
        refreshActivity();
        showToast(`仓位 #${pad2(position)} 已入库 · ${created.name}`, 'success');
        canvasRef.current?.focusPosition(position, {
          minZoom: 1.05,
          centerYRatio: narrow ? 0.52 : 0.54,
          reveal: 'smart',
        });
      } catch (error) {
        setFormError(getErrorMessage(error));
      } finally {
        setSubmitting(false);
      }
    },
    [currentSetId, refreshActivity, rememberFieldOptions, showToast, updateSlotInSet],
  );

  const handleSaveEdit = useCallback(
    async (payload: SlotPayload) => {
      if (currentSetId === null || !editModal) return;
      const setId = currentSetId;
      const position = editModal.position;
      setSubmitting(true);
      setFormError(null);
      try {
        const { slot: updated, history: nextHistory } = await api.updateSlot(
          setId,
          position,
          payload,
        );
        setHistory(nextHistory);
        rememberFieldOptions(payload);
        updateSlotInSet(setId, updated);
        setEditModal(null);
        refreshActivity();
        showToast(`仓位 #${pad2(position)} 已保存`, 'success');
      } catch (error) {
        setFormError(getErrorMessage(error));
      } finally {
        setSubmitting(false);
      }
    },
    [currentSetId, editModal, refreshActivity, rememberFieldOptions, showToast, updateSlotInSet],
  );

  const handleDeleteSlot = useCallback(async () => {
    if (currentSetId === null || !selectedSlot || !selectedSlot.occupied) return;
    const setId = currentSetId;
    const position = selectedSlot.position;
    setSubmitting(true);
    setFormError(null);
    try {
      const { removed, history: nextHistory } = await api.deleteSlot(setId, position);
      setHistory(nextHistory);
      updateSlotInSet(setId, makeEmptySlot(position));
      setEditModal(null);
      setMoveModal(null);
      refreshActivity();

      const restorePayload = slotToPayload(removed);
      showToast({
        message: `已清空仓位 #${pad2(position)} · ${removed.name}`,
        tone: 'default',
        actionLabel: '撤销',
        duration: 7000,
        onAction: () => {
          void (async () => {
            try {
              const { slot: restored, history: undoHistory } = await api.createSlot(
                setId,
                position,
                restorePayload,
              );
              setHistory(undoHistory);
              rememberFieldOptions(restorePayload);
              updateSlotInSet(setId, restored);
              refreshActivity();
              if (currentSetIdRef.current === setId) {
                setSelectedPos(position);
                setEditModal(null);
                setMoveModal(null);
                setPanelOpen(!isNarrowViewport());
                canvasRef.current?.focusPosition(position, {
                  minZoom: 1.05,
                  centerYRatio: 0.52,
                  reveal: 'smart',
                });
              }
              showToast(`已恢复仓位 #${pad2(position)} · ${restored.name}`, 'success');
            } catch (error) {
              showToast(getErrorMessage(error), 'error');
            }
          })();
        },
      });
    } catch (error) {
      const message = getErrorMessage(error);
      setFormError(message);
      showToast(message, 'error');
    } finally {
      setSubmitting(false);
    }
  }, [currentSetId, selectedSlot, refreshActivity, rememberFieldOptions, showToast, updateSlotInSet]);

  const openMoveSlot = useCallback(() => {
    if (!selectedSlot || !selectedSlot.occupied) return;
    setFormError(null);
    setSubmitting(false);
    setMoveModal({ position: selectedSlot.position, key: Date.now() });
  }, [selectedSlot]);

  const closeMoveModal = useCallback(() => {
    if (submitting) return;
    setMoveModal(null);
    setFormError(null);
  }, [submitting]);

  const handleMoveSubmit = useCallback(
    async (targetPosition: number) => {
      if (currentSetId === null || !moveModal) return;
      const setId = currentSetId;
      const sourcePosition = moveModal.position;
      setSubmitting(true);
      setFormError(null);
      try {
        const { from, to, slot: moved, history: nextHistory } = await api.moveSlot(
          setId,
          sourcePosition,
          targetPosition,
        );
        setHistory(nextHistory);
        setSlotsBySet((previous) => {
          const list = previous[setId];
          if (!list) return previous;
          return {
            ...previous,
            [setId]: list.map((slot) =>
              slot.position === from
                ? makeEmptySlot(from)
                : slot.position === to
                  ? moved
                  : slot,
            ),
          };
        });
        setMoveModal(null);
        setSelectedPos(to);
        setPreviewPos(null);
        const narrow = isNarrowViewport();
        setPanelOpen(!narrow);
        refreshActivity();
        showToast(`已将 #${pad2(from)} 迁移到 #${pad2(to)} · ${moved.name}`, 'success');
        canvasRef.current?.focusPosition(to, {
          minZoom: 1.05,
          centerYRatio: narrow ? 0.52 : 0.54,
          reveal: 'smart',
        });
      } catch (error) {
        setFormError(getErrorMessage(error));
      } finally {
        setSubmitting(false);
      }
    },
    [currentSetId, moveModal, refreshActivity, showToast],
  );

  /* ----------------------------- 操作回撤 ----------------------------- */

  const applyRestoredState = useCallback(
    (payload: BootstrapData & { activeSetId: number | null }) => {
      const normalized = normalizeSlotsBySet(payload.slotsBySet);
      const sorted = sortSets(payload.sets);
      if (sorted.length === 0) return;

      const previousSetId = currentSetIdRef.current;
      const preferredSetId = payload.activeSetId;
      const targetSet =
        (preferredSetId !== null
          ? sorted.find((set) => set.id === preferredSetId)
          : undefined) ??
        (previousSetId !== null
          ? sorted.find((set) => set.id === previousSetId)
          : undefined) ??
        sorted[0];
      const setChanged = targetSet.id !== previousSetId;

      setsRef.current = sorted;
      currentSetIdRef.current = targetSet.id;
      setSets(sorted);
      setSlotsBySet(normalized);
      if (payload.categories) setCategories(normalizeCategories(payload.categories));
      if (payload.fieldOptions) {
        setFieldOptions(normalizeFieldOptions(payload.fieldOptions));
      }
      setHistory(payload.history ?? EMPTY_HISTORY);
      setCurrentSetId(targetSet.id);
      setEditModal(null);
      setMoveModal(null);
      setFormError(null);
      setPreviewPos(null);
      if (setChanged) {
        setSelectedPos(null);
        setStatusFilter('all');
        setActivity([]);
        canvasRef.current?.fit(false);
      }
      try {
        window.localStorage.setItem(ACTIVE_SET_KEY, String(targetSet.id));
      } catch {
        /* ignore */
      }
      setActivityVersion((value) => value + 1);
    },
    [],
  );

  const handleImported = useCallback(
    (payload: ImportCommitResponse) => {
      applyRestoredState(payload);
      setImportOpen(false);
    },
    [applyRestoredState],
  );

  const handleDeducted = useCallback(
    (payload: BomCommitResponse) => {
      applyRestoredState(payload);
      setBomOpen(false);
    },
    [applyRestoredState],
  );

  const runHistory = useCallback(
    async (action: 'undo' | 'redo') => {
      if (
        historyBusy ||
        submitting ||
        editModal ||
        moveModal ||
        quickAdd ||
        setDialog ||
        categoryManagerOpen ||
        adminOpen ||
        changePasswordOpen ||
        tokenOpen ||
        importOpen ||
        bomOpen ||
        loading ||
        loadError
      ) {
        return;
      }
      if (action === 'undo' ? !history.canUndo : !history.canRedo) return;

      setHistoryBusy(true);
      try {
        const payload = action === 'undo' ? await api.undo() : await api.redo();
        applyRestoredState(payload);
        showToast(
          `${action === 'undo' ? '已撤销' : '已重做'}：${payload.label}`,
          action === 'undo' ? 'default' : 'success',
        );
      } catch (error) {
        showToast(getErrorMessage(error), 'error');
      } finally {
        setHistoryBusy(false);
      }
    },
    [
      historyBusy,
      submitting,
      editModal,
      moveModal,
      quickAdd,
      setDialog,
      categoryManagerOpen,
      adminOpen,
      changePasswordOpen,
      tokenOpen,
      importOpen,
      bomOpen,
      loading,
      loadError,
      history.canUndo,
      history.canRedo,
      applyRestoredState,
      showToast,
    ],
  );

  const handleUndo = useCallback(() => {
    void runHistory('undo');
  }, [runHistory]);

  const handleRedo = useCallback(() => {
    void runHistory('redo');
  }, [runHistory]);

  /* ----------------------------- 搜索联动 ----------------------------- */

  const handleSearchPreview = useCallback(
    (target: SearchTarget | null) => {
      if (!target) {
        setPreviewPos(null);
        return;
      }
      if (target.setId !== currentSetIdRef.current) {
        switchSet(target.setId, { fit: false });
      }
      setPreviewPos(target.position);
      const phone = isPhoneViewport();
      canvasRef.current?.focusPosition(target.position, {
        minZoom: 1.22,
        centerYRatio: phone ? 0.68 : 0.58,
      });
    },
    [switchSet],
  );

  const handleSearchCommit = useCallback(
    (target: SearchCommitTarget) => {
      setPreviewPos(null);
      setFormError(null);
      setEditModal(null);
      setMoveModal(null);
      if (target.setId !== currentSetIdRef.current) {
        switchSet(target.setId, { fit: false });
      }
      setSelectedPos(target.slot.position);
      const narrow = isNarrowViewport();
      setPanelOpen(!narrow);
      canvasRef.current?.focusPosition(target.slot.position, {
        minZoom: 1.22,
        centerYRatio: narrow ? 0.56 : 0.52,
        reveal: 'smart',
      });
    },
    [switchSet],
  );

  /* ----------------------------- 全局快捷键与窗口变化 ----------------------------- */

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      if (
        quickAdd ||
        editModal ||
        moveModal ||
        setDialog ||
        categoryManagerOpen ||
        adminOpen ||
        changePasswordOpen ||
        tokenOpen ||
        importOpen ||
        bomOpen ||
        loading ||
        loadError
      ) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.key.toLowerCase() === 'n') {
        if (stats.empty === 0) {
          showToast('当前存储集已满，请先清空仓位或切换存储集', 'warn');
          return;
        }
        event.preventDefault();
        openQuickAdd(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    quickAdd,
    editModal,
    moveModal,
    setDialog,
    categoryManagerOpen,
    adminOpen,
    changePasswordOpen,
    tokenOpen,
    importOpen,
    bomOpen,
    loading,
    loadError,
    stats.empty,
    openQuickAdd,
    showToast,
  ]);

  useEffect(() => {
    if (!(typeof window !== 'undefined')) return;
    const handleHistoryKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (
        quickAdd ||
        editModal ||
        moveModal ||
        setDialog ||
        categoryManagerOpen ||
        adminOpen ||
        changePasswordOpen ||
        tokenOpen ||
        importOpen ||
        bomOpen ||
        loading ||
        loadError ||
        submitting ||
        historyBusy
      ) {
        return;
      }
      const key = event.key.toLowerCase();
      if (key === 'z') {
        event.preventDefault();
        if (event.shiftKey) {
          if (history.canRedo) void runHistory('redo');
        } else if (history.canUndo) {
          void runHistory('undo');
        }
      } else if (key === 'y' && !event.shiftKey) {
        event.preventDefault();
        if (history.canRedo) void runHistory('redo');
      }
    };
    window.addEventListener('keydown', handleHistoryKey);
    return () => window.removeEventListener('keydown', handleHistoryKey);
  }, [
    quickAdd,
    editModal,
    moveModal,
    setDialog,
    categoryManagerOpen,
    adminOpen,
    changePasswordOpen,
    tokenOpen,
    importOpen,
    bomOpen,
    loading,
    loadError,
    submitting,
    historyBusy,
    history.canUndo,
    history.canRedo,
    runHistory,
  ]);

  useEffect(() => {
    const media = window.matchMedia('(max-width: 1024px)');
    const handleChange = (event: MediaQueryListEvent) => {
      if (!event.matches) setPanelOpen(true);
    };
    media.addEventListener('change', handleChange);
    return () => media.removeEventListener('change', handleChange);
  }, []);

  /* ----------------------------- 渲染 ----------------------------- */

  const headerSetName = currentSet?.name ?? '';
  const historyLocked =
    loading ||
    Boolean(loadError) ||
    submitting ||
    historyBusy ||
    quickAdd !== null ||
    editModal !== null ||
    moveModal !== null ||
    setDialog !== null ||
    categoryManagerOpen ||
    adminOpen ||
    changePasswordOpen ||
    tokenOpen ||
    importOpen ||
    bomOpen;
  const undoDisabled = historyLocked || !history.canUndo;
  const redoDisabled = historyLocked || !history.canRedo;

  if (authChecking) {
    return (
      <div className="app">
        <LoadingScreen label="正在验证登录状态…" />
      </div>
    );
  }

  if (!user) {
    return <LoginScreen onLogin={handleLogin} notice={loginNotice} />;
  }

  return (
    <div className="app">
      <header className="header">
        <div className="brand" aria-label="THE IC 10 × 10 元器件仓位库">
          <span className="brand-mark" aria-hidden="true">
            <BrandMark size={16} />
          </span>
          <span className="brand-text">
            <span className="brand-name">THE IC</span>
            <span className="brand-sub">10 × 10 元器件仓位库</span>
          </span>
        </div>

        <SetSwitcher
          sets={setsWithCounts}
          currentSetId={currentSetId}
          counts={counts}
          disabled={loading || Boolean(loadError) || setsWithCounts.length === 0}
          moving={movingSet}
          onSwitch={handleSetSwitch}
          onMove={handleMoveSet}
          onCreate={openCreateSet}
          onRename={openRenameSet}
        />

        <div className="header-center">
          <SearchBox
            sets={setsWithCounts}
            currentSetId={currentSetId}
            currentSetName={headerSetName}
            slotsBySet={slotsBySet}
            categories={categories}
            suspended={
              loading ||
              quickAdd !== null ||
              editModal !== null ||
              moveModal !== null ||
              setDialog !== null ||
              categoryManagerOpen ||
              adminOpen ||
              changePasswordOpen ||
              tokenOpen ||
              importOpen ||
              bomOpen
            }
            onPreview={handleSearchPreview}
            onCommit={handleSearchCommit}
            onSearchingChange={setSearching}
          />
        </div>

        <div className="header-right">
          <div className="occ-mini" title="当前存储集已用仓位">
            <span className="occ-mini-label">已用</span>
            <span className="occ-bar" aria-hidden="true">
              <i style={{ width: `${loading ? 0 : stats.occupied}%` }} />
            </span>
            <span className="occ-num">
              {loading ? '—' : stats.occupied}
              <small>/{stats.total || 100}</small>
            </span>
          </div>
          <div className="history-group" role="group" aria-label="操作回撤">
            <button
              type="button"
              className="history-btn"
              onClick={handleUndo}
              disabled={undoDisabled}
              aria-label={history.canUndo ? `撤销：${history.undoLabel}` : '撤销（没有可撤销的操作）'}
              title={
                history.canUndo
                  ? `撤销：${history.undoLabel}（Ctrl+Z）`
                  : '没有可撤销的操作'
              }
            >
              <UndoIcon size={16} />
            </button>
            <button
              type="button"
              className="history-btn"
              onClick={handleRedo}
              disabled={redoDisabled}
              aria-label={history.canRedo ? `重做：${history.redoLabel}` : '重做（没有可重做的操作）'}
              title={
                history.canRedo
                  ? `重做：${history.redoLabel}（Ctrl+Shift+Z / Ctrl+Y）`
                  : '没有可重做的操作'
              }
            >
              <RedoIcon size={16} />
            </button>
          </div>
          <button
            type="button"
            className="btn btn-primary btn-quick-add"
            onClick={() => openQuickAdd(null)}
            disabled={loading || Boolean(loadError) || !currentSet || stats.empty === 0}
            title={
              !loading && currentSet && stats.empty === 0
                ? '当前存储集已满'
                : '快速入库一个新元器件 (N)'
            }
          >
            <PlusIcon size={14} />
            <span className="btn-label-full">快速入库</span>
            <span className="btn-label-short">入库</span>
          </button>
          <button
            type="button"
            className="btn btn-ghost header-import-btn"
            onClick={() => setImportOpen(true)}
            disabled={loading || Boolean(loadError) || !currentSet}
            aria-label="导入元器件数据"
            title="从 .xlsx / .csv 导入仓位数据"
          >
            <UploadIcon size={15} />
            <span className="header-import-label">导入</span>
          </button>
          <button
            type="button"
            className="btn btn-ghost header-bom-btn"
            onClick={() => setBomOpen(true)}
            disabled={loading || Boolean(loadError) || !currentSet}
            aria-label="BOM 扣减库存"
            title="上传 BOM 文件并按用量扣减库存"
          >
            <UploadIcon size={15} />
            <span className="header-bom-label">BOM</span>
          </button>
          <a
            className="btn btn-ghost header-wiki-btn"
            href={WIKI_URL}
            target="_blank"
            rel="noreferrer"
            aria-label="打开 Wiki 使用文档"
            title="使用文档 Wiki"
          >
            <BookIcon size={15} />
            <span className="header-wiki-label">Wiki</span>
          </a>
          <a
            className="icon-btn header-icon-btn"
            href={GITHUB_REPO_URL}
            target="_blank"
            rel="noreferrer"
            aria-label="跳转到 GitHub 仓库"
            title="GitHub 仓库"
          >
            <GithubIcon size={17} />
          </a>
          <button
            type="button"
            className="btn btn-ghost icon-btn header-panel-toggle"
            onClick={togglePanel}
            aria-label="打开或关闭仓位面板"
            aria-pressed={panelOpen}
            title="仓位面板"
          >
            <PanelIcon size={18} />
          </button>
          <UserMenu
            user={user}
            onChangePassword={() => setChangePasswordOpen(true)}
            onOpenTokens={() => setTokenOpen(true)}
            onOpenAdmin={() => setAdminOpen(true)}
            onLogout={() => void handleLogout()}
          />
        </div>
      </header>

      <main className="main">
        {loading ? (
          <LoadingScreen />
        ) : loadError ? (
          <ErrorScreen message={loadError} onRetry={() => void loadAll()} />
        ) : currentSet ? (
          <>
            <Inspector
              open={panelOpen}
              currentSet={currentSet}
              selectedSlot={selectedSlot}
              categories={categories}
              submitting={submitting}
              activity={activity}
              history={history}
              historyBusy={historyBusy || historyLocked}
              stats={stats}
              statusFilter={statusFilter}
              onFilterChange={setStatusFilter}
              onUndo={handleUndo}
              onRedo={handleRedo}
              onEdit={handleStartEdit}
              onDelete={handleDeleteSlot}
              onMove={openMoveSlot}
              onQuickAdd={(position) => openQuickAdd(position)}
              onManageCategories={openCategoryManager}
              onDeselect={handleInspectorDeselect}
              onClosePanel={handleClosePanel}
            />
            <button
              type="button"
              className={`inspector-backdrop${panelOpen ? ' is-open' : ''}`}
              aria-label="关闭仓位面板"
              tabIndex={-1}
              onClick={handleClosePanel}
            />
            <GridCanvas
              ref={canvasRef}
              slots={currentSlots}
              categories={categories}
              selectedPos={selectedPos}
              previewPos={previewPos}
              statusFilter={statusFilter}
              searching={searching}
              suspended={
                quickAdd !== null ||
                editModal !== null ||
                moveModal !== null ||
                setDialog !== null ||
                categoryManagerOpen ||
                adminOpen ||
                changePasswordOpen ||
                tokenOpen ||
                importOpen ||
                bomOpen
              }
              busy={switching}
              onSelect={handleCanvasSelect}
              onEditRequest={handleCellEdit}
              onFilterChange={setStatusFilter}
            />
          </>
        ) : null}
      </main>

      {quickAdd && currentSet && (
        <QuickAddModal
          key={quickAdd.key}
          slots={currentSlots}
          categories={categories}
          fieldOptions={fieldOptions}
          currentSetName={currentSet.name}
          initialPosition={quickAdd.position}
          submitting={submitting}
          error={formError}
          onSubmit={handleQuickAddSubmit}
          onClearError={() => setFormError(null)}
          onManageCategories={openCategoryManager}
          onClose={closeQuickAdd}
        />
      )}

      {editModal && currentSet && editTargetSlot && editTargetSlot.occupied && (
        <EditSlotModal
          key={editModal.key}
          slot={editTargetSlot}
          categories={categories}
          fieldOptions={fieldOptions}
          currentSetName={currentSet.name}
          submitting={submitting}
          error={formError}
          onSubmit={handleSaveEdit}
          onManageCategories={openCategoryManager}
          onClose={closeEditModal}
        />
      )}

      {moveModal && currentSet && moveSourceSlot && moveSourceSlot.occupied && (
        <MoveSlotModal
          key={moveModal.key}
          slots={currentSlots}
          source={moveSourceSlot}
          currentSetName={currentSet.name}
          submitting={submitting}
          error={formError}
          onSubmit={handleMoveSubmit}
          onClearError={() => setFormError(null)}
          onClose={closeMoveModal}
        />
      )}

      {setDialog && (
        <SetDialog
          key={setDialog.key}
          mode={setDialog.mode}
          set={currentSet}
          setsCount={setsWithCounts.length}
          suggestedName={suggestSetName(setsWithCounts)}
          submitting={submitting}
          error={setDialogError}
          onSubmit={handleSetDialogSubmit}
          onDelete={handleSetDelete}
          onClose={closeSetDialog}
        />
      )}

      {categoryManagerOpen && (
        <CategoryManagerModal
          categories={categories}
          usageCounts={categoryUsage}
          onCreate={handleCreateCategory}
          onUpdateIcon={handleUpdateCategoryIcon}
          onDelete={handleDeleteCategory}
          onClose={closeCategoryManager}
        />
      )}

      {importOpen && currentSet && (
        <ImportModal
          setId={currentSet.id}
          setName={currentSet.name}
          currentSlots={currentSlots}
          categories={categories}
          onClose={() => setImportOpen(false)}
          onImported={handleImported}
          onToast={showToast}
        />
      )}

      {bomOpen && currentSet && (
        <BomDeductModal
          setId={currentSet.id}
          setName={currentSet.name}
          currentSlots={currentSlots}
          categories={categories}
          onClose={() => setBomOpen(false)}
          onDeducted={handleDeducted}
          onToast={showToast}
        />
      )}

      {tokenOpen && (
        <ApiTokenModal onClose={() => setTokenOpen(false)} onToast={showToast} />
      )}

      {adminOpen && user.role === 'admin' && (
        <AdminPanelModal
          currentUser={user}
          onClose={() => setAdminOpen(false)}
          onToast={showToast}
        />
      )}

      {changePasswordOpen && (
        <ChangePasswordModal
          onClose={() => setChangePasswordOpen(false)}
          onChanged={handlePasswordChanged}
        />
      )}

      {toast && <Toast toast={toast} onDismiss={dismissToast} />}
    </div>
  );
}

export default function App() {
  if (isWikiPath()) return <WikiPage />;
  return <InventoryApp />;
}
