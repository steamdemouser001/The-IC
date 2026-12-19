import fs from 'node:fs';
import path from 'node:path';
import { db, dbPath, backupsDir, HttpError } from './db.mjs';

const BACKUP_NAME_RE = /^[A-Za-z0-9._-]+\.db$/;

function ensureBackupsDir() {
  fs.mkdirSync(backupsDir, { recursive: true });
}

function backupKeepCount() {
  const raw = process.env.IC_BACKUP_KEEP;
  const value = Number(raw);
  if (!Number.isFinite(value)) return 14;
  return Math.min(1000, Math.max(1, Math.floor(value)));
}

function toBackupInfo(name) {
  const stat = fs.statSync(path.join(backupsDir, name));
  return {
    name,
    sizeBytes: stat.size,
    createdAt: stat.mtime.toISOString(),
  };
}

export function listBackups() {
  try {
    if (!fs.existsSync(backupsDir)) return [];
    return fs
      .readdirSync(backupsDir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && BACKUP_NAME_RE.test(entry.name))
      .map((entry) => {
        try {
          return toBackupInfo(entry.name);
        } catch {
          return null;
        }
      })
      .filter(Boolean)
      .sort((a, b) => {
        const byCreated = b.createdAt.localeCompare(a.createdAt);
        return byCreated !== 0 ? byCreated : b.name.localeCompare(a.name);
      });
  } catch (error) {
    console.error('[the-ic] 读取备份目录失败：', error?.message ?? error);
    return [];
  }
}

export function pruneBackups() {
  const keep = backupKeepCount();
  const backups = listBackups();
  const removed = [];
  for (const backup of backups.slice(keep)) {
    try {
      fs.rmSync(path.join(backupsDir, backup.name), { force: true });
      removed.push(backup.name);
    } catch (error) {
      console.error(`[the-ic] 清理旧备份 ${backup.name} 失败：`, error?.message ?? error);
    }
  }
  return removed;
}

export function createBackup() {
  ensureBackupsDir();
  db.exec('PRAGMA wal_checkpoint(TRUNCATE);');

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const base = `inventory-${stamp}`;
  let name = `${base}.db`;
  let suffix = 1;
  while (fs.existsSync(path.join(backupsDir, name))) {
    name = `${base}-${suffix}.db`;
    suffix += 1;
  }

  const target = path.join(backupsDir, name);
  const temp = path.join(backupsDir, `${name}.tmp`);
  try {
    fs.copyFileSync(dbPath, temp);
    fs.renameSync(temp, target);
  } catch (error) {
    try {
      fs.rmSync(temp, { force: true });
    } catch {
      /* ignore temp cleanup failure */
    }
    throw error;
  }

  pruneBackups();
  return toBackupInfo(name);
}

export function resolveBackupDownload(name) {
  if (typeof name !== 'string' || !BACKUP_NAME_RE.test(name)) {
    throw new HttpError(400, '备份文件名不合法');
  }
  const baseDir = path.resolve(backupsDir);
  const resolved = path.resolve(baseDir, name);
  if (
    path.dirname(resolved) !== baseDir ||
    !resolved.toLowerCase().startsWith(`${baseDir.toLowerCase()}${path.sep}`)
  ) {
    throw new HttpError(400, '备份文件名不合法');
  }
  let stat;
  try {
    stat = fs.statSync(resolved);
  } catch {
    throw new HttpError(404, '备份不存在');
  }
  if (!stat.isFile()) {
    throw new HttpError(404, '备份不存在');
  }
  return { path: resolved, name, sizeBytes: stat.size };
}

export function autoBackupEnabled() {
  const raw = process.env.IC_AUTO_BACKUP;
  if (raw === undefined) return true;
  const value = String(raw).trim().toLowerCase();
  return value !== '0' && value !== 'false';
}

export function safeCreateBackup(reason = '') {
  try {
    const backup = createBackup();
    console.log(
      `[the-ic] 已创建备份 ${backup.name}${reason ? `（${reason}）` : ''}`,
    );
    return backup;
  } catch (error) {
    console.error('[the-ic] 创建备份失败：', error?.message ?? error);
    return null;
  }
}

export function startBackupTimer() {
  const raw = process.env.IC_BACKUP_INTERVAL_HOURS;
  let hours = raw === undefined || raw === '' ? 24 : Number(raw);
  if (!Number.isFinite(hours)) hours = 24;
  if (hours <= 0) return null;
  hours = Math.min(hours, 24 * 365);
  const timer = setInterval(
    () => safeCreateBackup('定时'),
    Math.max(1000, Math.round(hours * 60 * 60 * 1000)),
  );
  timer.unref();
  return timer;
}
