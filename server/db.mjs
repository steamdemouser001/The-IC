import { DatabaseSync } from 'node:sqlite';
import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SEED_SLOTS } from './seed-data.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = process.env.IC_DATA_DIR
  ? path.resolve(process.env.IC_DATA_DIR)
  : path.join(__dirname, 'data');
const dbPath = process.env.IC_DB_PATH
  ? path.resolve(process.env.IC_DB_PATH)
  : path.join(dataDir, 'inventory.db');
const backupsDir = path.join(path.dirname(dbPath), 'backups');

fs.mkdirSync(path.dirname(dbPath), { recursive: true });

export const SLOT_COUNT = 100;
export const SET_NAME_MAX = 24;
export const SET_NOTE_MAX = 80;
export const CATEGORY_NAME_MAX = 16;
export const STATUSES = ['ok', 'low', 'out', 'reserved'];
export { dbPath, dataDir, backupsDir };

export const BUILTIN_CATEGORIES = [
  {
    key: 'resistor',
    label: '电阻',
    short: '电阻',
    icon: 'resistor',
    en: 'resistor',
    pinyin: 'dianzu',
    valueUnits: ['Ω', 'kΩ', 'MΩ'],
    valueLabel: '阻值',
    namePlaceholder: '如 10kΩ',
    valuePlaceholder: '如 精密薄膜电阻（选填）',
  },
  {
    key: 'capacitor',
    label: '电容',
    short: '电容',
    icon: 'capacitor',
    en: 'capacitor',
    pinyin: 'dianrong',
    valueUnits: ['pF', 'nF', 'µF'],
    valueLabel: '容值',
    namePlaceholder: '如 100nF',
    valuePlaceholder: '如 X7R 陶瓷电容（选填）',
  },
  {
    key: 'diode',
    label: '二极管',
    short: '二极管',
    icon: 'diode',
    en: 'diode',
    pinyin: 'erjiguan',
    namePlaceholder: '如 1N4148WS',
    valuePlaceholder: '如 开关二极管',
  },
  {
    key: 'transistor',
    label: '三极管 / MOS',
    short: '三极管',
    icon: 'transistor',
    en: 'transistor mosfet bjt',
    pinyin: 'sanjiguan',
    namePlaceholder: '如 AO3400',
    valuePlaceholder: '如 N 沟道 MOSFET',
  },
  {
    key: 'led',
    label: 'LED',
    short: 'LED',
    icon: 'led',
    en: 'led light emitting diode',
    pinyin: 'led',
    namePlaceholder: '如 红色 LED',
    valuePlaceholder: '如 红色 / 翠绿',
  },
  {
    key: 'ferrite',
    label: '磁珠',
    short: '磁珠',
    icon: 'ferrite',
    en: 'ferrite bead inductor',
    pinyin: 'cizhu',
    namePlaceholder: '如 600Ω 磁珠',
    valuePlaceholder: '如 600Ω@100MHz',
  },
  {
    key: 'ic',
    label: '芯片',
    short: '芯片',
    icon: 'ic',
    en: 'ic chip integrated circuit',
    pinyin: 'xinpian',
    namePlaceholder: '如 TL431',
    valuePlaceholder: '如 可调基准源',
  },
  {
    key: 'connector',
    label: '连接器',
    short: '连接器',
    icon: 'connector',
    en: 'connector header socket',
    pinyin: 'lianjieqi',
    namePlaceholder: '如 排针 1×4',
    valuePlaceholder: '如 2.54mm 直插',
  },
  {
    key: 'other',
    label: '其他',
    short: '其他',
    icon: 'other',
    en: 'other',
    pinyin: 'qita',
    namePlaceholder: '如 轻触开关',
    valuePlaceholder: '如 6×6×5mm',
  },
];

const MAIN_SET_NAME = '贴片元件主库';
const MAIN_SET_NOTE = '由《合并表.xlsx》导入的初始仓位';
const EXTRA_SET_NAME = '扩展存储集';
const EXTRA_SET_NOTE = '备用空仓位，可重命名或删除';
const USER_SET_NAME = '我的主库';
const USER_SET_NOTE = '个人仓位库';
const USER_EXTRA_SET_NAME = '扩展存储集';
const USER_EXTRA_SET_NOTE = '备用空仓位';

export class HttpError extends Error {
  constructor(status, message, fields = undefined) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.fields = fields;
  }
}

/* ----------------------------- 请求用户上下文 ----------------------------- */

export const actorStorage = new AsyncLocalStorage();

export function runWithActor(actor, fn) {
  return actorStorage.run(actor, fn);
}

export function getActor() {
  return actorStorage.getStore() ?? null;
}

function requireActorId() {
  const actor = actorStorage.getStore();
  if (!actor || !Number.isInteger(actor.id) || actor.id < 1) {
    throw new HttpError(401, '请先登录');
  }
  return actor.id;
}

/* -------------------------------- 数据库连接 -------------------------------- */

const db = new DatabaseSync(dbPath);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA synchronous = NORMAL;');
db.exec('PRAGMA foreign_keys = ON;');

export { db };

function withTransaction(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      /* ignore rollback failure */
    }
    throw error;
  }
}

export { withTransaction };

export function closeDb() {
  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  } catch {
    /* ignore checkpoint failure */
  }
  try {
    db.close();
  } catch {
    /* ignore close failure */
  }
}

/* ------------------------------- 表结构定义 ------------------------------- */

function tableExists(name) {
  return Boolean(
    db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
      .get(name),
  );
}

function tableColumns(name) {
  return db
    .prepare(`PRAGMA table_info(${name})`)
    .all()
    .map((row) => row.name);
}

function createUsersTable() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL COLLATE NOCASE UNIQUE,
      display_name TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user' CHECK(role IN ('admin','user')),
      disabled INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_login_at TEXT
    );
  `);
}

function createSessionsTable() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      ip TEXT NOT NULL DEFAULT '',
      user_agent TEXT NOT NULL DEFAULT ''
    );
  `);
}

function createApiTokensTable() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS api_tokens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      prefix TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL,
      last_used_at TEXT
    );
  `);
}

function createSetsTable() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS sets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      name TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
}

function createSlotsTable() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS slots (
      set_id INTEGER NOT NULL REFERENCES sets(id) ON DELETE CASCADE,
      position INTEGER NOT NULL CHECK (position BETWEEN 1 AND 100),
      category TEXT NOT NULL,
      name TEXT NOT NULL,
      value TEXT NOT NULL DEFAULT '',
      package TEXT NOT NULL DEFAULT '',
      voltage TEXT NOT NULL DEFAULT '',
      tolerance TEXT NOT NULL DEFAULT '',
      quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity >= 0),
      status TEXT NOT NULL DEFAULT 'ok',
      note TEXT NOT NULL DEFAULT '',
      tags TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (set_id, position)
    );
  `);
}

function createActivityTable(name = 'activity') {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ${name} (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      username TEXT NOT NULL DEFAULT '',
      set_id INTEGER,
      set_name TEXT NOT NULL DEFAULT '',
      position INTEGER,
      action TEXT NOT NULL,
      summary TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);
}

function createOperationsTable() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS operations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      kind TEXT NOT NULL,
      label TEXT NOT NULL,
      set_id INTEGER,
      set_name TEXT NOT NULL DEFAULT '',
      position INTEGER,
      before_json TEXT,
      after_json TEXT,
      undone INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
  `);
}

function createFieldOptionsTable(name = 'field_options') {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ${name} (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL DEFAULT 0,
      field TEXT NOT NULL,
      value TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE (user_id, field, value)
    );
  `);
}

function createCategoriesTable(name = 'categories') {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ${name} (
      user_id INTEGER NOT NULL DEFAULT 0,
      key TEXT NOT NULL,
      label TEXT NOT NULL,
      short TEXT NOT NULL DEFAULT '',
      icon TEXT NOT NULL DEFAULT 'other',
      en TEXT NOT NULL DEFAULT '',
      pinyin TEXT NOT NULL DEFAULT '',
      value_units TEXT,
      value_label TEXT,
      name_placeholder TEXT NOT NULL DEFAULT '',
      value_placeholder TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      built_in INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, key)
    );
  `);
}

/* -------------------------------- 迁移逻辑 -------------------------------- */

/**
 * 旧版本只有一张单仓库的 slots 表；检测到旧结构时迁移为“存储集 + 仓位”的结构。
 * 这里只创建 sets / slots / activity 的基础结构，其它表由 applyTargetSchema 处理。
 */
function migrateLegacySlotsIfNeeded() {
  if (!tableExists('slots')) return false;
  const columns = tableColumns('slots');
  if (columns.includes('set_id')) return false;

  const hadActivity = tableExists('activity');
  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec('BEGIN');
  try {
    db.exec('ALTER TABLE slots RENAME TO slots_legacy;');
    if (hadActivity) {
      db.exec('ALTER TABLE activity RENAME TO activity_legacy;');
    }

    createSetsTable();
    createSlotsTable();
    createActivityTable();

    const now = new Date().toISOString();
    const result = db
      .prepare(
        'INSERT INTO sets (name, note, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
      )
      .run(MAIN_SET_NAME, MAIN_SET_NOTE, 1, now, now);
    const legacySetId = Number(result.lastInsertRowid);

    db.prepare(
      'INSERT INTO sets (name, note, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
    ).run(EXTRA_SET_NAME, EXTRA_SET_NOTE, 2, now, now);

    db.prepare(
      `INSERT INTO slots
        (set_id, position, category, name, value, package, voltage, tolerance, quantity, status, note, tags, created_at, updated_at)
       SELECT ?, position, category, name, value, package, voltage, tolerance, quantity, status, note, tags, created_at, updated_at
       FROM slots_legacy`,
    ).run(legacySetId);

    if (hadActivity) {
      db.prepare(
        `INSERT INTO activity (set_id, set_name, position, action, summary, created_at)
         SELECT ?, ?, position, action, summary, created_at
         FROM activity_legacy ORDER BY id ASC`,
      ).run(legacySetId, MAIN_SET_NAME);
    }

    db.exec('DROP TABLE slots_legacy;');
    if (hadActivity) {
      db.exec('DROP TABLE activity_legacy;');
    }
    db.exec('COMMIT;');
  } catch (error) {
    db.exec('ROLLBACK;');
    throw error;
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
  }
  return true;
}

function rebuildFieldOptionsLegacy() {
  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec('DROP TABLE IF EXISTS field_options_v2;');
    createFieldOptionsTable('field_options_v2');
    db.exec(`
      INSERT INTO field_options_v2 (id, user_id, field, value, created_at)
      SELECT id, 0, field, value, created_at FROM field_options ORDER BY id ASC
    `);
    db.exec('DROP TABLE field_options;');
    db.exec('ALTER TABLE field_options_v2 RENAME TO field_options;');
    db.exec('COMMIT;');
  } catch (error) {
    db.exec('ROLLBACK;');
    throw error;
  }
}

function rebuildCategoriesLegacy() {
  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec('ALTER TABLE categories RENAME TO categories_legacy;');
    db.exec('DROP INDEX IF EXISTS idx_categories_label_unique;');
    createCategoriesTable();
    db.exec(`
      INSERT INTO categories
        (user_id, key, label, short, icon, en, pinyin, value_units, value_label,
         name_placeholder, value_placeholder, sort_order, built_in, created_at, updated_at)
      SELECT
        0, key, label, short, icon, en, pinyin, value_units, value_label,
        name_placeholder, value_placeholder, sort_order, built_in, created_at, updated_at
      FROM categories_legacy
    `);
    db.exec('DROP TABLE categories_legacy;');
    db.exec('COMMIT;');
  } catch (error) {
    db.exec('ROLLBACK;');
    throw error;
  }
}

function applyTargetSchema() {
  createUsersTable();
  createSessionsTable();
  db.exec('CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);');
  db.exec('CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);');

  createApiTokensTable();
  db.exec('CREATE INDEX IF NOT EXISTS idx_api_tokens_user ON api_tokens(user_id, id DESC);');

  createSetsTable();
  if (!tableColumns('sets').includes('user_id')) {
    db.exec('ALTER TABLE sets ADD COLUMN user_id INTEGER;');
  }
  db.exec('DROP INDEX IF EXISTS idx_sets_name_unique;');
  db.exec(
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_sets_user_name_unique ON sets(user_id, name COLLATE NOCASE);',
  );
  db.exec(
    'CREATE INDEX IF NOT EXISTS idx_sets_user_order ON sets(user_id, sort_order);',
  );

  createSlotsTable();

  if (!tableExists('activity')) {
    createActivityTable();
  } else {
    const activityColumns = tableColumns('activity');
    if (!activityColumns.includes('user_id')) {
      db.exec('ALTER TABLE activity ADD COLUMN user_id INTEGER;');
    }
    if (!activityColumns.includes('username')) {
      db.exec("ALTER TABLE activity ADD COLUMN username TEXT NOT NULL DEFAULT '';");
    }
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_activity_set ON activity(set_id, id DESC);');
  db.exec('CREATE INDEX IF NOT EXISTS idx_activity_user ON activity(user_id, id DESC);');

  if (!tableExists('operations')) {
    createOperationsTable();
  } else if (!tableColumns('operations').includes('user_id')) {
    db.exec('ALTER TABLE operations ADD COLUMN user_id INTEGER;');
  }
  db.exec(
    'CREATE INDEX IF NOT EXISTS idx_operations_undone ON operations(undone, id DESC);',
  );
  db.exec(
    'CREATE INDEX IF NOT EXISTS idx_operations_user ON operations(user_id, undone, id DESC);',
  );

  if (!tableExists('field_options')) {
    createFieldOptionsTable();
  } else if (!tableColumns('field_options').includes('user_id')) {
    rebuildFieldOptionsLegacy();
  }

  if (!tableExists('categories')) {
    createCategoriesTable();
  } else if (!tableColumns('categories').includes('user_id')) {
    rebuildCategoriesLegacy();
  }
  db.exec('DROP INDEX IF EXISTS idx_categories_label_unique;');
  db.exec(
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_categories_user_label_unique ON categories(user_id, label COLLATE NOCASE);',
  );
}

/* -------------------------------- 预编译语句 -------------------------------- */

const stmt = {};

function prepareStatements() {
  stmt.countUsers = db.prepare('SELECT COUNT(*) AS count FROM users');
  stmt.countSetsAll = db.prepare('SELECT COUNT(*) AS count FROM sets');
  stmt.countSets = db.prepare('SELECT COUNT(*) AS count FROM sets WHERE user_id = ?');
  stmt.maxOrder = db.prepare(
    'SELECT COALESCE(MAX(sort_order), 0) AS max FROM sets WHERE user_id = ?',
  );
  stmt.allSets = db.prepare(`
    SELECT s.*, (SELECT COUNT(*) FROM slots WHERE slots.set_id = s.id) AS occupied
    FROM sets s
    WHERE s.user_id = ?
    ORDER BY s.sort_order ASC, s.id ASC
  `);
  stmt.getSetRow = db.prepare(`
    SELECT s.*, (SELECT COUNT(*) FROM slots WHERE slots.set_id = s.id) AS occupied
    FROM sets s
    WHERE s.id = ? AND s.user_id = ?
  `);
  stmt.insertSet = db.prepare(
    'INSERT INTO sets (user_id, name, note, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
  );
  stmt.updateSet = db.prepare(
    'UPDATE sets SET name = ?, note = ?, updated_at = ? WHERE id = ? AND user_id = ?',
  );
  stmt.deleteSet = db.prepare('DELETE FROM sets WHERE id = ? AND user_id = ?');
  stmt.findSetByName = db.prepare(
    'SELECT id FROM sets WHERE user_id = ? AND lower(name) = lower(?) AND id != ?',
  );
  stmt.getRawSetRow = db.prepare('SELECT * FROM sets WHERE id = ? AND user_id = ?');
  stmt.getAnySetRow = db.prepare('SELECT id FROM sets WHERE id = ?');
  stmt.insertSetFull = db.prepare(`
    INSERT INTO sets (id, user_id, name, note, sort_order, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.updateSetFull = db.prepare(`
    UPDATE sets SET name = ?, note = ?, sort_order = ?, updated_at = ?
    WHERE id = ? AND user_id = ?
  `);
  stmt.updateSetSortOrder = db.prepare(
    'UPDATE sets SET sort_order = ? WHERE id = ? AND user_id = ?',
  );
  stmt.allSetIdsOrdered = db.prepare(
    'SELECT id FROM sets WHERE user_id = ? ORDER BY sort_order ASC, id ASC',
  );

  stmt.allSlots = db.prepare(
    'SELECT * FROM slots WHERE set_id = ? ORDER BY position ASC',
  );
  stmt.getSlotRow = db.prepare(
    'SELECT * FROM slots WHERE set_id = ? AND position = ?',
  );
  stmt.insertSlot = db.prepare(`
    INSERT INTO slots
      (set_id, position, category, name, value, package, voltage, tolerance, quantity, status, note, tags, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.updateSlot = db.prepare(`
    UPDATE slots SET
      category = ?, name = ?, value = ?, package = ?, voltage = ?, tolerance = ?,
      quantity = ?, status = ?, note = ?, tags = ?, updated_at = ?
    WHERE set_id = ? AND position = ?
  `);
  stmt.deleteSlot = db.prepare(
    'DELETE FROM slots WHERE set_id = ? AND position = ?',
  );

  stmt.insertActivity = db.prepare(`
    INSERT INTO activity (user_id, username, set_id, set_name, position, action, summary, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.listActivity = db.prepare(`
    SELECT a.*, COALESCE(NULLIF(a.username, ''), u.username, '') AS display_username
    FROM activity a
    LEFT JOIN users u ON u.id = a.user_id
    WHERE a.set_id = ? AND a.user_id = ?
    ORDER BY a.id DESC LIMIT ?
  `);
  stmt.pruneActivity = db.prepare(`
    DELETE FROM activity
    WHERE user_id = ?
      AND id NOT IN (SELECT id FROM activity WHERE user_id = ? ORDER BY id DESC LIMIT 400)
  `);

  stmt.insertOperation = db.prepare(`
    INSERT INTO operations
      (user_id, kind, label, set_id, set_name, position, before_json, after_json, undone, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
  `);
  stmt.lastUndoable = db.prepare(
    'SELECT * FROM operations WHERE user_id = ? AND undone = 0 ORDER BY id DESC LIMIT 1',
  );
  stmt.firstRedoable = db.prepare(
    'SELECT * FROM operations WHERE user_id = ? AND undone = 1 ORDER BY id ASC LIMIT 1',
  );
  stmt.historyCounts = db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN undone = 0 THEN 1 ELSE 0 END), 0) AS undo_count,
      COALESCE(SUM(CASE WHEN undone = 1 THEN 1 ELSE 0 END), 0) AS redo_count
    FROM operations
    WHERE user_id = ?
  `);
  stmt.clearRedoable = db.prepare(
    'DELETE FROM operations WHERE user_id = ? AND undone = 1',
  );
  stmt.markOperation = db.prepare(
    'UPDATE operations SET undone = ? WHERE id = ? AND user_id = ?',
  );
  stmt.pruneOperations = db.prepare(`
    DELETE FROM operations
    WHERE user_id = ?
      AND id NOT IN (SELECT id FROM operations WHERE user_id = ? ORDER BY id DESC LIMIT 100)
  `);

  stmt.insertFieldOption = db.prepare(`
    INSERT OR IGNORE INTO field_options (user_id, field, value, created_at)
    VALUES (?, ?, ?, ?)
  `);
  stmt.listFieldOptions = db.prepare(
    'SELECT field, value FROM field_options WHERE user_id = ? ORDER BY id ASC',
  );

  stmt.countCategories = db.prepare(
    'SELECT COUNT(*) AS count FROM categories WHERE user_id = ?',
  );
  stmt.maxCategoryOrder = db.prepare(
    'SELECT COALESCE(MAX(sort_order), 0) AS max FROM categories WHERE user_id = ?',
  );
  stmt.allCategories = db.prepare(
    'SELECT * FROM categories WHERE user_id = ? ORDER BY sort_order ASC, created_at ASC, key ASC',
  );
  stmt.getCategoryRow = db.prepare(
    'SELECT * FROM categories WHERE user_id = ? AND key = ?',
  );
  stmt.findCategoryByLabel = db.prepare(
    'SELECT key FROM categories WHERE user_id = ? AND lower(label) = lower(?) AND key != ?',
  );
  stmt.insertCategory = db.prepare(`
    INSERT INTO categories
      (user_id, key, label, short, icon, en, pinyin, value_units, value_label,
       name_placeholder, value_placeholder, sort_order, built_in, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.insertCategoryIgnore = db.prepare(`
    INSERT OR IGNORE INTO categories
      (user_id, key, label, short, icon, en, pinyin, value_units, value_label,
       name_placeholder, value_placeholder, sort_order, built_in, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.updateCategory = db.prepare(`
    UPDATE categories SET label = ?, short = ?, icon = ?, updated_at = ?
    WHERE user_id = ? AND key = ?
  `);
  stmt.deleteCategory = db.prepare(
    'DELETE FROM categories WHERE user_id = ? AND key = ?',
  );
  stmt.countCategoryUsage = db.prepare(`
    SELECT COUNT(*) AS count
    FROM slots JOIN sets ON sets.id = slots.set_id
    WHERE sets.user_id = ? AND slots.category = ?
  `);
  stmt.distinctSlotCategories = db.prepare(`
    SELECT DISTINCT slots.category AS category
    FROM slots JOIN sets ON sets.id = slots.set_id
    WHERE sets.user_id = ?
  `);
}

/* ------------------------------- 行数据转换 ------------------------------- */

function rowToSet(row) {
  return {
    id: row.id,
    name: row.name,
    note: row.note,
    order: row.sort_order,
    occupied: Number(row.occupied ?? 0),
    total: SLOT_COUNT,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function rowToCategory(row) {
  let valueUnits;
  if (row.value_units) {
    try {
      const parsed = JSON.parse(row.value_units);
      if (Array.isArray(parsed)) {
        const units = parsed.filter((unit) => typeof unit === 'string' && unit.trim());
        if (units.length > 0) valueUnits = units;
      }
    } catch {
      valueUnits = undefined;
    }
  }
  return {
    key: row.key,
    label: row.label,
    short: row.short || row.label,
    icon: row.icon || 'other',
    en: row.en || '',
    pinyin: row.pinyin || '',
    valueUnits,
    valueLabel: row.value_label || undefined,
    namePlaceholder: row.name_placeholder || '',
    valuePlaceholder: row.value_placeholder || '',
    order: row.sort_order,
    builtIn: Boolean(row.built_in),
  };
}

function rowToSlot(row) {
  let tags = [];
  try {
    const parsed = JSON.parse(row.tags);
    if (Array.isArray(parsed)) tags = parsed.filter((tag) => typeof tag === 'string');
  } catch {
    tags = [];
  }
  return {
    position: row.position,
    occupied: true,
    category: row.category,
    name: row.name,
    value: row.value,
    package: row.package,
    voltage: row.voltage,
    tolerance: row.tolerance,
    quantity: row.quantity,
    status: row.status,
    note: row.note,
    tags,
    updatedAt: row.updated_at,
  };
}

export function makeEmptySlot(position) {
  return {
    position,
    occupied: false,
    category: null,
    name: '',
    value: '',
    package: '',
    voltage: '',
    tolerance: '',
    quantity: 0,
    status: 'empty',
    note: '',
    tags: [],
    updatedAt: null,
  };
}

const pad = (position) => String(position).padStart(2, '0');

/* ------------------------------ 活动日志写入 ------------------------------ */

function logActivity(setId, setName, action, position, summary, at = new Date().toISOString()) {
  const actor = getActor();
  if (!actor || !Number.isInteger(actor.id)) {
    throw new HttpError(401, '请先登录');
  }
  stmt.insertActivity.run(
    actor.id,
    actor.username ?? '',
    setId ?? null,
    setName ?? '',
    position ?? null,
    action,
    summary,
    at,
  );
  stmt.pruneActivity.run(actor.id, actor.id);
}

/* --------------------------- 操作日志与撤销/重做 --------------------------- */

function snapshotSetRow(row) {
  return {
    id: row.id,
    name: row.name,
    note: row.note,
    sort_order: row.sort_order,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function snapshotSlotRow(row) {
  return {
    position: row.position,
    category: row.category,
    name: row.name,
    value: row.value,
    package: row.package,
    voltage: row.voltage,
    tolerance: row.tolerance,
    quantity: row.quantity,
    status: row.status,
    note: row.note,
    tags: row.tags,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function recordOperation({
  kind,
  label,
  setId = null,
  setName = '',
  position = null,
  before = null,
  after = null,
  at,
}) {
  const userId = requireActorId();
  // 产生新操作后，当前用户之前被撤销的分支不再可重做
  stmt.clearRedoable.run(userId);
  stmt.insertOperation.run(
    userId,
    kind,
    label,
    setId,
    setName,
    position,
    before === null ? null : JSON.stringify(before),
    after === null ? null : JSON.stringify(after),
    at,
  );
  stmt.pruneOperations.run(userId, userId);
}

function parseSnapshot(json) {
  if (json === null || json === undefined) return null;
  return JSON.parse(json);
}

function insertSlotSnapshot(setId, snap) {
  if (!snap) {
    throw new HttpError(409, '无法恢复仓位：操作数据不完整');
  }
  if (stmt.getSlotRow.get(setId, snap.position)) {
    throw new HttpError(
      409,
      `无法恢复仓位 #${pad(snap.position)}：该仓位当前已有元器件`,
    );
  }
  stmt.insertSlot.run(
    setId,
    snap.position,
    snap.category,
    snap.name,
    snap.value,
    snap.package,
    snap.voltage,
    snap.tolerance,
    snap.quantity,
    snap.status,
    snap.note,
    snap.tags,
    snap.created_at,
    snap.updated_at,
  );
}

const SLOT_CONFLICT_MESSAGE = '仓位已被其他操作修改，无法撤销/重做';

function slotMatchesSnapshot(row, snap) {
  if (!row || !snap) return false;
  return (
    row.position === snap.position &&
    row.category === snap.category &&
    row.name === snap.name &&
    row.value === snap.value &&
    row.package === snap.package &&
    row.voltage === snap.voltage &&
    row.tolerance === snap.tolerance &&
    row.quantity === snap.quantity &&
    row.status === snap.status &&
    row.note === snap.note &&
    row.tags === snap.tags &&
    row.updated_at === snap.updated_at
  );
}

function applyOperation(op, mode, userId) {
  const before = parseSnapshot(op.before_json);
  const after = parseSnapshot(op.after_json);
  const target = mode === 'undo' ? before : after;
  const setId = op.set_id;
  const actionName = mode === 'undo' ? '撤销' : '重做';
  const fail = (message) => {
    throw new HttpError(409, `无法${actionName}「${op.label}」：${message}`);
  };
  const setExists = () =>
    setId !== null &&
    setId !== undefined &&
    Boolean(stmt.getRawSetRow.get(setId, userId));

  switch (op.kind) {
    case 'slot.create': {
      if (!setExists()) fail('所属存储集已不存在');
      if (mode === 'undo') {
        const existing = stmt.getSlotRow.get(setId, op.position);
        if (!existing) fail(`仓位 #${pad(op.position)} 当前为空`);
        stmt.deleteSlot.run(setId, op.position);
      } else {
        insertSlotSnapshot(setId, target);
      }
      break;
    }
    case 'slot.update': {
      if (!setExists()) fail('所属存储集已不存在');
      const existing = stmt.getSlotRow.get(setId, op.position);
      if (!existing) fail(`仓位 #${pad(op.position)} 当前为空`);
      const expected = mode === 'undo' ? after : before;
      if (!expected) fail('操作数据不完整');
      if (existing.updated_at !== expected.updated_at) {
        throw new HttpError(409, SLOT_CONFLICT_MESSAGE);
      }
      stmt.updateSlot.run(
        target.category,
        target.name,
        target.value,
        target.package,
        target.voltage,
        target.tolerance,
        target.quantity,
        target.status,
        target.note,
        target.tags,
        target.updated_at,
        setId,
        op.position,
      );
      break;
    }
    case 'slot.delete': {
      if (!setExists()) fail('所属存储集已不存在');
      if (mode === 'undo') {
        insertSlotSnapshot(setId, target);
      } else {
        const existing = stmt.getSlotRow.get(setId, op.position);
        if (!existing) fail(`仓位 #${pad(op.position)} 当前为空`);
        if (!before || !slotMatchesSnapshot(existing, before)) {
          throw new HttpError(409, SLOT_CONFLICT_MESSAGE);
        }
        stmt.deleteSlot.run(setId, op.position);
      }
      break;
    }
    case 'slot.move': {
      if (!setExists()) fail('所属存储集已不存在');
      if (!before || !after) fail('迁移数据不完整');
      const currentSnap = mode === 'undo' ? after : before;
      const expectedPos = currentSnap.position;
      const nextPos = target.position;
      const movingRow = stmt.getSlotRow.get(setId, expectedPos);
      if (!movingRow) fail(`仓位 #${pad(expectedPos)} 当前为空`);
      if (movingRow.updated_at !== currentSnap.updated_at) {
        throw new HttpError(409, SLOT_CONFLICT_MESSAGE);
      }
      if (stmt.getSlotRow.get(setId, nextPos)) fail(`仓位 #${pad(nextPos)} 已被占用`);
      stmt.deleteSlot.run(setId, expectedPos);
      insertSlotSnapshot(setId, target);
      break;
    }
    case 'set.create': {
      const snap = after;
      if (mode === 'undo') {
        const row = stmt.getSetRow.get(snap.id, userId);
        if (!row) fail('存储集已不存在');
        if (Number(row.occupied) > 0) {
          fail(`存储集「${row.name}」内仍有 ${Number(row.occupied)} 个元器件`);
        }
        if (Number(stmt.countSets.get(userId).count) <= 1) {
          fail('至少需要保留一个存储集');
        }
        stmt.deleteSet.run(snap.id, userId);
      } else {
        if (stmt.getAnySetRow.get(snap.id)) fail(`存储集编号 ${snap.id} 已被占用`);
        stmt.insertSetFull.run(
          snap.id,
          userId,
          snap.name,
          snap.note,
          snap.sort_order,
          snap.created_at,
          snap.updated_at,
        );
      }
      break;
    }
    case 'set.update': {
      const row = target;
      if (!stmt.getRawSetRow.get(row.id, userId)) fail('存储集已不存在');
      stmt.updateSetFull.run(
        row.name,
        row.note,
        row.sort_order,
        row.updated_at,
        row.id,
        userId,
      );
      break;
    }
    case 'set.delete': {
      const snap = before;
      if (mode === 'undo') {
        if (stmt.getAnySetRow.get(snap.id)) fail(`存储集编号 ${snap.id} 已被占用`);
        stmt.insertSetFull.run(
          snap.id,
          userId,
          snap.name,
          snap.note,
          snap.sort_order,
          snap.created_at,
          snap.updated_at,
        );
      } else {
        const row = stmt.getSetRow.get(snap.id, userId);
        if (!row) fail('存储集已不存在');
        if (Number(row.occupied) > 0) {
          fail(`存储集「${row.name}」内仍有 ${Number(row.occupied)} 个元器件`);
        }
        if (Number(stmt.countSets.get(userId).count) <= 1) {
          fail('至少需要保留一个存储集');
        }
        stmt.deleteSet.run(snap.id, userId);
      }
      break;
    }
    case 'set.move': {
      const ids = target;
      if (!Array.isArray(ids)) fail('排序数据不完整');
      const currentIds = stmt.allSetIdsOrdered.all(userId).map((row) => row.id);
      if (
        ids.length !== currentIds.length ||
        ids.some((id) => !currentIds.includes(id))
      ) {
        fail('存储集列表已发生变化');
      }
      ids.forEach((id, index) => {
        stmt.updateSetSortOrder.run(index + 1, id, userId);
      });
      break;
    }
    case 'slot.import': {
      if (!setExists()) fail('所属存储集已不存在');
      if (!before || !after || !Array.isArray(before.slots) || !Array.isArray(after.slots)) {
        fail('导入数据不完整');
      }
      const expectedSlots = mode === 'undo' ? after.slots : before.slots;
      const targetSlots = mode === 'undo' ? before.slots : after.slots;
      if (expectedSlots.length !== targetSlots.length) fail('导入数据不完整');
      for (const item of expectedSlots) {
        if (!item || !Number.isInteger(item.position)) fail('导入数据不完整');
        const existing = stmt.getSlotRow.get(setId, item.position);
        if (item.snapshot) {
          if (!slotMatchesSnapshot(existing, item.snapshot)) {
            throw new HttpError(409, SLOT_CONFLICT_MESSAGE);
          }
        } else if (existing) {
          throw new HttpError(409, SLOT_CONFLICT_MESSAGE);
        }
      }
      for (const item of targetSlots) {
        const existing = stmt.getSlotRow.get(setId, item.position);
        if (!item.snapshot) {
          if (existing) stmt.deleteSlot.run(setId, item.position);
          continue;
        }
        if (existing) {
          stmt.updateSlot.run(
            item.snapshot.category,
            item.snapshot.name,
            item.snapshot.value,
            item.snapshot.package,
            item.snapshot.voltage,
            item.snapshot.tolerance,
            item.snapshot.quantity,
            item.snapshot.status,
            item.snapshot.note,
            item.snapshot.tags,
            item.snapshot.updated_at,
            setId,
            item.position,
          );
        } else {
          insertSlotSnapshot(setId, item.snapshot);
        }
      }
      break;
    }
    case 'slot.bom': {
      if (!setExists()) fail('所属存储集已不存在');
      if (!before || !after || !Array.isArray(before.slots) || !Array.isArray(after.slots)) {
        fail('BOM 扣减数据不完整');
      }
      const expectedSlots = mode === 'undo' ? after.slots : before.slots;
      const targetSlots = mode === 'undo' ? before.slots : after.slots;
      if (expectedSlots.length !== targetSlots.length) fail('BOM 扣减数据不完整');
      for (const item of expectedSlots) {
        if (!item || !Number.isInteger(item.position)) fail('BOM 扣减数据不完整');
        const existing = stmt.getSlotRow.get(setId, item.position);
        if (!slotMatchesSnapshot(existing, item.snapshot)) {
          throw new HttpError(409, SLOT_CONFLICT_MESSAGE);
        }
      }
      for (const item of targetSlots) {
        if (!item || !Number.isInteger(item.position)) fail('BOM 扣减数据不完整');
        const existing = stmt.getSlotRow.get(setId, item.position);
        if (!existing) fail(`仓位 #${pad(item.position)} 当前为空`);
        stmt.updateSlot.run(
          item.snapshot.category,
          item.snapshot.name,
          item.snapshot.value,
          item.snapshot.package,
          item.snapshot.voltage,
          item.snapshot.tolerance,
          item.snapshot.quantity,
          item.snapshot.status,
          item.snapshot.note,
          item.snapshot.tags,
          item.snapshot.updated_at,
          setId,
          item.position,
        );
      }
      break;
    }
    default:
      fail('未知的操作类型');
  }
}

function resolveActiveSetId(op, mode, userId) {
  if (op.kind === 'set.create' && mode === 'undo') return null;
  if (op.kind === 'set.delete' && mode === 'redo') return null;
  if (
    op.set_id !== null &&
    op.set_id !== undefined &&
    stmt.getRawSetRow.get(op.set_id, userId)
  ) {
    return op.set_id;
  }
  return null;
}

function applyHistoryStep(mode) {
  const userId = requireActorId();
  const op = mode === 'undo' ? stmt.lastUndoable.get(userId) : stmt.firstRedoable.get(userId);
  const actionName = mode === 'undo' ? '撤销' : '重做';
  if (!op) {
    throw new HttpError(409, `没有可以${actionName}的操作`);
  }

  const activeSetId = withTransaction(() => {
    applyOperation(op, mode, userId);
    stmt.markOperation.run(mode === 'undo' ? 1 : 0, op.id, userId);

    const affectedSet =
      op.set_id !== null && op.set_id !== undefined
        ? stmt.getRawSetRow.get(op.set_id, userId)
        : null;
    if (affectedSet) {
      logActivity(
        op.set_id,
        op.set_name || affectedSet.name,
        mode === 'undo' ? 'undo' : 'redo',
        op.position ?? null,
        `${actionName}：${op.label}`,
      );
    }
    return resolveActiveSetId(op, mode, userId);
  });

  return {
    action: mode,
    label: op.label,
    kind: op.kind,
    activeSetId,
    ...getBootstrapData(),
  };
}

export function undoLast() {
  return applyHistoryStep('undo');
}

export function redoLast() {
  return applyHistoryStep('redo');
}

export function getHistoryState() {
  const userId = requireActorId();
  const undoRow = stmt.lastUndoable.get(userId);
  const redoRow = stmt.firstRedoable.get(userId);
  const counts = stmt.historyCounts.get(userId);
  return {
    canUndo: Boolean(undoRow),
    canRedo: Boolean(redoRow),
    undoLabel: undoRow?.label ?? null,
    redoLabel: redoRow?.label ?? null,
    undoCount: Number(counts?.undo_count ?? 0),
    redoCount: Number(counts?.redo_count ?? 0),
  };
}

export function getBootstrapData() {
  const sets = listSets();
  const slotsBySet = {};
  for (const set of sets) {
    slotsBySet[String(set.id)] = listSlots(set.id).slots;
  }
  return {
    sets,
    slotsBySet,
    categories: listCategories(),
    fieldOptions: listFieldOptions(),
    history: getHistoryState(),
  };
}

/* ------------------------------ 初始化与归属 ------------------------------ */

function seedIfEmpty() {
  const { count } = stmt.countSetsAll.get();
  if (Number(count) > 0) return;
  const { count: userCount } = stmt.countUsers.get();
  if (Number(userCount) > 0) return;

  const now = new Date().toISOString();
  db.exec('BEGIN');
  try {
    const mainResult = stmt.insertSet.run(null, MAIN_SET_NAME, MAIN_SET_NOTE, 1, now, now);
    const mainId = Number(mainResult.lastInsertRowid);
    stmt.insertSet.run(null, EXTRA_SET_NAME, EXTRA_SET_NOTE, 2, now, now);

    for (const item of SEED_SLOTS) {
      stmt.insertSlot.run(
        mainId,
        item.position,
        item.category,
        item.name,
        item.value ?? '',
        item.package ?? '',
        item.voltage ?? '',
        item.tolerance ?? '',
        item.quantity ?? 1,
        item.status ?? 'ok',
        item.note ?? '',
        JSON.stringify(item.tags ?? []),
        now,
        now,
      );
    }
    stmt.insertActivity.run(
      null,
      '',
      mainId,
      MAIN_SET_NAME,
      null,
      'seed',
      `从《合并表.xlsx》导入 ${SEED_SLOTS.length} 个初始仓位`,
      now,
    );
    db.exec('COMMIT;');
  } catch (error) {
    db.exec('ROLLBACK;');
    throw error;
  }
}

function rememberFieldOptionFor(userId, field, rawValue, at) {
  const value = String(rawValue ?? '').trim();
  if (!value) return;
  stmt.insertFieldOption.run(userId, field, value, at);
}

function rememberFieldOptionsFor(userId, payload, at) {
  for (const field of OPTION_FIELDS) rememberFieldOptionFor(userId, field, payload[field], at);
}

/** 启动时修正历史仓位中的手工单位/大小写写法，并按所属用户回填下拉参数选项。 */
function normalizeExistingSlotData() {
  const rows = db
    .prepare(
      `SELECT slots.set_id, slots.position, slots.category, slots.name,
              slots.package, slots.voltage, slots.tolerance,
              sets.user_id AS owner_user_id
       FROM slots JOIN sets ON sets.id = slots.set_id`,
    )
    .all();
  const update = db.prepare(
    'UPDATE slots SET name = ?, voltage = ?, tolerance = ? WHERE set_id = ? AND position = ?',
  );
  const now = new Date().toISOString();
  let changed = 0;
  for (const row of rows) {
    const ownerUserId = Number.isInteger(row.owner_user_id) ? row.owner_user_id : 0;
    const name = canonicalValuedName(row.category, row.name);
    const voltage = canonicalVoltage(row.voltage);
    const tolerance = canonicalTolerance(row.tolerance);
    if (name !== row.name || voltage !== row.voltage || tolerance !== row.tolerance) {
      update.run(name, voltage, tolerance, row.set_id, row.position);
      changed += 1;
    }
    rememberFieldOptionsFor(
      ownerUserId,
      { package: row.package, voltage, tolerance },
      now,
    );
  }
  if (changed > 0) {
    console.log(`[the-ic] 已规范 ${changed} 个仓位的单位与参数写法`);
  }
}

/** 旧库/种子数据中尚未归属的仓位引用了未知类别时，先补录到 user_id=0，之后随管理员认领。 */
function backfillLegacyCategories() {
  const rows = db
    .prepare(
      `SELECT DISTINCT slots.category AS category
       FROM slots JOIN sets ON sets.id = slots.set_id
       WHERE sets.user_id IS NULL`,
    )
    .all();
  if (rows.length === 0) return;

  const existingRows = db
    .prepare('SELECT key, label FROM categories WHERE user_id = 0')
    .all();
  const existingKeys = new Set(existingRows.map((row) => row.key));
  const existingLabels = new Set(
    existingRows.map((row) => String(row.label ?? '').toLowerCase()),
  );
  const now = new Date().toISOString();
  let order = Number(
    db
      .prepare('SELECT COALESCE(MAX(sort_order), 0) AS max FROM categories WHERE user_id = 0')
      .get().max ?? 0,
  );

  for (const row of rows) {
    const key = String(row.category ?? '').trim();
    if (!key || existingKeys.has(key)) continue;
    const builtinIndex = BUILTIN_CATEGORIES.findIndex((item) => item.key === key);
    if (builtinIndex >= 0) {
      const category = BUILTIN_CATEGORIES[builtinIndex];
      if (existingLabels.has(category.label.toLowerCase())) continue;
      stmt.insertCategoryIgnore.run(
        0,
        category.key,
        category.label,
        category.short,
        category.icon,
        category.en,
        category.pinyin,
        category.valueUnits ? JSON.stringify(category.valueUnits) : null,
        category.valueLabel ?? null,
        category.namePlaceholder,
        category.valuePlaceholder,
        builtinIndex + 1,
        1,
        now,
        now,
      );
      existingKeys.add(category.key);
      existingLabels.add(category.label.toLowerCase());
    } else {
      const label = key;
      if (existingLabels.has(label.toLowerCase())) continue;
      order += 1;
      const short = label.length > 6 ? label.slice(0, 6) : label;
      stmt.insertCategoryIgnore.run(
        0,
        key,
        label,
        short,
        'other',
        key,
        '',
        null,
        null,
        '如 型号或名称',
        '如 参数 / 型号（选填）',
        order,
        0,
        now,
        now,
      );
      existingKeys.add(key);
      existingLabels.add(label.toLowerCase());
    }
  }
}

/** 为某个用户补齐内置类型，并兼容其历史仓位中引用的未知类别。 */
function ensureUserCategoriesInternal(userId) {
  const existingRows = db
    .prepare('SELECT key, label FROM categories WHERE user_id = ?')
    .all(userId);
  const existingKeys = new Set(existingRows.map((row) => row.key));
  const existingLabels = new Set(
    existingRows.map((row) => String(row.label ?? '').toLowerCase()),
  );
  const now = new Date().toISOString();
  let maxOrder = Number(
    db
      .prepare('SELECT COALESCE(MAX(sort_order), 0) AS max FROM categories WHERE user_id = ?')
      .get(userId).max ?? 0,
  );

  BUILTIN_CATEGORIES.forEach((category, index) => {
    if (existingKeys.has(category.key)) return;
    if (existingLabels.has(category.label.toLowerCase())) return;
    stmt.insertCategoryIgnore.run(
      userId,
      category.key,
      category.label,
      category.short,
      category.icon,
      category.en,
      category.pinyin,
      category.valueUnits ? JSON.stringify(category.valueUnits) : null,
      category.valueLabel ?? null,
      category.namePlaceholder,
      category.valuePlaceholder,
      index + 1,
      1,
      now,
      now,
    );
    existingKeys.add(category.key);
    existingLabels.add(category.label.toLowerCase());
    maxOrder = Math.max(maxOrder, index + 1);
  });

  for (const row of stmt.distinctSlotCategories.all(userId)) {
    const key = String(row.category ?? '').trim();
    if (!key || existingKeys.has(key)) continue;
    if (existingLabels.has(key.toLowerCase())) continue;
    maxOrder += 1;
    const short = key.length > 6 ? key.slice(0, 6) : key;
    stmt.insertCategoryIgnore.run(
      userId,
      key,
      key,
      short,
      'other',
      key,
      '',
      null,
      null,
      '如 型号或名称',
      '如 参数 / 型号（选填）',
      maxOrder,
      0,
      now,
      now,
    );
    existingKeys.add(key);
    existingLabels.add(key.toLowerCase());
  }
}

/** 新用户初始化：内置 9 个类型 + 两个空存储集。 */
export function provisionUserInventory(userId) {
  if (!Number.isInteger(userId) || userId < 1) {
    throw new HttpError(400, '用户编号不正确');
  }
  withTransaction(() => {
    ensureUserCategoriesInternal(userId);
    if (Number(stmt.countSets.get(userId).count) === 0) {
      const now = new Date().toISOString();
      stmt.insertSet.run(userId, USER_SET_NAME, USER_SET_NOTE, 1, now, now);
      stmt.insertSet.run(userId, USER_EXTRA_SET_NAME, USER_EXTRA_SET_NOTE, 2, now, now);
    }
  });
}

/** 初始管理员创建时认领旧版单用户数据与种子数据。 */
export function claimLegacyDataForUser(userId, username = '') {
  if (!Number.isInteger(userId) || userId < 1) {
    throw new HttpError(400, '用户编号不正确');
  }
  withTransaction(() => {
    db.prepare('UPDATE sets SET user_id = ? WHERE user_id IS NULL').run(userId);

    db.prepare(
      `INSERT OR IGNORE INTO categories
         (user_id, key, label, short, icon, en, pinyin, value_units, value_label,
          name_placeholder, value_placeholder, sort_order, built_in, created_at, updated_at)
       SELECT ?, key, label, short, icon, en, pinyin, value_units, value_label,
          name_placeholder, value_placeholder, sort_order, built_in, created_at, updated_at
       FROM categories WHERE user_id = 0`,
    ).run(userId);
    db.prepare('DELETE FROM categories WHERE user_id = 0').run();

    db.prepare(
      `INSERT OR IGNORE INTO field_options (user_id, field, value, created_at)
       SELECT ?, field, value, created_at FROM field_options WHERE user_id = 0 ORDER BY id ASC`,
    ).run(userId);
    db.prepare('DELETE FROM field_options WHERE user_id = 0').run();

    db.prepare('UPDATE operations SET user_id = ? WHERE user_id IS NULL').run(userId);
    db.prepare(
      `UPDATE activity
       SET user_id = ?,
           username = CASE WHEN username IS NULL OR username = '' THEN ? ELSE username END
       WHERE user_id IS NULL`,
    ).run(userId, username);

    ensureUserCategoriesInternal(userId);
    if (Number(stmt.countSets.get(userId).count) === 0) {
      const now = new Date().toISOString();
      stmt.insertSet.run(userId, USER_SET_NAME, USER_SET_NOTE, 1, now, now);
      stmt.insertSet.run(userId, USER_EXTRA_SET_NAME, USER_EXTRA_SET_NOTE, 2, now, now);
    }
  });
}

export function getSystemStats() {
  const users = Number(db.prepare('SELECT COUNT(*) AS count FROM users').get().count);
  const sets = Number(db.prepare('SELECT COUNT(*) AS count FROM sets').get().count);
  const occupied = Number(
    db
      .prepare(
        'SELECT COUNT(*) AS count FROM slots JOIN sets ON sets.id = slots.set_id',
      )
      .get().count,
  );
  return { users, sets, occupied };
}

/* ------------------------------ 字段规范化 ------------------------------ */

const OPTION_FIELDS = ['package', 'voltage', 'tolerance'];
const VALUE_UNITS = {
  resistor: ['Ω', 'kΩ', 'MΩ'],
  capacitor: ['pF', 'nF', 'µF'],
};
const VALUE_UNIT_ALIASES = {
  Ω: ['ω', 'ohm', 'r'],
  kΩ: ['kω', 'kohm', 'k'],
  MΩ: ['mω', 'mohm', 'm'],
  pF: ['pf'],
  nF: ['nf'],
  µF: ['µf', 'μf', 'uf'],
};
const NUMERIC_VALUE = /^\d+(?:\.\d+)?$/;

/** 把电阻/电容的手工单位写法（如 47r、9.1k、1.5uf）规范为下拉可选单位。 */
function canonicalValuedName(category, rawName) {
  const units = VALUE_UNITS[category];
  if (!units) return String(rawName ?? '').trim();
  const name = String(rawName ?? '').trim();
  if (!name) return '';
  const lower = name.toLowerCase();
  const ordered = [...units].sort((a, b) => b.length - a.length);
  for (const unit of ordered) {
    const aliases = VALUE_UNIT_ALIASES[unit] ?? [unit.toLowerCase()];
    for (const alias of aliases) {
      if (!lower.endsWith(alias)) continue;
      const numeric = name.slice(0, name.length - alias.length).trim();
      if (NUMERIC_VALUE.test(numeric)) return `${numeric}${unit}`;
    }
  }
  if (NUMERIC_VALUE.test(name)) return `${name}${units[0]}`;
  return name;
}

function canonicalVoltage(raw) {
  const text = String(raw ?? '').trim();
  if (!text) return '';
  const plain = text.match(/^(\d+(?:\.\d+)?)\s*[vV]$/);
  if (plain) return `${plain[1]}V`;
  const prefixed = text.match(/^(\d+(?:\.\d+)?)\s*([kKmMuU])[vV]$/);
  if (prefixed) return `${prefixed[1]}${prefixed[2].toLowerCase()}V`;
  return text;
}

function canonicalTolerance(raw) {
  const text = String(raw ?? '').trim();
  if (!text) return '';
  let normalized = text.replace(/^\+\s*\/\s*-/, '±').replace(/^\+\s*-\s*/, '±');
  normalized = normalized.replace(/^±\s*/, '±');
  const percent = normalized.match(/^±?(\d+(?:\.\d+)?)\s*%$/);
  if (percent) return `±${percent[1]}%`;
  const pf = normalized.match(/^±(\d+(?:\.\d+)?)\s*pf$/i);
  if (pf) return `±${pf[1]}pF`;
  return text;
}

function rememberFieldOptions(payload, at) {
  const userId = requireActorId();
  rememberFieldOptionsFor(userId, payload, at);
}

function listFieldOptions() {
  const userId = requireActorId();
  const result = { package: [], voltage: [], tolerance: [] };
  for (const row of stmt.listFieldOptions.all(userId)) {
    if (Array.isArray(result[row.field])) result[row.field].push(row.value);
  }
  return result;
}

/* ------------------------------ 元器件类型 ------------------------------ */

export function listCategories() {
  const userId = requireActorId();
  return stmt.allCategories.all(userId).map(rowToCategory);
}

function normalizeCategoryLabel(raw) {
  const label = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : '';
  if (!label) {
    throw new HttpError(400, '请填写类型名称', { field: 'label' });
  }
  if (label.length > CATEGORY_NAME_MAX) {
    throw new HttpError(400, `类型名称不能超过 ${CATEGORY_NAME_MAX} 个字符`, {
      field: 'label',
    });
  }
  return label;
}

function normalizeCategoryIcon(raw) {
  const icon = typeof raw === 'string' ? raw.trim() : '';
  if (!/^[a-z0-9_-]{1,24}$/.test(icon)) {
    throw new HttpError(400, '请选择有效的图标', { field: 'icon' });
  }
  return icon;
}

export function createCategory(input) {
  const userId = requireActorId();
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new HttpError(400, '请求内容格式不正确');
  }
  const label = normalizeCategoryLabel(input.label);
  const icon = normalizeCategoryIcon(input.icon ?? 'other');
  if (stmt.findCategoryByLabel.get(userId, label, '')) {
    throw new HttpError(409, `已存在名为「${label}」的类型`, { field: 'label' });
  }

  const now = new Date().toISOString();
  return withTransaction(() => {
    let key = '';
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const candidate = `custom_${Date.now().toString(36)}_${Math.random()
        .toString(36)
        .slice(2, 6)}`;
      if (!stmt.getCategoryRow.get(userId, candidate)) {
        key = candidate;
        break;
      }
    }
    if (!key) {
      throw new HttpError(500, '无法生成类型标识，请重试');
    }
    const order = Number(stmt.maxCategoryOrder.get(userId).max ?? 0) + 1;
    const short = label.length > 6 ? label.slice(0, 6) : label;
    stmt.insertCategory.run(
      userId,
      key,
      label,
      short,
      icon,
      label,
      '',
      null,
      null,
      '如 型号或名称',
      '如 参数 / 型号（选填）',
      order,
      0,
      now,
      now,
    );
    return rowToCategory(stmt.getCategoryRow.get(userId, key));
  });
}

export function updateCategory(key, input) {
  const userId = requireActorId();
  if (typeof key !== 'string' || !key.trim()) {
    throw new HttpError(400, '类型标识不正确');
  }
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new HttpError(400, '请求内容格式不正确');
  }
  const row = stmt.getCategoryRow.get(userId, key);
  if (!row) {
    throw new HttpError(404, '类型不存在');
  }

  let label = row.label;
  if (input.label !== undefined) {
    label = normalizeCategoryLabel(input.label);
    if (stmt.findCategoryByLabel.get(userId, label, key)) {
      throw new HttpError(409, `已存在名为「${label}」的类型`, { field: 'label' });
    }
  }
  let icon = row.icon;
  if (input.icon !== undefined) {
    icon = normalizeCategoryIcon(input.icon);
  }
  const short = row.built_in
    ? row.short || label
    : label.length > 6
      ? label.slice(0, 6)
      : label;
  const now = new Date().toISOString();
  stmt.updateCategory.run(label, short, icon, now, userId, key);
  return rowToCategory(stmt.getCategoryRow.get(userId, key));
}

export function deleteCategory(key) {
  const userId = requireActorId();
  if (typeof key !== 'string' || !key.trim()) {
    throw new HttpError(400, '类型标识不正确');
  }
  const row = stmt.getCategoryRow.get(userId, key);
  if (!row) {
    throw new HttpError(404, '类型不存在');
  }
  if (key === 'other') {
    throw new HttpError(400, '「其他」是兜底类型，不能删除');
  }
  const usage = Number(stmt.countCategoryUsage.get(userId, key).count ?? 0);
  if (usage > 0) {
    throw new HttpError(
      409,
      `类型「${row.label}」下仍有 ${usage} 个元器件，请先清空或修改这些仓位`,
    );
  }
  stmt.deleteCategory.run(userId, key);
  return rowToCategory(row);
}

/* ------------------------------- 存储集 ------------------------------- */

function assertSetId(setId) {
  if (!Number.isInteger(setId) || setId < 1) {
    throw new HttpError(400, '存储集编号不正确');
  }
}

function assertPosition(position) {
  if (!Number.isInteger(position) || position < 1 || position > SLOT_COUNT) {
    throw new HttpError(400, '仓位编号必须在 1–100 之间');
  }
}

function readSetFields(input, existing = null) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new HttpError(400, '请求内容格式不正确');
  }
  const source = { ...(existing ?? {}), ...input };

  const rawName = source.name;
  const name = typeof rawName === 'string' ? rawName.replace(/\s+/g, ' ').trim() : '';
  if (!name) {
    throw new HttpError(400, '请填写存储集名称', { field: 'name' });
  }
  if (name.length > SET_NAME_MAX) {
    throw new HttpError(400, `存储集名称不能超过 ${SET_NAME_MAX} 个字符`, { field: 'name' });
  }

  let note = '';
  if (source.note !== undefined && source.note !== null) {
    if (typeof source.note !== 'string') {
      throw new HttpError(400, '备注格式不正确', { field: 'note' });
    }
    note = source.note.trim();
  }
  if (note.length > SET_NOTE_MAX) {
    throw new HttpError(400, `备注不能超过 ${SET_NOTE_MAX} 个字符`, { field: 'note' });
  }

  return { name, note };
}

export function listSets() {
  const userId = requireActorId();
  return stmt.allSets.all(userId).map(rowToSet);
}

export function getSet(setId) {
  const userId = requireActorId();
  assertSetId(setId);
  const row = stmt.getSetRow.get(setId, userId);
  if (!row) throw new HttpError(404, '存储集不存在');
  return rowToSet(row);
}

function assertSetNameAvailable(name, exceptId = 0) {
  const userId = requireActorId();
  const duplicate = stmt.findSetByName.get(userId, name, exceptId);
  if (duplicate) {
    throw new HttpError(409, `已存在名为「${name}」的存储集`, { field: 'name' });
  }
}

export function createSet(input) {
  const userId = requireActorId();
  const { name, note } = readSetFields(input);
  assertSetNameAvailable(name);
  const now = new Date().toISOString();
  const setId = withTransaction(() => {
    const { max } = stmt.maxOrder.get(userId);
    const result = stmt.insertSet.run(userId, name, note, Number(max) + 1, now, now);
    const newId = Number(result.lastInsertRowid);
    const row = stmt.getRawSetRow.get(newId, userId);
    const label = `新建存储集「${name}」`;
    recordOperation({
      kind: 'set.create',
      label,
      setId: newId,
      setName: name,
      before: null,
      after: snapshotSetRow(row),
      at: now,
    });
    logActivity(newId, name, 'set-create', null, `创建存储集「${name}」`, now);
    return newId;
  });
  return getSet(setId);
}

export function updateSet(setId, input) {
  const userId = requireActorId();
  assertSetId(setId);
  const existing = getSet(setId);
  const { name, note } = readSetFields(input, existing);
  assertSetNameAvailable(name, setId);
  const now = new Date().toISOString();
  withTransaction(() => {
    const beforeRow = stmt.getRawSetRow.get(setId, userId);
    if (!beforeRow) throw new HttpError(404, '存储集不存在');
    stmt.updateSet.run(name, note, now, setId, userId);
    const afterRow = stmt.getRawSetRow.get(setId, userId);
    const label =
      name !== beforeRow.name
        ? `重命名存储集「${beforeRow.name}」→「${name}」`
        : `修改存储集「${name}」的备注`;
    recordOperation({
      kind: 'set.update',
      label,
      setId,
      setName: name,
      before: snapshotSetRow(beforeRow),
      after: snapshotSetRow(afterRow),
      at: now,
    });
    const summary =
      name !== beforeRow.name
        ? `存储集「${beforeRow.name}」重命名为「${name}」`
        : `更新存储集「${name}」的信息`;
    logActivity(setId, name, 'set-update', null, summary, now);
  });
  return getSet(setId);
}

export function deleteSet(setId) {
  const userId = requireActorId();
  assertSetId(setId);
  return withTransaction(() => {
    const existing = getSet(setId);
    const { count } = stmt.countSets.get(userId);
    if (Number(count) <= 1) {
      throw new HttpError(400, '至少需要保留一个存储集');
    }
    if (existing.occupied > 0) {
      throw new HttpError(
        409,
        `存储集「${existing.name}」内仍有 ${existing.occupied} 个元器件，请先清空后再删除`,
      );
    }
    const beforeRow = stmt.getRawSetRow.get(setId, userId);
    const now = new Date().toISOString();
    stmt.deleteSet.run(setId, userId);
    recordOperation({
      kind: 'set.delete',
      label: `删除存储集「${existing.name}」`,
      setId,
      setName: existing.name,
      before: snapshotSetRow(beforeRow),
      after: null,
      at: now,
    });
    return existing;
  });
}

export function moveSet(setId, direction) {
  const userId = requireActorId();
  assertSetId(setId);
  if (direction !== 'up' && direction !== 'down') {
    throw new HttpError(400, '移动方向只能是 up 或 down', { field: 'direction' });
  }
  return withTransaction(() => {
    const set = getSet(setId);
    const ids = stmt.allSetIdsOrdered.all(userId).map((row) => row.id);
    const index = ids.indexOf(setId);
    const targetIndex = index + (direction === 'up' ? -1 : 1);
    if (targetIndex < 0) {
      throw new HttpError(400, `存储集「${set.name}」已经在最前面`, {
        field: 'direction',
      });
    }
    if (targetIndex >= ids.length) {
      throw new HttpError(400, `存储集「${set.name}」已经在最后面`, {
        field: 'direction',
      });
    }

    const before = [...ids];
    [ids[index], ids[targetIndex]] = [ids[targetIndex], ids[index]];
    ids.forEach((id, orderIndex) => {
      stmt.updateSetSortOrder.run(orderIndex + 1, id, userId);
    });

    const label = `${direction === 'up' ? '上移' : '下移'}存储集「${set.name}」`;
    const now = new Date().toISOString();
    recordOperation({
      kind: 'set.move',
      label,
      setId,
      setName: set.name,
      before,
      after: [...ids],
      at: now,
    });
    logActivity(setId, set.name, 'move', null, label, now);
    return listSets();
  });
}

/* ------------------------------- 仓位 ------------------------------- */

function normalizePayload(input, existing = null) {
  const userId = requireActorId();
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new HttpError(400, '请求内容格式不正确');
  }

  const source = { ...(existing ?? {}), ...input };

  const category = String(source.category ?? '').trim();
  if (!category) {
    throw new HttpError(400, '请选择有效的元器件类别', { field: 'category' });
  }
  if (!stmt.getCategoryRow.get(userId, category)) {
    throw new HttpError(400, '请选择有效的元器件类别', { field: 'category' });
  }

  const readText = (field, label, maxLength) => {
    const value = source[field];
    if (value === undefined || value === null) return '';
    if (typeof value !== 'string' && typeof value !== 'number') {
      throw new HttpError(400, `${label}格式不正确`, { field });
    }
    const text = String(value).trim();
    if (text.length > maxLength) {
      throw new HttpError(400, `${label}不能超过 ${maxLength} 个字符`, { field });
    }
    return text;
  };

  const name = readText('name', '名称', 80);
  if (!name) {
    throw new HttpError(400, '请填写元器件名称 / 主标识', { field: 'name' });
  }

  const value = readText('value', '参数 / 型号', 80);
  const pkg = readText('package', '封装', 24);
  const voltage = readText('voltage', '耐压', 24);
  const tolerance = readText('tolerance', '误差', 24);
  const note = readText('note', '备注', 500);

  const rawQuantity =
    source.quantity === undefined || source.quantity === ''
      ? 1
      : Number(source.quantity);
  if (!Number.isInteger(rawQuantity) || rawQuantity < 0 || rawQuantity > 99999) {
    throw new HttpError(400, '数量必须是 0–99999 之间的整数', { field: 'quantity' });
  }

  let status = String(source.status ?? '').trim();
  if (!status) status = rawQuantity === 0 ? 'out' : 'ok';
  if (!STATUSES.includes(status)) {
    throw new HttpError(400, '请选择有效的库存状态', { field: 'status' });
  }
  if (rawQuantity === 0 && status === 'ok') status = 'out';

  let rawTags = source.tags;
  if (typeof rawTags === 'string') {
    rawTags = rawTags.split(/[,，;；]+/);
  }
  if (rawTags === undefined || rawTags === null) rawTags = [];
  if (!Array.isArray(rawTags)) {
    throw new HttpError(400, '标签格式不正确', { field: 'tags' });
  }
  const seen = new Set();
  const tags = [];
  for (const rawTag of rawTags) {
    if (typeof rawTag !== 'string' && typeof rawTag !== 'number') continue;
    const tag = String(rawTag).trim();
    if (!tag) continue;
    if (tag.length > 24) {
      throw new HttpError(400, '单个标签不能超过 24 个字符', { field: 'tags' });
    }
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    tags.push(tag);
    if (tags.length >= 8) break;
  }

  return {
    category,
    name,
    value,
    package: pkg,
    voltage,
    tolerance,
    quantity: rawQuantity,
    status,
    note,
    tags,
  };
}

export function listSlots(setId) {
  const set = getSet(setId);
  const map = new Map();
  for (const row of stmt.allSlots.all(setId)) {
    map.set(row.position, rowToSlot(row));
  }
  const slots = [];
  for (let position = 1; position <= SLOT_COUNT; position += 1) {
    slots.push(map.get(position) ?? makeEmptySlot(position));
  }
  return { set, slots };
}

export function getSlot(setId, position) {
  assertSetId(setId);
  assertPosition(position);
  getSet(setId);
  const row = stmt.getSlotRow.get(setId, position);
  return row ? rowToSlot(row) : makeEmptySlot(position);
}

export function createSlot(setId, position, input) {
  assertSetId(setId);
  assertPosition(position);
  return withTransaction(() => {
    const set = getSet(setId);
    if (stmt.getSlotRow.get(setId, position)) {
      throw new HttpError(409, `仓位 #${pad(position)} 已有元器件，请先清空或更换仓位`, {
        field: 'position',
      });
    }
    const payload = normalizePayload(input);
    const now = new Date().toISOString();
    rememberFieldOptions(payload, now);
    stmt.insertSlot.run(
      setId,
      position,
      payload.category,
      payload.name,
      payload.value,
      payload.package,
      payload.voltage,
      payload.tolerance,
      payload.quantity,
      payload.status,
      payload.note,
      JSON.stringify(payload.tags),
      now,
      now,
    );
    const afterRow = stmt.getSlotRow.get(setId, position);
    const label = `入库 #${pad(position)} · ${payload.name}`;
    recordOperation({
      kind: 'slot.create',
      label,
      setId,
      setName: set.name,
      position,
      before: null,
      after: snapshotSlotRow(afterRow),
      at: now,
    });
    logActivity(setId, set.name, 'create', position, label, now);
    return getSlot(setId, position);
  });
}

export function updateSlot(setId, position, input) {
  assertSetId(setId);
  assertPosition(position);
  return withTransaction(() => {
    const set = getSet(setId);
    const existingRow = stmt.getSlotRow.get(setId, position);
    if (!existingRow) {
      throw new HttpError(404, `仓位 #${pad(position)} 当前为空，无法更新`);
    }
    const before = snapshotSlotRow(existingRow);
    const existing = rowToSlot(existingRow);
    const payload = normalizePayload(input, existing);
    const now = new Date().toISOString();
    rememberFieldOptions(payload, now);
    stmt.updateSlot.run(
      payload.category,
      payload.name,
      payload.value,
      payload.package,
      payload.voltage,
      payload.tolerance,
      payload.quantity,
      payload.status,
      payload.note,
      JSON.stringify(payload.tags),
      now,
      setId,
      position,
    );
    const afterRow = stmt.getSlotRow.get(setId, position);
    recordOperation({
      kind: 'slot.update',
      label: `编辑 #${pad(position)} · ${payload.name}`,
      setId,
      setName: set.name,
      position,
      before,
      after: snapshotSlotRow(afterRow),
      at: now,
    });
    logActivity(setId, set.name, 'update', position, `更新 #${pad(position)} · ${payload.name}`, now);
    return getSlot(setId, position);
  });
}

export function deleteSlot(setId, position) {
  assertSetId(setId);
  assertPosition(position);
  return withTransaction(() => {
    const set = getSet(setId);
    const row = stmt.getSlotRow.get(setId, position);
    if (!row) {
      throw new HttpError(404, `仓位 #${pad(position)} 当前为空`);
    }
    const removed = rowToSlot(row);
    const before = snapshotSlotRow(row);
    const now = new Date().toISOString();
    stmt.deleteSlot.run(setId, position);
    const label = `清空 #${pad(position)} · ${removed.name}`;
    recordOperation({
      kind: 'slot.delete',
      label,
      setId,
      setName: set.name,
      position,
      before,
      after: null,
      at: now,
    });
    logActivity(setId, set.name, 'delete', position, label, now);
    return removed;
  });
}

export function moveSlot(setId, fromPosition, toPosition) {
  assertSetId(setId);
  assertPosition(fromPosition);
  assertPosition(toPosition);
  if (fromPosition === toPosition) {
    throw new HttpError(400, '目标仓位不能与源仓位相同', { field: 'to' });
  }
  return withTransaction(() => {
    const set = getSet(setId);
    const sourceRow = stmt.getSlotRow.get(setId, fromPosition);
    if (!sourceRow) {
      throw new HttpError(404, `仓位 #${pad(fromPosition)} 当前为空，无法迁移`);
    }
    if (stmt.getSlotRow.get(setId, toPosition)) {
      throw new HttpError(409, `仓位 #${pad(toPosition)} 已有元器件，请选择空仓位`, {
        field: 'to',
      });
    }

    const before = snapshotSlotRow(sourceRow);
    const movedName = sourceRow.name;
    const now = new Date().toISOString();
    stmt.deleteSlot.run(setId, fromPosition);
    stmt.insertSlot.run(
      setId,
      toPosition,
      sourceRow.category,
      sourceRow.name,
      sourceRow.value,
      sourceRow.package,
      sourceRow.voltage,
      sourceRow.tolerance,
      sourceRow.quantity,
      sourceRow.status,
      sourceRow.note,
      sourceRow.tags,
      sourceRow.created_at,
      now,
    );
    const afterRow = stmt.getSlotRow.get(setId, toPosition);
    const after = snapshotSlotRow(afterRow);
    const label = `迁移 #${pad(fromPosition)} → #${pad(toPosition)} · ${movedName}`;
    recordOperation({
      kind: 'slot.move',
      label,
      setId,
      setName: set.name,
      position: fromPosition,
      before,
      after,
      at: now,
    });
    logActivity(setId, set.name, 'move', toPosition, label, now);
    return {
      from: fromPosition,
      to: toPosition,
      slot: getSlot(setId, toPosition),
      history: getHistoryState(),
    };
  });
}

export function importSlots(setId, input) {
  const userId = requireActorId();
  assertSetId(setId);
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new HttpError(400, '请求内容格式不正确');
  }
  const rows = input.rows;
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new HttpError(400, '没有可导入的仓位数据');
  }
  if (rows.length > 500) {
    throw new HttpError(400, '单次导入最多支持 500 条数据');
  }
  const overwrite = Boolean(input.overwrite);

  return withTransaction(() => {
    const set = getSet(setId);
    const seen = new Set();
    const prepared = [];
    for (let index = 0; index < rows.length; index += 1) {
      const raw = rows[index];
      if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
        throw new HttpError(400, `第 ${index + 1} 行数据格式不正确`);
      }
      const position = Number(raw.position);
      assertPosition(position);
      if (seen.has(position)) {
        throw new HttpError(400, `仓位 #${pad(position)} 在导入列表中重复`, {
          field: 'position',
        });
      }
      seen.add(position);
      const payload = normalizePayload(raw);
      prepared.push({ position, payload });
    }

    const now = new Date().toISOString();
    const beforeSlots = [];
    const afterSlots = [];
    const skipped = [];
    let overwritten = 0;

    for (const item of prepared) {
      const existing = stmt.getSlotRow.get(setId, item.position);
      if (existing && !overwrite) {
        skipped.push(item.position);
        continue;
      }
      if (existing) overwritten += 1;
      rememberFieldOptionsFor(userId, item.payload, now);
      if (existing) {
        stmt.updateSlot.run(
          item.payload.category,
          item.payload.name,
          item.payload.value,
          item.payload.package,
          item.payload.voltage,
          item.payload.tolerance,
          item.payload.quantity,
          item.payload.status,
          item.payload.note,
          JSON.stringify(item.payload.tags),
          now,
          setId,
          item.position,
        );
      } else {
        stmt.insertSlot.run(
          setId,
          item.position,
          item.payload.category,
          item.payload.name,
          item.payload.value,
          item.payload.package,
          item.payload.voltage,
          item.payload.tolerance,
          item.payload.quantity,
          item.payload.status,
          item.payload.note,
          JSON.stringify(item.payload.tags),
          now,
          now,
        );
      }
      const afterRow = stmt.getSlotRow.get(setId, item.position);
      beforeSlots.push({
        position: item.position,
        snapshot: existing ? snapshotSlotRow(existing) : null,
      });
      afterSlots.push({
        position: item.position,
        snapshot: afterRow ? snapshotSlotRow(afterRow) : null,
      });
    }

    const imported = afterSlots.length;
    if (imported > 0) {
      const label =
        `导入 ${imported} 条仓位` +
        (skipped.length > 0 ? `（跳过 ${skipped.length} 个已有仓位）` : '');
      recordOperation({
        kind: 'slot.import',
        label,
        setId,
        setName: set.name,
        position: null,
        before: { slots: beforeSlots },
        after: { slots: afterSlots },
        at: now,
      });
      logActivity(
        setId,
        set.name,
        'import',
        null,
        `导入 ${imported} 条仓位` +
          (skipped.length > 0 ? `，跳过 ${skipped.length} 个已有仓位` : ''),
        now,
      );
    }

    return {
      imported,
      skipped: skipped.length,
      skippedPositions: skipped,
      overwritten,
      activeSetId: setId,
      ...getBootstrapData(),
    };
  });
}

export function deductBom(setId, input) {
  const userId = requireActorId();
  assertSetId(setId);
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new HttpError(400, '请求内容格式不正确');
  }
  const rows = input.rows;
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new HttpError(400, '没有需要扣减的 BOM 条目');
  }
  if (rows.length > 1000) {
    throw new HttpError(400, '单次扣减最多支持 1000 条 BOM 条目');
  }
  const multiplierRaw = input.multiplier === undefined ? 1 : Number(input.multiplier);
  if (!Number.isInteger(multiplierRaw) || multiplierRaw < 1 || multiplierRaw > 9999) {
    throw new HttpError(400, '板数倍率必须是 1–9999 之间的整数', { field: 'multiplier' });
  }
  if (input.allowShortage !== undefined && typeof input.allowShortage !== 'boolean') {
    throw new HttpError(400, 'allowShortage 必须是布尔值', { field: 'allowShortage' });
  }
  const allowShortage = input.allowShortage === true;

  return withTransaction(() => {
    const set = getSet(setId);
    const seen = new Set();
    const prepared = [];
    for (let index = 0; index < rows.length; index += 1) {
      const raw = rows[index];
      if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
        throw new HttpError(400, `第 ${index + 1} 行数据格式不正确`);
      }
      const position = Number(raw.position);
      assertPosition(position);
      if (seen.has(position)) {
        throw new HttpError(400, `第 ${index + 1} 行重复匹配到仓位 #${pad(position)}`, {
          field: 'position',
        });
      }
      seen.add(position);
      const perBoardQty = Number(raw.quantity);
      if (!Number.isInteger(perBoardQty) || perBoardQty < 1 || perBoardQty > 99999) {
        throw new HttpError(400, `第 ${index + 1} 行单板用量必须是 1–99999 的整数`, {
          field: 'quantity',
        });
      }
      const existing = stmt.getSlotRow.get(setId, position);
      if (!existing) {
        throw new HttpError(409, `第 ${index + 1} 行匹配的仓位 #${pad(position)} 当前为空`, {
          field: 'position',
        });
      }
      const need = perBoardQty * multiplierRaw;
      if (need > 99999999) {
        throw new HttpError(400, `第 ${index + 1} 行扣减数量过大`, { field: 'quantity' });
      }
      if (!allowShortage && Number(existing.quantity) < need) {
        throw new HttpError(
          409,
          `仓位 #${pad(position)} ·「${existing.name}」库存不足：需要 ${need}，现有 ${existing.quantity}`,
          { field: 'quantity' },
        );
      }
      const nextQuantity = Math.max(0, Number(existing.quantity) - need);
      const beforeSnapshot = snapshotSlotRow(existing);
      const beforeStatus = existing.status;
      let nextStatus = beforeStatus;
      if (nextQuantity === 0) nextStatus = 'out';
      else if (beforeStatus === 'out') nextStatus = 'ok';
      prepared.push({
        position,
        need,
        shortage: Math.max(0, need - Number(existing.quantity)),
        beforeRow: existing,
        beforeSnapshot,
        nextQuantity,
        nextStatus,
      });
    }

    const now = new Date().toISOString();
    const beforeSlots = [];
    const afterSlots = [];
    let shortaged = 0;
    for (const item of prepared) {
      stmt.updateSlot.run(
        item.beforeRow.category,
        item.beforeRow.name,
        item.beforeRow.value,
        item.beforeRow.package,
        item.beforeRow.voltage,
        item.beforeRow.tolerance,
        item.nextQuantity,
        item.nextStatus,
        item.beforeRow.note,
        item.beforeRow.tags,
        now,
        setId,
        item.position,
      );
      const afterRow = stmt.getSlotRow.get(setId, item.position);
      beforeSlots.push({ position: item.position, snapshot: item.beforeSnapshot });
      afterSlots.push({
        position: item.position,
        snapshot: afterRow ? snapshotSlotRow(afterRow) : null,
      });
      if (item.shortage > 0) shortaged += 1;
    }

    const label =
      multiplierRaw > 1
        ? `BOM 扣减 ${prepared.length} 项 ×${multiplierRaw}`
        : `BOM 扣减 ${prepared.length} 项`;
    recordOperation({
      kind: 'slot.bom',
      label,
      setId,
      setName: set.name,
      position: null,
      before: { slots: beforeSlots },
      after: { slots: afterSlots },
      at: now,
    });
    logActivity(
      setId,
      set.name,
      'bom',
      null,
      `${label}${shortaged > 0 ? `（${shortaged} 项库存不足已扣至 0）` : ''}`,
      now,
    );

    return {
      deducted: prepared.length,
      shortaged,
      activeSetId: setId,
      ...getBootstrapData(),
    };
  });
}

export function listActivity(setId, limit = 8) {
  const userId = requireActorId();
  assertSetId(setId);
  getSet(setId);
  const safeLimit = Number.isFinite(limit) ? Math.min(Math.max(Math.trunc(limit), 1), 50) : 8;
  return stmt.listActivity.all(setId, userId, safeLimit).map((row) => ({
    id: row.id,
    username: row.display_username ?? row.username ?? '',
    setId: row.set_id,
    setName: row.set_name,
    position: row.position,
    action: row.action,
    summary: row.summary,
    createdAt: row.created_at,
  }));
}

/* --------------------------------- 启动初始化 --------------------------------- */

migrateLegacySlotsIfNeeded();
applyTargetSchema();
prepareStatements();
seedIfEmpty();
normalizeExistingSlotData();
backfillLegacyCategories();
