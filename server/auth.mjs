import crypto from 'node:crypto';
import fs from 'node:fs';
import {
  HttpError,
  SLOT_COUNT,
  db,
  withTransaction,
  runWithActor,
  dbPath,
  backupsDir,
  provisionUserInventory,
  claimLegacyDataForUser,
} from './db.mjs';

const COOKIE_NAME = 'the_ic_session';
const SCRYPT_KEY_LENGTH = 64;
const SESSION_TOUCH_INTERVAL_MS = 5 * 60 * 1000;
const LOGIN_WINDOW_MS = 10 * 60 * 1000;
const LOGIN_MAX_FAILURES = 5;
const USERNAME_RE = /^[A-Za-z0-9_.-]{3,24}$/;
const BACKUP_FILE_RE = /^[A-Za-z0-9._-]+\.db$/;

/* ------------------------------- 密码与校验 ------------------------------- */

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, SCRYPT_KEY_LENGTH);
  return `scrypt$${salt.toString('base64url')}$${hash.toString('base64url')}`;
}

export function verifyPassword(password, stored) {
  if (typeof password !== 'string' || typeof stored !== 'string') return false;
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  try {
    const salt = Buffer.from(parts[1], 'base64url');
    const expected = Buffer.from(parts[2], 'base64url');
    if (salt.length === 0 || expected.length !== SCRYPT_KEY_LENGTH) return false;
    const actual = crypto.scryptSync(password, salt, SCRYPT_KEY_LENGTH);
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

const DUMMY_PASSWORD_HASH = hashPassword(crypto.randomBytes(18).toString('base64url'));

function normalizeUsername(raw) {
  const username = typeof raw === 'string' ? raw.trim() : '';
  if (!USERNAME_RE.test(username)) {
    throw new HttpError(
      400,
      '用户名需为 3–24 个字符，且只能包含字母、数字、点、下划线和短横线',
      { field: 'username' },
    );
  }
  return username;
}

function normalizeDisplayName(raw, fallback = '') {
  if (raw === undefined || raw === null) return fallback;
  if (typeof raw !== 'string') {
    throw new HttpError(400, '显示名称格式不正确', { field: 'displayName' });
  }
  const displayName = raw.trim();
  if (displayName.length > 32) {
    throw new HttpError(400, '显示名称不能超过 32 个字符', { field: 'displayName' });
  }
  return displayName;
}

function validatePassword(raw, field = 'password') {
  if (typeof raw !== 'string' || raw.length < 8 || raw.length > 128) {
    throw new HttpError(400, '密码长度需为 8–128 个字符', { field });
  }
  return raw;
}

function normalizeRole(raw) {
  if (raw !== 'admin' && raw !== 'user') {
    throw new HttpError(400, '角色只能是 admin 或 user', { field: 'role' });
  }
  return raw;
}

function normalizeDisabled(raw) {
  if (typeof raw === 'boolean') return raw;
  if (raw === 0 || raw === 1) return Boolean(raw);
  throw new HttpError(400, '停用状态格式不正确', { field: 'disabled' });
}

/* --------------------------------- 会话存储 --------------------------------- */

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function sessionDays() {
  const raw = process.env.IC_SESSION_DAYS;
  const days = Number(raw);
  if (!Number.isFinite(days)) return 7;
  return Math.min(365, Math.max(1, Math.floor(days)));
}

function shouldUseSecureCookie(req) {
  const raw = String(process.env.IC_COOKIE_SECURE ?? '').trim().toLowerCase();
  if (raw === 'true' || raw === '1') return true;
  if (raw === 'false' || raw === '0') return false;
  return Boolean(req.secure);
}

export function buildSessionCookie(req, token, maxAgeSeconds) {
  const parts = [
    `${COOKIE_NAME}=${token}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (shouldUseSecureCookie(req)) parts.push('Secure');
  return parts.join('; ');
}

export function buildClearSessionCookie(req) {
  const parts = [
    `${COOKIE_NAME}=`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
  ];
  if (shouldUseSecureCookie(req)) parts.push('Secure');
  return parts.join('; ');
}

function readSessionToken(req) {
  const header = req.headers?.cookie;
  if (!header || typeof header !== 'string') return '';
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const name = part.slice(0, index).trim();
    if (name !== COOKIE_NAME) continue;
    const value = part.slice(index + 1).trim();
    if (!value) return '';
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }
  return '';
}

function clientIp(req) {
  return String(req.ip || req.socket?.remoteAddress || '').slice(0, 64);
}

function clientUserAgent(req) {
  const raw = req.headers?.['user-agent'];
  return (typeof raw === 'string' ? raw : '').slice(0, 300);
}

export function cleanupExpiredSessions(nowIso = new Date().toISOString()) {
  return Number(stmt.deleteExpiredSessions.run(nowIso).changes ?? 0);
}

/* -------------------------------- 登录限流 -------------------------------- */

const loginFailures = new Map();
const registerAttempts = new Map();
const REGISTER_MAX_ATTEMPTS = 10;

export function cleanupLoginFailures(now = Date.now()) {
  for (const [key, times] of loginFailures) {
    const fresh = times.filter((time) => now - time < LOGIN_WINDOW_MS);
    if (fresh.length === 0) loginFailures.delete(key);
    else loginFailures.set(key, fresh);
  }
}

export function cleanupRegisterAttempts(now = Date.now()) {
  for (const [key, times] of registerAttempts) {
    const fresh = times.filter((time) => now - time < LOGIN_WINDOW_MS);
    if (fresh.length === 0) registerAttempts.delete(key);
    else registerAttempts.set(key, fresh);
  }
}

function registerLimitKey(req) {
  return clientIp(req);
}

function isRegisterRateLimited(key, now = Date.now()) {
  const times = (registerAttempts.get(key) ?? []).filter(
    (time) => now - time < LOGIN_WINDOW_MS,
  );
  if (times.length === 0) registerAttempts.delete(key);
  else registerAttempts.set(key, times);
  return times.length >= REGISTER_MAX_ATTEMPTS;
}

function recordRegisterAttempt(key, now = Date.now()) {
  const times = (registerAttempts.get(key) ?? []).filter(
    (time) => now - time < LOGIN_WINDOW_MS,
  );
  times.push(now);
  registerAttempts.set(key, times);
}

function loginLimitKey(req, username) {
  return `${clientIp(req)}|${username.toLowerCase()}`;
}

function isLoginRateLimited(key, now = Date.now()) {
  const times = (loginFailures.get(key) ?? []).filter(
    (time) => now - time < LOGIN_WINDOW_MS,
  );
  if (times.length === 0) loginFailures.delete(key);
  else loginFailures.set(key, times);
  return times.length >= LOGIN_MAX_FAILURES;
}

function recordLoginFailure(key, now = Date.now()) {
  const times = (loginFailures.get(key) ?? []).filter(
    (time) => now - time < LOGIN_WINDOW_MS,
  );
  times.push(now);
  loginFailures.set(key, times);
}

function clearLoginFailures(key) {
  loginFailures.delete(key);
}

/* --------------------------------- 用户查询 --------------------------------- */

const ADMIN_USER_SELECT = `
  SELECT u.*,
    (SELECT COUNT(*) FROM sets s WHERE s.user_id = u.id) AS set_count,
    (SELECT COUNT(*) FROM slots sl JOIN sets s ON s.id = sl.set_id WHERE s.user_id = u.id) AS occupied_count,
    (SELECT COUNT(*) FROM sessions se WHERE se.user_id = u.id AND se.expires_at > ?) AS active_sessions
  FROM users u
`;

const stmt = {
  countUsers: db.prepare('SELECT COUNT(*) AS count FROM users'),
  getUserById: db.prepare('SELECT * FROM users WHERE id = ?'),
  getUserByUsername: db.prepare(
    'SELECT * FROM users WHERE username = ? COLLATE NOCASE',
  ),
  insertUser: db.prepare(`
    INSERT INTO users
      (username, display_name, password_hash, role, disabled, created_at, updated_at, last_login_at)
    VALUES (?, ?, ?, ?, 0, ?, ?, NULL)
  `),
  updateLastLogin: db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?'),
  updateUserBasic: db.prepare(`
    UPDATE users SET display_name = ?, role = ?, disabled = ?, updated_at = ?
    WHERE id = ?
  `),
  updateUserWithPassword: db.prepare(`
    UPDATE users SET display_name = ?, role = ?, disabled = ?, password_hash = ?, updated_at = ?
    WHERE id = ?
  `),
  updatePassword: db.prepare(
    'UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?',
  ),
  deleteUserById: db.prepare('DELETE FROM users WHERE id = ?'),
  countEnabledAdmins: db.prepare(
    "SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND disabled = 0",
  ),
  listAdminUsers: db.prepare(`${ADMIN_USER_SELECT} ORDER BY u.id ASC`),
  getAdminUserById: db.prepare(`${ADMIN_USER_SELECT} WHERE u.id = ?`),

  insertSession: db.prepare(`
    INSERT INTO sessions
      (id, user_id, created_at, expires_at, last_seen_at, ip, user_agent)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `),
  getSessionWithUser: db.prepare(`
    SELECT u.*,
      s.id AS session_id,
      s.expires_at AS session_expires_at,
      s.last_seen_at AS session_last_seen_at
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.id = ?
  `),
  touchSession: db.prepare('UPDATE sessions SET last_seen_at = ? WHERE id = ?'),
  deleteSessionById: db.prepare('DELETE FROM sessions WHERE id = ?'),
  deleteSessionsByUser: db.prepare('DELETE FROM sessions WHERE user_id = ?'),
  deleteOtherSessions: db.prepare(
    'DELETE FROM sessions WHERE user_id = ? AND id != ?',
  ),
  deleteExpiredSessions: db.prepare('DELETE FROM sessions WHERE expires_at <= ?'),

  deleteOperationsByUser: db.prepare('DELETE FROM operations WHERE user_id = ?'),
  deleteFieldOptionsByUser: db.prepare('DELETE FROM field_options WHERE user_id = ?'),
  deleteCategoriesByUser: db.prepare('DELETE FROM categories WHERE user_id = ?'),
  deleteSetsByUser: db.prepare('DELETE FROM sets WHERE user_id = ?'),
  nullActivityUser: db.prepare('UPDATE activity SET user_id = NULL WHERE user_id = ?'),
};

const apiTokenStmt = {
  countByUser: db.prepare('SELECT COUNT(*) AS count FROM api_tokens WHERE user_id = ?'),
  listByUser: db.prepare(
    'SELECT * FROM api_tokens WHERE user_id = ? ORDER BY id DESC',
  ),
  insert: db.prepare(`
    INSERT INTO api_tokens (user_id, name, prefix, token_hash, created_at, last_used_at)
    VALUES (?, ?, ?, ?, ?, NULL)
  `),
  getByHash: db.prepare('SELECT * FROM api_tokens WHERE token_hash = ?'),
  getById: db.prepare('SELECT * FROM api_tokens WHERE id = ?'),
  touch: db.prepare('UPDATE api_tokens SET last_used_at = ? WHERE id = ?'),
  deleteById: db.prepare('DELETE FROM api_tokens WHERE id = ? AND user_id = ?'),
};

function toApiToken(row) {
  return {
    id: row.id,
    name: row.name,
    prefix: row.prefix,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at ?? null,
  };
}

function toAuthUser(row) {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name ?? '',
    role: row.role,
    disabled: Boolean(row.disabled),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastLoginAt: row.last_login_at ?? null,
  };
}

function toAdminUser(row) {
  return {
    ...toAuthUser(row),
    setCount: Number(row.set_count ?? 0),
    occupiedCount: Number(row.occupied_count ?? 0),
    activeSessions: Number(row.active_sessions ?? 0),
  };
}

function getAdminUserById(userId) {
  const row = stmt.getAdminUserById.get(new Date().toISOString(), userId);
  return row ? toAdminUser(row) : null;
}

/* ------------------------------ 初始管理员初始化 ------------------------------ */

export function ensureInitialAdmin() {
  if (Number(stmt.countUsers.get().count) > 0) {
    const admin = db
      .prepare("SELECT username FROM users WHERE role = 'admin' ORDER BY id ASC LIMIT 1")
      .get();
    return { created: false, username: admin?.username ?? null, initialPassword: null };
  }

  const rawUsername = process.env.IC_ADMIN_USERNAME;
  let username;
  try {
    username = normalizeUsername(
      rawUsername === undefined || rawUsername === '' ? 'admin' : rawUsername,
    );
  } catch (error) {
    throw new Error(`IC_ADMIN_USERNAME 不合法：${error?.message ?? error}`);
  }

  const rawPassword = process.env.IC_ADMIN_PASSWORD;
  let password;
  let generated = false;
  if (rawPassword === undefined || rawPassword === '') {
    password = crypto.randomBytes(12).toString('base64url');
    generated = true;
  } else {
    if (rawPassword.length < 8 || rawPassword.length > 128) {
      throw new Error('IC_ADMIN_PASSWORD 长度需为 8–128 个字符');
    }
    password = rawPassword;
  }

  const now = new Date().toISOString();
  const passwordHash = hashPassword(password);
  let userId;
  try {
    const result = stmt.insertUser.run(
      username,
      username,
      passwordHash,
      'admin',
      now,
      now,
    );
    userId = Number(result.lastInsertRowid);
  } catch (error) {
    if (String(error?.message ?? '').includes('UNIQUE')) {
      throw new Error('创建初始管理员失败：用户名已被占用');
    }
    throw error;
  }

  try {
    claimLegacyDataForUser(userId, username);
  } catch (error) {
    try {
      stmt.deleteUserById.run(userId);
    } catch {
      /* ignore cleanup failure */
    }
    throw error;
  }

  return {
    created: true,
    id: userId,
    username,
    initialPassword: generated ? password : null,
  };
}

/* ------------------------------- 登录/登出/鉴权 ------------------------------- */

function createSession(userId, req) {
  const token = crypto.randomBytes(32).toString('base64url');
  const id = hashToken(token);
  const now = new Date();
  const days = sessionDays();
  const expiresAt = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
  stmt.insertSession.run(
    id,
    userId,
    now.toISOString(),
    expiresAt.toISOString(),
    now.toISOString(),
    clientIp(req),
    clientUserAgent(req),
  );
  return { token, maxAgeSeconds: days * 24 * 60 * 60 };
}

export function registerUser(req, body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, '请求内容格式不正确');
  }
  cleanupLoginFailures();
  cleanupRegisterAttempts();
  const key = registerLimitKey(req);
  if (isRegisterRateLimited(key)) {
    throw new HttpError(429, '注册过于频繁，请稍后再试');
  }
  recordRegisterAttempt(key);

  const username = normalizeUsername(body.username);
  const password = validatePassword(body.password);
  let displayName = normalizeDisplayName(body.displayName, username);
  if (!displayName) displayName = username;

  if (stmt.getUserByUsername.get(username)) {
    throw new HttpError(409, '用户名已被占用', { field: 'username' });
  }

  const nowIso = new Date().toISOString();
  const passwordHash = hashPassword(password);
  let userId;
  try {
    const result = stmt.insertUser.run(
      username,
      displayName,
      passwordHash,
      'user',
      nowIso,
      nowIso,
    );
    userId = Number(result.lastInsertRowid);
  } catch (error) {
    if (String(error?.message ?? '').includes('UNIQUE')) {
      throw new HttpError(409, '用户名已被占用', { field: 'username' });
    }
    throw error;
  }

  try {
    provisionUserInventory(userId);
  } catch (error) {
    try {
      stmt.deleteUserById.run(userId);
    } catch {
      /* ignore cleanup failure */
    }
    throw error;
  }

  stmt.updateLastLogin.run(nowIso, userId);
  const session = createSession(userId, req);
  const row = stmt.getUserById.get(userId);
  return {
    user: toAuthUser(row),
    token: session.token,
    maxAgeSeconds: session.maxAgeSeconds,
  };
}

/* ------------------------------- API Token ------------------------------- */

export function listApiTokens(req) {
  if (!req.user) throw new HttpError(401, '请先登录');
  return apiTokenStmt.listByUser.all(req.user.id).map(toApiToken);
}

export function createApiToken(req, body) {
  if (!req.user) throw new HttpError(401, '请先登录');
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, '请求内容格式不正确');
  }
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name) {
    throw new HttpError(400, '请填写 Token 名称', { field: 'name' });
  }
  if (name.length > 40) {
    throw new HttpError(400, 'Token 名称不能超过 40 个字符', { field: 'name' });
  }
  const count = Number(apiTokenStmt.countByUser.get(req.user.id).count ?? 0);
  if (count >= 20) {
    throw new HttpError(400, '每个账号最多保留 20 个 API Token，请先吊销不用的 Token');
  }

  const rawToken = `ic_${crypto.randomBytes(32).toString('base64url')}`;
  const prefix = rawToken.slice(0, 11);
  const nowIso = new Date().toISOString();
  const result = apiTokenStmt.insert.run(
    req.user.id,
    name,
    prefix,
    hashToken(rawToken),
    nowIso,
  );
  const row = apiTokenStmt.getById.get(Number(result.lastInsertRowid));
  return { token: rawToken, record: toApiToken(row) };
}

export function revokeApiToken(req, tokenId) {
  if (!req.user) throw new HttpError(401, '请先登录');
  const row = apiTokenStmt.getById.get(tokenId);
  if (!row || row.user_id !== req.user.id) {
    throw new HttpError(404, 'API Token 不存在');
  }
  apiTokenStmt.deleteById.run(tokenId, req.user.id);
  return { id: row.id, name: row.name, ok: true };
}

function readBearerToken(req) {
  const header = req.headers?.authorization;
  if (typeof header !== 'string') return '';
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : '';
}

export function requireApiToken(req, res, next) {
  const token = readBearerToken(req);
  if (!token) {
    res.status(401).json({ error: '缺少 API Token' });
    return;
  }
  const row = apiTokenStmt.getByHash.get(hashToken(token));
  if (!row) {
    res.status(401).json({ error: 'API Token 无效或已失效' });
    return;
  }
  const userRow = stmt.getUserById.get(row.user_id);
  if (!userRow || Number(userRow.disabled) === 1) {
    res.status(401).json({ error: 'API Token 无效或已失效' });
    return;
  }
  const now = Date.now();
  const lastUsed = Date.parse(row.last_used_at ?? '');
  if (!Number.isFinite(lastUsed) || now - lastUsed > 60_000) {
    try {
      apiTokenStmt.touch.run(new Date(now).toISOString(), row.id);
    } catch {
      /* ignore touch failure */
    }
  }
  req.user = toAuthUser(userRow);
  req.apiTokenId = row.id;
  runWithActor({ id: req.user.id, username: req.user.username }, () => next());
}

export function loginWithPassword(req, body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, '请求内容格式不正确');
  }
  const username = typeof body.username === 'string' ? body.username.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!username) {
    throw new HttpError(400, '请输入用户名', { field: 'username' });
  }
  if (!password) {
    throw new HttpError(400, '请输入密码', { field: 'password' });
  }

  cleanupExpiredSessions();
  cleanupLoginFailures();
  const key = loginLimitKey(req, username);
  if (isLoginRateLimited(key)) {
    throw new HttpError(429, '登录尝试过于频繁，请稍后再试');
  }

  const row = stmt.getUserByUsername.get(username);
  let passwordOk = false;
  if (!row) {
    verifyPassword(password, DUMMY_PASSWORD_HASH);
  } else {
    passwordOk = verifyPassword(password, row.password_hash);
  }
  if (!row || !passwordOk) {
    recordLoginFailure(key);
    throw new HttpError(401, '用户名或密码错误');
  }
  if (Number(row.disabled) === 1) {
    throw new HttpError(403, '账号已被停用，请联系管理员');
  }

  clearLoginFailures(key);
  const nowIso = new Date().toISOString();
  stmt.updateLastLogin.run(nowIso, row.id);
  const session = createSession(row.id, req);
  return {
    user: toAuthUser({ ...row, last_login_at: nowIso }),
    token: session.token,
    maxAgeSeconds: session.maxAgeSeconds,
  };
}

export function revokeSessionFromRequest(req) {
  const token = readSessionToken(req);
  if (!token) return false;
  const result = stmt.deleteSessionById.run(hashToken(token));
  return Number(result.changes ?? 0) > 0;
}

export function authenticate(req) {
  const token = readSessionToken(req);
  if (!token) return null;
  const tokenHash = hashToken(token);
  const row = stmt.getSessionWithUser.get(tokenHash);
  if (!row) return null;
  const now = Date.now();
  const expiresAt = Date.parse(row.session_expires_at);
  if (!Number.isFinite(expiresAt) || expiresAt <= now || Number(row.disabled) === 1) {
    try {
      stmt.deleteSessionById.run(tokenHash);
    } catch {
      /* ignore cleanup failure */
    }
    return null;
  }
  const lastSeen = Date.parse(row.session_last_seen_at);
  if (!Number.isFinite(lastSeen) || now - lastSeen > SESSION_TOUCH_INTERVAL_MS) {
    try {
      stmt.touchSession.run(new Date(now).toISOString(), tokenHash);
    } catch {
      /* ignore touch failure */
    }
  }
  return {
    user: toAuthUser(row),
    sessionId: row.session_id,
    tokenHash,
  };
}

export function getCurrentUser(req) {
  const auth = authenticate(req);
  if (!auth) throw new HttpError(401, '请先登录');
  return auth.user;
}

export function requireAuth(req, res, next) {
  const auth = authenticate(req);
  if (!auth) {
    res.status(401).json({ error: '请先登录' });
    return;
  }
  req.user = auth.user;
  req.sessionId = auth.sessionId;
  runWithActor({ id: auth.user.id, username: auth.user.username }, () => next());
}

export function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    res.status(403).json({ error: '需要管理员权限' });
    return;
  }
  next();
}

export function changePassword(req, body) {
  if (!req.user) throw new HttpError(401, '请先登录');
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, '请求内容格式不正确');
  }
  const currentPassword = body.currentPassword;
  const newPassword = body.newPassword;
  const row = stmt.getUserById.get(req.user.id);
  if (!row) throw new HttpError(401, '请先登录');

  if (
    typeof currentPassword !== 'string' ||
    !verifyPassword(currentPassword, row.password_hash)
  ) {
    throw new HttpError(400, '当前密码不正确', { field: 'currentPassword' });
  }
  if (typeof newPassword !== 'string' || newPassword.length < 8 || newPassword.length > 128) {
    throw new HttpError(400, '新密码长度需为 8–128 个字符', { field: 'newPassword' });
  }
  if (newPassword === currentPassword) {
    throw new HttpError(400, '新密码不能与当前密码相同', { field: 'newPassword' });
  }

  const now = new Date().toISOString();
  const passwordHash = hashPassword(newPassword);
  withTransaction(() => {
    stmt.updatePassword.run(passwordHash, now, req.user.id);
    if (req.sessionId) {
      stmt.deleteOtherSessions.run(req.user.id, req.sessionId);
    } else {
      stmt.deleteSessionsByUser.run(req.user.id);
    }
  });
  return { ok: true };
}

/* ------------------------------- 管理员用户管理 ------------------------------- */

export function listAdminUsers() {
  const now = new Date().toISOString();
  return stmt.listAdminUsers.all(now).map(toAdminUser);
}

export function createUserByAdmin(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, '请求内容格式不正确');
  }
  const username = normalizeUsername(body.username);
  const password = validatePassword(body.password);
  let displayName = normalizeDisplayName(body.displayName, username);
  if (!displayName) displayName = username;
  let role = 'user';
  if (body.role !== undefined && body.role !== null) {
    role = normalizeRole(body.role);
  }

  if (stmt.getUserByUsername.get(username)) {
    throw new HttpError(409, '用户名已被占用', { field: 'username' });
  }

  const now = new Date().toISOString();
  const passwordHash = hashPassword(password);
  let userId;
  try {
    const result = stmt.insertUser.run(
      username,
      displayName,
      passwordHash,
      role,
      now,
      now,
    );
    userId = Number(result.lastInsertRowid);
  } catch (error) {
    if (String(error?.message ?? '').includes('UNIQUE')) {
      throw new HttpError(409, '用户名已被占用', { field: 'username' });
    }
    throw error;
  }

  try {
    provisionUserInventory(userId);
  } catch (error) {
    try {
      stmt.deleteUserById.run(userId);
    } catch {
      /* ignore cleanup failure */
    }
    throw error;
  }

  return getAdminUserById(userId);
}

export function updateUserByAdmin(actorId, userId, body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, '请求内容格式不正确');
  }
  const target = stmt.getUserById.get(userId);
  if (!target) {
    throw new HttpError(404, '用户不存在');
  }

  let displayName = target.display_name ?? '';
  let role = target.role;
  let disabled = Boolean(target.disabled);
  let nextPasswordHash = null;
  let revokeSessions = false;

  if (body.displayName !== undefined) {
    displayName = normalizeDisplayName(body.displayName, '');
  }
  if (body.role !== undefined) {
    role = normalizeRole(body.role);
  }
  if (body.disabled !== undefined) {
    disabled = normalizeDisabled(body.disabled);
    if (disabled) revokeSessions = true;
  }
  if (body.password !== undefined) {
    validatePassword(body.password, 'password');
    nextPasswordHash = hashPassword(body.password);
    revokeSessions = true;
  }

  if (userId === actorId && disabled) {
    throw new HttpError(400, '不能停用当前登录账号');
  }

  const wasEnabledAdmin = target.role === 'admin' && !Number(target.disabled);
  if (wasEnabledAdmin && (role === 'user' || disabled)) {
    const enabledAdmins = Number(stmt.countEnabledAdmins.get().count);
    if (enabledAdmins <= 1) {
      throw new HttpError(400, '至少需要保留一个启用中的管理员');
    }
  }

  const now = new Date().toISOString();
  withTransaction(() => {
    if (nextPasswordHash) {
      stmt.updateUserWithPassword.run(
        displayName,
        role,
        disabled ? 1 : 0,
        nextPasswordHash,
        now,
        userId,
      );
    } else {
      stmt.updateUserBasic.run(displayName, role, disabled ? 1 : 0, now, userId);
    }
    if (revokeSessions) {
      stmt.deleteSessionsByUser.run(userId);
    }
  });

  return getAdminUserById(userId);
}

export function deleteUserByAdmin(actorId, userId) {
  const target = stmt.getUserById.get(userId);
  if (!target) {
    throw new HttpError(404, '用户不存在');
  }
  if (userId === actorId) {
    throw new HttpError(400, '不能删除当前登录账号');
  }

  const wasEnabledAdmin = target.role === 'admin' && !Number(target.disabled);
  if (wasEnabledAdmin) {
    const enabledAdmins = Number(stmt.countEnabledAdmins.get().count);
    if (enabledAdmins <= 1) {
      throw new HttpError(400, '不能删除最后一个启用中的管理员');
    }
  }

  const removed = getAdminUserById(userId);
  withTransaction(() => {
    stmt.deleteSessionsByUser.run(userId);
    stmt.deleteOperationsByUser.run(userId);
    stmt.deleteFieldOptionsByUser.run(userId);
    stmt.deleteCategoriesByUser.run(userId);
    stmt.deleteSetsByUser.run(userId);
    stmt.nullActivityUser.run(userId);
    stmt.deleteUserById.run(userId);
  });
  return removed;
}

/* ----------------------------- 管理员统计与活动 ----------------------------- */

export function getAdminOverview() {
  const userCounts = db
    .prepare(`
      SELECT
        COUNT(*) AS total,
        COALESCE(SUM(CASE WHEN disabled = 0 THEN 1 ELSE 0 END), 0) AS active,
        COALESCE(SUM(CASE WHEN disabled = 1 THEN 1 ELSE 0 END), 0) AS disabled,
        COALESCE(SUM(CASE WHEN role = 'admin' THEN 1 ELSE 0 END), 0) AS admins
      FROM users
    `)
    .get();
  const setCount = Number(db.prepare('SELECT COUNT(*) AS count FROM sets').get().count);
  const occupiedSlots = Number(
    db
      .prepare(
        'SELECT COUNT(*) AS count FROM slots JOIN sets ON sets.id = slots.set_id',
      )
      .get().count,
  );
  const categories = Number(
    db.prepare('SELECT COUNT(*) AS count FROM categories').get().count,
  );

  let dbSizeBytes = 0;
  try {
    dbSizeBytes = fs.statSync(dbPath).size;
  } catch {
    dbSizeBytes = 0;
  }
  let backups = 0;
  try {
    if (fs.existsSync(backupsDir)) {
      backups = fs
        .readdirSync(backupsDir)
        .filter((name) => BACKUP_FILE_RE.test(name)).length;
    }
  } catch {
    backups = 0;
  }

  const uptimeSeconds = Math.floor(process.uptime());
  const startedAt = new Date(Date.now() - process.uptime() * 1000).toISOString();
  return {
    users: {
      total: Number(userCounts.total ?? 0),
      active: Number(userCounts.active ?? 0),
      disabled: Number(userCounts.disabled ?? 0),
      admins: Number(userCounts.admins ?? 0),
    },
    sets: setCount,
    occupiedSlots,
    totalSlots: setCount * SLOT_COUNT,
    categories,
    dbSizeBytes,
    backups,
    uptimeSeconds,
    nodeVersion: process.version,
    startedAt,
  };
}

export function listAdminActivity(limit = 100) {
  let safeLimit = Number(limit);
  if (!Number.isFinite(safeLimit)) safeLimit = 100;
  safeLimit = Math.min(Math.max(Math.trunc(safeLimit), 1), 200);
  const rows = db
    .prepare(`
      SELECT
        a.id, a.user_id,
        COALESCE(NULLIF(a.username, ''), u.username, '') AS username,
        a.set_id, a.set_name, a.position, a.action, a.summary, a.created_at
      FROM activity a
      LEFT JOIN users u ON u.id = a.user_id
      ORDER BY a.id DESC
      LIMIT ?
    `)
    .all(safeLimit);
  return rows.map((row) => ({
    id: row.id,
    userId: row.user_id ?? null,
    username: row.username ?? '',
    setId: row.set_id ?? null,
    setName: row.set_name ?? '',
    position: row.position ?? null,
    action: row.action,
    summary: row.summary,
    createdAt: row.created_at,
  }));
}
