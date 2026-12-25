export type Category = string;

export interface CategoryDef {
  key: string;
  label: string;
  short: string;
  icon: string;
  en: string;
  pinyin: string;
  valueUnits?: string[];
  valueLabel?: string;
  namePlaceholder: string;
  valuePlaceholder: string;
  order: number;
  builtIn: boolean;
}

export type SlotStatus = 'ok' | 'low' | 'out' | 'reserved';
export type SlotDisplayStatus = SlotStatus | 'empty';
export type StatusFilter = 'all' | SlotDisplayStatus;
export type Lod = 'compact' | 'standard' | 'detailed' | 'full';

export interface Slot {
  position: number;
  occupied: boolean;
  category: Category | null;
  name: string;
  value: string;
  package: string;
  voltage: string;
  tolerance: string;
  quantity: number;
  status: SlotDisplayStatus;
  note: string;
  tags: string[];
  updatedAt: string | null;
}

export interface SlotPayload {
  category: Category;
  name: string;
  value: string;
  package: string;
  voltage: string;
  tolerance: string;
  quantity: number;
  status: SlotStatus;
  note: string;
  tags: string[];
}

export interface StorageSet {
  id: number;
  name: string;
  note: string;
  order: number;
  occupied: number;
  total: number;
  createdAt: string;
  updatedAt: string;
}

export interface ActivityItem {
  id: number;
  userId?: number | null;
  username?: string;
  setId: number | null;
  setName: string;
  position: number | null;
  action: string;
  summary: string;
  createdAt: string;
}

export interface InventoryStats {
  occupied: number;
  empty: number;
  total: number;
  byStatus: Record<SlotDisplayStatus, number>;
  byCategory: Record<string, number>;
}

export interface HistoryState {
  canUndo: boolean;
  canRedo: boolean;
  undoLabel: string | null;
  redoLabel: string | null;
  undoCount: number;
  redoCount: number;
}

export type OptionField = 'package' | 'voltage' | 'tolerance';
export type FieldOptions = Record<OptionField, string[]>;

export interface BootstrapData {
  sets: StorageSet[];
  slotsBySet: Record<string, Slot[]>;
  categories?: CategoryDef[];
  fieldOptions?: FieldOptions;
  history: HistoryState;
}

export interface HistoryActionResponse extends BootstrapData {
  action: 'undo' | 'redo';
  label: string;
  kind: string;
  activeSetId: number | null;
}

export interface ToastMessage {
  id: number;
  message: string;
  tone?: 'default' | 'success' | 'warn' | 'error';
  actionLabel?: string;
  onAction?: () => void;
  duration?: number;
}

export interface SearchTarget {
  setId: number;
  position: number;
}

export interface SearchCommitTarget {
  setId: number;
  slot: Slot;
}

/* ----------------------------- 账号与管理员 ----------------------------- */

export type UserRole = 'admin' | 'user';

export interface AuthUser {
  id: number;
  username: string;
  displayName: string;
  role: UserRole;
  disabled: boolean;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
}

export interface AdminUser extends AuthUser {
  setCount: number;
  occupiedCount: number;
  activeSessions: number;
}

export interface AdminOverview {
  users: { total: number; active: number; disabled: number; admins: number };
  sets: number;
  occupiedSlots: number;
  totalSlots: number;
  categories: number;
  dbSizeBytes: number;
  backups: number;
  uptimeSeconds: number;
  nodeVersion: string;
  startedAt: string;
}

export interface AdminActivityItem {
  id: number;
  userId: number | null;
  username: string;
  setId: number | null;
  setName: string;
  position: number | null;
  action: string;
  summary: string;
  createdAt: string;
}

export interface BackupInfo {
  name: string;
  sizeBytes: number;
  createdAt: string;
}

export interface AdminCreateUserPayload {
  username: string;
  displayName?: string;
  password: string;
  role?: UserRole;
}

export interface AdminUpdateUserPayload {
  displayName?: string;
  role?: UserRole;
  disabled?: boolean;
  password?: string;
}


/* ----------------------------- API Token ----------------------------- */

export interface ApiToken {
  id: number;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface ApiTokenCreated {
  token: string;
  record: ApiToken;
}

/* ------------------------------- 导入 ------------------------------- */

export type ImportFormat = 'merged' | 'generic' | 'mixed' | 'unknown';

export interface ImportSheetSummary {
  name: string;
  type: string;
  rows: number;
}

export interface ImportPreviewRow {
  key: string;
  sourceSheet: string;
  sourceRow: number;
  position: string;
  category: string;
  name: string;
  value: string;
  package: string;
  voltage: string;
  tolerance: string;
  quantity: string;
  status: string;
  tags: string;
  note: string;
  issues: string[];
}

export interface ImportPreviewResponse {
  fileName: string;
  format: ImportFormat;
  sheets: ImportSheetSummary[];
  rows: ImportPreviewRow[];
  fieldOptions: FieldOptions;
}

export interface ImportCommitRow extends SlotPayload {
  position: number;
}

export interface ImportCommitResponse extends BootstrapData {
  imported: number;
  skipped: number;
  skippedPositions: number[];
  overwritten: number;
  activeSetId: number | null;
}

/* ------------------------------- BOM 扣减 ------------------------------- */

export type BomRowStatus = 'matched' | 'ambiguous' | 'unmatched' | 'invalid';

export interface BomCandidate {
  position: number;
  name: string;
  category: string | null;
  package: string;
  voltage: string;
  tolerance: string;
  quantity: number;
  status: SlotStatus;
  score: number;
  reasons: string[];
}

export interface BomPreviewRow {
  key: string;
  sourceRow: number;
  sourceRows: number[];
  designators: string;
  comment: string;
  value: string;
  footprint: string;
  quantity: number;
  mpn: string;
  lcsc: string;
  description: string;
  canonical: string;
  issues: string[];
  status: BomRowStatus;
  matchPosition: number | null;
  candidates: BomCandidate[];
}

export interface BomPreviewSummary {
  total: number;
  matched: number;
  ambiguous: number;
  unmatched: number;
  invalid: number;
  dnp: number;
}

export interface BomPreviewResponse {
  fileName: string;
  format: 'bom';
  rows: BomPreviewRow[];
  summary: BomPreviewSummary;
}

export interface BomCommitRow {
  position: number;
  quantity: number;
}

export interface BomCommitResponse extends BootstrapData {
  deducted: number;
  shortaged: number;
  activeSetId: number | null;
}
