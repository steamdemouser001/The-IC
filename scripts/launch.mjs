import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);

const PORT = Number(process.env.PORT) || 3001;
const HOST = process.env.HOST || '127.0.0.1';
const displayHost = HOST === '0.0.0.0' || HOST === '::' ? '127.0.0.1' : HOST;
const url = `http://${displayHost}:${PORT}`;

function fail(message) {
  console.error(`\n[错误] ${message}`);
  process.exit(1);
}

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 5)) {
  fail(`需要 Node.js 22.5 或更高版本，当前为 ${process.versions.node}`);
}

function runNpm(args) {
  const options = { cwd: root, stdio: 'inherit' };
  if (process.platform === 'win32') {
    const comspec = process.env.ComSpec || 'cmd.exe';
    return spawnSync(comspec, ['/d', '/s', '/c', `npm ${args.join(' ')}`], options);
  }
  return spawnSync('npm', args, options);
}

function openBrowser(target) {
  if (process.env.NO_OPEN === '1') return;
  const [command, args] =
    process.platform === 'win32'
      ? ['cmd.exe', ['/c', 'start', '', target]]
      : process.platform === 'darwin'
        ? ['open', [target]]
        : ['xdg-open', [target]];
  try {
    const child = spawn(command, args, { stdio: 'ignore', detached: true });
    child.on('error', () => {});
    child.unref();
  } catch {
    // 无法自动打开浏览器时忽略，用户可手动访问地址
  }
}

async function isRunning() {
  try {
    const response = await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(1200) });
    return response.ok;
  } catch {
    return false;
  }
}

if (await isRunning()) {
  console.log(`服务已在运行：${url}`);
  openBrowser(url);
  process.exit(0);
}

if (!fs.existsSync(path.join(root, 'node_modules', 'express', 'package.json'))) {
  console.log('首次启动：正在安装依赖…');
  const install = runNpm(['install']);
  if (install.status !== 0) {
    fail('依赖安装失败，请检查网络后重试。');
  }
}

console.log('正在构建前端…');
const build = runNpm(['run', 'build']);
if (build.status !== 0) {
  fail('前端构建失败。');
}

console.log('正在启动服务…');
const server = spawn(process.execPath, ['server/index.mjs'], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, PORT: String(PORT), HOST },
});

let opened = false;
const timer = setInterval(async () => {
  if (opened) return;
  if (await isRunning()) {
    opened = true;
    clearInterval(timer);
    console.log(`\n已就绪：${url}`);
    console.log('按 Ctrl+C 或关闭此窗口即可停止服务。');
    openBrowser(url);
  }
}, 400);

function shutdown() {
  clearInterval(timer);
  if (server.exitCode === null && !server.killed) {
    server.kill();
  }
}

process.on('SIGINT', () => {
  shutdown();
  process.exit(0);
});
process.on('SIGTERM', () => {
  shutdown();
  process.exit(0);
});

server.on('exit', (code) => {
  clearInterval(timer);
  process.exit(code ?? 0);
});
