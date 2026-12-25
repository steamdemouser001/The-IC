# 10 · BOM 自动扣减库存

2026-12-25 · [Issue #1](https://github.com/steamdemouser001/The-IC/issues/1)

装配多块 PCB 时，按单板 BOM 匹配现有物料，先预览再批量扣减，避免逐仓修改。功能提交：

- 本地版 main：[08ad1f7](https://github.com/steamdemouser001/The-IC/commit/08ad1f7486152875c214c1830e60ab441b6b4846)
- 服务器版 server：[36f211a](https://github.com/steamdemouser001/The-IC/commit/36f211a5ea72a678d910186d74bd0c4fcc540865)

## 使用规则与限制

1. 在当前存储集顶栏打开 BOM，上传 CSV / XLSX（最大 5 MB，最多 1000 条有效行）。Excel 只读首个可识别表头的工作表。跳过 DNP、重复表头和合计，合并同规格用量。数量缺失时按位号数或 1 推算，请核对。
2. 没有新增编号字段。Part Number、MPN、LCSC 编号复用名称、参数/型号、备注和标签；无编号时按名称、数值、封装等匹配。高分相近也不自动选中，待确认和未匹配行需人工核对仓位。非法行需修正源文件后重新上传。
3. 仅提交勾选行，同一仓位不能重复。单板用量乘板数，默认库存不足返回 409，整批不写入。显式开启允许缺货才扣至 0，余量为 0 标记为缺货。事务记录一次活动和一组前后快照，整批可撤销、重做。
4. 服务器版按账号隔离，另提供 Bearer Token 接口 `POST /api/v1/bom/preview` 和 `POST /api/v1/sets/:setId/bom/commit`。提交按仓位执行，若库存已被他人修改，请重新预览。

## 文件

- 两版：`server/bom.mjs`、`server/db.mjs`、`server/index.mjs`、`src/App.tsx`、`src/api.ts`、`src/types.ts`、`src/components/BomDeductModal.tsx`、`src/styles.css`、`tests/bom.test.mjs`、`README.md`。
- main 另含 `server/xlsx.mjs`、`src/components/Icons.tsx`。
- server 另含 `tests/api.test.mjs`、`src/components/WikiPage.tsx`、`wiki/home.md`、`wiki/api.md`、`wiki/bom.md`。

## 验证

- 两版 `npm run build` 通过。main `node --test tests/bom.test.mjs` 4/4；server `npm test` 19/19（含父测试、14 个 API 场景、4 项解析测试）。覆盖编号、规格合并、同分候选、权限隔离、缺货策略、Token 预览与提交、撤销/重做。
- 两版 Chrome 临时数据库走查：上传 XLSX，单板 1 件、倍率 5，库存 1 件时确认按钮禁用；启用允许缺货后提交成功，接口核对库存 0 → 撤销 1 → 重做 0。服务器版另验证 Wiki BOM 页。此前交接记录还覆盖 main 的 CSV 预览与提交。
