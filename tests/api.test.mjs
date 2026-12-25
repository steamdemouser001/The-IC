import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');
const ADMIN_PASSWORD = 'AdminPass123!';
const ALICE_PASSWORD = 'AlicePass123!';
const ALICE_RESET_PASSWORD = 'NewAlicePass456!';
const ALICE_FINAL_PASSWORD = 'AliceFinalPass789!';
const BOB_PASSWORD = 'BobPass123!';
const CAROL_PASSWORD = 'CarolPass123!';

let tempDir = '';
let baseUrl = '';
let serverProcess = null;
let serverLogs = '';

const ctx = {};

function getFreePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.unref();
    probe.on('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      probe.close(() => resolve(port));
    });
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForHealth() {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (serverProcess && serverProcess.exitCode !== null) {
      throw new Error(`服务提前退出（code=${serverProcess.exitCode}）\n${serverLogs}`);
    }
    try {
      const response = await fetch(`${baseUrl}/api/health`);
      if (response.ok) return;
    } catch {
      /* retry */
    }
    await sleep(120);
  }
  throw new Error(`等待服务就绪超时\n${serverLogs}`);
}

async function stopServer() {
  if (!serverProcess) return;
  const child = serverProcess;
  serverProcess = null;
  if (child.exitCode !== null) return;
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        /* ignore */
      }
      resolve();
    }, 3000);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
    try {
      child.kill();
    } catch {
      clearTimeout(timer);
      resolve();
    }
  });
}

async function removeTempDir(dir) {
  for (let attempt = 0; attempt < 14; attempt += 1) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
      return;
    } catch {
      await sleep(200);
    }
  }
}

before(async () => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'the-ic-test-'));
  ctx.tempDir = tempDir;
  const port = await getFreePort();
  baseUrl = `http://127.0.0.1:${port}`;

  const env = { ...process.env };
  for (const key of [
    'IC_DB_PATH',
    'IC_TRUST_PROXY',
    'IC_COOKIE_SECURE',
    'IC_SESSION_DAYS',
    'IC_ADMIN_USERNAME',
    'IC_BACKUP_KEEP',
    'IC_BACKUP_INTERVAL_HOURS',
  ]) {
    delete env[key];
  }
  Object.assign(env, {
    NODE_ENV: 'test',
    HOST: '127.0.0.1',
    PORT: String(port),
    IC_DATA_DIR: tempDir,
    IC_ADMIN_USERNAME: 'admin',
    IC_ADMIN_PASSWORD: ADMIN_PASSWORD,
    IC_AUTO_BACKUP: '0',
  });

  serverProcess = spawn(process.execPath, ['server/index.mjs'], {
    cwd: projectRoot,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  serverProcess.stdout.on('data', (chunk) => {
    serverLogs += chunk.toString();
  });
  serverProcess.stderr.on('data', (chunk) => {
    serverLogs += chunk.toString();
  });
  await waitForHealth();
});

after(async () => {
  await stopServer();
  if (tempDir) await removeTempDir(tempDir);
});

async function api(pathname, options = {}) {
  const { method = 'GET', cookie, body, headers = {}, raw = false } = options;
  const requestHeaders = { ...headers };
  if (cookie) requestHeaders.Cookie = cookie;
  let payload;
  if (body !== undefined) {
    requestHeaders['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const response = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers: requestHeaders,
    body: payload,
  });
  if (raw) return response;
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: response.status, data, text, headers: response.headers };
}

function extractSessionCookie(response) {
  const list =
    typeof response.headers.getSetCookie === 'function'
      ? response.headers.getSetCookie()
      : [response.headers.get('set-cookie')].filter(Boolean);
  for (const line of list) {
    const match = /the_ic_session=([^;]*)/.exec(line);
    if (match) return match[1] ? `the_ic_session=${match[1]}` : '';
  }
  return '';
}

function setCookieText(response) {
  if (typeof response.headers.getSetCookie === 'function') {
    return response.headers.getSetCookie().join('; ');
  }
  return response.headers.get('set-cookie') ?? '';
}

async function login(username, password) {
  const response = await api('/api/auth/login', {
    method: 'POST',
    body: { username, password },
  });
  return { ...response, cookie: extractSessionCookie(response) };
}

test('THE IC 多用户 API', { timeout: 180000 }, async (t) => {
  await t.test('1. 未登录访问受保护接口与公共 health', async () => {
    const health = await api('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.ok, true);
    assert.equal(typeof health.data.time, 'string');
    assert.equal(health.headers.get('cache-control'), 'no-store');
    assert.equal(health.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(health.headers.get('x-frame-options'), 'DENY');
    assert.ok((health.headers.get('content-security-policy') ?? '').includes("default-src 'self'"));
    assert.equal(health.headers.get('x-powered-by'), null);

    const bootstrap = await api('/api/bootstrap');
    assert.equal(bootstrap.status, 401);
    assert.equal(bootstrap.data.error, '请先登录');

    const me = await api('/api/auth/me');
    assert.equal(me.status, 401);
    assert.equal(me.data.error, '请先登录');

    const sets = await api('/api/sets');
    assert.equal(sets.status, 401);
  });

  await t.test('2. 初始管理员登录与默认库存', async () => {
    assert.equal(ADMIN_PASSWORD.length >= 8, true);
    const adminLogin = await login('admin', ADMIN_PASSWORD);
    assert.equal(adminLogin.status, 200);
    assert.ok(adminLogin.cookie.startsWith('the_ic_session='));
    assert.equal(adminLogin.data.user.username, 'admin');
    assert.equal(adminLogin.data.user.displayName, 'admin');
    assert.equal(adminLogin.data.user.role, 'admin');
    assert.equal(adminLogin.data.user.disabled, false);
    assert.equal(typeof adminLogin.data.user.lastLoginAt, 'string');
    assert.ok(!('password_hash' in adminLogin.data.user));

    const cookieHeader = setCookieText(adminLogin);
    assert.ok(/HttpOnly/i.test(cookieHeader));
    assert.ok(/SameSite=Lax/i.test(cookieHeader));
    assert.ok(/Path=\//i.test(cookieHeader));
    assert.ok(/Max-Age=\d+/i.test(cookieHeader));

    ctx.adminCookie = adminLogin.cookie;
    ctx.adminId = adminLogin.data.user.id;

    const me = await api('/api/auth/me', { cookie: ctx.adminCookie });
    assert.equal(me.status, 200);
    assert.equal(me.data.user.id, ctx.adminId);
    assert.equal(me.data.user.username, 'admin');

    const bootstrap = await api('/api/bootstrap', { cookie: ctx.adminCookie });
    assert.equal(bootstrap.status, 200);
    const { sets, slotsBySet, categories, fieldOptions, history } = bootstrap.data;
    assert.equal(sets.length, 2);
    const main = sets.find((set) => set.name === '贴片元件主库');
    assert.ok(main);
    assert.equal(main.occupied, 44);
    assert.equal(slotsBySet[String(main.id)].length, 100);
    assert.equal(
      slotsBySet[String(main.id)].filter((slot) => slot.occupied).length,
      44,
    );
    assert.ok(sets.some((set) => set.name === '扩展存储集'));
    assert.equal(categories.length, 9);
    const resistor = categories.find((category) => category.key === 'resistor');
    assert.ok(resistor);
    assert.equal(resistor.builtIn, true);
    assert.equal(resistor.label, '电阻');
    assert.ok(Array.isArray(fieldOptions.package) && fieldOptions.package.length > 0);
    assert.equal(history.undoCount, 0);
    assert.equal(history.canUndo, false);
  });

  await t.test('3. 用户创建、库存与自定义数据隔离', async () => {
    const createAlice = await api('/api/admin/users', {
      method: 'POST',
      cookie: ctx.adminCookie,
      body: { username: 'alice', displayName: 'Alice', password: ALICE_PASSWORD },
    });
    assert.equal(createAlice.status, 201);
    assert.equal(createAlice.data.user.username, 'alice');
    assert.equal(createAlice.data.user.displayName, 'Alice');
    assert.equal(createAlice.data.user.role, 'user');
    assert.equal(createAlice.data.user.disabled, false);
    assert.equal(createAlice.data.user.setCount, 2);
    assert.equal(createAlice.data.user.occupiedCount, 0);
    assert.equal(createAlice.data.user.activeSessions, 0);
    assert.equal(createAlice.data.user.lastLoginAt, null);
    ctx.aliceId = createAlice.data.user.id;

    const duplicate = await api('/api/admin/users', {
      method: 'POST',
      cookie: ctx.adminCookie,
      body: { username: 'ALICE', password: 'OtherPass123!' },
    });
    assert.equal(duplicate.status, 409);
    assert.equal(duplicate.data.error, '用户名已被占用');
    assert.equal(duplicate.data.fields?.field, 'username');

    const shortPassword = await api('/api/admin/users', {
      method: 'POST',
      cookie: ctx.adminCookie,
      body: { username: 'shortpw', password: '123' },
    });
    assert.equal(shortPassword.status, 400);
    assert.equal(shortPassword.data.fields?.field, 'password');

    const createBob = await api('/api/admin/users', {
      method: 'POST',
      cookie: ctx.adminCookie,
      body: { username: 'bob', displayName: 'Bob', password: BOB_PASSWORD },
    });
    assert.equal(createBob.status, 201);
    ctx.bobId = createBob.data.user.id;

    ctx.alicePassword = ALICE_PASSWORD;
    const aliceLogin = await login('alice', ALICE_PASSWORD);
    assert.equal(aliceLogin.status, 200);
    assert.equal(aliceLogin.data.user.username, 'alice');
    ctx.aliceCookie = aliceLogin.cookie;

    const bobLogin = await login('bob', BOB_PASSWORD);
    assert.equal(bobLogin.status, 200);
    ctx.bobCookie = bobLogin.cookie;

    const aliceBoot = await api('/api/bootstrap', { cookie: ctx.aliceCookie });
    assert.equal(aliceBoot.status, 200);
    assert.equal(aliceBoot.data.sets.length, 2);
    assert.ok(aliceBoot.data.sets.every((set) => set.occupied === 0));
    assert.ok(aliceBoot.data.sets.some((set) => set.name === '我的主库'));
    assert.ok(aliceBoot.data.sets.some((set) => set.name === '扩展存储集'));
    assert.equal(aliceBoot.data.categories.length, 9);
    assert.equal(aliceBoot.data.history.undoCount, 0);

    const bobBoot = await api('/api/bootstrap', { cookie: ctx.bobCookie });
    assert.equal(bobBoot.status, 200);
    assert.equal(bobBoot.data.sets.length, 2);
    assert.ok(bobBoot.data.sets.every((set) => set.occupied === 0));

    const aliceSet = await api('/api/sets', {
      method: 'POST',
      cookie: ctx.aliceCookie,
      body: { name: 'Alice 私有库', note: '仅 alice 可见' },
    });
    assert.equal(aliceSet.status, 201);
    ctx.aliceSetId = aliceSet.data.set.id;

    const aliceSlot = await api(`/api/sets/${ctx.aliceSetId}/slots/1`, {
      method: 'POST',
      cookie: ctx.aliceCookie,
      body: {
        category: 'resistor',
        name: '10kΩ',
        value: '精密电阻',
        package: 'AlicePkg-0603',
        voltage: '33V',
        tolerance: '±0.5%',
        quantity: 5,
        status: 'ok',
        note: 'alice only',
        tags: ['私有'],
      },
    });
    assert.equal(aliceSlot.status, 201);
    assert.equal(aliceSlot.data.slot.name, '10kΩ');

    const bobBootAfterAlice = await api('/api/bootstrap', { cookie: ctx.bobCookie });
    assert.equal(bobBootAfterAlice.status, 200);
    assert.equal(bobBootAfterAlice.data.sets.length, 2);
    assert.ok(
      !bobBootAfterAlice.data.sets.some((set) => set.id === ctx.aliceSetId),
    );

    for (const [method, pathname] of [
      ['GET', `/api/sets/${ctx.aliceSetId}/slots`],
      ['GET', `/api/sets/${ctx.aliceSetId}/slots/1`],
      ['GET', `/api/sets/${ctx.aliceSetId}/activity`],
      ['GET', `/api/sets/${ctx.aliceSetId}/export.csv`],
      ['PATCH', `/api/sets/${ctx.aliceSetId}`],
      ['DELETE', `/api/sets/${ctx.aliceSetId}`],
    ]) {
      const response = await api(pathname, {
        method,
        cookie: ctx.bobCookie,
        body: method === 'PATCH' ? { name: 'hacked' } : undefined,
      });
      assert.equal(response.status, 404, `${method} ${pathname}`);
    }

    const bobSet = await api('/api/sets', {
      method: 'POST',
      cookie: ctx.bobCookie,
      body: { name: 'Bob 私有库', note: '仅 bob 可见' },
    });
    assert.equal(bobSet.status, 201);
    ctx.bobSetId = bobSet.data.set.id;

    const bobSlot = await api(`/api/sets/${ctx.bobSetId}/slots/1`, {
      method: 'POST',
      cookie: ctx.bobCookie,
      body: {
        category: 'capacitor',
        name: '100nF',
        value: 'X7R',
        package: 'BobPkg-0805',
        voltage: '50V',
        tolerance: '±1%',
        quantity: 2,
        status: 'ok',
        note: 'bob only',
        tags: [],
      },
    });
    assert.equal(bobSlot.status, 201);

    const aliceCat = await api('/api/categories', {
      method: 'POST',
      cookie: ctx.aliceCookie,
      body: { label: '传感器', icon: 'ic' },
    });
    assert.equal(aliceCat.status, 201);
    ctx.aliceCategoryKey = aliceCat.data.category.key;

    const bobCats = await api('/api/categories', { cookie: ctx.bobCookie });
    assert.equal(bobCats.status, 200);
    assert.ok(
      !bobCats.data.categories.some(
        (category) =>
          category.key === ctx.aliceCategoryKey || category.label === '传感器',
      ),
    );

    const bobCat = await api('/api/categories', {
      method: 'POST',
      cookie: ctx.bobCookie,
      body: { label: '传感器', icon: 'ic' },
    });
    assert.equal(bobCat.status, 201);
    assert.notEqual(bobCat.data.category.key, ctx.aliceCategoryKey);

    const bobPatchAliceCat = await api(
      `/api/categories/${encodeURIComponent(ctx.aliceCategoryKey)}`,
      {
        method: 'PATCH',
        cookie: ctx.bobCookie,
        body: { label: '被篡改' },
      },
    );
    assert.equal(bobPatchAliceCat.status, 404);

    const bobDeleteAliceCat = await api(
      `/api/categories/${encodeURIComponent(ctx.aliceCategoryKey)}`,
      { method: 'DELETE', cookie: ctx.bobCookie },
    );
    assert.equal(bobDeleteAliceCat.status, 404);

    const aliceBoot2 = await api('/api/bootstrap', { cookie: ctx.aliceCookie });
    assert.ok(aliceBoot2.data.fieldOptions.package.includes('AlicePkg-0603'));
    assert.ok(aliceBoot2.data.fieldOptions.voltage.includes('33V'));
    assert.ok(aliceBoot2.data.fieldOptions.tolerance.includes('±0.5%'));
    assert.ok(!aliceBoot2.data.fieldOptions.package.includes('BobPkg-0805'));

    const bobBoot2 = await api('/api/bootstrap', { cookie: ctx.bobCookie });
    assert.ok(!bobBoot2.data.fieldOptions.package.includes('AlicePkg-0603'));
    assert.ok(bobBoot2.data.fieldOptions.package.includes('BobPkg-0805'));
    assert.ok(bobBoot2.data.fieldOptions.voltage.includes('50V'));
  });

  await t.test('4. 普通用户访问管理员接口返回 403', async () => {
    for (const pathname of [
      '/api/admin/users',
      '/api/admin/overview',
      '/api/admin/activity',
      '/api/admin/backups',
    ]) {
      const aliceRes = await api(pathname, { cookie: ctx.aliceCookie });
      assert.equal(aliceRes.status, 403, `alice ${pathname}`);
      assert.equal(aliceRes.data.error, '需要管理员权限');
    }
    const bobRes = await api('/api/admin/overview', { cookie: ctx.bobCookie });
    assert.equal(bobRes.status, 403);
    const bobBackups = await api('/api/admin/backups', { cookie: ctx.bobCookie });
    assert.equal(bobBackups.status, 403);
  });

  await t.test('5. 撤销/重做按用户隔离', async () => {
    const aliceCreate2 = await api(`/api/sets/${ctx.aliceSetId}/slots/2`, {
      method: 'POST',
      cookie: ctx.aliceCookie,
      body: {
        category: 'resistor',
        name: '20kΩ',
        quantity: 1,
        status: 'ok',
      },
    });
    assert.equal(aliceCreate2.status, 201);

    const bobBefore = (await api('/api/bootstrap', { cookie: ctx.bobCookie })).data;
    const aliceUndo = await api('/api/undo', {
      method: 'POST',
      cookie: ctx.aliceCookie,
    });
    assert.equal(aliceUndo.status, 200);
    assert.equal(aliceUndo.data.action, 'undo');
    assert.equal(aliceUndo.data.activeSetId, ctx.aliceSetId);
    const aliceSlotsAfterUndo =
      aliceUndo.data.slotsBySet[String(ctx.aliceSetId)];
    assert.equal(
      aliceSlotsAfterUndo.find((slot) => slot.position === 2).occupied,
      false,
    );

    const bobAfterAliceUndo = (await api('/api/bootstrap', { cookie: ctx.bobCookie })).data;
    assert.deepEqual(bobAfterAliceUndo, bobBefore);

    const aliceRedo = await api('/api/redo', {
      method: 'POST',
      cookie: ctx.aliceCookie,
    });
    assert.equal(aliceRedo.status, 200);
    assert.equal(aliceRedo.data.action, 'redo');
    assert.equal(aliceRedo.data.activeSetId, ctx.aliceSetId);
    assert.equal(
      aliceRedo.data.slotsBySet[String(ctx.aliceSetId)].find(
        (slot) => slot.position === 2,
      ).occupied,
      true,
    );
    const bobAfterAliceRedo = (await api('/api/bootstrap', { cookie: ctx.bobCookie })).data;
    assert.deepEqual(bobAfterAliceRedo, bobBefore);

    const bobCreate2 = await api(`/api/sets/${ctx.bobSetId}/slots/2`, {
      method: 'POST',
      cookie: ctx.bobCookie,
      body: {
        category: 'capacitor',
        name: '1µF',
        quantity: 1,
        status: 'ok',
      },
    });
    assert.equal(bobCreate2.status, 201);
    const aliceBeforeBobUndo = (await api('/api/bootstrap', { cookie: ctx.aliceCookie })).data;

    const bobUndo = await api('/api/undo', {
      method: 'POST',
      cookie: ctx.bobCookie,
    });
    assert.equal(bobUndo.status, 200);
    assert.equal(bobUndo.data.action, 'undo');
    assert.equal(bobUndo.data.activeSetId, ctx.bobSetId);
    assert.equal(
      bobUndo.data.slotsBySet[String(ctx.bobSetId)].find(
        (slot) => slot.position === 2,
      ).occupied,
      false,
    );
    const aliceAfterBobUndo = (await api('/api/bootstrap', { cookie: ctx.aliceCookie })).data;
    assert.deepEqual(aliceAfterBobUndo, aliceBeforeBobUndo);

    const bobRedo = await api('/api/redo', {
      method: 'POST',
      cookie: ctx.bobCookie,
    });
    assert.equal(bobRedo.status, 200);
    assert.equal(bobRedo.data.action, 'redo');
    assert.equal(bobRedo.data.activeSetId, ctx.bobSetId);
    assert.equal(
      bobRedo.data.slotsBySet[String(ctx.bobSetId)].find(
        (slot) => slot.position === 2,
      ).occupied,
      true,
    );
    const aliceAfterBobRedo = (await api('/api/bootstrap', { cookie: ctx.aliceCookie })).data;
    assert.deepEqual(aliceAfterBobRedo, aliceBeforeBobUndo);
  });

  await t.test('6. 管理员用户管理、权限约束与删除清理', async () => {
    const listRes = await api('/api/admin/users', { cookie: ctx.adminCookie });
    assert.equal(listRes.status, 200);
    assert.deepEqual(
      listRes.data.users.map((user) => user.username),
      ['admin', 'alice', 'bob'],
    );
    const aliceRow = listRes.data.users.find((user) => user.username === 'alice');
    assert.equal(aliceRow.setCount, 3);
    assert.equal(aliceRow.occupiedCount, 2);
    assert.equal(typeof aliceRow.activeSessions, 'number');

    const patchBob = await api(`/api/admin/users/${ctx.bobId}`, {
      method: 'PATCH',
      cookie: ctx.adminCookie,
      body: { displayName: 'Bob Admin' },
    });
    assert.equal(patchBob.status, 200);
    assert.equal(patchBob.data.user.displayName, 'Bob Admin');

    const promoteBob = await api(`/api/admin/users/${ctx.bobId}`, {
      method: 'PATCH',
      cookie: ctx.adminCookie,
      body: { role: 'admin' },
    });
    assert.equal(promoteBob.status, 200);
    assert.equal(promoteBob.data.user.role, 'admin');
    const bobAdminUsers = await api('/api/admin/users', { cookie: ctx.bobCookie });
    assert.equal(bobAdminUsers.status, 200);

    const demoteBob = await api(`/api/admin/users/${ctx.bobId}`, {
      method: 'PATCH',
      cookie: ctx.adminCookie,
      body: { role: 'user' },
    });
    assert.equal(demoteBob.status, 200);
    assert.equal(demoteBob.data.user.role, 'user');
    const bobUsersAfterDemote = await api('/api/admin/users', { cookie: ctx.bobCookie });
    assert.equal(bobUsersAfterDemote.status, 403);

    const selfDisable = await api(`/api/admin/users/${ctx.adminId}`, {
      method: 'PATCH',
      cookie: ctx.adminCookie,
      body: { disabled: true },
    });
    assert.equal(selfDisable.status, 400);
    assert.equal(selfDisable.data.error, '不能停用当前登录账号');

    const selfDemote = await api(`/api/admin/users/${ctx.adminId}`, {
      method: 'PATCH',
      cookie: ctx.adminCookie,
      body: { role: 'user' },
    });
    assert.equal(selfDemote.status, 400);
    assert.ok(selfDemote.data.error.includes('管理员'));

    const selfDelete = await api(`/api/admin/users/${ctx.adminId}`, {
      method: 'DELETE',
      cookie: ctx.adminCookie,
    });
    assert.equal(selfDelete.status, 400);
    assert.equal(selfDelete.data.error, '不能删除当前登录账号');

    const badId = await api('/api/admin/users/not-a-number', {
      method: 'PATCH',
      cookie: ctx.adminCookie,
      body: { displayName: 'x' },
    });
    assert.equal(badId.status, 400);
    const missingUser = await api('/api/admin/users/999999', {
      method: 'PATCH',
      cookie: ctx.adminCookie,
      body: { displayName: 'x' },
    });
    assert.equal(missingUser.status, 404);

    const disableAlice = await api(`/api/admin/users/${ctx.aliceId}`, {
      method: 'PATCH',
      cookie: ctx.adminCookie,
      body: { disabled: true },
    });
    assert.equal(disableAlice.status, 200);
    assert.equal(disableAlice.data.user.disabled, true);
    assert.equal(disableAlice.data.user.activeSessions, 0);
    const aliceMeDisabled = await api('/api/auth/me', { cookie: ctx.aliceCookie });
    assert.equal(aliceMeDisabled.status, 401);
    const aliceLoginDisabled = await login('alice', ctx.alicePassword);
    assert.equal(aliceLoginDisabled.status, 403);
    assert.equal(aliceLoginDisabled.data.error, '账号已被停用，请联系管理员');

    const enableAlice = await api(`/api/admin/users/${ctx.aliceId}`, {
      method: 'PATCH',
      cookie: ctx.adminCookie,
      body: { disabled: false },
    });
    assert.equal(enableAlice.status, 200);
    assert.equal(enableAlice.data.user.disabled, false);
    const aliceRelogin = await login('alice', ctx.alicePassword);
    assert.equal(aliceRelogin.status, 200);
    ctx.aliceCookie = aliceRelogin.cookie;

    const resetAlice = await api(`/api/admin/users/${ctx.aliceId}`, {
      method: 'PATCH',
      cookie: ctx.adminCookie,
      body: { password: ALICE_RESET_PASSWORD },
    });
    assert.equal(resetAlice.status, 200);
    assert.equal(resetAlice.data.user.activeSessions, 0);
    const oldSessionMe = await api('/api/auth/me', { cookie: ctx.aliceCookie });
    assert.equal(oldSessionMe.status, 401);
    const oldPasswordLogin = await login('alice', ALICE_PASSWORD);
    assert.equal(oldPasswordLogin.status, 401);
    assert.equal(oldPasswordLogin.data.error, '用户名或密码错误');
    const newPasswordLogin = await login('alice', ALICE_RESET_PASSWORD);
    assert.equal(newPasswordLogin.status, 200);
    ctx.aliceCookie = newPasswordLogin.cookie;
    ctx.alicePassword = ALICE_RESET_PASSWORD;

    const createCarol = await api('/api/admin/users', {
      method: 'POST',
      cookie: ctx.adminCookie,
      body: { username: 'carol', displayName: 'Carol', password: CAROL_PASSWORD },
    });
    assert.equal(createCarol.status, 201);
    ctx.carolId = createCarol.data.user.id;
    const carolLogin = await login('carol', CAROL_PASSWORD);
    assert.equal(carolLogin.status, 200);
    const carolBoot = await api('/api/bootstrap', { cookie: carolLogin.cookie });
    const carolSetId = carolBoot.data.sets[0].id;
    ctx.carolSetId = carolSetId;
    const carolSlot = await api(`/api/sets/${carolSetId}/slots/1`, {
      method: 'POST',
      cookie: carolLogin.cookie,
      body: {
        category: 'resistor',
        name: '1kΩ',
        quantity: 1,
        status: 'ok',
      },
    });
    assert.equal(carolSlot.status, 201);

    const overviewBefore = (
      await api('/api/admin/overview', { cookie: ctx.adminCookie })
    ).data.overview;
    assert.deepEqual(overviewBefore.users, {
      total: 4,
      active: 4,
      disabled: 0,
      admins: 1,
    });
    assert.equal(overviewBefore.sets, 10);
    assert.equal(overviewBefore.occupiedSlots, 49);
    assert.equal(overviewBefore.totalSlots, 1000);
    assert.equal(overviewBefore.categories, 38);
    assert.ok(overviewBefore.dbSizeBytes > 0);
    assert.equal(overviewBefore.backups, 0);
    assert.ok(overviewBefore.uptimeSeconds >= 0);
    assert.equal(typeof overviewBefore.nodeVersion, 'string');
    assert.ok(!Number.isNaN(Date.parse(overviewBefore.startedAt)));

    const carolRow = (
      await api('/api/admin/users', { cookie: ctx.adminCookie })
    ).data.users.find((user) => user.id === ctx.carolId);
    assert.equal(carolRow.setCount, 2);
    assert.equal(carolRow.occupiedCount, 1);
    assert.equal(carolRow.activeSessions, 1);

    const deleteCarol = await api(`/api/admin/users/${ctx.carolId}`, {
      method: 'DELETE',
      cookie: ctx.adminCookie,
    });
    assert.equal(deleteCarol.status, 200);
    assert.equal(deleteCarol.data.ok, true);
    assert.equal(deleteCarol.data.removed.username, 'carol');
    assert.equal(deleteCarol.data.removed.setCount, 2);
    assert.equal(deleteCarol.data.removed.occupiedCount, 1);

    const overviewAfter = (
      await api('/api/admin/overview', { cookie: ctx.adminCookie })
    ).data.overview;
    assert.deepEqual(overviewAfter.users, {
      total: 3,
      active: 3,
      disabled: 0,
      admins: 1,
    });
    assert.equal(overviewAfter.sets, 8);
    assert.equal(overviewAfter.occupiedSlots, 48);
    assert.equal(overviewAfter.totalSlots, 800);
    assert.equal(overviewAfter.categories, 29);

    const carolMe = await api('/api/auth/me', { cookie: carolLogin.cookie });
    assert.equal(carolMe.status, 401);
    const carolLoginAgain = await login('carol', CAROL_PASSWORD);
    assert.equal(carolLoginAgain.status, 401);

    const activityRes = await api('/api/admin/activity?limit=500', {
      cookie: ctx.adminCookie,
    });
    assert.equal(activityRes.status, 200);
    assert.ok(Array.isArray(activityRes.data.activity));
    assert.ok(activityRes.data.activity.length > 0);
    assert.ok(activityRes.data.activity.length <= 200);
    const firstItem = activityRes.data.activity[0];
    for (const key of [
      'id',
      'userId',
      'username',
      'setId',
      'setName',
      'position',
      'action',
      'summary',
      'createdAt',
    ]) {
      assert.ok(key in firstItem, `activity item 缺少字段 ${key}`);
    }
    const carolActivity = activityRes.data.activity.filter(
      (item) => item.username === 'carol',
    );
    assert.ok(carolActivity.length >= 1);
    assert.ok(carolActivity.every((item) => item.userId === null));
    assert.equal(carolActivity[0].action, 'create');

    const checkDb = new DatabaseSync(path.join(tempDir, 'inventory.db'), {
      readOnly: true,
    });
    try {
      const count = (sql, param) => Number(checkDb.prepare(sql).get(param).count);
      assert.equal(count('SELECT COUNT(*) AS count FROM sets WHERE user_id = ?', ctx.carolId), 0);
      assert.equal(count('SELECT COUNT(*) AS count FROM slots WHERE set_id = ?', carolSetId), 0);
      assert.equal(count('SELECT COUNT(*) AS count FROM categories WHERE user_id = ?', ctx.carolId), 0);
      assert.equal(count('SELECT COUNT(*) AS count FROM field_options WHERE user_id = ?', ctx.carolId), 0);
      assert.equal(count('SELECT COUNT(*) AS count FROM operations WHERE user_id = ?', ctx.carolId), 0);
      assert.equal(count('SELECT COUNT(*) AS count FROM sessions WHERE user_id = ?', ctx.carolId), 0);
      const activityRows = checkDb
        .prepare('SELECT user_id, username FROM activity WHERE username = ?')
        .all('carol');
      assert.ok(activityRows.length >= 1);
      assert.ok(activityRows.every((row) => row.user_id === null));
    } finally {
      checkDb.close();
    }
  });

  await t.test('7. 普通用户修改密码', async () => {
    const secondAlice = await login('alice', ctx.alicePassword);
    assert.equal(secondAlice.status, 200);
    const secondCookie = secondAlice.cookie;

    const wrongCurrent = await api('/api/auth/change-password', {
      method: 'POST',
      cookie: ctx.aliceCookie,
      body: {
        currentPassword: 'WrongPassword123!',
        newPassword: ALICE_FINAL_PASSWORD,
      },
    });
    assert.equal(wrongCurrent.status, 400);
    assert.equal(wrongCurrent.data.error, '当前密码不正确');
    assert.equal(wrongCurrent.data.fields?.field, 'currentPassword');

    const invalidNew = await api('/api/auth/change-password', {
      method: 'POST',
      cookie: ctx.aliceCookie,
      body: {
        currentPassword: ctx.alicePassword,
        newPassword: 'short',
      },
    });
    assert.equal(invalidNew.status, 400);
    assert.equal(invalidNew.data.fields?.field, 'newPassword');

    const change = await api('/api/auth/change-password', {
      method: 'POST',
      cookie: ctx.aliceCookie,
      body: {
        currentPassword: ctx.alicePassword,
        newPassword: ALICE_FINAL_PASSWORD,
      },
    });
    assert.equal(change.status, 200);
    assert.deepEqual(change.data, { ok: true });

    const currentMe = await api('/api/auth/me', { cookie: ctx.aliceCookie });
    assert.equal(currentMe.status, 200);
    const otherSessionMe = await api('/api/auth/me', { cookie: secondCookie });
    assert.equal(otherSessionMe.status, 401);

    const oldPasswordLogin = await login('alice', ctx.alicePassword);
    assert.equal(oldPasswordLogin.status, 401);
    const newPasswordLogin = await login('alice', ALICE_FINAL_PASSWORD);
    assert.equal(newPasswordLogin.status, 200);
    ctx.aliceCookie = newPasswordLogin.cookie;
    ctx.alicePassword = ALICE_FINAL_PASSWORD;
  });

  await t.test('8. 管理员备份、列表与下载', async () => {
    const created = await api('/api/admin/backups', {
      method: 'POST',
      cookie: ctx.adminCookie,
    });
    assert.equal(created.status, 201);
    const backup = created.data.backup;
    assert.match(backup.name, /^inventory-.*\.db$/);
    assert.ok(backup.sizeBytes > 0);
    assert.ok(!Number.isNaN(Date.parse(backup.createdAt)));
    assert.ok(created.data.backups.some((item) => item.name === backup.name));

    const list = await api('/api/admin/backups', { cookie: ctx.adminCookie });
    assert.equal(list.status, 200);
    assert.ok(list.data.backups.some((item) => item.name === backup.name));
    const sortedNames = [...list.data.backups]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((item) => item.name);
    assert.ok(sortedNames.includes(backup.name));

    const download = await api(
      `/api/admin/backups/${encodeURIComponent(backup.name)}/download`,
      { cookie: ctx.adminCookie, raw: true },
    );
    assert.equal(download.status, 200);
    assert.ok(
      (download.headers.get('content-type') ?? '').startsWith(
        'application/octet-stream',
      ),
    );
    assert.ok(
      (download.headers.get('content-disposition') ?? '').includes(
        `filename="${backup.name}"`,
      ),
    );
    const buffer = Buffer.from(await download.arrayBuffer());
    assert.equal(buffer.subarray(0, 15).toString('ascii'), 'SQLite format 3');

    const downloadedPath = path.join(tempDir, 'download-check.db');
    fs.writeFileSync(downloadedPath, buffer);
    const backupDb = new DatabaseSync(downloadedPath, { readOnly: true });
    try {
      assert.equal(
        Number(backupDb.prepare('SELECT COUNT(*) AS count FROM users').get().count),
        3,
      );
      assert.equal(
        Number(backupDb.prepare('SELECT COUNT(*) AS count FROM sets').get().count),
        8,
      );
    } finally {
      backupDb.close();
      fs.rmSync(downloadedPath, { force: true });
    }

    const invalidName = await api('/api/admin/backups/not-a-backup.txt/download', {
      cookie: ctx.adminCookie,
    });
    assert.equal(invalidName.status, 400);

    const missingBackup = await api(
      '/api/admin/backups/inventory-2000-01-01T00-00-00-000Z.db/download',
      { cookie: ctx.adminCookie },
    );
    assert.equal(missingBackup.status, 404);

    const traversal = await api(
      '/api/admin/backups/..%2F..%2Finventory.db/download',
      { cookie: ctx.adminCookie },
    );
    assert.ok([400, 404].includes(traversal.status));

    const overviewAfterBackup = (
      await api('/api/admin/overview', { cookie: ctx.adminCookie })
    ).data.overview;
    assert.equal(overviewAfterBackup.backups, list.data.backups.length);
  });

  await t.test('9. 退出登录后会话失效', async () => {
    const oldCookie = ctx.aliceCookie;
    const logout = await api('/api/auth/logout', {
      method: 'POST',
      cookie: oldCookie,
    });
    assert.equal(logout.status, 200);
    assert.deepEqual(logout.data, { ok: true });
    assert.ok(/Max-Age=0/i.test(setCookieText(logout)));

    const meAfter = await api('/api/auth/me', { cookie: oldCookie });
    assert.equal(meAfter.status, 401);
    const bootstrapAfter = await api('/api/bootstrap', { cookie: oldCookie });
    assert.equal(bootstrapAfter.status, 401);

    const logoutUnauth = await api('/api/auth/logout', { method: 'POST' });
    assert.equal(logoutUnauth.status, 200);
    assert.deepEqual(logoutUnauth.data, { ok: true });
  });

  await t.test('10. 登录失败限流', async () => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const failed = await login('nobody_rate_limit', 'WrongPass123!');
      assert.equal(failed.status, 401);
      assert.equal(failed.data.error, '用户名或密码错误');
    }
    const limited = await login('nobody_rate_limit', 'WrongPass123!');
    assert.equal(limited.status, 429);
    assert.equal(limited.data.error, '登录尝试过于频繁，请稍后再试');
  });

  await t.test('11. 自助注册', async () => {
    const invalidName = await api('/api/auth/register', {
      method: 'POST',
      body: { username: 'ab', password: 'DavePass123!' },
    });
    assert.equal(invalidName.status, 400);
    assert.equal(invalidName.data.fields?.field, 'username');

    const shortPassword = await api('/api/auth/register', {
      method: 'POST',
      body: { username: 'dave', password: 'short' },
    });
    assert.equal(shortPassword.status, 400);
    assert.equal(shortPassword.data.fields?.field, 'password');

    const duplicate = await api('/api/auth/register', {
      method: 'POST',
      body: { username: 'ADMIN', password: 'DavePass123!' },
    });
    assert.equal(duplicate.status, 409);
    assert.equal(duplicate.data.error, '用户名已被占用');

    const registered = await api('/api/auth/register', {
      method: 'POST',
      body: { username: 'dave', password: 'DavePass123!', displayName: 'Dave' },
    });
    assert.equal(registered.status, 201);
    assert.equal(registered.data.user.username, 'dave');
    assert.equal(registered.data.user.displayName, 'Dave');
    assert.equal(registered.data.user.role, 'user');
    assert.equal(registered.data.user.disabled, false);
    const cookie = extractSessionCookie(registered);
    assert.ok(cookie.startsWith('the_ic_session='));
    assert.ok(/HttpOnly/i.test(setCookieText(registered)));
    ctx.daveCookie = cookie;
    ctx.daveId = registered.data.user.id;

    const me = await api('/api/auth/me', { cookie });
    assert.equal(me.status, 200);
    assert.equal(me.data.user.username, 'dave');

    const bootstrap = await api('/api/bootstrap', { cookie });
    assert.equal(bootstrap.status, 200);
    assert.equal(bootstrap.data.sets.length, 2);
    assert.equal(bootstrap.data.categories.length, 9);
    assert.ok(bootstrap.data.sets.every((set) => set.occupied === 0));
    ctx.daveSetId = bootstrap.data.sets[0].id;

    const relogin = await login('dave', 'DavePass123!');
    assert.equal(relogin.status, 200);
    assert.equal(relogin.data.user.displayName, 'Dave');
  });

  await t.test('12. API Token 管理与外部 /api/v1 接口', async () => {
    const unauth = await api('/api/auth/tokens');
    assert.equal(unauth.status, 401);

    const empty = await api('/api/auth/tokens', { cookie: ctx.daveCookie });
    assert.equal(empty.status, 200);
    assert.deepEqual(empty.data.tokens, []);

    const missingName = await api('/api/auth/tokens', {
      method: 'POST',
      cookie: ctx.daveCookie,
      body: { name: '   ' },
    });
    assert.equal(missingName.status, 400);
    assert.equal(missingName.data.fields?.field, 'name');

    const created = await api('/api/auth/tokens', {
      method: 'POST',
      cookie: ctx.daveCookie,
      body: { name: '自动化脚本' },
    });
    assert.equal(created.status, 201);
    assert.ok(created.data.token.startsWith('ic_'));
    assert.equal(created.data.record.name, '自动化脚本');
    assert.equal(created.data.record.prefix, created.data.token.slice(0, 11));
    assert.equal(created.data.record.lastUsedAt, null);
    const token = created.data.token;
    const tokenId = created.data.record.id;
    ctx.daveTokenId = tokenId;

    const listed = await api('/api/auth/tokens', { cookie: ctx.daveCookie });
    assert.equal(listed.status, 200);
    assert.equal(listed.data.tokens.length, 1);
    assert.equal(listed.data.tokens[0].id, tokenId);
    assert.ok(!('token' in listed.data.tokens[0]));
    assert.ok(!('token_hash' in listed.data.tokens[0]));
    assert.ok(!JSON.stringify(listed.data).includes(token));

    const noToken = await api('/api/v1/me');
    assert.equal(noToken.status, 401);
    const badToken = await api('/api/v1/me', {
      headers: { Authorization: 'Bearer ic_invalid_token' },
    });
    assert.equal(badToken.status, 401);

    const v1Me = await api('/api/v1/me', {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(v1Me.status, 200);
    assert.equal(v1Me.data.user.username, 'dave');

    const v1Bootstrap = await api('/api/v1/bootstrap', {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(v1Bootstrap.status, 200);
    assert.equal(v1Bootstrap.data.sets.length, 2);

    const v1Sets = await api('/api/v1/sets', {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(v1Sets.status, 200);
    assert.ok(v1Sets.data.sets.some((set) => set.id === ctx.daveSetId));

    const v1CreateSlot = await api(`/api/v1/sets/${ctx.daveSetId}/slots/1`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: {
        category: 'resistor',
        name: '10kΩ',
        package: '0603',
        voltage: '16V',
        tolerance: '±1%',
        quantity: 2,
        status: 'ok',
        tags: ['API'],
      },
    });
    assert.equal(v1CreateSlot.status, 201);
    assert.equal(v1CreateSlot.data.slot.name, '10kΩ');
    assert.equal(v1CreateSlot.data.history.canUndo, true);

    const v1GetSlot = await api(`/api/v1/sets/${ctx.daveSetId}/slots/1`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(v1GetSlot.status, 200);
    assert.equal(v1GetSlot.data.slot.quantity, 2);

    const v1UpdateSlot = await api(`/api/v1/sets/${ctx.daveSetId}/slots/1`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}` },
      body: {
        category: 'resistor',
        name: '10kΩ',
        package: '0603',
        voltage: '16V',
        tolerance: '±1%',
        quantity: 9,
        status: 'low',
        tags: ['API'],
      },
    });
    assert.equal(v1UpdateSlot.status, 200);
    assert.equal(v1UpdateSlot.data.slot.quantity, 9);
    assert.equal(v1UpdateSlot.data.slot.status, 'low');

    const v1Undo = await api('/api/v1/undo', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(v1Undo.status, 200);
    assert.equal(v1Undo.data.action, 'undo');
    assert.equal(
      v1Undo.data.slotsBySet[String(ctx.daveSetId)].find((slot) => slot.position === 1)
        .quantity,
      2,
    );
    const v1Redo = await api('/api/v1/redo', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(v1Redo.status, 200);
    assert.equal(
      v1Redo.data.slotsBySet[String(ctx.daveSetId)].find((slot) => slot.position === 1)
        .quantity,
      9,
    );

    const v1CreateSet = await api('/api/v1/sets', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: { name: 'API 临时库', note: '脚本创建' },
    });
    assert.equal(v1CreateSet.status, 201);
    assert.equal(v1CreateSet.data.set.name, 'API 临时库');
    const v1SetId = v1CreateSet.data.set.id;
    const v1DeleteSet = await api(`/api/v1/sets/${v1SetId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(v1DeleteSet.status, 200);
    assert.equal(v1DeleteSet.data.removed.name, 'API 临时库');

    const v1Categories = await api('/api/v1/categories', {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(v1Categories.status, 200);
    assert.ok(v1Categories.data.categories.some((category) => category.key === 'resistor'));

    const v1Unknown = await api('/api/v1/not-exist', {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(v1Unknown.status, 404);

    const adminToken = await api('/api/auth/tokens', {
      method: 'POST',
      cookie: ctx.adminCookie,
      body: { name: '管理员临时令牌' },
    });
    assert.equal(adminToken.status, 201);
    const crossRevoke = await api(`/api/auth/tokens/${adminToken.data.record.id}`, {
      method: 'DELETE',
      cookie: ctx.daveCookie,
    });
    assert.equal(crossRevoke.status, 404);
    const adminRevoke = await api(`/api/auth/tokens/${adminToken.data.record.id}`, {
      method: 'DELETE',
      cookie: ctx.adminCookie,
    });
    assert.equal(adminRevoke.status, 200);

    const revoked = await api(`/api/auth/tokens/${tokenId}`, {
      method: 'DELETE',
      cookie: ctx.daveCookie,
    });
    assert.equal(revoked.status, 200);
    assert.equal(revoked.data.removed.name, '自动化脚本');
    const afterRevoke = await api('/api/v1/me', {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(afterRevoke.status, 401);
    const revokeMissing = await api(`/api/auth/tokens/${tokenId}`, {
      method: 'DELETE',
      cookie: ctx.daveCookie,
    });
    assert.equal(revokeMissing.status, 404);
  });

  await t.test('13. 导入预览、标红识别与批量提交/撤销', async () => {
    const uploadPreview = async (filename, buffer, cookie = ctx.daveCookie) => {
      const response = await fetch(
        `${baseUrl}/api/import/preview?filename=${encodeURIComponent(filename)}`,
        {
          method: 'POST',
          headers: {
            Cookie: cookie,
            'Content-Type': 'application/octet-stream',
          },
          body: buffer,
        },
      );
      const text = await response.text();
      let data = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        data = text;
      }
      return { status: response.status, data };
    };

    const unauthPreview = await uploadPreview('test.csv', Buffer.from('a,b\n1,2\n'), '');
    assert.equal(unauthPreview.status, 401);

    const badExt = await uploadPreview('test.txt', Buffer.from('hello'));
    assert.equal(badExt.status, 400);
    assert.ok(badExt.data.error.includes('.xlsx'));

    const mergedBuffer = fs.readFileSync(path.join(projectRoot, '合并表.xlsx'));
    const merged = await uploadPreview('合并表.xlsx', mergedBuffer);
    assert.equal(merged.status, 200);
    assert.equal(merged.data.format, 'merged');
    assert.equal(merged.data.rows.length, 44);
    assert.equal(merged.data.rows.filter((row) => row.issues.length > 0).length, 0);
    const byPosition = new Map(merged.data.rows.map((row) => [row.position, row]));
    assert.equal(byPosition.get('1').category, 'resistor');
    assert.equal(byPosition.get('1').name, '0Ω');
    assert.equal(byPosition.get('1').package, '0603');
    assert.equal(byPosition.get('1').voltage, '16V');
    assert.equal(byPosition.get('1').tolerance, '±1%');
    assert.equal(byPosition.get('27').name, '1µF');
    assert.equal(byPosition.get('41').category, 'diode');
    assert.equal(byPosition.get('41').name, '1N4148WS');
    assert.equal(byPosition.get('41').package, 'SOD-323');
    assert.equal(byPosition.get('47').category, 'ferrite');
    assert.equal(byPosition.get('47').name, '600Ω 磁珠');
    assert.equal(byPosition.get('49').category, 'ic');

    const csv = [
      '位置,类别,名称,参数/型号,封装,耐压,误差,数量,状态,标签,备注',
      '2,电阻,1kΩ,精密薄膜,0603,16,0.01,5,在库,"常用;电源",首批导入',
      '999,未知,,,0603,,,x,奇怪状态,,',
      '3,电容,100nF,X7R,0805,16V,1%,0,缺货,,',
    ].join('\n');
    const preview = await uploadPreview('库存.csv', Buffer.from(csv, 'utf8'));
    assert.equal(preview.status, 200);
    assert.equal(preview.data.format, 'generic');
    assert.equal(preview.data.rows.length, 3);
    const row2 = preview.data.rows.find((row) => row.position === '2');
    assert.equal(row2.category, 'resistor');
    assert.equal(row2.package, '0603');
    assert.equal(row2.voltage, '16V');
    assert.equal(row2.tolerance, '±1%');
    assert.equal(row2.quantity, '5');
    assert.equal(row2.status, 'ok');
    assert.equal(row2.tags, '常用, 电源');
    assert.deepEqual(row2.issues, []);
    const badRow = preview.data.rows.find((row) => row.position === '999');
    assert.ok(badRow.issues.some((issue) => issue.includes('位置')));
    assert.ok(badRow.issues.some((issue) => issue.includes('类别')));
    assert.ok(badRow.issues.some((issue) => issue.includes('名称')));
    assert.ok(badRow.issues.some((issue) => issue.includes('数量')));
    assert.ok(badRow.issues.some((issue) => issue.includes('状态')));
    const row3 = preview.data.rows.find((row) => row.position === '3');
    assert.equal(row3.category, 'capacitor');
    assert.equal(row3.name, '100nF');
    assert.equal(row3.status, 'out');
    assert.deepEqual(row3.issues, []);

    const invalidCommit = await api('/api/import/commit', {
      method: 'POST',
      cookie: ctx.daveCookie,
      body: {
        setId: ctx.daveSetId,
        overwrite: false,
        rows: [
          {
            position: 4,
            category: 'not-a-category',
            name: 'bad',
            quantity: 1,
            status: 'ok',
          },
        ],
      },
    });
    assert.equal(invalidCommit.status, 400);

    const duplicateCommit = await api('/api/import/commit', {
      method: 'POST',
      cookie: ctx.daveCookie,
      body: {
        setId: ctx.daveSetId,
        overwrite: false,
        rows: [
          { position: 4, category: 'resistor', name: '1Ω', quantity: 1, status: 'ok' },
          { position: 4, category: 'resistor', name: '2Ω', quantity: 1, status: 'ok' },
        ],
      },
    });
    assert.equal(duplicateCommit.status, 400);

    const commitRows = [
      {
        position: 2,
        category: 'resistor',
        name: '1kΩ',
        value: '精密薄膜',
        package: '0603',
        voltage: '16V',
        tolerance: '±1%',
        quantity: 5,
        status: 'ok',
        note: '首批导入',
        tags: ['常用', '电源'],
      },
      {
        position: 3,
        category: 'capacitor',
        name: '100nF',
        value: 'X7R',
        package: '0805',
        voltage: '16V',
        tolerance: '±1%',
        quantity: 0,
        status: 'out',
        note: '',
        tags: [],
      },
    ];

    const firstCommit = await api('/api/import/commit', {
      method: 'POST',
      cookie: ctx.daveCookie,
      body: { setId: ctx.daveSetId, overwrite: false, rows: commitRows },
    });
    assert.equal(firstCommit.status, 200);
    assert.equal(firstCommit.data.imported, 2);
    assert.equal(firstCommit.data.skipped, 0);
    assert.equal(firstCommit.data.overwritten, 0);
    assert.equal(firstCommit.data.activeSetId, ctx.daveSetId);
    assert.ok(firstCommit.data.history.canUndo);
    assert.ok(firstCommit.data.history.undoLabel.includes('导入'));
    const slotsAfterFirst = firstCommit.data.slotsBySet[String(ctx.daveSetId)];
    assert.equal(slotsAfterFirst.find((slot) => slot.position === 2).name, '1kΩ');
    assert.equal(slotsAfterFirst.find((slot) => slot.position === 2).quantity, 5);
    assert.equal(slotsAfterFirst.find((slot) => slot.position === 3).name, '100nF');

    const skipCommit = await api('/api/import/commit', {
      method: 'POST',
      cookie: ctx.daveCookie,
      body: { setId: ctx.daveSetId, overwrite: false, rows: commitRows },
    });
    assert.equal(skipCommit.status, 200);
    assert.equal(skipCommit.data.imported, 0);
    assert.equal(skipCommit.data.skipped, 2);
    assert.deepEqual(skipCommit.data.skippedPositions.sort(), [2, 3]);

    const overwriteRows = commitRows.map((row) =>
      row.position === 2 ? { ...row, quantity: 7 } : row,
    );
    const overwriteCommit = await api('/api/import/commit', {
      method: 'POST',
      cookie: ctx.daveCookie,
      body: { setId: ctx.daveSetId, overwrite: true, rows: overwriteRows },
    });
    assert.equal(overwriteCommit.status, 200);
    assert.equal(overwriteCommit.data.imported, 2);
    assert.equal(overwriteCommit.data.skipped, 0);
    assert.equal(overwriteCommit.data.overwritten, 2);
    assert.equal(
      overwriteCommit.data.slotsBySet[String(ctx.daveSetId)].find(
        (slot) => slot.position === 2,
      ).quantity,
      7,
    );

    const undoOverwrite = await api('/api/undo', {
      method: 'POST',
      cookie: ctx.daveCookie,
    });
    assert.equal(undoOverwrite.status, 200);
    assert.equal(undoOverwrite.data.kind, 'slot.import');
    assert.equal(
      undoOverwrite.data.slotsBySet[String(ctx.daveSetId)].find(
        (slot) => slot.position === 2,
      ).quantity,
      5,
    );
    const redoOverwrite = await api('/api/redo', {
      method: 'POST',
      cookie: ctx.daveCookie,
    });
    assert.equal(redoOverwrite.status, 200);
    assert.equal(
      redoOverwrite.data.slotsBySet[String(ctx.daveSetId)].find(
        (slot) => slot.position === 2,
      ).quantity,
      7,
    );

    const activity = await api(`/api/sets/${ctx.daveSetId}/activity?limit=20`, {
      cookie: ctx.daveCookie,
    });
    assert.equal(activity.status, 200);
    assert.ok(activity.data.activity.some((item) => item.action === 'import'));
  });

  await t.test('14. BOM 预览匹配、扣减与撤销/重做', async () => {
    const uploadBom = async (filename, buffer, setId, cookie = ctx.daveCookie) => {
      const response = await fetch(
        `${baseUrl}/api/bom/preview?setId=${setId}&filename=${encodeURIComponent(filename)}`,
        {
          method: 'POST',
          headers: {
            Cookie: cookie,
            'Content-Type': 'application/octet-stream',
          },
          body: buffer,
        },
      );
      const text = await response.text();
      let data = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        data = text;
      }
      return { status: response.status, data };
    };

    // 先给 dave 的仓位准备可扣减的库存
    const setSlot = async (position, payload) => {
      let response = await api(`/api/sets/${ctx.daveSetId}/slots/${position}`, {
        method: 'POST',
        cookie: ctx.daveCookie,
        body: payload,
      });
      if (response.status === 409) {
        response = await api(`/api/sets/${ctx.daveSetId}/slots/${position}`, {
          method: 'PUT',
          cookie: ctx.daveCookie,
          body: payload,
        });
      }
      assert.ok(response.status === 200 || response.status === 201, JSON.stringify(response.data));
    };
    await setSlot(6, {
      category: 'resistor',
      name: '22kΩ',
      value: '',
      package: '0603',
      voltage: '16V',
      tolerance: '±1%',
      quantity: 10,
      status: 'ok',
      note: '',
      tags: [],
    });
    await setSlot(25, {
      category: 'capacitor',
      name: '100nF',
      value: '',
      package: '0603',
      voltage: '16V',
      tolerance: '±1%',
      quantity: 3,
      status: 'ok',
      note: '',
      tags: [],
    });

    const csv = [
      'Designator,Comment,Footprint,Qty,LCSC Part #',
      '"R1,R2",22k,0603,2,C25804',
      '"C1",100nF,0603,5,',
      '"X1",UnknownPart,0603,2,',
      '"R9",22k,0603,1,DNP',
    ].join('\n');
    const buffer = Buffer.from(csv, 'utf8');

    const unauth = await uploadBom('bom.csv', buffer, ctx.daveSetId, '');
    assert.equal(unauth.status, 401);

    const preview = await uploadBom('bom.csv', buffer, ctx.daveSetId);
    assert.equal(preview.status, 200);
    assert.equal(preview.data.summary.total, 3);
    assert.equal(preview.data.summary.matched, 2);
    assert.equal(preview.data.summary.unmatched, 1);
    assert.equal(preview.data.summary.dnp, 1);
    const rows = preview.data.rows;
    const r22k = rows.find((row) => row.comment === '22k');
    assert.equal(r22k.status, 'matched');
    assert.equal(r22k.matchPosition, 6);
    assert.equal(r22k.quantity, 2);
    assert.equal(r22k.canonical, '22kΩ');
    const c100n = rows.find((row) => row.comment === '100nF');
    assert.equal(c100n.matchPosition, 25);
    assert.equal(c100n.quantity, 5);

    // 已登录用户不能预览他人存储集
    const crossPreview = await uploadBom('bom.csv', buffer, ctx.aliceSetId);
    assert.equal(crossPreview.status, 404);

    // 库存不足且未允许时被拦截
    const blocked = await api(`/api/sets/${ctx.daveSetId}/bom/commit`, {
      method: 'POST',
      cookie: ctx.daveCookie,
      body: {
        multiplier: 1,
        rows: [
          { position: 6, quantity: 2 },
          { position: 25, quantity: 5 },
        ],
      },
    });
    assert.equal(blocked.status, 409);
    assert.ok(blocked.data.error.includes('库存不足'));

    // 字符串不能隐式开启扣至 0
    const unsafeFlag = await api(`/api/sets/${ctx.daveSetId}/bom/commit`, {
      method: 'POST',
      cookie: ctx.daveCookie,
      body: { rows: [{ position: 25, quantity: 5 }], allowShortage: 'false' },
    });
    assert.equal(unsafeFlag.status, 400);

    const commit = await api(`/api/sets/${ctx.daveSetId}/bom/commit`, {
      method: 'POST',
      cookie: ctx.daveCookie,
      body: {
        multiplier: 2,
        allowShortage: true,
        rows: [
          { position: 6, quantity: 2 },
          { position: 25, quantity: 5 },
        ],
      },
    });
    assert.equal(commit.status, 200);
    assert.equal(commit.data.deducted, 2);
    assert.equal(commit.data.shortaged, 1);
    assert.equal(commit.data.history.undoLabel, 'BOM 扣减 2 项 ×2');
    const afterSlots = commit.data.slotsBySet[String(ctx.daveSetId)];
    assert.equal(afterSlots.find((slot) => slot.position === 6).quantity, 6);
    assert.equal(afterSlots.find((slot) => slot.position === 6).status, 'ok');
    assert.equal(afterSlots.find((slot) => slot.position === 25).quantity, 0);
    assert.equal(afterSlots.find((slot) => slot.position === 25).status, 'out');

    const undo = await api('/api/undo', { method: 'POST', cookie: ctx.daveCookie });
    assert.equal(undo.status, 200);
    assert.equal(undo.data.kind, 'slot.bom');
    const afterUndo = undo.data.slotsBySet[String(ctx.daveSetId)];
    assert.equal(afterUndo.find((slot) => slot.position === 6).quantity, 10);
    assert.equal(afterUndo.find((slot) => slot.position === 25).quantity, 3);
    assert.equal(afterUndo.find((slot) => slot.position === 25).status, 'ok');

    const redo = await api('/api/redo', { method: 'POST', cookie: ctx.daveCookie });
    assert.equal(redo.status, 200);
    const afterRedo = redo.data.slotsBySet[String(ctx.daveSetId)];
    assert.equal(afterRedo.find((slot) => slot.position === 6).quantity, 6);
    assert.equal(afterRedo.find((slot) => slot.position === 25).quantity, 0);

    // 外部 API：使用 API Token 调用 /api/v1/bom/preview
    const tokenCreate = await api('/api/auth/tokens', {
      method: 'POST',
      cookie: ctx.daveCookie,
      body: { name: 'bom-test' },
    });
    assert.equal(tokenCreate.status, 201);
    const token = tokenCreate.data.token;
    const v1Preview = await fetch(
      `${baseUrl}/api/v1/bom/preview?setId=${ctx.daveSetId}&filename=bom.csv`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/octet-stream',
        },
        body: buffer,
      },
    );
    assert.equal(v1Preview.status, 200);
    const v1Data = await v1Preview.json();
    assert.equal(v1Data.summary.matched, 2);

    const v1Commit = await api(`/api/v1/sets/${ctx.daveSetId}/bom/commit`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: { rows: [{ position: 6, quantity: 1 }] },
    });
    assert.equal(v1Commit.status, 200);
    assert.equal(v1Commit.data.slotsBySet[ctx.daveSetId].find((slot) => slot.position === 6).quantity, 5);

    // 跨用户访问被拒绝
    const crossCommit = await api(`/api/sets/${ctx.aliceSetId}/bom/commit`, {
      method: 'POST',
      cookie: ctx.daveCookie,
      body: { rows: [{ position: 6, quantity: 1 }] },
    });
    assert.equal(crossCommit.status, 404);

    const activity = await api(`/api/sets/${ctx.daveSetId}/activity?limit=20`, {
      cookie: ctx.daveCookie,
    });
    assert.equal(activity.status, 200);
    assert.ok(activity.data.activity.some((item) => item.action === 'bom'));
  });

});
