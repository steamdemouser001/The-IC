# THE IC · 10×10 元器件仓位库 · 服务器版

> 给每一颗电阻、电容和芯片一个固定坐标。10 × 10 共 100 个物理仓位，网站用同样的 10 × 10 画布一一对应。
> 本分支（`server`）面向**服务器 Docker 持久化部署**，新增密码登录、自助注册、多用户独立库存、管理面板、自动备份、API Token 外部接口、文件导入与站内 Wiki。

[![Node](https://img.shields.io/badge/Node.js-%E2%89%A522.5-2f6f4e?style=flat-square)](https://nodejs.org/)
[![React](https://img.shields.io/badge/React-19-2d5ea8?style=flat-square)](https://react.dev/)
[![Docker](https://img.shields.io/badge/Docker-ready-2496ed?style=flat-square)](https://www.docker.com/)
[![GHCR](https://img.shields.io/badge/ghcr.io-the--ic-6b4fbb?style=flat-square)](https://github.com/steamdemouser001/The-IC/pkgs/container/the-ic)
[![CI](https://github.com/steamdemouser001/The-IC/actions/workflows/ci.yml/badge.svg?branch=server)](https://github.com/steamdemouser001/The-IC/actions/workflows/ci.yml)

![登录页](docs/images/login.png)

<p align="center"><sub>服务器版登录页 · 账号由管理员在管理面板创建 · 会话保持 7 天</sub></p>

## 服务器版新增能力

| 能力 | 说明 |
| --- | --- |
| **密码登录与注册** | scrypt 加盐哈希存储密码、HttpOnly + SameSite=Lax 会话 Cookie、登录失败限流、安全响应头（CSP 等）；登录页支持自助注册普通账号并自动登录，登录后可修改密码。 |
| **多用户独立库存** | 每个用户拥有彼此不可见的存储集、仓位、元器件类型（含自定义类型）、自定义下拉选项、撤销/重做历史与活动记录。 |
| **API Token 与 /api/v1** | 账号菜单「API 与令牌」可创建/吊销 Bearer Token（仅显示一次、服务端只存摘要）；提供 `/api/v1` 存储集、仓位、类型、撤销/重做与 CSV 导出接口。 |
| **[BOM 扣减](wiki/bom.md)** | 选择存储集后，从顶栏上传 `.csv` 或 `.xlsx`（最大 5 MB）。系统在名称、参数/型号、备注和标签中查找 Part Number、MPN、LCSC 编号或元件名称，并参考数值与封装。核对仓位和单板用量，设置板数后确认扣减。库存不足默认拦截整批；可选择扣至 0 并标记缺货。整批可一步撤销或重做。 |
| **文件导入** | 顶栏「导入」支持 `.xlsx` / `.csv`，兼容《合并表.xlsx》多工作表与通用单表；先预览识别结果，非标/无法识别行整行标红并可逐项编辑，支持跳过或覆盖已有仓位，整批可一步撤销。 |
| **站内 Wiki** | 顶栏 Wiki 入口打开 `/wiki`，文档源位于 `wiki/`（使用指南、API 文档、导入功能说明、BOM 扣减），与主界面保持统一风格。 |
| **管理面板** | 管理员可创建 / 停用 / 启用 / 删除用户、重置密码、调整角色；查看系统概览、全局操作日志；创建、列出并下载数据库备份。 |
| **Docker 持久化** | 多阶段构建、非 root 运行、`/data` 命名卷保存 SQLite 数据库与备份、健康检查、优雅退出；启动时及定时自动备份。 |
| **GitHub Actions + GHCR** | push / PR 自动构建与后端测试；push 到 `server` 分支、打 `v*` 标签或手动触发时构建并推送镜像到 `ghcr.io/steamdemouser001/the-ic`（`:server`、`:latest`、`:sha-…`、`:v*`）。 |

> 分支关系：`main` 是面向本机的单用户版本（无需登录）；`server` 是部署到服务器的多用户版本，包含全部原有画布、搜索、表单、撤销与类型管理功能。

## 截图

### 管理面板 · 系统概览与备份

![管理面板概览](docs/images/admin-panel.png)

### 管理面板 · 用户管理

![管理面板用户管理](docs/images/admin-users.png)

### 10×10 画布与搜索

![主界面](docs/images/canvas.png)

![搜索与自动定位](docs/images/search.png)

<p align="center"><sub>更多界面：快速入库 <code>docs/images/quick-add.png</code> · 类型管理 <code>docs/images/category-manager.png</code></sub></p>

## 快速部署（Docker Compose）

### 方式一：直接拉取 GHCR 镜像

```bash
git clone -b server https://github.com/steamdemouser001/The-IC.git the-ic
cd the-ic
cp .env.example .env
# 编辑 .env：至少设置 IC_ADMIN_PASSWORD（≥ 8 位）；建议设置 IC_COOKIE_SECURE=true（配合 HTTPS 反代）
docker compose pull          # 拉取 ghcr.io/steamdemouser001/the-ic:server
docker compose up -d
docker compose logs -f the-ic
```

> 镜像由 GitHub Actions 在 `server` 分支 push 时自动发布到 GHCR（同时生成 `latest`、`server`、`sha-<短哈希>` 标签；推送 `v*` 标签也会发布对应版本）。若 GHCR 包为私有，请先 `docker login ghcr.io -u <GitHub 用户名>`（使用带 `read:packages` 权限的 token）；新的 GHCR 包默认可能为私有，可在仓库右侧 Packages 设置中改为 Public。首次发布前或 Actions 尚未完成时，请使用下方「本地构建镜像」。

### 方式二：本地构建镜像

```bash
cp .env.example .env
# 编辑 .env 中的 IC_ADMIN_PASSWORD
docker compose up -d --build
```

启动后访问 `http://<服务器地址>:3001`（或 `.env` 中 `IC_PORT` 指定的端口）。

- **初始管理员**：首次启动且数据库中没有用户时，按 `IC_ADMIN_USERNAME`（默认 `admin`）与 `IC_ADMIN_PASSWORD` 创建。
  - 若 `IC_ADMIN_PASSWORD` 留空，后端会生成随机 16 位密码，并**仅在启动日志中打印一次**：`docker compose logs the-ic | grep 初始密码`。
  - 若显式设置的密码不足 8 位，服务会拒绝启动并提示。
  - `IC_ADMIN_PASSWORD` 只在首次初始化时生效，修改 `.env` 不会重置已有密码；请登录后通过账号菜单「修改密码」或管理面板重置。
- **新用户**：可在登录页切换到「注册」自助注册（注册后自动登录），或由管理员在「管理面板 → 用户管理」创建；每个新用户自动获得内置 9 个元器件类型，以及「我的主库」「扩展存储集」两个空存储集。
- **老数据迁移**：将旧单用户数据库放入数据卷后首次启动，历史存储集、仓位、类型、下拉选项、撤销历史与活动记录会自动归属给初始管理员，不会丢失。

### 数据持久化

- 容器内 `/data` 挂载命名卷 `the-ic-data`（compose 项目名 + `_the-ic-data`，例如 `the-ic_the-ic-data`）：
  - `/data/inventory.db`（SQLite，WAL 模式；运行时还有 `-wal` / `-shm`）
  - `/data/backups/inventory-<时间戳>.db`（自动与手动备份）
- `docker compose down` **不会**删除数据；`docker compose down -v` 会删除卷及全部数据，请谨慎。
- 如需直接使用宿主机目录，可注释 `the-ic-data:/data`，改用 `./data:/data`；容器以 `node` 用户（UID 1000）运行，请确保宿主机目录对该 UID 可写。
- 自动备份由 `IC_AUTO_BACKUP`（默认 `1`）控制：启动时创建一次，并按 `IC_BACKUP_INTERVAL_HOURS`（默认 24 小时）定时创建；保留最近 `IC_BACKUP_KEEP`（默认 14）份。也可在管理面板「立即备份」并下载。

### 备份恢复

建议在停止服务后恢复，以免 WAL 文件与新数据库不一致：

```bash
docker compose stop the-ic
# 将下载的备份文件复制进容器数据目录（命名卷示例；项目目录名为 the-ic 时卷名为 the-ic_the-ic-data）
docker run --rm \
  -v the-ic_the-ic-data:/data \
  -v "$PWD":/restore alpine:3.20 sh -c \
  'rm -f /data/inventory.db /data/inventory.db-wal /data/inventory.db-shm && \
   cp /restore/inventory-2026-12-19T05-18-20-656Z.db /data/inventory.db && \
   chown 1000:1000 /data/inventory.db'
docker compose start the-ic
```

> 使用 bind mount（`./data:/data`）时直接替换 `./data/inventory.db` 并删除 `inventory.db-wal`、`inventory.db-shm` 即可。

## HTTPS 反向代理

容器只提供 HTTP（3001），生产环境请在其前面放置 Nginx / Caddy / Traefik 等处理 TLS：

- 示例配置见 [`deploy/nginx.conf.example`](deploy/nginx.conf.example)（80 → 443 跳转、反代到 `127.0.0.1:3001`、传递 `X-Forwarded-Proto` 等）。
- 反向代理与容器同机时保持 `IC_TRUST_PROXY=loopback`（默认），跨主机或其它代理可按 Express `trust proxy` 语法设为 `1`、IP 或网段。
- 通过 HTTPS 访问时建议设置 `IC_COOKIE_SECURE=true`（或保留 `auto` 并确保 `X-Forwarded-Proto: https` 被正确传递）。

## 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `IC_PORT` | `3001` | **仅 docker-compose**：宿主机映射端口（容器内固定 3001） |
| `PORT` | `3001` | 服务监听端口（容器内） |
| `HOST` | `127.0.0.1`（容器内 `0.0.0.0`） | 服务监听地址 |
| `IC_DATA_DIR` | `server/data`（容器内 `/data`） | 数据目录（数据库与 `backups/`） |
| `IC_DB_PATH` | `<IC_DATA_DIR>/inventory.db` | 可选，单独指定 SQLite 文件路径；备份目录跟随其所在目录的 `backups/` |
| `IC_ADMIN_USERNAME` | `admin` | 首次初始化时的管理员用户名（3–24 位字母、数字、`_.-`） |
| `IC_ADMIN_PASSWORD` | 空（随机生成） | 首次初始化管理员密码（8–128 位）；仅首次生效 |
| `IC_SESSION_DAYS` | `7` | 登录会话有效天数（1–365） |
| `IC_COOKIE_SECURE` | `auto` | `true`/`1` 强制 Secure Cookie，`false`/`0` 关闭，`auto` 跟随请求协议 |
| `IC_TRUST_PROXY` | `loopback` | Express `trust proxy` 设置（`loopback` / `1` / `true` / `false` / IP / 网段） |
| `IC_AUTO_BACKUP` | `1` | `0` / `false` 关闭启动备份与定时备份 |
| `IC_BACKUP_KEEP` | `14` | 保留备份文件数量（1–1000） |
| `IC_BACKUP_INTERVAL_HOURS` | `24` | 定时备份间隔小时数，`0` 禁用定时备份（保留启动备份） |
| `TZ` | `Asia/Shanghai`（compose） | 时区，影响日志时间与备份命名/定时 |

## 账号、权限与数据模型

- **认证**：`POST /api/auth/login` 成功后在浏览器写入 `the_ic_session` Cookie（`HttpOnly; SameSite=Lax; Path=/`，有效期由 `IC_SESSION_DAYS` 决定；`Secure` 由 `IC_COOKIE_SECURE` 决定）。服务端只保存 token 的 SHA-256 哈希；停用用户、重置/修改密码会吊销相应会话。
- **密码规则**：8–128 个字符；使用 Node 内置 `crypto.scryptSync`（随机 16 字节盐）存储，验证使用 `timingSafeEqual`。
- **用户名规则**：3–24 个字符，允许字母、数字、点、下划线、短横线，不区分大小写唯一；显示名称最多 32 个字符。注册接口按 IP 限流（10 分钟内最多 10 次尝试）。
- **API Token**：`POST /api/auth/tokens` 创建，格式 `ic_…`，完整 Token 仅创建时返回一次，服务端保存 SHA-256 摘要；每账号最多 20 个，可通过 `DELETE /api/auth/tokens/:id` 吊销，停用/删除用户时自动失效。`/api/v1/**` 仅接受 `Authorization: Bearer <token>`，权限与库存范围等同所属用户，不支持管理员接口。
- **登录限流**：同一 `IP + 用户名` 10 分钟内失败 5 次后暂时锁定并返回 429。
- **普通用户**：在自己独立的库存内拥有完整权限——入库、编辑、清空、迁移、撤销/重做、存储集管理、元器件类型管理、CSV 导出。
- **管理员**：拥有普通用户全部能力，并可进入管理面板管理用户、查看全局统计与操作审计日志、创建/下载系统备份。管理员默认看不到其他用户的库存内容，管理面板仅聚合数量统计与全局日志摘要。
- **隔离范围**：`sets`、`slots`、`categories`、`field_options`、`operations`（撤销历史，最多 100 步/用户）与 `activity` 全部按 `user_id` 隔离；访问他人的存储集或类型返回 404。删除用户会同时清理其库存、类型、选项、会话与撤销历史，并保留活动日志（记录用户名文本）。
- **防冲突撤销**：撤销/重做校验仓位版本，若数据在之后已被修改则返回 409 并提示，不会覆盖更新后的数据。

## 安全建议

- 首次部署务必设置强 `IC_ADMIN_PASSWORD`，并在登录后尽快修改初始密码。
- 生产环境通过 HTTPS 访问，设置 `IC_COOKIE_SECURE=true`，不要把 3001 直接暴露公网。
- 定期把管理面板下载的备份保存到另一台机器；保留策略之外的备份会自动清理。
- `.env` 已被 `.gitignore` 忽略，请勿把真实密码或数据卷提交到仓库。

## API 变化

除原有接口外，`server` 分支新增：

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| GET | `/api/health` | 公开 | 健康检查（Docker / 反代探活） |
| POST | `/api/auth/register` | 公开 | `{ username, password, displayName? }`，自助注册普通账号并自动登录 |
| POST | `/api/auth/login` | 公开 | `{ username, password }`，成功设置会话 Cookie 并返回 `{ user }` |
| POST | `/api/auth/logout` | 公开 | 删除当前会话并清除 Cookie |
| GET | `/api/auth/me` | 需登录 | 当前用户信息，未登录返回 401 |
| POST | `/api/auth/change-password` | 需登录 | `{ currentPassword, newPassword }`，成功后吊销其它会话 |
| GET / POST | `/api/auth/tokens` | 需登录 | 列出 API Token（仅元数据）/ 创建 Token `{ name }`，返回一次性完整 `token` |
| DELETE | `/api/auth/tokens/:id` | 需登录 | 吊销自己的 API Token |
| POST | `/api/import/preview?filename=...` | 需登录 | 上传 `.xlsx` / `.csv` 原始内容，返回识别结果、行级问题与格式摘要 |
| POST | `/api/import/commit` | 需登录 | `{ setId, rows, overwrite }`，事务批量写入并记为一步可撤销操作 |
| GET/POST/PATCH/DELETE | `/api/v1/**` | API Token | Bearer Token 外部 REST 接口：`/me`、`/bootstrap`、`/sets*`、`/sets/:id/slots*`、`/categories`、`/undo`、`/redo`、`/export.csv` 等，详见站内 Wiki |
| GET | `/api/admin/overview` | 管理员 | 用户、存储集、仓位、数据库大小、备份数量、运行时概览 |
| GET / POST | `/api/admin/users` | 管理员 | 用户列表（含存储集数/占用仓位数/活跃会话数）/ 创建用户 |
| PATCH / DELETE | `/api/admin/users/:id` | 管理员 | 修改显示名、角色、停用状态、重置密码 / 删除用户及其库存 |
| GET | `/api/admin/activity?limit=100` | 管理员 | 全局最近操作日志（含用户名） |
| GET / POST | `/api/admin/backups` | 管理员 | 备份列表 / 立即创建备份 |
| GET | `/api/admin/backups/:name/download` | 管理员 | 下载备份 `.db` 文件 |

- 除 `/api/health`、`/api/auth/register`、`/api/auth/login`、`/api/auth/logout` 外，所有 `/api/**` 接口都需要登录态；未登录返回 401 `{ error: '请先登录' }`，非管理员访问 admin 接口返回 403。`/api/v1/**` 独立使用 `Authorization: Bearer <token>` 鉴权，不依赖浏览器登录态。
- 原有接口路径与响应结构保持不变（`/api/bootstrap`、`/api/sets*`、`/api/categories*`、`/api/undo`、`/api/redo`、`/api/sets/:setId/export.csv` 等），只是数据自动限定在当前登录用户的个人库存内。
- 所有接口响应带 `Cache-Control: no-store`，并附带 CSP、`X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY` 等安全头。

## 本地开发与测试

需要 Node.js ≥ 22.5（推荐 22 或 24）。

```bash
npm install
# 首次启动前设置初始管理员密码（未设置会生成随机密码并打印在日志中）
IC_DATA_DIR=./.local-data IC_ADMIN_PASSWORD=your-strong-password npm start

# 开发模式（API + Vite 热更新，前端 http://localhost:5173）
npm run dev

# 构建 + 运行前后端测试（node:test，使用独立临时数据目录，不会碰真实数据）
npm run build
npm test
```

## 原有功能

- **可缩放画布**：滚轮 / 触控板缩放（以指针为锚点）、拖拽平移、`+` / `-` / `0` / `1` 快捷键与浮动缩放条；固定字号四级信息密度随缩放自动切换。
- **状态颜色与筛选**：在库（绿）、低库存（琥珀）、缺货（红）、预留（蓝）、空位（灰虚线）；概览面板可按状态筛选并淡化其它格子。
- **搜索**：模糊模式（多字段、子序列缩写、`Ω/ohm`、`µF/uF` 单位别名）与正则模式；支持当前集 / 所有集，方向键预览定位，回车打开详情。
- **多存储集**：新建、重命名、删除空存储集、上下调序、顶栏快速切换；每个存储集 100 个仓位。
- **操作回撤**：入库、编辑、清空、迁移、存储集增删改与调序均可逐步撤销 / 重做，按用户持久化保存。
- **仓位管理**：点击空位快速入库；点击已占用仓位查看详情，编辑、迁移到任意空仓位、清空（Toast 可撤销）、数量为 0 自动标记缺货。
- **结构化表单**：电阻按「数值 + Ω/kΩ/MΩ」、电容按「数值 + pF/nF/µF」录入，名称自动带单位；封装、耐压、误差统一下拉浮层并自动收集自定义候选项。
- **元器件类型管理**：内置 9 类，支持新增、删除与 17 种预设图标更换；类型变动即时同步到画布、搜索、统计与表单。
- **概览与导出**：占用率、状态筛选、分类构成、最近操作（显示操作人）、快捷提示；导出当前存储集 CSV（UTF-8 带 BOM）。
- **初始数据**：`合并表.xlsx` 的 44 个仓位导入「贴片元件主库」，并附带一个空「扩展存储集」（归属初始管理员）。
- **所有表单下拉**统一为触发器 + Portal 浮层菜单，不会被弹窗或滚动容器裁切。

## 快捷键

| 按键 | 作用 |
| --- | --- |
| `/` 或 `Ctrl/⌘ + K` | 聚焦搜索框 |
| `↑` / `↓` | 在搜索结果间切换并预览定位 |
| `Enter` | 定位到选中结果并打开详情 |
| `N` | 快速入库 |
| 滚轮 | 以指针为中心缩放画布 |
| 拖拽空白或格子 | 平移画布 |
| `+` / `-` | 放大 / 缩小 |
| `0` | 适应窗口 |
| `1` | 恢复 100% 缩放 |
| 双击已占用格子 | 编辑仓位 |
| `Ctrl/⌘ + Z` | 撤销上一步操作 |
| `Ctrl/⌘ + Shift + Z` 或 `Ctrl + Y` | 重做被撤销的操作 |

## 目录结构

```text
the-ic/
├─ .github/workflows/      # CI（构建 + npm test）与 Docker 发布（GHCR）
├─ deploy/nginx.conf.example
├─ Dockerfile / docker-compose.yml / .dockerignore / .env.example
├─ docs/images/            # README 展示截图（主界面、登录、管理面板）
├─ wiki/                   # 站内 Wiki 文档源（home.md / api.md / import.md）
├─ src/                    # React 前端
│  ├─ App.tsx              # 认证流程、库存状态、存储集/搜索/仓位操作编排
│  ├─ components/          # LoginScreen、UserMenu、AdminPanelModal、ChangePasswordModal、
│  │                       # GridCanvas、Cell、SearchBox、Inspector、SlotForm、Dropdown、
│  │                       # ComboBox、CategoryManagerModal、QuickAddModal、
│  │                       # ImportModal、ApiTokenModal、WikiPage、Markdown 等
│  ├─ data/meta.ts         # 内置类型、图标预设、状态、参数建议
│  ├─ lib/                 # search.ts、canvas.ts、format.ts
│  └─ api.ts / types.ts / styles.css
├─ server/
│  ├─ index.mjs            # REST API、静态托管、安全头、鉴权中间件、优雅退出
│  ├─ db.mjs               # SQLite 表结构/迁移、按用户隔离的 CRUD、撤销重做、种子数据
│  ├─ auth.mjs             # scrypt 密码、会话 Cookie、注册、登录限流、API Token、初始管理员、管理员接口
│  ├─ import.mjs           # CSV/XLSX 导入识别、合并表格式与通用表头映射
│  ├─ xlsx.mjs             # 零依赖 XLSX 读取（ZIP + XML 解析）
│  ├─ backups.mjs          # SQLite 备份创建/清理/下载校验、定时备份
│  ├─ seed-data.mjs        # 44 条初始仓位
│  └─ data/                # 本机运行时数据（已 gitignore）
├─ tests/api.test.mjs      # node:test 后端接口与多用户隔离测试
├─ public/favicon.svg
├─ scripts/launch.mjs      # 本机一键启动（start.bat / start.sh）
├─ 合并表.xlsx / 工作记录/
└─ README.md
```

## 数据说明

- 原始表格的 `封装` 列中 `201/402/603/805` 规范为 `0201/0402/0603/0805`；阻值统一格式化为 `Ω / kΩ / MΩ`，容值换算为 `pF / nF / µF`；原表无数量列，导入数量统一记为 `1`。
- 启动时自动规范历史仓位中的手工单位/参数写法（`47r → 47Ω`、`1.5uf → 1.5µF`、`50v → 50V`、`10% → ±10%`）并回填下拉选项。
- 旧版单用户数据库（含更早期无 `set_id` 的数据库）在 `server` 分支首次启动时自动迁移，历史数据归属初始管理员；全新数据库由初始管理员获得 44 条种子仓位与默认两个存储集。

## 本地版 vs 服务器版

| | `main`（本地版） | `server`（本分支，服务器版） |
| --- | --- | --- |
| 访问控制 | 本机直接访问，无登录 | 密码登录 + 自助注册 + HttpOnly 会话 Cookie + API Token |
| 数据 | 单用户，`server/data/inventory.db` | 多用户按 `user_id` 隔离，支持 xlsx/csv 导入预览与批量撤销 |
| 管理 | 无 | 管理面板：用户 / 概览 / 日志 / 备份 |
| 文档与接口 | 无 | 站内 Wiki（`/wiki`）+ Bearer 鉴权的 `/api/v1` REST 接口 |
| 部署 | `start.bat` / `start.sh` / `npm start` | Docker Compose + `/data` 持久化卷 + GHCR 镜像 |
| 自动化 | 无 | GitHub Actions：CI + GHCR 镜像发布 |
