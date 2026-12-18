#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo "[错误] 未找到 Node.js，请先安装 Node.js 22.5 或更高版本。"
  exit 1
fi

exec node scripts/launch.mjs "$@"
