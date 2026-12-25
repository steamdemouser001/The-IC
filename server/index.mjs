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
  deductBom,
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
} from './db.mjs';
import { BomInputError, parseBomBuffer } from './bom.mjs';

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

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '128kb' }));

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
  if (!/^\d{1,9}$/.test(raw)) {
    throw new HttpError(400, '存储集编号不正确');
  }
  const id = Number(raw);
  if (!Number.isInteger(id) || id < 1) {
    throw new HttpError(400, '存储集编号不正确');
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

app.get('/api/health', (_req, res) => {
  const sets = listSets();
  res.json({
    ok: true,
    sets: sets.length,
    slotsPerSet: SLOT_COUNT,
    occupied: sets.reduce((sum, set) => sum + set.occupied, 0),
    time: new Date().toISOString(),
  });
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

/* ------------------------------- BOM 扣减 ------------------------------- */

app.post(
  '/api/bom/preview',
  express.raw({ type: () => true, limit: '5mb' }),
  (req, res) => {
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
      res.json(
        parseBomBuffer({
          fileName: path.basename(rawName),
          buffer: req.body,
          slots,
        }),
      );
    } catch (error) {
      if (error instanceof BomInputError) {
        throw new HttpError(400, error.message);
      }
      throw error;
    }
  },
);

app.post('/api/sets/:setId/bom/commit', (req, res) => {
  const setId = parseSetId(req.params.setId);
  res.json(deductBom(setId, req.body ?? {}));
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
      slot.occupied
        ? categoryLabels.get(slot.category) ?? slot.category
        : '',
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
  const csv = `\uFEFF${[header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="the-ic-set-${setId}-${stamp}.csv"`,
  );
  res.send(csv);
});

app.use('/api', (_req, res) => {
  res.status(404).json({ error: '接口不存在' });
});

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

app.use((err, _req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message, fields: err.fields });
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
  if (String(err?.message ?? '').includes('UNIQUE constraint failed: sets.name')) {
    res.status(409).json({ error: '已存在同名存储集', fields: { field: 'name' } });
    return;
  }
  console.error('[server error]', err);
  res.status(500).json({ error: '服务器内部错误，请稍后重试' });
});

const server = app.listen(PORT, HOST, () => {
  const sets = listSets();
  const occupied = sets.reduce((sum, set) => sum + set.occupied, 0);
  console.log(`[the-ic] API  → http://${HOST}:${PORT}`);
  console.log(
    `[the-ic] 数据 → ${dbPath}（${sets.length} 个存储集，共占用 ${occupied} 个仓位）`,
  );
  if (fs.existsSync(path.join(distDir, 'index.html'))) {
    console.log(`[the-ic] 页面 → http://${HOST}:${PORT}`);
  } else {
    console.log('[the-ic] 尚未构建前端，开发模式请访问 Vite 地址 http://localhost:5173');
  }
});

function shutdown() {
  server.close(() => process.exit(0));
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
