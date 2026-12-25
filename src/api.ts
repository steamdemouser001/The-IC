import type {
  ActivityItem,
  AdminActivityItem,
  AdminCreateUserPayload,
  AdminOverview,
  AdminUpdateUserPayload,
  AdminUser,
  ApiToken,
  ApiTokenCreated,
  AuthUser,
  BackupInfo,
  BomCommitResponse,
  BomCommitRow,
  BomPreviewResponse,
  BootstrapData,
  CategoryDef,
  HistoryActionResponse,
  HistoryState,
  ImportCommitResponse,
  ImportCommitRow,
  ImportPreviewResponse,
  Slot,
  SlotPayload,
  StorageSet,
} from './types';

export class ApiError extends Error {
  status: number;
  field?: string;

  constructor(message: string, status: number, field?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.field = field;
  }
}

type UnauthorizedHandler = () => void;
let unauthorizedHandler: UnauthorizedHandler | null = null;

/** 注册全局 401 处理（未登录或会话过期时触发）；传入 null 可取消注册。 */
export function setUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  unauthorizedHandler = handler;
}

async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { credentials: 'same-origin', ...options });
  } catch {
    throw new ApiError('无法连接到服务，请确认后端已启动后重试', 0);
  }

  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    if (
      response.status === 401 &&
      url !== '/api/auth/login' &&
      url !== '/api/auth/register'
    ) {
      unauthorizedHandler?.();
    }
    const body = (data ?? {}) as { error?: string; fields?: { field?: string } };
    throw new ApiError(
      body.error || `请求失败（${response.status}）`,
      response.status,
      body.fields?.field,
    );
  }
  return data as T;
}

const jsonOptions = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

interface SlotMutationResult {
  slot: Slot;
  history: HistoryState;
}

export const api = {
  /* ----------------------------- 认证 ----------------------------- */

  authMe: () => request<{ user: AuthUser }>('/api/auth/me'),

  login: (username: string, password: string) =>
    request<{ user: AuthUser }>(
      '/api/auth/login',
      jsonOptions('POST', { username, password }),
    ),

  register: (username: string, password: string, displayName?: string) =>
    request<{ user: AuthUser }>(
      '/api/auth/register',
      jsonOptions('POST', { username, password, displayName }),
    ),

  logout: async (): Promise<{ ok: true }> => {
    try {
      return await request<{ ok: true }>('/api/auth/logout', { method: 'POST' });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        return { ok: true };
      }
      throw error;
    }
  },

  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ ok: true }>(
      '/api/auth/change-password',
      jsonOptions('POST', { currentPassword, newPassword }),
    ),

  /* ----------------------------- 管理员 ----------------------------- */

  adminOverview: () => request<{ overview: AdminOverview }>('/api/admin/overview'),

  adminListUsers: () => request<{ users: AdminUser[] }>('/api/admin/users'),

  adminCreateUser: (payload: AdminCreateUserPayload) =>
    request<{ user: AdminUser }>('/api/admin/users', jsonOptions('POST', payload)),

  adminUpdateUser: (id: number, payload: AdminUpdateUserPayload) =>
    request<{ user: AdminUser }>(
      `/api/admin/users/${id}`,
      jsonOptions('PATCH', payload),
    ),

  adminDeleteUser: (id: number) =>
    request<{ removed: AdminUser; ok: true }>(`/api/admin/users/${id}`, {
      method: 'DELETE',
    }),

  adminActivity: (limit = 100) =>
    request<{ activity: AdminActivityItem[] }>(`/api/admin/activity?limit=${limit}`),

  apiTokens: () => request<{ tokens: ApiToken[] }>('/api/auth/tokens'),

  createApiToken: (name: string) =>
    request<ApiTokenCreated>(
      '/api/auth/tokens',
      jsonOptions('POST', { name }),
    ),

  revokeApiToken: (id: number) =>
    request<{ removed: { id: number; name: string }; ok: true }>(
      `/api/auth/tokens/${id}`,
      { method: 'DELETE' },
    ),

  previewImport: async (file: File): Promise<ImportPreviewResponse> => {
    let response: Response;
    try {
      response = await fetch(
        `/api/import/preview?filename=${encodeURIComponent(file.name)}`,
        {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: file,
        },
      );
    } catch {
      throw new ApiError('无法连接到服务，请确认后端已启动后重试', 0);
    }
    let data: unknown = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    if (!response.ok) {
      if (response.status === 401) unauthorizedHandler?.();
      const body = (data ?? {}) as { error?: string; fields?: { field?: string } };
      throw new ApiError(
        body.error || `识别失败（${response.status}）`,
        response.status,
        body.fields?.field,
      );
    }
    return data as ImportPreviewResponse;
  },

  commitImport: (
    setId: number,
    rows: ImportCommitRow[],
    overwrite: boolean,
  ): Promise<ImportCommitResponse> =>
    request<ImportCommitResponse>(
      '/api/import/commit',
      jsonOptions('POST', { setId, rows, overwrite }),
    ),

  previewBom: async (setId: number, file: File): Promise<BomPreviewResponse> => {
    let response: Response;
    try {
      response = await fetch(
        `/api/bom/preview?setId=${setId}&filename=${encodeURIComponent(file.name)}`,
        {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: file,
        },
      );
    } catch {
      throw new ApiError('无法连接到服务，请确认后端已启动后重试', 0);
    }
    let data: unknown = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    if (!response.ok) {
      if (response.status === 401) unauthorizedHandler?.();
      const body = (data ?? {}) as { error?: string; fields?: { field?: string } };
      throw new ApiError(
        body.error || `识别失败（${response.status}）`,
        response.status,
        body.fields?.field,
      );
    }
    return data as BomPreviewResponse;
  },

  commitBom: (
    setId: number,
    rows: BomCommitRow[],
    options: { multiplier: number; allowShortage: boolean },
  ): Promise<BomCommitResponse> =>
    request<BomCommitResponse>(
      `/api/sets/${setId}/bom/commit`,
      jsonOptions('POST', {
        rows,
        multiplier: options.multiplier,
        allowShortage: options.allowShortage,
      }),
    ),

  adminListBackups: () => request<{ backups: BackupInfo[] }>('/api/admin/backups'),

  adminCreateBackup: () =>
    request<{ backup: BackupInfo; backups: BackupInfo[] }>('/api/admin/backups', {
      method: 'POST',
    }),

  /* ----------------------------- 仓位库 ----------------------------- */

  bootstrap: () => request<BootstrapData>('/api/bootstrap'),

  createSet: async (
    name: string,
    note: string,
  ): Promise<{ set: StorageSet; history: HistoryState }> => {
    return request<{ set: StorageSet; history: HistoryState }>(
      '/api/sets',
      jsonOptions('POST', { name, note }),
    );
  },

  updateSet: async (
    setId: number,
    payload: { name?: string; note?: string },
  ): Promise<{ set: StorageSet; history: HistoryState }> => {
    return request<{ set: StorageSet; history: HistoryState }>(
      `/api/sets/${setId}`,
      jsonOptions('PATCH', payload),
    );
  },

  deleteSet: async (
    setId: number,
  ): Promise<{ removed: StorageSet; history: HistoryState }> => {
    return request<{ removed: StorageSet; history: HistoryState }>(
      `/api/sets/${setId}`,
      { method: 'DELETE' },
    );
  },

  moveSet: async (
    setId: number,
    direction: 'up' | 'down',
  ): Promise<{ sets: StorageSet[]; history: HistoryState }> => {
    return request<{ sets: StorageSet[]; history: HistoryState }>(
      `/api/sets/${setId}/move`,
      jsonOptions('POST', { direction }),
    );
  },

  createSlot: async (
    setId: number,
    position: number,
    payload: SlotPayload,
  ): Promise<SlotMutationResult> => {
    return request<SlotMutationResult>(
      `/api/sets/${setId}/slots/${position}`,
      jsonOptions('POST', payload),
    );
  },

  updateSlot: async (
    setId: number,
    position: number,
    payload: SlotPayload,
  ): Promise<SlotMutationResult> => {
    return request<SlotMutationResult>(
      `/api/sets/${setId}/slots/${position}`,
      jsonOptions('PUT', payload),
    );
  },

  moveSlot: async (
    setId: number,
    from: number,
    to: number,
  ): Promise<{ from: number; to: number; slot: Slot; history: HistoryState }> => {
    return request<{ from: number; to: number; slot: Slot; history: HistoryState }>(
      `/api/sets/${setId}/slots/${from}/move`,
      jsonOptions('POST', { to }),
    );
  },

  deleteSlot: async (
    setId: number,
    position: number,
  ): Promise<{ removed: Slot; history: HistoryState }> => {
    return request<{ removed: Slot; history: HistoryState }>(
      `/api/sets/${setId}/slots/${position}`,
      { method: 'DELETE' },
    );
  },

  listActivity: async (setId: number, limit = 6): Promise<ActivityItem[]> => {
    const data = await request<{ activity: ActivityItem[] }>(
      `/api/sets/${setId}/activity?limit=${limit}`,
    );
    return data.activity;
  },

  undo: () => request<HistoryActionResponse>('/api/undo', { method: 'POST' }),

  redo: () => request<HistoryActionResponse>('/api/redo', { method: 'POST' }),

  createCategory: (label: string, icon: string) =>
    request<{ category: CategoryDef; categories: CategoryDef[] }>(
      '/api/categories',
      jsonOptions('POST', { label, icon }),
    ),

  updateCategory: (key: string, patch: { label?: string; icon?: string }) =>
    request<{ category: CategoryDef; categories: CategoryDef[] }>(
      `/api/categories/${encodeURIComponent(key)}`,
      jsonOptions('PATCH', patch),
    ),

  deleteCategory: (key: string) =>
    request<{ removed: CategoryDef; categories: CategoryDef[] }>(
      `/api/categories/${encodeURIComponent(key)}`,
      { method: 'DELETE' },
    ),
};
