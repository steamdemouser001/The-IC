import type { ActivityItem, Slot, SlotPayload, StorageSet } from './types';

export interface BootstrapResponse {
  sets: StorageSet[];
  slotsBySet: Record<string, Slot[]>;
}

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

async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, options);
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

export const api = {
  bootstrap: () => request<BootstrapResponse>('/api/bootstrap'),

  createSet: async (name: string, note: string): Promise<StorageSet> => {
    const data = await request<{ set: StorageSet }>(
      '/api/sets',
      jsonOptions('POST', { name, note }),
    );
    return data.set;
  },

  updateSet: async (
    setId: number,
    payload: { name?: string; note?: string },
  ): Promise<StorageSet> => {
    const data = await request<{ set: StorageSet }>(
      `/api/sets/${setId}`,
      jsonOptions('PATCH', payload),
    );
    return data.set;
  },

  deleteSet: async (setId: number): Promise<StorageSet> => {
    const data = await request<{ removed: StorageSet }>(`/api/sets/${setId}`, {
      method: 'DELETE',
    });
    return data.removed;
  },

  createSlot: async (
    setId: number,
    position: number,
    payload: SlotPayload,
  ): Promise<Slot> => {
    const data = await request<{ slot: Slot }>(
      `/api/sets/${setId}/slots/${position}`,
      jsonOptions('POST', payload),
    );
    return data.slot;
  },

  updateSlot: async (
    setId: number,
    position: number,
    payload: SlotPayload,
  ): Promise<Slot> => {
    const data = await request<{ slot: Slot }>(
      `/api/sets/${setId}/slots/${position}`,
      jsonOptions('PUT', payload),
    );
    return data.slot;
  },

  deleteSlot: async (setId: number, position: number): Promise<Slot> => {
    const data = await request<{ removed: Slot }>(
      `/api/sets/${setId}/slots/${position}`,
      { method: 'DELETE' },
    );
    return data.removed;
  },

  listActivity: async (setId: number, limit = 6): Promise<ActivityItem[]> => {
    const data = await request<{ activity: ActivityItem[] }>(
      `/api/sets/${setId}/activity?limit=${limit}`,
    );
    return data.activity;
  },
};
