import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBomBuffer } from '../server/bom.mjs';

const slot = { occupied: true, position: 1, name: '100nF', package: '0603' };
function preview(csv, slots = [slot]) {
  return parseBomBuffer({ fileName: 'test.csv', buffer: Buffer.from(csv), slots });
}

test('同分仓位即使名称、数值与封装均命中也需要人工选择', () => {
  const { rows } = preview('Value,Footprint,Qty\n100nF,0603,2', [slot, { ...slot, position: 2 }]);
  assert.equal(rows[0].status, 'ambiguous');
  assert.equal(rows[0].matchPosition, null);
});

test('合并同规格用量，保留不同耐压，跳过不贴件并标记非法数量', () => {
  const { rows, summary } = preview([
    'Designator,Comment,Footprint,Qty,DNP',
    'C1,100nF 16V,0603,1,',
    'C2,100nF 16V,0603,2,',
    'C3,100nF 50V,0603,1,',
    'C4,100nF,0603,1,DNP',
    'C5,100nF,0603,-1,',
  ].join('\n'));
  assert.equal(summary.total, 3);
  assert.equal(summary.dnp, 1);
  assert.equal(summary.invalid, 1);
  assert.equal(rows[0].quantity, 3);
  assert.deepEqual(rows[0].sourceRows, [2, 3]);
});

test('备注和标签按完整编号匹配，不自动选择更长编号', () => {
  const slots = [{ ...slot, note: 'LCSC: C12345', tags: ['ABC-12'] }];
  const { rows } = preview('Part Number;Qty\nABC-12;1\nC12345;2\nC1234;3', slots);
  assert.deepEqual(rows.map((row) => row.matchPosition), [1, 1, null]);
});

test('阻值区分毫欧和兆欧，忽略分数功率', () => {
  const { rows } = preview('Comment,Qty\n10mΩ,1\n10MΩ,1\n10k 1/4W,1', [{ ...slot, name: '10MΩ' }]);
  assert.deepEqual(rows.map((row) => row.canonical), ['0.01Ω', '10MΩ', '10kΩ']);
  assert.deepEqual(rows.map((row) => row.matchPosition), [null, 1, null]);
});
