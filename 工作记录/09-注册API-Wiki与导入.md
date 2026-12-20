# 自助注册、API Token、站内 Wiki 与文件导入

- 日期：2026-12-20
- 对应分支/提交：`server` 分支（`7260651`），独立工作树 `../the-ic-server`
- 需求：
  1. 在 `server` 分支上更新；
  2. 增加注册功能；
  3. 增加 API 功能与 Wiki，Wiki 在页面保留入口按钮；
  4. 增加跳转 GitHub 仓库的小按钮（仅 GitHub 图标）；
  5. 增加导入功能：识别后弹窗列表查看放置结果，非标/无法识别数据标红并可自定义修改；
  6. 导入功能说明放入 Wiki；
  7. 新功能延续原有极简功能风。

## 实现内容

### 1. 自助注册

- 服务端 `server/auth.mjs`：新增 `registerUser`，复用用户名/密码/显示名校验与 scrypt 哈希，创建普通用户（`role=user`）并调用 `provisionUserInventory` 初始化 9 个内置类型与两个空存储集，注册成功即创建会话；按 IP 限流（10 分钟 10 次）。
- `server/index.mjs`：新增公开接口 `POST /api/auth/register`，返回 `201 { user }` 并设置 HttpOnly 会话 Cookie。
- 前端 `src/components/LoginScreen.tsx`：登录面板新增「登录 / 注册」分段切换；注册表单包含用户名、显示名称（选填）、密码、确认密码，提交后自动登录并进入仓位库；更新登录页文案与 Wiki 链接。
- 用户隔离不变：注册用户的数据、历史、Token 均只属于自己。

### 2. API Token 与外部 REST 接口

- 数据库 `server/db.mjs`：新增 `api_tokens` 表（`user_id` 外键级联删除，保存名称、前缀、SHA-256 摘要、创建/最近使用时间）。
- `server/auth.mjs`：
  - Token 管理：`listApiTokens`、`createApiToken`（`ic_` + 32 字节随机值，完整 Token 仅返回一次，每账号上限 20 个）、`revokeApiToken`；
  - Bearer 鉴权中间件 `requireApiToken`：校验 `Authorization: Bearer ic_…`、停用用户拒绝访问、节流更新 `last_used_at`，并通过 `runWithActor` 复用原有用户隔离逻辑。
- `server/index.mjs`：
  - 会话接口 `GET/POST /api/auth/tokens`、`DELETE /api/auth/tokens/:id`；
  - 外部接口 `/api/v1/**`：`me`、`bootstrap`、`sets`（增删改查/调序）、`sets/:setId/slots`（增删改查/迁移/活动/CSV 导出）、`categories`、`undo`、`redo`。
- 前端 `src/components/ApiTokenModal.tsx` + 账号菜单「API 与令牌」：创建 Token、一次显示完整 Token 并复制、列表显示前缀/创建时间/最近使用、二次确认吊销；附 API 文档链接。

### 3. 站内 Wiki 与页面入口

- `wiki/` 目录维护 Markdown 文档：`home.md`（使用指南）、`api.md`（API 文档）、`import.md`（导入功能说明）。
- `src/components/Markdown.tsx`：轻量 Markdown 渲染器（标题、段落、列表、代码块、表格、引用、行内代码/粗体/链接），无 `dangerouslySetInnerHTML`。
- `src/components/WikiPage.tsx`：`/wiki` 独立页面（`?doc=api` / `?doc=import` 切换），左侧目录 + 顶部标签 + 返回仓位库/GitHub 入口，沿用暖灰纸面与墨色风格。
- 顶栏新增 Wiki 按钮（新标签打开 `/wiki`），登录页页脚也提供 Wiki 链接。
- `Dockerfile` 构建阶段增加 `COPY wiki ./wiki`，确保 Vite 内联 Markdown 文档可构建。

### 4. GitHub 仓库按钮

- `src/components/Icons.tsx` 新增 `GithubIcon`、`BookIcon`、`UploadIcon`。
- `src/lib/links.ts` 统一保存仓库地址 `https://github.com/steamdemouser001/The-IC` 与 Wiki 地址。
- 顶栏新增仅图标的 GitHub 链接按钮（`aria-label` 与 `title` 为「GitHub 仓库」），Wiki 页面同样提供 GitHub 入口。

### 5. 文件导入

- 服务端：
  - `server/xlsx.mjs`：零依赖 XLSX 解析（ZIP 中央目录、deflate 解压、workbook/relationships/sharedStrings/worksheet XML），支持多工作表与稀疏单元格。
  - `server/import.mjs`：
    - CSV 解析：UTF-8（含 BOM）/ GB18030 自动解码，逗号/分号/制表符自动识别，支持引号与转义；
    - 合并表格式：自动识别电阻表（`阻值大小` 欧姆值 → `Ω/kΩ/MΩ`）、电容表（`容值大小` pF 值 → `pF/nF/µF`）、其他贴片表（型号规范化与类别推断：LED/磁珠/二极管/三极管/芯片等）、标签选项表（只收集选项不导入仓位）；
    - 通用单表：中英文表头别名映射（位置/类别/名称/参数/封装/耐压/误差/数量/状态/标签/备注），自动规范化封装（`603 → 0603`）、耐压（`16 → 16V`）、误差（`0.01 → ±1%`）等；
    - 行级问题列表：位置缺失/越界、类别无法识别、名称缺失、数量/状态非法、阻值/容值无法解析、整表列结构无法识别（原始行写入备注，全部可编辑）。
  - `server/index.mjs`：`POST /api/import/preview?filename=...`（raw body，5MB 限制）返回识别结果与格式摘要；`POST /api/import/commit` 校验后事务批量写入。
  - `server/db.mjs`：新增 `importSlots`（支持跳过/覆盖已有仓位、补充下拉选项、记录活动日志）与 `slot.import` 撤销/重做类型，整批导入为一步操作，冲突时返回 409。
- 前端 `src/components/ImportModal.tsx`：
  - 顶栏「导入」按钮打开弹窗，支持点击/拖拽选择 `.xlsx` / `.csv`；
  - 预览列表逐行展示来源工作表/行号、目标仓位、识别状态与可编辑字段（位置、类别、名称、参数/型号、封装、耐压、误差、数量、状态、标签、备注）；
  - 未识别/非标/校验失败/位置重复/解析失败的行整行标红并列出原因；可编辑消除问题或移除该行；
  - 显示已有仓位冲突（默认跳过，可勾选「覆盖已有仓位」），底部汇总可导入/跳过/需修正数量，红色行未处理时禁用确认；
  - 导入成功复用 `applyRestoredState` 即时刷新界面并支持 Toast 撤销。

### 6. 样式与适配

- `src/styles.css` 追加注册切换、顶栏入口按钮、导入弹窗、Token 弹窗、Wiki 页面与 Markdown 排版样式；保持暖灰纸面、细边框、等宽数字与原有弹窗/按钮体系。
- 移动端适配：窄屏顶栏入口收起为图标按钮，导入弹窗全屏高度与安全区底栏，表单字段自动换行，Token/ Wiki 布局在手机宽度下正常展示。

### 7. 验证结果

- `npm run build`（`tsc --noEmit && vite build`）通过。
- `npm test`：14 项全部通过（1 个主测试 + 10 个原有子测试 + 新增第 11 组自助注册、第 12 组 API Token 与 `/api/v1`、第 13 组导入预览/标红/提交/跳过/覆盖/撤销重做；测试用 `合并表.xlsx` 解析出 44 条无问题仓位）。
- 浏览器走查（本地临时数据库 + 内置浏览器）：
  - 注册页切换与「注册并登录」流程正常，自动进入个人空仓位库；
  - 账号菜单「API 与令牌」可创建 Token 并显示一次性完整 Token 与列表；
  - 导入弹窗模拟上传 CSV，3 行数据正确显示 1 行标红需修正、移除后确认导入 2 条，主界面仓位与操作历史同步更新；
  - `/wiki?doc=import` 正常渲染标题、表格、代码块与目录，截图确认样式与主界面一致。
- **GitHub Actions / GHCR**：
  - `CI / server`：<https://github.com/steamdemouser001/The-IC/actions/runs/50644733469> ✅
  - `Docker Image / server`：<https://github.com/steamdemouser001/The-IC/actions/runs/50644733426> ✅
  - 已推送镜像标签：`ghcr.io/steamdemouser001/the-ic:server`、`latest`、`sha-7260651`。

## 涉及文件

- 服务端：`server/auth.mjs`、`server/db.mjs`、`server/index.mjs`、`server/import.mjs`（新增）、`server/xlsx.mjs`（新增）
- 前端：`src/App.tsx`、`src/api.ts`、`src/types.ts`、`src/styles.css`、`src/components/LoginScreen.tsx`、`UserMenu.tsx`、`Icons.tsx`、`AdminPanelModal.tsx`、`ImportModal.tsx`（新增）、`ApiTokenModal.tsx`（新增）、`WikiPage.tsx`（新增）、`Markdown.tsx`（新增）、`src/lib/links.ts`（新增）、`src/vite-env.d.ts`
- 文档与部署：`wiki/home.md`、`wiki/api.md`、`wiki/import.md`、`README.md`、`Dockerfile`、`工作记录/README.md`
- 测试：`tests/api.test.mjs`
