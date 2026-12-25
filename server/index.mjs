import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  HttpError,
  SLOT_COUNT,
  createCategory,
  createSet,
  createSlot,
  deleteCategory,
  deleteSet,
  deleteSlot,
  getBootstrapData,
  getHistoryState,
  getSet,
  getSlot,
  listActivity,
  listCategories,
  listSets,
  listSlots,
  moveSet,
  moveSlot,
  redoLast,
  undoLast,
  updateCategory,
  updateSet,
  updateSlot,
  dbPath,
  closeDb,
  getSystemStats,
  importSlots,
  deductBom,
} from './db.mjs';
import { parseImportBuffer } from './import.mjs';
import { BomInputError, parseBomBuffer } from './bom.mjs';
import {
  ensureInitialAdmin,
  requireAuth,
  requireAdmin,
  loginWithPassword,
  revokeSessionFromRequest,
  getCurrentUser,
  changePassword,
  buildSessionCookie,
  buildClearSessionCookie,
  cleanupExpiredSessions,
  cleanupLoginFailures,
  listAdminUsers,
  createUserByAdmin,
  updateUserByAdmin,
  deleteUserByAdmin,
  getAdminOverview,
  listAdminActivity,
  registerUser,
  createApiToken,
  listApiTokens,
  revokeApiToken,
  requireApiToken,
  cleanupRegisterAttempts,
} from './auth.mjs';
import {
  listBackups,
  createBackup,
  resolveBackupDownload,
  autoBackupEnabled,
  safeCreateBackup,
  startBackupTimer,
} from './backups.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, '../dist');
const PORT = Number(process.env.PORT) || 3001;
const HOST = process.env.HOST || '127.0.0.1';

const STATUS_LABELS = {
  ok: '在库',
  low: '低库存',
  out: '缺货',
  reserved: '预留',
  empty: '空位',
};

const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";

function resolveTrustProxy(raw) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return 'loopback';
  const value = String(raw).trim();
  const lower = value.toLowerCase();
  if (lower === 'true') return true;
  if (lower === 'false' || lower === '0') return false;
  if (lower === '1') return 1;
  if (/^\d+$/.test(lower)) return Number(lower);
  return value;
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', resolveTrustProxy(process.env.IC_TRUST_PROXY));

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader(
    'Permissions-Policy',
    'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  );
  res.setHeader('Content-Security-Policy', CSP);
  if (req.path === '/api' || req.path.startsWith('/api/')) {
    res.setHeader('Cache-Control', 'no-store');
  }
  next();
});

app.use(express.json({ limit: '512kb' }));

function parsePosition(raw) {
  if (!/^\d{1,3}$/.test(raw)) {
    throw new HttpError(400, '仓位编号必须是 1–100 的整数');
  }
  const position = Number(raw);
  if (position < 1 || position > SLOT_COUNT) {
    throw new HttpError(400, '仓位编号必须在 1–100 之间');
  }
  return position;
}

function parseSetId(raw) {
  const text = String(raw ?? '');
  if (!/^\d{1,9}$/.test(text)) {
    throw new HttpError(400, '存储集编号不正确');
  }
  const id = Number(text);
  if (!Number.isInteger(id) || id < 1) {
    throw new HttpError(400, '存储集编号不正确');
  }
  return id;
}

function parseUserId(raw) {
  if (!/^\d{1,9}$/.test(raw)) {
    throw new HttpError(400, '用户编号不正确');
  }
  const id = Number(raw);
  if (!Number.isInteger(id) || id < 1) {
    throw new HttpError(400, '用户编号不正确');
  }
  return id;
}

function parseCategoryKey(raw) {
  const key = String(raw ?? '').trim();
  if (!key || key.length > 64 || !/^[a-zA-Z0-9_-]+$/.test(key)) {
    throw new HttpError(400, '类型标识不正确');
  }
  return key;
}

function csvCell(value) {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function buildSetCsv(setId) {
  const set = getSet(setId);
  const { slots } = listSlots(setId);
  const categoryLabels = new Map(
    listCategories().map((category) => [category.key, category.label]),
  );
  const header = [
    '存储集',
    '位置',
    '行',
    '列',
    '类别',
    '名称',
    '参数/型号',
    '封装',
    '耐压',
    '误差',
    '数量',
    '状态',
    '标签',
    '备注',
    '更新时间',
  ];
  const rows = slots.map((slot) => {
    const row = Math.floor((slot.position - 1) / 10) + 1;
    const col = ((slot.position - 1) % 10) + 1;
    return [
      set.name,
      slot.position,
      row,
      col,
      slot.occupied ? categoryLabels.get(slot.category) ?? slot.category : '',
      slot.name,
      slot.value,
      slot.package,
      slot.voltage,
      slot.tolerance,
      slot.occupied ? slot.quantity : '',
      STATUS_LABELS[slot.status] ?? slot.status,
      slot.tags.join(' / '),
      slot.note,
      slot.updatedAt ?? '',
    ];
  });
  const csv = `\uFEFF${[header, ...rows]
    .map((row) => row.map(csvCell).join(','))
    .join('\r\n')}\r\n`;
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  return { csv, setId, stamp };
}

function parseTokenId(raw) {
  const text = String(raw ?? '');
  if (!/^\d{1,9}$/.test(text) || Number(text) < 1) {
    throw new HttpError(400, 'API Token 编号不正确');
  }
  return Number(text);
}

/* --------------------------------- 公共接口 --------------------------------- */

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, time: new Date().toISOString() });
});

app.post('/api/auth/register', (req, res) => {
  const result = registerUser(req, req.body ?? {});
  res.setHeader(
    'Set-Cookie',
    buildSessionCookie(req, result.token, result.maxAgeSeconds),
  );
  res.status(201).json({ user: result.user });
});

app.post('/api/auth/login', (req, res) => {
  const result = loginWithPassword(req, req.body ?? {});
  res.setHeader(
    'Set-Cookie',
    buildSessionCookie(req, result.token, result.maxAgeSeconds),
  );
  res.json({ user: result.user });
});

app.post('/api/auth/logout', (req, res) => {
  revokeSessionFromRequest(req);
  res.setHeader('Set-Cookie', buildClearSessionCookie(req));
  res.json({ ok: true });
});

app.get('/api/auth/me', (req, res) => {
  res.json({ user: getCurrentUser(req) });
});

/* ------------------------------ 外部 API（Bearer Token） ------------------------------ */

app.use('/api/v1', requireApiToken);

app.get('/api/v1/me', (req, res) => {
  res.json({ user: req.user });
});

app.get('/api/v1/bootstrap', (_req, res) => {
  res.json(getBootstrapData());
});

app.get('/api/v1/sets', (_req, res) => {
  res.json({ sets: listSets() });
});

app.post('/api/v1/sets', (req, res) => {
  res.status(201).json({ set: createSet(req.body ?? {}) });
});

app.get('/api/v1/sets/:setId', (req, res) => {
  const setId = parseSetId(req.params.setId);
  res.json({ set: getSet(setId) });
});

app.patch('/api/v1/sets/:setId', (req, res) => {
  const setId = parseSetId(req.params.setId);
  res.json({ set: updateSet(setId, req.body ?? {}) });
});

app.delete('/api/v1/sets/:setId', (req, res) => {
  const setId = parseSetId(req.params.setId);
  res.json({ removed: deleteSet(setId) });
});

app.post('/api/v1/sets/:setId/move', (req, res) => {
  const setId = parseSetId(req.params.setId);
  const direction = req.body?.direction;
  if (direction !== 'up' && direction !== 'down') {
    throw new HttpError(400, '移动方向只能是 up 或 down', { field: 'direction' });
  }
  res.json({ sets: moveSet(setId, direction) });
});

app.get('/api/v1/sets/:setId/slots', (req, res) => {
  const setId = parseSetId(req.params.setId);
  res.json(listSlots(setId));
});

app.get('/api/v1/sets/:setId/slots/:position', (req, res) => {
  const setId = parseSetId(req.params.setId);
  const position = parsePosition(req.params.position);
  res.json({ slot: getSlot(setId, position) });
});

app.post('/api/v1/sets/:setId/slots/:position', (req, res) => {
  const setId = parseSetId(req.params.setId);
  const position = parsePosition(req.params.position);
  res.status(201).json({
    slot: createSlot(setId, position, req.body ?? {}),
    history: getHistoryState(),
  });
});

app.put('/api/v1/sets/:setId/slots/:position', (req, res) => {
  const setId = parseSetId(req.params.setId);
  const position = parsePosition(req.params.position);
  res.json({
    slot: updateSlot(setId, position, req.body ?? {}),
    history: getHistoryState(),
  });
});

app.delete('/api/v1/sets/:setId/slots/:position', (req, res) => {
  const setId = parseSetId(req.params.setId);
  const position = parsePosition(req.params.position);
  res.json({
    removed: deleteSlot(setId, position),
    history: getHistoryState(),
  });
});

app.post('/api/v1/sets/:setId/slots/:position/move', (req, res) => {
  const setId = parseSetId(req.params.setId);
  const position = parsePosition(req.params.position);
  const to = req.body?.to;
  if (!Number.isInteger(to) || to < 1 || to > SLOT_COUNT) {
    throw new HttpError(400, '目标仓位编号必须在 1–100 之间', { field: 'to' });
  }
  res.json(moveSlot(setId, position, to));
});

app.get('/api/v1/sets/:setId/activity', (req, res) => {
  const setId = parseSetId(req.params.setId);
  const limit = req.query.limit === undefined ? 20 : Number(req.query.limit);
  res.json({ activity: listActivity(setId, limit) });
});

app.get('/api/v1/sets/:setId/export.csv', (req, res) => {
  const setId = parseSetId(req.params.setId);
  const { csv, stamp } = buildSetCsv(setId);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="the-ic-set-${setId}-${stamp}.csv"`,
  );
  res.send(csv);
});

app.get('/api/v1/categories', (_req, res) => {
  res.json({ categories: listCategories() });
});

app.post('/api/v1/undo', (_req, res) => {
  res.json(undoLast());
});

app.post('/api/v1/redo', (_req, res) => {
  res.json(redoLast());
});

app.post(
  '/api/v1/bom/preview',
  express.raw({ type: () => true, limit: '5mb' }),
  (req, res) => {
    res.json(buildBomPreview(req));
  },
);

app.post('/api/v1/sets/:setId/bom/commit', (req, res) => {
  const setId = parseSetId(req.params.setId);
  res.json(deductBom(setId, req.body ?? {}));
});

app.use('/api/v1', (_req, res) => {
  res.status(404).json({ error: '接口不存在' });
});

/* ------------------------------ 以下接口需登录 ------------------------------ */

app.use('/api', requireAuth);

app.post('/api/auth/change-password', (req, res) => {
  res.json(changePassword(req, req.body ?? {}));
});

/* ------------------------------- API Token 管理 ------------------------------- */

app.get('/api/auth/tokens', (req, res) => {
  res.json({ tokens: listApiTokens(req) });
});

app.post('/api/auth/tokens', (req, res) => {
  res.status(201).json(createApiToken(req, req.body ?? {}));
});

app.delete('/api/auth/tokens/:id', (req, res) => {
  const id = parseTokenId(req.params.id);
  res.json({ removed: revokeApiToken(req, id), ok: true });
});


function buildBomPreview(req) {
  const setId = parseSetId(req.query.setId);
  const rawName = typeof req.query.filename === 'string' ? req.query.filename : '';
  if (!rawName || rawName.length > 200) {
    throw new HttpError(400, '请提供有效的文件名（filename 参数）');
  }
  if (!Buffer.isBuffer(req.body)) {
    throw new HttpError(400, '请上传 .xlsx 或 .csv 格式的 BOM 文件');
  }
  const { slots } = listSlots(setId);
  try {
    return parseBomBuffer({
      fileName: path.basename(rawName),
      buffer: req.body,
      slots,
    });
  } catch (error) {
    if (error instanceof BomInputError) {
      throw new HttpError(400, error.message);
    }
    throw error;
  }
}

/* ------------------------------- 导入文件 ------------------------------- */

app.post(
  '/api/import/preview',
  express.raw({ type: () => true, limit: '5mb' }),
  (req, res) => {
    const rawName = typeof req.query.filename === 'string' ? req.query.filename : '';
    if (!rawName || rawName.length > 200) {
      throw new HttpError(400, '请提供有效的文件名（filename 参数）');
    }
    const fileName = path.basename(rawName);
    if (!Buffer.isBuffer(req.body)) {
      throw new HttpError(400, '请上传 .xlsx 或 .csv 文件内容');
    }
    res.json(parseImportBuffer(fileName, req.body, listCategories()));
  },
);

app.post('/api/import/commit', (req, res) => {
  const setId = parseSetId(req.body?.setId);
  res.json(importSlots(setId, req.body ?? {}));
});

/* ------------------------------- BOM 扣减 ------------------------------- */

app.post(
  '/api/bom/preview',
  express.raw({ type: () => true, limit: '5mb' }),
  (req, res) => {
    res.json(buildBomPreview(req));
  },
);

app.post('/api/sets/:setId/bom/commit', (req, res) => {
  const setId = parseSetId(req.params.setId);
  res.json(deductBom(setId, req.body ?? {}));
});

/* ------------------------------- 存储集 ------------------------------- */

app.get('/api/sets', (_req, res) => {
  res.json({ sets: listSets() });
});

// 一次性返回所有存储集、仓位与可撤销状态，供前端做即时切换、跨集搜索与编辑。
app.get('/api/bootstrap', (_req, res) => {
  res.json(getBootstrapData());
});

/* ------------------------------ 元器件类型 ------------------------------ */

app.get('/api/categories', (_req, res) => {
  res.json({ categories: listCategories() });
});

app.post('/api/categories', (req, res) => {
  res.status(201).json({
    category: createCategory(req.body ?? {}),
    categories: listCategories(),
  });
});

app.patch('/api/categories/:key', (req, res) => {
  const key = parseCategoryKey(req.params.key);
  res.json({
    category: updateCategory(key, req.body ?? {}),
    categories: listCategories(),
  });
});

app.delete('/api/categories/:key', (req, res) => {
  const key = parseCategoryKey(req.params.key);
  res.json({
    removed: deleteCategory(key),
    categories: listCategories(),
  });
});

app.post('/api/sets', (req, res) => {
  res.status(201).json({
    set: createSet(req.body ?? {}),
    history: getHistoryState(),
  });
});

app.patch('/api/sets/:setId', (req, res) => {
  const setId = parseSetId(req.params.setId);
  res.json({
    set: updateSet(setId, req.body ?? {}),
    history: getHistoryState(),
  });
});

app.delete('/api/sets/:setId', (req, res) => {
  const setId = parseSetId(req.params.setId);
  res.json({
    removed: deleteSet(setId),
    history: getHistoryState(),
  });
});

app.post('/api/sets/:setId/move', (req, res) => {
  const setId = parseSetId(req.params.setId);
  const direction = req.body?.direction;
  if (direction !== 'up' && direction !== 'down') {
    throw new HttpError(400, '移动方向只能是 up 或 down', { field: 'direction' });
  }
  res.json({ sets: moveSet(setId, direction), history: getHistoryState() });
});

/* --------------------------- 操作撤销 / 重做 --------------------------- */

app.post('/api/undo', (_req, res) => {
  res.json(undoLast());
});

app.post('/api/redo', (_req, res) => {
  res.json(redoLast());
});

/* ------------------------------- 仓位 ------------------------------- */

app.get('/api/sets/:setId/slots', (req, res) => {
  const setId = parseSetId(req.params.setId);
  res.json(listSlots(setId));
});

app.get('/api/sets/:setId/slots/:position', (req, res) => {
  const setId = parseSetId(req.params.setId);
  const position = parsePosition(req.params.position);
  res.json({ slot: getSlot(setId, position) });
});

app.post('/api/sets/:setId/slots/:position', (req, res) => {
  const setId = parseSetId(req.params.setId);
  const position = parsePosition(req.params.position);
  res.status(201).json({
    slot: createSlot(setId, position, req.body ?? {}),
    history: getHistoryState(),
  });
});

app.put('/api/sets/:setId/slots/:position', (req, res) => {
  const setId = parseSetId(req.params.setId);
  const position = parsePosition(req.params.position);
  res.json({
    slot: updateSlot(setId, position, req.body ?? {}),
    history: getHistoryState(),
  });
});

app.delete('/api/sets/:setId/slots/:position', (req, res) => {
  const setId = parseSetId(req.params.setId);
  const position = parsePosition(req.params.position);
  res.json({
    removed: deleteSlot(setId, position),
    history: getHistoryState(),
  });
});

app.post('/api/sets/:setId/slots/:position/move', (req, res) => {
  const setId = parseSetId(req.params.setId);
  const position = parsePosition(req.params.position);
  const to = req.body?.to;
  if (!Number.isInteger(to) || to < 1 || to > SLOT_COUNT) {
    throw new HttpError(400, '目标仓位编号必须在 1–100 之间', { field: 'to' });
  }
  res.json(moveSlot(setId, position, to));
});

app.get('/api/sets/:setId/activity', (req, res) => {
  const setId = parseSetId(req.params.setId);
  const limit = req.query.limit === undefined ? 8 : Number(req.query.limit);
  res.json({ activity: listActivity(setId, limit) });
});

app.get('/api/sets/:setId/export.csv', (req, res) => {
  const setId = parseSetId(req.params.setId);
  const { csv, stamp } = buildSetCsv(setId);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="the-ic-set-${setId}-${stamp}.csv"`,
  );
  res.send(csv);
});

/* ------------------------------ 管理员接口 ------------------------------ */

app.use('/api/admin', requireAdmin);

app.get('/api/admin/overview', (_req, res) => {
  res.json({ overview: getAdminOverview() });
});

app.get('/api/admin/users', (_req, res) => {
  res.json({ users: listAdminUsers() });
});

app.post('/api/admin/users', (req, res) => {
  const user = createUserByAdmin(req.body ?? {});
  res.status(201).json({ user });
});

app.patch('/api/admin/users/:id', (req, res) => {
  const id = parseUserId(req.params.id);
  const user = updateUserByAdmin(req.user.id, id, req.body ?? {});
  res.json({ user });
});

app.delete('/api/admin/users/:id', (req, res) => {
  const id = parseUserId(req.params.id);
  const removed = deleteUserByAdmin(req.user.id, id);
  res.json({ removed, ok: true });
});

app.get('/api/admin/activity', (req, res) => {
  const limit = req.query.limit === undefined ? 100 : Number(req.query.limit);
  res.json({ activity: listAdminActivity(limit) });
});

app.get('/api/admin/backups', (_req, res) => {
  res.json({ backups: listBackups() });
});

app.post('/api/admin/backups', (_req, res) => {
  const backup = createBackup();
  res.status(201).json({ backup, backups: listBackups() });
});

app.get('/api/admin/backups/:name/download', (req, res, next) => {
  const resolved = resolveBackupDownload(req.params.name);
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${resolved.name}"`);
  res.setHeader('Content-Length', String(resolved.sizeBytes));
  const stream = fs.createReadStream(resolved.path);
  stream.on('error', (error) => {
    if (!res.headersSent) next(error);
    else res.destroy(error);
  });
  stream.pipe(res);
});

app.use('/api', (_req, res) => {
  res.status(404).json({ error: '接口不存在' });
});

/* ------------------------------- 静态页面 ------------------------------- */

if (fs.existsSync(path.join(distDir, 'index.html'))) {
  app.use(
    express.static(distDir, {
      index: false,
      setHeaders(res, filePath) {
        if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        }
      },
    }),
  );
  app.use((req, res, next) => {
    if (req.method === 'GET' && !req.path.startsWith('/api') && req.accepts('html')) {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distDir, 'index.html'));
      return;
    }
    next();
  });
}

/* ------------------------------- 错误处理 ------------------------------- */

app.use((err, _req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  if (err instanceof HttpError) {
    const body = { error: err.message };
    if (err.fields !== undefined) body.fields = err.fields;
    res.status(err.status).json(body);
    return;
  }
  if (err?.type === 'entity.parse.failed') {
    res.status(400).json({ error: '请求体不是有效的 JSON' });
    return;
  }
  if (err?.type === 'entity.too.large') {
    res.status(413).json({ error: '请求体过大' });
    return;
  }
  if (
    String(err?.message ?? '').includes('UNIQUE constraint failed: sets.name') ||
    String(err?.message ?? '').includes('UNIQUE constraint failed: sets.user_id, sets.name')
  ) {
    res.status(409).json({ error: '已存在同名存储集', fields: { field: 'name' } });
    return;
  }
  console.error('[server error]', err);
  res.status(500).json({ error: '服务器内部错误，请稍后重试' });
});

/* -------------------------------- 启动流程 -------------------------------- */

let adminInit;
try {
  adminInit = ensureInitialAdmin();
} catch (error) {
  console.error(`[the-ic] 启动失败：${error?.message ?? error}`);
  process.exit(1);
}

cleanupExpiredSessions();
cleanupLoginFailures();
cleanupRegisterAttempts();

if (adminInit.created) {
  if (adminInit.initialPassword) {
    console.log(
      `[the-ic] 已创建初始管理员 ${adminInit.username}，初始密码：${adminInit.initialPassword} 请登录后及时修改`,
    );
  } else {
    console.log(`[the-ic] 已创建初始管理员 ${adminInit.username}`);
  }
} else if (adminInit.username) {
  console.log(`[the-ic] 管理员账号 → ${adminInit.username}`);
}

let backupTimer = null;
if (autoBackupEnabled()) {
  const stats = getSystemStats();
  if (stats.users > 0 || stats.sets > 0) {
    safeCreateBackup('启动');
  }
  backupTimer = startBackupTimer();
}

const sessionCleanupTimer = setInterval(() => {
  try {
    cleanupExpiredSessions();
    cleanupLoginFailures();
    cleanupRegisterAttempts();
  } catch (error) {
    console.error('[the-ic] 清理过期会话失败：', error?.message ?? error);
  }
}, 60 * 60 * 1000);
sessionCleanupTimer.unref();

const server = app.listen(PORT, HOST, () => {
  const stats = getSystemStats();
  console.log(`[the-ic] API  → http://${HOST}:${PORT}`);
  console.log(
    `[the-ic] 数据 → ${dbPath}（${stats.users} 个用户，${stats.sets} 个存储集，共占用 ${stats.occupied} 个仓位）`,
  );
  if (fs.existsSync(path.join(distDir, 'index.html'))) {
    console.log(`[the-ic] 页面 → http://${HOST}:${PORT}`);
  } else {
    console.log('[the-ic] 尚未构建前端，开发模式请访问 Vite 地址 http://localhost:5173');
  }
});

server.on('error', (error) => {
  console.error(`[the-ic] 服务启动失败：${error?.message ?? error}`);
  process.exit(1);
});

let shuttingDown = false;
function shutdown(_signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  if (backupTimer) clearInterval(backupTimer);
  clearInterval(sessionCleanupTimer);
  const forceTimer = setTimeout(() => {
    try {
      server.closeAllConnections?.();
    } catch {
      /* ignore */
    }
    try {
      closeDb();
    } catch {
      /* ignore */
    }
    process.exit(1);
  }, 5000);
  forceTimer.unref();
  server.close(() => {
    clearTimeout(forceTimer);
    try {
      closeDb();
    } catch (error) {
      console.error('[the-ic] 关闭数据库失败：', error?.message ?? error);
    }
    process.exit(0);
  });
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
