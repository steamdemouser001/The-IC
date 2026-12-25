# THE IC · 10×10 元器件仓位库

> 给每一颗电阻、电容和芯片一个固定坐标。10 × 10 共 100 个物理仓位，网站用同样的 10 × 10 画布一一对应。

[![Node](https://img.shields.io/badge/Node.js-%E2%89%A522.5-2f6f4e?style=flat-square)](https://nodejs.org/)
[![React](https://img.shields.io/badge/React-19-2d5ea8?style=flat-square)](https://react.dev/)
[![Vite](https://img.shields.io/badge/Vite-7-8b5cf6?style=flat-square)](https://vite.dev/)
[![SQLite](https://img.shields.io/badge/SQLite-WAL-1c1f1b?style=flat-square)](https://www.sqlite.org/)
[![Docker](https://img.shields.io/badge/Docker-ready-2496ed?style=flat-square)](https://github.com/steamdemouser001/The-IC/tree/server)
[![CI](https://github.com/steamdemouser001/The-IC/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/steamdemouser001/The-IC/actions/workflows/ci.yml)

![THE IC 主界面](docs/images/canvas.png)

<p align="center"><sub>可缩放 10×10 画布 · 固定字号四级信息密度 · 选中仓位即时查看详情</sub></p>

## 亮点

- **所见即所得的仓位画布**：滚轮以指针为锚点缩放、拖拽平移、`+` / `-` / `0` / `1` 快捷键与浮动缩放条；缩放时文字保持固定像素字号，并自动切换四级信息密度。
- **为电子元器件设计的结构化录入**：电阻按「数值 + Ω / kΩ / MΩ」、电容按「数值 + pF / nF / µF」录入，名称自动带单位；封装、耐压、误差使用同一套统一下拉浮层，可输入自定义值并自动沉淀为候选项。
- **模糊 + 正则双模式搜索**：多字段匹配、子序列缩写、`Ω/ohm`、`µF/uF` 等单位别名；方向键预览定位，回车打开详情，支持跨存储集搜索。
- **完整的操作回撤**：入库、编辑、清空、迁移、存储集增删改与调序均记录前后快照，可按线性历史撤销 / 重做，重启后仍可继续。
- **可自定义的元器件类型**：内置 9 类并支持新增、删除、更换图标（17 种预设），类型变动即时同步到画布、搜索、统计与表单。
- **服务器版可用 Docker 持久化部署**：`server` 分支新增密码登录、管理面板、多用户独立库存与自动备份，并提供 GHCR 镜像与 GitHub Actions。

## 界面展示

### 搜索与自动定位

输入关键词即实时匹配当前集或全部存储集，画布自动移动、放大并高亮命中仓位。

![搜索与自动定位](docs/images/search.png)

### 快速入库与统一表单

选类别、填参数、选封装耐压误差；下拉框统一为触发器 + 浮层菜单，表单内即可打开「管理类型」。

![快速入库](docs/images/quick-add.png)

### 元器件类型管理

新增类型并挑选预设图标，已有类型可随时更换图标；占用中的类型与兜底类型不可删除。

![元器件类型管理](docs/images/category-manager.png)

## 功能

- **BOM 扣减**：选择存储集后，从顶栏上传 `.csv` 或 `.xlsx`（最大 5 MB）。系统在名称、参数/型号、备注和标签中查找 Part Number、MPN、LCSC 编号或元件名称，并参考数值与封装。核对仓位和单板用量，设置板数后确认扣减。库存不足默认拦截整批；可选择扣至 0 并标记缺货。整批可一步撤销或重做。
- **可缩放画布**：滚轮 / 触控板缩放（以指针为锚点）、拖拽平移、`+` / `-` / `0` / `1` 快捷键，以及浮动缩放条（缩小、百分比、放大、适应）。
- **固定字号 + 四级信息密度**（随缩放自动切换）：
  - `< 60%`：类别图标 + 状态色 + 仓位号（`< 46%` 时隐藏数量角标）
  - `60% – 98%`：仓位号、类别图标、名称、封装 / 关键参数、数量
  - `98% – 145%`：增加类别文字、状态文字、封装 / 耐压 / 误差与库存数量
  - `≥ 145%`：进一步展示备注与标签
- **状态颜色**：在库（绿）、低库存（琥珀）、缺货（红）、预留（蓝）、空位（灰虚线）；概览面板可按状态筛选并淡化其它格子。
- **搜索**：
  - 模糊模式：空格分词、多字段匹配、子序列缩写、`Ω/ohm`、`µF/uF` 等单位别名；
  - 正则模式：不区分大小写的 JavaScript 正则，非法表达式给出提示与示例；
  - 搜索范围可选 **当前集 / 所有集**，结果独立下拉展示并高亮命中内容；
  - 方向键或鼠标选择结果时画布自动移动并放大到对应格子；所有集模式下会先自动切换到目标存储集；
  - `Enter` 或点击结果定位并打开仓位详情，`Esc` 关闭。
- **多存储集**：顶栏切换器显示每个存储集的已用数量；支持新建、重命名、删除空存储集，以及在下拉列表中用每行右侧的上 / 下箭头**调换顺序**；至少保留一个存储集。
- **操作回撤（撤销 / 重做）**：所有写操作记录前后快照，可按线性历史逐步撤销与重做（最多保留 100 步）；支持顶栏按钮、概览面板卡片与快捷键；回撤后自动切回受影响存储集并刷新活动记录。
- **仓位管理**：点击空位直接快速入库；点击已占用仓位查看详情；支持编辑（与入库一致的弹窗表单，也可双击已占用格子打开）、迁移到当前存储集内任意指定空仓位、清空（带确认与 Toast 撤销）；数量为 0 自动标记缺货。
- **结构化表单**：电阻与电容按数值 + 单位录入并自动生成名称；封装、耐压、误差提供统一下拉预设，也可直接输入自定义值，保存后新值自动加入下拉；所有下拉框使用统一的触发器 + 浮层菜单样式。
- **元器件类型管理**：内置 9 个类型，支持新增、删除类型、选择与更换图标；类型变动即时同步到画布、搜索、分类统计与表单。
- **概览与导出**：占用率、状态筛选、分类构成、最近操作、操作回撤；可导出当前存储集 CSV（UTF-8 带 BOM）。
- **初始数据**：来自 `合并表.xlsx` 的 44 个仓位（电阻 23、电容 12、其他器件 9）已导入「贴片元件主库」，并附带一个空的「扩展存储集」。

## 服务器 / Docker 部署

`main` 分支是面向本机的单用户版本；需要长期在服务器运行请使用 **[`server` 分支](https://github.com/steamdemouser001/The-IC/tree/server)**，它包含：

- **密码登录**：scrypt 哈希存储密码、HttpOnly 会话 Cookie、登录限流与安全响应头；
- **多用户独立库存**：每个用户拥有自己的存储集、仓位、类型、自定义选项与撤销历史，数据互相不可见；
- **管理面板**：管理员可创建 / 停用 / 删除用户、重置密码与角色，查看系统概览、全局操作日志与数据库备份；
- **Docker 持久化**：多阶段 `Dockerfile`、`docker-compose.yml`、数据卷挂载 `/data`（SQLite WAL + 自动备份），支持健康检查与优雅退出；
- **GitHub Actions**：CI 构建与后端冒烟测试，并自动构建推送 GHCR 镜像 `ghcr.io/steamdemouser001/the-ic`。

```bash
# 在服务器上
git clone -b server https://github.com/steamdemouser001/The-IC.git the-ic
cd the-ic
cp .env.example .env        # 填写 IC_ADMIN_PASSWORD 等配置
docker compose up -d --build
```

```mermaid
flowchart LR
  A[浏览器] -->|HTTPS / 反向代理| B[The-IC 容器]
  B --> C[Express 静态托管 + REST API]
  C --> D[(SQLite /data/inventory.db)]
  D --> E[自动备份 /data/backups]
  B -.拉取镜像.-> F[ghcr.io/steamdemouser001/the-ic]
  G[GitHub Actions] -->|build & push| F
```

> 默认镜像：`ghcr.io/steamdemouser001/the-ic:server`（`server` 分支构建，标签含分支名与提交 SHA）。

## 技术栈

- 前端：React 19 + TypeScript + Vite 7，原生 CSS，无 UI 组件库与图标库依赖
- 后端：Node.js（≥ 22.5，内置 `node:sqlite`）+ Express 5
- 数据库：SQLite（单文件 `inventory.db`，WAL 模式）
- 开发：`concurrently` 同时启动 API 与 Vite；生产由 Express 托管 `dist/`
- 部署（`server` 分支）：Docker 多阶段构建 + Docker Compose + 命名数据卷；GitHub Actions 构建、测试与 GHCR 发布

## 快速开始（本地）

**一键启动**：Windows 双击 `start.bat`（或在 Git Bash / macOS / Linux 执行 `./start.sh`）。脚本会自动完成依赖安装（首次）、前端构建并启动服务，就绪后自动打开 <http://127.0.0.1:3001>；若服务已在运行则直接打开页面。

```bash
npm install
npm run dev      # 前端 http://localhost:5173，API http://127.0.0.1:3001
# 或构建后由后端统一托管
npm run build
npm start        # http://127.0.0.1:3001
```

环境变量：`PORT`（默认 3001）、`HOST`（默认 127.0.0.1）、`IC_DATA_DIR` / `IC_DB_PATH`（自定义数据库位置）；一键启动脚本额外支持 `NO_OPEN=1` 阻止自动打开浏览器。

首次启动时若数据库为空，会自动创建两个存储集并导入 44 个初始仓位。需要恢复初始数据时，停止服务后删除 `server/data/` 下的 `inventory.db*` 再启动即可。旧版单仓库结构的数据库会自动迁移为多存储集结构，并保留原有仓位。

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
├─ docs/images/            # README 展示截图
├─ src/                    # React 前端
│  ├─ App.tsx              # 应用状态、存储集/搜索/仓位操作编排
│  ├─ components/          # GridCanvas、Cell、SearchBox、Inspector、SlotForm、
│  │                       # Dropdown、ComboBox、CategoryManagerModal、QuickAddModal、
│  │                       # SetSwitcher、SetDialog、Toast
│  ├─ data/meta.ts         # 内置类型、图标预设、状态、参数建议
│  ├─ lib/                 # search.ts（模糊/正则）、canvas.ts（LOD）、format.ts
│  ├─ api.ts / types.ts
│  └─ styles.css
├─ server/                 # Express + SQLite 后端
│  ├─ index.mjs            # REST API、CSV 导出、静态托管
│  ├─ db.mjs               # 表结构、旧库迁移、种子数据、校验与 CRUD
│  ├─ seed-data.mjs        # 来自 合并表.xlsx 的 44 条初始仓位
│  └─ data/                # 运行时 SQLite 数据（已 gitignore）
├─ public/favicon.svg
├─ scripts/launch.mjs      # 一键启动逻辑（安装依赖、构建、启动、打开浏览器）
├─ start.bat / start.sh    # 一键启动入口
├─ 合并表.xlsx              # 原始数据表（只读来源）
├─ 工作记录/                # 按单次工作拆分的工作记录
└─ README.md
```

> `server` 分支在此基础上额外包含 `server/auth.mjs`、`Dockerfile`、`docker-compose.yml`、`.github/workflows/` 等部署与多用户文件。

## 数据说明

- 原始表格的 `封装` 列中 `201/402/603/805` 按贴片封装惯例规范为 `0201/0402/0603/0805`。
- 电阻阻值统一格式化为 `Ω / kΩ / MΩ`，电容容值按 pF 换算为 `pF / nF / µF`。
- 原表没有数量列，导入时数量统一记为 `1`，可在页面编辑修正。
- `标签` 工作表是封装-耐压-误差的标签预设参考，未作为独立仓位导入。
- 启动时会自动规范历史数据中的手工单位与参数写法（如 `47r → 47Ω`、`1.5uf → 1.5µF`、`50v → 50V`、`10% → ±10%`），并回填封装 / 耐压 / 误差的自定义下拉选项（`field_options` 表）。
- 元器件类型持久化在 `categories` 表中，首次启动自动写入内置类型；自定义类型使用 `custom_…` 标识，与仓位中的 `category` 字段关联。

## API 摘要（本地版 `main`）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/bootstrap` | 一次性返回全部存储集、各自 100 个仓位、`categories`、`fieldOptions` 与 `history` |
| GET / POST | `/api/categories` | 类型列表 / 新增类型 `{ label, icon }` |
| PATCH / DELETE | `/api/categories/:key` | 修改类型名称或图标 / 删除未使用的类型 |
| GET / POST | `/api/sets` | 存储集列表（含占用数）/ 新建存储集 `{ name, note }` |
| PATCH / DELETE | `/api/sets/:setId` | 重命名或修改备注 / 删除空存储集 |
| POST | `/api/sets/:setId/move` | 调换顺序 `{ direction: "up" \| "down" }` |
| POST | `/api/bom/preview?setId=1&filename=bom.csv` | 发送文件原始字节（`application/octet-stream`），返回预览行与匹配统计，不修改库存 |
| POST | `/api/sets/:setId/bom/commit` | `{ "rows": [{ "position": 6, "quantity": 2 }], "multiplier": 5, "allowShortage": false }`；quantity 为单板用量，同一仓位只能提交一次 |
| POST | `/api/undo` / `/api/redo` | 撤销 / 重做最近一步操作 |
| GET | `/api/sets/:setId/slots` | 某存储集的 100 个仓位 |
| POST / PUT / DELETE | `/api/sets/:setId/slots/:position` | 入库 / 更新 / 清空仓位 |
| POST | `/api/sets/:setId/slots/:position/move` | 迁移仓位到指定空位 `{ to }` |
| GET | `/api/sets/:setId/activity?limit=6` | 当前存储集操作记录 |
| GET | `/api/sets/:setId/export.csv` | 导出当前存储集 CSV |
| GET | `/api/health` | 健康检查 |

> 所有写入类接口都会在响应中附带最新 `history`；操作历史持久化在 SQLite 的 `operations` 表中，重启服务后仍可继续撤销 / 重做。`server` 分支额外提供 `/api/auth/*` 与 `/api/admin/*` 接口。
