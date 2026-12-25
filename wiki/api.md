# THE IC API 文档

服务器版为每个账号提供独立的 REST API，用于脚本、自动化工具或第三方系统读写自己的元器件仓位库。API 使用 **API Token + Bearer** 鉴权，数据范围严格限定在 Token 所属用户的库存内。

## 1. 创建与吊销 API Token

1. 登录 THE IC。
2. 打开右上角账号菜单，点击 **API 与令牌**。
3. 输入 Token 名称（例如 `home-assistant` 或 `批量脚本`），点击 **创建 Token**。
4. 弹窗会显示一次完整 Token（以 `ic_` 开头），请立即复制保存；关闭后无法再次查看。
5. 不再使用时，在同一弹窗中点击 **吊销** 即可立即失效。

> 服务端只保存 Token 的 SHA-256 摘要；每个账号最多保留 20 个 Token。停用或删除账号后，其所有 Token 同时失效/删除。

创建 Token 的会话接口（浏览器 Cookie 登录态）：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/auth/tokens` | 列出当前账号的 Token（仅返回名称、前缀、创建/最近使用时间） |
| POST | `/api/auth/tokens` | 请求体 `{ "name": "脚本" }`，返回 `{ token, record }`，完整 `token` 仅返回一次 |
| DELETE | `/api/auth/tokens/:id` | 吊销指定 Token |

## 2. 调用方式

所有 `/api/v1/**` 接口都需要携带：

```http
Authorization: Bearer ic_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

基础示例（将 `$BASE` 替换为部署地址，如 `https://ic.example.com`）：

```bash
# 查看当前 Token 所属用户
curl -H "Authorization: Bearer $IC_TOKEN" "$BASE/api/v1/me"

# 列出存储集
curl -H "Authorization: Bearer $IC_TOKEN" "$BASE/api/v1/sets"

# 查看某个存储集全部仓位（含空位）
curl -H "Authorization: Bearer $IC_TOKEN" "$BASE/api/v1/sets/1/slots"

# 在仓位 #5 入库一个 10kΩ 电阻
curl -X POST "$BASE/api/v1/sets/1/slots/5" \
  -H "Authorization: Bearer $IC_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "category": "resistor",
    "name": "10kΩ",
    "value": "",
    "package": "0603",
    "voltage": "16V",
    "tolerance": "±1%",
    "quantity": 10,
    "status": "ok",
    "note": "常用阻值",
    "tags": ["常用"]
  }'

# 编辑仓位 #5（PUT 需要传入完整字段）
curl -X PUT "$BASE/api/v1/sets/1/slots/5" \
  -H "Authorization: Bearer $IC_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "category": "resistor",
    "name": "10kΩ",
    "value": "",
    "package": "0603",
    "voltage": "16V",
    "tolerance": "±1%",
    "quantity": 20,
    "status": "ok",
    "note": "",
    "tags": ["常用"]
  }'
```

Python 示例：

```python
import requests

BASE = "https://ic.example.com"
HEADERS = {"Authorization": "Bearer ic_xxxxxxxxxxxxxxxxxxxxxxxxxxxx"}

sets = requests.get(f"{BASE}/api/v1/sets", headers=HEADERS, timeout=10).json()["sets"]
set_id = sets[0]["id"]

slot = requests.get(
    f"{BASE}/api/v1/sets/{set_id}/slots/5",
    headers=HEADERS,
    timeout=10,
).json()["slot"]
print(slot["name"], slot["quantity"])
```

## 3. 接口列表

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/v1/me` | 当前 Token 所属用户 |
| GET | `/api/v1/bootstrap` | 一次性返回存储集、全部仓位、类型、下拉选项与撤销状态 |
| GET | `/api/v1/sets` | 存储集列表（含占用数） |
| POST | `/api/v1/sets` | 新建存储集，请求体 `{ "name", "note" }` |
| GET | `/api/v1/sets/:setId` | 单个存储集信息 |
| PATCH | `/api/v1/sets/:setId` | 修改存储集名称/备注 |
| DELETE | `/api/v1/sets/:setId` | 删除空存储集 |
| POST | `/api/v1/sets/:setId/move` | 调整存储集顺序，请求体 `{ "direction": "up" \| "down" }` |
| GET | `/api/v1/sets/:setId/slots` | 该存储集 100 个仓位（空位 `occupied: false`） |
| GET | `/api/v1/sets/:setId/slots/:position` | 单个仓位（位置 1–100） |
| POST | `/api/v1/sets/:setId/slots/:position` | 新仓位入库；400 校验失败 / 409 已有元器件 |
| PUT | `/api/v1/sets/:setId/slots/:position` | 更新已有仓位（完整 payload；冲突时 404） |
| DELETE | `/api/v1/sets/:setId/slots/:position` | 清空仓位，返回被移除的仓位 |
| POST | `/api/v1/sets/:setId/slots/:position/move` | 迁移到空仓位，请求体 `{ "to": 目标位置 }` |
| POST | `/api/v1/bom/preview?setId=1&filename=bom.csv` | 上传 CSV/XLSX 原始字节，预览匹配，不修改库存 |
| POST | `/api/v1/sets/:setId/bom/commit` | 按仓位批量扣减，整批可撤销 |
| GET | `/api/v1/sets/:setId/activity?limit=20` | 最近操作记录（最多 50 条） |
| GET | `/api/v1/sets/:setId/export.csv` | 导出当前存储集 CSV（UTF-8 BOM） |
| GET | `/api/v1/categories` | 当前账号的元器件类型列表 |
| POST | `/api/v1/undo` | 撤销当前账号最近一步操作 |
| POST | `/api/v1/redo` | 重做最近一步被撤销的操作 |

写入类接口返回 `history`（可撤销/重做状态），实际数据可在后续 `bootstrap` 或 `slots` 查询中读取。

### BOM 预览与扣减

两个请求都需要 Bearer Token。预览使用 `Content-Type: application/octet-stream`，直接发送文件内容（最大 5 MB），文件名需 URL 编码。响应含 `summary` 和 `rows`。检查每行的 `status`、`matchPosition`、`candidates` 和 `issues`，确认仓位后再提交 JSON：

```json
{
  "rows": [{ "position": 6, "quantity": 2 }],
  "multiplier": 5,
  "allowShortage": false
}
```

`quantity` 是单板用量（1–99999），`multiplier` 是板数（1–9999，默认 1）。示例扣 10 件，不要提前乘以板数。同一仓位只能出现一次。库存不足默认返回 409，整批不写入；仅 `allowShortage: true` 允许扣至 0。成功响应中的 `deducted` 和 `shortaged` 分别为扣减及不足的仓位数，另含更新后的库存。重复提交会再次扣减。

## 4. 仓位字段

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `category` | string | 类型 key，必须是当前账号已有类型；内置如 `resistor`、`capacitor`、`diode`、`transistor`、`led`、`ferrite`、`ic`、`connector`、`other`；可用 `GET /api/v1/categories` 获取自定义类型 |
| `name` | string | 必填，名称/主标识，最多 80 字符 |
| `value` | string | 参数/型号，最多 80 字符 |
| `package` | string | 封装，最多 24 字符 |
| `voltage` | string | 耐压，最多 24 字符 |
| `tolerance` | string | 误差，最多 24 字符 |
| `quantity` | integer | 数量 0–99999；新建时省略默认 1；为 0 且 `status=ok` 自动改为 `out` |
| `status` | string | `ok`（在库）、`low`（低库存）、`out`（缺货）、`reserved`（预留） |
| `note` | string | 备注，最多 500 字符 |
| `tags` | string[] | 标签数组，最多保留 8 个，单个最多 24 字符，会自动去重 |

错误响应统一为 JSON：

```json
{ "error": "请填写元器件名称 / 主标识", "fields": { "field": "name" } }
```

常见状态码：

| 状态码 | 含义 |
| --- | --- |
| 200 / 201 | 成功 / 创建成功 |
| 400 | 请求参数不合法（`fields.field` 指出字段） |
| 401 | 缺少 Token、Token 无效/已吊销，或用户已停用 |
| 403 | 权限不足（外部 API 接口通常不涉及管理员权限） |
| 404 | 存储集、仓位或 Token 不存在（包括访问其他用户的数据） |
| 409 | 仓位被占用、撤销/重做冲突等 |
| 429 | 登录/注册尝试过于频繁（外部 API 不受登录限流影响） |

## 5. 注意事项

- Token 等同于账号密码，请勿写入前端代码或公开仓库；推荐放在环境变量/密钥管理中。
- 通过 Token 执行的操作同样会记入所属用户的操作历史与活动记录，可在 Web 界面撤销。
- 不能通过 `/api/v1` 访问其他用户的存储集或仓位；跨用户访问返回 404。
- 管理员管理类接口（`/api/admin/**`）不使用 API Token，需要管理员浏览器会话。
- 导出文件为 CSV，可直接用 Excel 打开。
