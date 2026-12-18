import { DatabaseSync } from 'node:sqlite';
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

fs.mkdirSync(path.dirname(dbPath), { recursive: true });

export const SLOT_COUNT = 100;
export const SET_NAME_MAX = 24;
export const SET_NOTE_MAX = 80;
export const CATEGORIES = [
  'resistor',
  'capacitor',
  'diode',
  'transistor',
  'led',
  'ferrite',
  'ic',
  'connector',
  'other',
];
export const STATUSES = ['ok', 'low', 'out', 'reserved'];

const MAIN_SET_NAME = '贴片元件主库';
const MAIN_SET_NOTE = '由《合并表.xlsx》导入的初始仓位';
const EXTRA_SET_NAME = '扩展存储集';
const EXTRA_SET_NOTE = '备用空仓位，可重命名或删除';

export class HttpError extends Error {
  constructor(status, message, fields = undefined) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.fields = fields;
  }
}

const db = new DatabaseSync(dbPath);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA synchronous = NORMAL;');
db.exec('PRAGMA foreign_keys = ON;');

const SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS sets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE UNIQUE INDEX IF NOT EXISTS idx_sets_name_unique
    ON sets(name COLLATE NOCASE);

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

  CREATE TABLE IF NOT EXISTS activity (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    set_id INTEGER,
    set_name TEXT NOT NULL DEFAULT '',
    position INTEGER,
    action TEXT NOT NULL,
    summary TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_activity_set
    ON activity(set_id, id DESC);
`;

const pad = (position) => String(position).padStart(2, '0');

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

function createSchema() {
  db.exec(SCHEMA_SQL);
}

/**
 * 旧版本只有一张单仓库的 slots 表；检测到旧结构时迁移为“存储集 + 仓位”的复合主键结构。
 */
function migrateLegacyIfNeeded() {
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

    createSchema();

    const now = new Date().toISOString();
    const result = db
      .prepare(
        'INSERT INTO sets (name, note, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
      )
      .run(MAIN_SET_NAME, MAIN_SET_NOTE, 1, now, now);
    const legacySetId = Number(result.lastInsertRowid);

    db.prepare(
      `INSERT INTO sets (name, note, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`,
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

const stmt = {};

function prepareStatements() {
  stmt.countSets = db.prepare('SELECT COUNT(*) AS count FROM sets');
  stmt.maxOrder = db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS max FROM sets');
  stmt.allSets = db.prepare(`
    SELECT s.*, (SELECT COUNT(*) FROM slots WHERE slots.set_id = s.id) AS occupied
    FROM sets s
    ORDER BY s.sort_order ASC, s.id ASC
  `);
  stmt.getSetRow = db.prepare(`
    SELECT s.*, (SELECT COUNT(*) FROM slots WHERE slots.set_id = s.id) AS occupied
    FROM sets s
    WHERE s.id = ?
  `);
  stmt.insertSet = db.prepare(
    'INSERT INTO sets (name, note, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
  );
  stmt.updateSet = db.prepare(
    'UPDATE sets SET name = ?, note = ?, updated_at = ? WHERE id = ?',
  );
  stmt.deleteSet = db.prepare('DELETE FROM sets WHERE id = ?');
  stmt.findSetByName = db.prepare(
    'SELECT id FROM sets WHERE lower(name) = lower(?) AND id != ?',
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

  stmt.insertActivity = db.prepare(
    'INSERT INTO activity (set_id, set_name, position, action, summary, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  );
  stmt.listActivity = db.prepare(
    'SELECT * FROM activity WHERE set_id = ? ORDER BY id DESC LIMIT ?',
  );
  stmt.pruneActivity = db.prepare(`
    DELETE FROM activity
    WHERE id NOT IN (SELECT id FROM activity ORDER BY id DESC LIMIT 400)
  `);
}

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

function logActivity(setId, setName, action, position, summary, at = new Date().toISOString()) {
  stmt.insertActivity.run(setId, setName, position, action, summary, at);
  stmt.pruneActivity.run();
}

function seedIfEmpty() {
  const { count } = stmt.countSets.get();
  if (Number(count) > 0) return;

  const now = new Date().toISOString();
  db.exec('BEGIN');
  try {
    const mainResult = stmt.insertSet.run(MAIN_SET_NAME, MAIN_SET_NOTE, 1, now, now);
    const mainId = Number(mainResult.lastInsertRowid);
    stmt.insertSet.run(EXTRA_SET_NAME, EXTRA_SET_NOTE, 2, now, now);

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
    logActivity(
      mainId,
      MAIN_SET_NAME,
      'seed',
      null,
      `从《合并表.xlsx》导入 ${SEED_SLOTS.length} 个初始仓位`,
      now,
    );
    db.exec('COMMIT;');
  } catch (error) {
    db.exec('ROLLBACK;');
    throw error;
  }
}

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

function normalizePayload(input, existing = null) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new HttpError(400, '请求内容格式不正确');
  }

  const source = { ...(existing ?? {}), ...input };

  const category = String(source.category ?? '').trim();
  if (!CATEGORIES.includes(category)) {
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

migrateLegacyIfNeeded();
createSchema();
prepareStatements();
seedIfEmpty();

/* ------------------------------- 存储集 ------------------------------- */

export function listSets() {
  return stmt.allSets.all().map(rowToSet);
}

export function getSet(setId) {
  assertSetId(setId);
  const row = stmt.getSetRow.get(setId);
  if (!row) throw new HttpError(404, '存储集不存在');
  return rowToSet(row);
}

function assertSetNameAvailable(name, exceptId = 0) {
  const duplicate = stmt.findSetByName.get(name, exceptId);
  if (duplicate) {
    throw new HttpError(409, `已存在名为「${name}」的存储集`, { field: 'name' });
  }
}

export function createSet(input) {
  const { name, note } = readSetFields(input);
  assertSetNameAvailable(name);
  const now = new Date().toISOString();
  const { max } = stmt.maxOrder.get();
  const result = stmt.insertSet.run(name, note, Number(max) + 1, now, now);
  const setId = Number(result.lastInsertRowid);
  logActivity(setId, name, 'set-create', null, `创建存储集「${name}」`, now);
  return getSet(setId);
}

export function updateSet(setId, input) {
  assertSetId(setId);
  const existing = getSet(setId);
  const { name, note } = readSetFields(input, existing);
  assertSetNameAvailable(name, setId);
  const now = new Date().toISOString();
  stmt.updateSet.run(name, note, now, setId);
  const summary =
    name !== existing.name
      ? `存储集「${existing.name}」重命名为「${name}」`
      : `更新存储集「${name}」的信息`;
  logActivity(setId, name, 'set-update', null, summary, now);
  return getSet(setId);
}

export function deleteSet(setId) {
  assertSetId(setId);
  const existing = getSet(setId);
  const { count } = stmt.countSets.get();
  if (Number(count) <= 1) {
    throw new HttpError(400, '至少需要保留一个存储集');
  }
  if (existing.occupied > 0) {
    throw new HttpError(
      409,
      `存储集「${existing.name}」内仍有 ${existing.occupied} 个元器件，请先清空后再删除`,
    );
  }
  stmt.deleteSet.run(setId);
  return existing;
}

/* ------------------------------- 仓位 ------------------------------- */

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
  const set = getSet(setId);
  if (stmt.getSlotRow.get(setId, position)) {
    throw new HttpError(409, `仓位 #${pad(position)} 已有元器件，请先清空或更换仓位`, {
      field: 'position',
    });
  }
  const payload = normalizePayload(input);
  const now = new Date().toISOString();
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
  logActivity(setId, set.name, 'create', position, `入库 #${pad(position)} · ${payload.name}`, now);
  return getSlot(setId, position);
}

export function updateSlot(setId, position, input) {
  assertSetId(setId);
  assertPosition(position);
  const set = getSet(setId);
  const existingRow = stmt.getSlotRow.get(setId, position);
  if (!existingRow) {
    throw new HttpError(404, `仓位 #${pad(position)} 当前为空，无法更新`);
  }
  const existing = rowToSlot(existingRow);
  const payload = normalizePayload(input, existing);
  const now = new Date().toISOString();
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
  logActivity(setId, set.name, 'update', position, `更新 #${pad(position)} · ${payload.name}`, now);
  return getSlot(setId, position);
}

export function deleteSlot(setId, position) {
  assertSetId(setId);
  assertPosition(position);
  const set = getSet(setId);
  const row = stmt.getSlotRow.get(setId, position);
  if (!row) {
    throw new HttpError(404, `仓位 #${pad(position)} 当前为空`);
  }
  const removed = rowToSlot(row);
  const now = new Date().toISOString();
  stmt.deleteSlot.run(setId, position);
  logActivity(setId, set.name, 'delete', position, `清空 #${pad(position)} · ${removed.name}`, now);
  return removed;
}

export function listActivity(setId, limit = 8) {
  assertSetId(setId);
  getSet(setId);
  const safeLimit = Number.isFinite(limit) ? Math.min(Math.max(Math.trunc(limit), 1), 50) : 8;
  return stmt.listActivity.all(setId, safeLimit).map((row) => ({
    id: row.id,
    setId: row.set_id,
    setName: row.set_name,
    position: row.position,
    action: row.action,
    summary: row.summary,
    createdAt: row.created_at,
  }));
}

export { dbPath };
