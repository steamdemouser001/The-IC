import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  ChangeEvent,
  DragEvent,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
} from 'react';
import { ApiError, api } from '../api';
import type {
  BomCommitResponse,
  BomPreviewResponse,
  BomPreviewRow,
  CategoryDef,
  Slot,
  ToastMessage,
} from '../types';
import { pad2 } from '../lib/format';
import { Dropdown, type DropdownOption } from './Dropdown';
import {
  AlertIcon,
  CheckIcon,
  CloseIcon,
  SearchIcon,
  TrashIcon,
  UploadIcon,
} from './Icons';

interface BomDeductModalProps {
  setId: number;
  setName: string;
  currentSlots: Slot[];
  categories: CategoryDef[];
  onClose: () => void;
  onDeducted: (payload: BomCommitResponse) => void;
  onToast: (message: string, tone?: ToastMessage['tone']) => void;
}

interface EditableBomRow extends BomPreviewRow {
  checked: boolean;
  position: number | null;
  perBoard: string;
}

const MAX_FILE_BYTES = 5 * 1024 * 1024;

function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return '操作失败，请稍后重试';
}

function slotSummary(slot: Slot): string {
  const parts = [`#${pad2(slot.position)}`, slot.name];
  if (slot.package) parts.push(slot.package);
  parts.push(`库存 ${slot.quantity}`);
  return parts.join(' · ');
}

function toEditableRow(row: BomPreviewRow): EditableBomRow {
  const matched = row.status === 'matched' && row.matchPosition !== null;
  const candidateMatch = row.candidates[0];
  return {
    ...row,
    checked: matched,
    position: matched ? row.matchPosition : row.matchPosition ?? (row.status === 'ambiguous' ? candidateMatch?.position ?? null : null),
    perBoard: String(row.quantity),
  };
}

export function BomDeductModal({
  setId,
  setName,
  currentSlots,
  categories,
  onClose,
  onDeducted,
  onToast,
}: BomDeductModalProps) {
  const [stage, setStage] = useState<'pick' | 'preview'>('pick');
  const [preview, setPreview] = useState<BomPreviewResponse | null>(null);
  const [rows, setRows] = useState<EditableBomRow[]>([]);
  const [multiplierText, setMultiplierText] = useState('1');
  const [allowShortage, setAllowShortage] = useState(false);
  const [reading, setReading] = useState(false);
  const [readError, setReadError] = useState<string | null>(null);
  const [committing, setCommitting] = useState(false);
  const [commitError, setCommitError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const openedAtRef = useRef(Date.now());

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || committing) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [onClose, committing]);

  const handleBackdropDown = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || committing) return;
    if (Date.now() - openedAtRef.current < 250) return;
    onClose();
  };

  const handleFile = async (file: File) => {
    if (reading || committing) return;
    const lowerName = file.name.toLowerCase();
    if (!lowerName.endsWith('.xlsx') && !lowerName.endsWith('.csv')) {
      setReadError('仅支持 .xlsx 或 .csv 格式的 BOM 文件');
      return;
    }
    if (file.size === 0) {
      setReadError('选择的文件为空');
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setReadError('文件超过 5MB 限制，请拆分后重试');
      return;
    }
    setReading(true);
    setReadError(null);
    setCommitError(null);
    try {
      const result = await api.previewBom(setId, file);
      setPreview(result);
      setRows(result.rows.map(toEditableRow));
      setMultiplierText('1');
      setAllowShortage(false);
      setStage('preview');
    } catch (error) {
      setReadError(getErrorMessage(error));
    } finally {
      setReading(false);
    }
  };

  const handleFileInput = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) void handleFile(file);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    if (reading || committing) return;
    const file = event.dataTransfer.files?.[0];
    if (file) void handleFile(file);
  };

  const openFilePicker = () => {
    if (reading || committing) return;
    fileInputRef.current?.click();
  };

  const multiplier = useMemo(() => {
    const text = multiplierText.trim();
    if (!/^\d+$/.test(text)) return null;
    const value = Number(text);
    if (!Number.isInteger(value) || value < 1 || value > 9999) return null;
    return value;
  }, [multiplierText]);

  const occupiedSlots = useMemo(
    () => currentSlots.filter((slot) => slot.occupied).sort((a, b) => a.position - b.position),
    [currentSlots],
  );
  const slotByPosition = useMemo(() => {
    const map = new Map<number, Slot>();
    for (const slot of currentSlots) map.set(slot.position, slot);
    return map;
  }, [currentSlots]);

  const candidateOptions = useMemo(() => {
    const cache = new Map<string, DropdownOption[]>();
    for (const row of rows) {
      const seen = new Set<string>(['']);
      const options: DropdownOption[] = [{ value: '', label: '不匹配 / 不扣减' }];
      const push = (slot: Slot) => {
        const value = String(slot.position);
        if (seen.has(value)) return;
        seen.add(value);
        options.push({ value, label: slotSummary(slot) });
      };
      for (const candidate of row.candidates) {
        const slot = slotByPosition.get(candidate.position);
        if (slot && slot.occupied) push(slot);
      }
      for (const slot of occupiedSlots) {
        if (seen.has(String(slot.position))) continue;
        if (row.candidates.length === 0 && options.length > 12) break;
        push(slot);
      }
      cache.set(row.key, options);
    }
    return cache;
  }, [rows, occupiedSlots, slotByPosition]);

  const evaluated = useMemo(() => {
    const positionCounts = new Map<number, number>();
    for (const row of rows) {
      if (!row.checked || row.position === null) continue;
      positionCounts.set(row.position, (positionCounts.get(row.position) ?? 0) + 1);
    }
    return rows.map((row) => {
      const perBoardNumber = /^\d+$/.test(row.perBoard.trim()) ? Number(row.perBoard.trim()) : null;
      const perBoardValid =
        perBoardNumber !== null && perBoardNumber >= 1 && perBoardNumber <= 99999;
      const slot = row.position !== null ? slotByPosition.get(row.position) ?? null : null;
      const occupied = Boolean(slot && slot.occupied);
      const issues: string[] = [...row.issues];
      if (row.checked) {
        if (!perBoardValid) issues.push('单板用量需为 1–99999 的整数');
        if (row.position === null) issues.push('尚未选择匹配仓位');
        else if (!occupied) issues.push(`仓位 #${pad2(row.position)} 为空或不存在`);
        else if ((positionCounts.get(row.position) ?? 0) > 1) {
          issues.push(`仓位 #${pad2(row.position)} 被多行重复匹配`);
        }
      }
      const need = perBoardValid && multiplier !== null ? perBoardNumber * multiplier : 0;
      const stock = occupied && slot ? slot.quantity : 0;
      const shortage = row.checked && occupied && need > stock ? need - stock : 0;
      return {
        row,
        slot,
        occupied,
        need,
        stock,
        shortage,
        issues,
        blocked: row.checked && issues.length > 0,
        shortageBlocked: shortage > 0 && !allowShortage,
      };
    });
  }, [rows, slotByPosition, multiplier, allowShortage]);

  const checkedEntries = evaluated.filter((entry) => entry.row.checked && !entry.blocked);
  const selectedCount = checkedEntries.length;
  const blockedCount = evaluated.filter((entry) => entry.blocked).length;
  const shortageCount = evaluated.filter((entry) => entry.shortage > 0).length;
  const shortageBlockedCount = evaluated.filter((entry) => entry.shortageBlocked).length;
  const unmatchedCount = evaluated.filter((entry) => !entry.row.checked).length;

  const canCommit =
    committing ||
    reading ||
    multiplier === null ||
    selectedCount === 0 ||
    blockedCount > 0 ||
    shortageBlockedCount > 0;

  const patchRow = (key: string, patch: Partial<EditableBomRow>) => {
    if (committing) return;
    setCommitError(null);
    setRows((previous) =>
      previous.map((row) => (row.key === key ? { ...row, ...patch } : row)),
    );
  };

  const removeRow = (key: string) => {
    if (committing) return;
    setCommitError(null);
    setRows((previous) => previous.filter((row) => row.key !== key));
  };

  const handleCommit = async () => {
    if (committing || !preview) return;
    if (multiplier === null) {
      setCommitError('板数倍率需为 1–9999 的整数');
      return;
    }
    if (blockedCount > 0) {
      setCommitError(`还有 ${blockedCount} 行已勾选但需要修正，请处理后再扣减`);
      return;
    }
    if (shortageBlockedCount > 0) {
      setCommitError(
        `有 ${shortageBlockedCount} 项库存不足：可勾选「库存不足时扣减到 0」，或取消勾选后再提交`,
      );
      return;
    }
    const payloadRows = checkedEntries.map(({ row, need }) => ({
      position: row.position as number,
      quantity: Math.max(1, Math.round(need / (multiplier ?? 1))),
    }));
    if (payloadRows.length === 0) {
      setCommitError('没有勾选任何要扣减的条目');
      return;
    }
    setCommitting(true);
    setCommitError(null);
    try {
      const result = await api.commitBom(setId, payloadRows, {
        multiplier,
        allowShortage,
      });
      const shortageNote = result.shortaged > 0 ? `，${result.shortaged} 项扣至 0` : '';
      const multiplierNote = multiplier > 1 ? `（×${multiplier}）` : '';
      onToast(`已按 BOM 扣减 ${result.deducted} 项${multiplierNote}${shortageNote}`, 'success');
      onDeducted(result);
    } catch (error) {
      setCommitError(getErrorMessage(error));
    } finally {
      setCommitting(false);
    }
  };

  return (
    <div
      className="modal-backdrop modal-stack"
      onMouseDown={handleBackdropDown}
      role="presentation"
    >
      <div
        className="modal modal-bom"
        role="dialog"
        aria-modal="true"
        aria-labelledby="bom-title"
        aria-describedby="bom-sub"
      >
        <div className="modal-head">
          <div>
            <h2 id="bom-title" className="modal-title">
              BOM 扣减库存
            </h2>
            <p id="bom-sub" className="modal-sub">
              上传 BOM 文件，匹配当前存储集「{setName}」中的元器件仓位并自动扣减数量。
              匹配依据：名称、参数 / 型号、封装、备注与标签（型号、立创编号等）。
            </p>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            disabled={committing}
            aria-label="关闭 BOM 扣减"
          >
            <CloseIcon size={16} />
          </button>
        </div>

        <input
          ref={fileInputRef}
          className="visually-hidden"
          type="file"
          accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
          tabIndex={-1}
          aria-hidden="true"
          onChange={handleFileInput}
        />

        {stage === 'pick' ? (
          <div className="bom-pick">
            <div
              className={`bom-dropzone${dragging ? ' is-dragging' : ''}${
                reading ? ' is-busy' : ''
              }`}
              role="button"
              tabIndex={0}
              aria-label="选择或拖拽 BOM 文件"
              onClick={openFilePicker}
              onKeyDown={(event: ReactKeyboardEvent<HTMLDivElement>) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  openFilePicker();
                }
              }}
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={handleDrop}
            >
              {reading ? (
                <>
                  <span className="spinner spinner-lg" aria-hidden="true" />
                  <p className="bom-drop-title">正在解析 BOM 并匹配库存…</p>
                  <p className="bom-drop-sub">识别列结构、合并相同物料、匹配仓位</p>
                </>
              ) : (
                <>
                  <span className="bom-drop-icon" aria-hidden="true">
                    <UploadIcon size={24} />
                  </span>
                  <p className="bom-drop-title">点击选择 BOM 文件，或把文件拖到这里</p>
                  <p className="bom-drop-sub">
                    支持常见 EDA / 立创导出格式：Designator、Comment / Value、Footprint、
                    Qty、MPN、LCSC Part #
                  </p>
                  <p className="bom-drop-meta">.xlsx / .csv · 最大 5MB · 单次最多 1000 行</p>
                </>
              )}
            </div>
            {readError && (
              <div className="form-error import-banner-error" role="alert">
                <AlertIcon size={14} />
                <span>{readError}</span>
              </div>
            )}
            <div className="bom-pick-tips">
              <span>扣减前可预览匹配结果、调整仓位、设置板数倍率。</span>
              <span>库存不足默认拦截，可勾选允许扣减到 0。</span>
            </div>
          </div>
        ) : (
          preview && (
            <>
              <div className="bom-toolbar">
                <div className="bom-toolbar-info">
                  <span className="bom-file-name" title={preview.fileName}>
                    {preview.fileName}
                  </span>
                  <span className="bom-toolbar-count">
                    共 {rows.length} 项 · 已勾选 {selectedCount}
                    {unmatchedCount > 0 ? ` · 未勾选 ${unmatchedCount}` : ''}
                    {shortageCount > 0 ? ` · 库存不足 ${shortageCount}` : ''}
                    {blockedCount > 0 ? ` · 需修正 ${blockedCount}` : ''}
                  </span>
                </div>
                <div className="bom-toolbar-actions">
                  <label className="bom-multiplier">
                    <span>板数倍率</span>
                    <span className="bom-multiplier-field">
                      <b>×</b>
                      <input
                        className="input bom-multiplier-input"
                        type="text"
                        inputMode="numeric"
                        maxLength={4}
                        value={multiplierText}
                        disabled={committing}
                        aria-label="板数倍率"
                        onChange={(event) => {
                          setMultiplierText(event.target.value);
                          setCommitError(null);
                        }}
                      />
                    </span>
                  </label>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={openFilePicker}
                    disabled={committing || reading}
                  >
                    <UploadIcon size={13} />
                    {reading ? '解析中…' : '重新选择文件'}
                  </button>
                </div>
              </div>

              {readError && (
                <div className="form-error import-banner-error" role="alert">
                  <AlertIcon size={14} />
                  <span>{readError}</span>
                </div>
              )}

              <div className="bom-list">
                {evaluated.length === 0 ? (
                  <div className="modal-empty">
                    <p className="modal-empty-title">BOM 列表已清空</p>
                    <p>重新选择文件，或关闭窗口后重新上传。</p>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={openFilePicker}
                      disabled={reading}
                    >
                      <UploadIcon size={13} />
                      重新选择文件
                    </button>
                  </div>
                ) : (
                  evaluated.map(({ row, slot, occupied, need, stock, shortage, issues, blocked }, index) => {
                    const options = candidateOptions.get(row.key) ?? [];
                    const statusText =
                      row.status === 'matched'
                        ? '已匹配'
                        : row.status === 'ambiguous'
                          ? '待确认'
                          : row.status === 'invalid'
                            ? '需修正'
                            : '未匹配';
                    const badgeClass =
                      row.status === 'matched'
                        ? 'is-ok'
                        : row.status === 'ambiguous'
                          ? 'is-warn'
                          : row.status === 'invalid'
                            ? 'is-error'
                            : 'is-muted';
                    return (
                      <article
                        key={row.key}
                        className={`bom-row${blocked ? ' is-invalid' : ''}${
                          !row.checked ? ' is-skip' : ''
                        }`}
                      >
                        <div className="bom-row-head">
                          <div className="bom-row-title">
                            <label className="bom-check">
                              <input
                                type="checkbox"
                                checked={row.checked}
                                disabled={committing || row.status === 'invalid'}
                                aria-label={`勾选第 ${index + 1} 项`}
                                onChange={(event) => {
                                  const checked = event.target.checked;
                                  patchRow(row.key, {
                                    checked,
                                    position:
                                      checked && row.position === null
                                        ? row.candidates[0]?.position ?? null
                                        : row.position,
                                  });
                                }}
                              />
                            </label>
                            <span className="bom-row-index">{index + 1}</span>
                            {row.designators && (
                              <span className="bom-row-designators" title={row.designators}>
                                {row.designators}
                              </span>
                            )}
                            <span className="bom-row-source">
                              {row.sourceRows.length > 1
                                ? `第 ${row.sourceRows[0]}–${row.sourceRows[row.sourceRows.length - 1]} 行`
                                : `第 ${row.sourceRow} 行`}
                            </span>
                          </div>
                          <div className="bom-row-side">
                            <span className={`bom-badge ${badgeClass}`}>
                              {row.status === 'matched' && <CheckIcon size={11} />}
                              {row.status !== 'matched' && <AlertIcon size={11} />}
                              {statusText}
                            </span>
                            {row.status === 'matched' && row.candidates[0]?.reasons.length ? (
                              <span className="bom-row-reasons" title="匹配依据">
                                {row.candidates[0].reasons.join(' · ')}
                              </span>
                            ) : null}
                            <button
                              type="button"
                              className="icon-btn bom-remove"
                              onClick={() => removeRow(row.key)}
                              disabled={committing}
                              aria-label={`移除第 ${index + 1} 项`}
                              title="移除该项"
                            >
                              <TrashIcon size={14} />
                            </button>
                          </div>
                        </div>

                        {issues.length > 0 && (
                          <ul className="bom-row-issues">
                            {issues.map((issue) => (
                              <li key={issue}>
                                <AlertIcon size={11} />
                                <span>{issue}</span>
                              </li>
                            ))}
                          </ul>
                        )}

                        <div className="bom-row-fields">
                          <div className="bom-field bom-field-material">
                            <span>BOM 物料</span>
                            <div className="bom-material">
                              <b>{row.comment || row.mpn || row.lcsc || '—'}</b>
                              {row.canonical && row.canonical !== row.comment && (
                                <em>→ {row.canonical}</em>
                              )}
                              {row.footprint && <span className="bom-chip">{row.footprint}</span>}
                              {row.mpn && <span className="bom-chip">{row.mpn}</span>}
                              {row.lcsc && <span className="bom-chip">{row.lcsc}</span>}
                            </div>
                          </div>
                          <label className="bom-field bom-field-qty">
                            <span>单板用量</span>
                            <input
                              className="input bom-input"
                              type="text"
                              inputMode="numeric"
                              maxLength={5}
                              value={row.perBoard}
                              disabled={committing || row.status === 'invalid'}
                              onChange={(event) =>
                                patchRow(row.key, { perBoard: event.target.value })
                              }
                            />
                          </label>
                          <div className="bom-field bom-field-need">
                            <span>需求</span>
                            <div className="bom-need">
                              {multiplier !== null && /^\d+$/.test(row.perBoard.trim())
                                ? `${Number(row.perBoard.trim()) * multiplier}`
                                : '—'}
                              {multiplier !== null && multiplier > 1 ? (
                                <small> ×{multiplier}</small>
                              ) : null}
                            </div>
                          </div>
                          <div className="bom-field bom-field-match">
                            <span>匹配仓位</span>
                            <Dropdown
                              className="bom-dropdown"
                              value={row.position !== null ? String(row.position) : ''}
                              options={options}
                              placeholder="请选择仓位"
                              disabled={committing || row.status === 'invalid'}
                              ariaLabel="匹配仓位"
                              onChange={(value) => {
                                if (value === '') {
                                  patchRow(row.key, { position: null, checked: false });
                                } else {
                                  patchRow(row.key, {
                                    position: Number(value),
                                    checked: true,
                                  });
                                }
                              }}
                            />
                          </div>
                          <div className="bom-field bom-field-stock">
                            <span>现有库存</span>
                            <div className="bom-stock">
                              {occupied && slot ? (
                                <>
                                  <b>{stock}</b>
                                  <small>件</small>
                                  {shortage > 0 && (
                                    <em className="bom-shortage">缺 {shortage}</em>
                                  )}
                                </>
                              ) : (
                                <span className="bom-muted">—</span>
                              )}
                            </div>
                          </div>
                        </div>
                      </article>
                    );
                  })
                )}
              </div>

              <div className="bom-footer">
                {commitError && (
                  <div className="form-error import-banner-error" role="alert">
                    <AlertIcon size={14} />
                    <span>{commitError}</span>
                  </div>
                )}
                <div className="bom-footer-row">
                  <div className="bom-footer-meta">
                    <label className="bom-shortage-toggle">
                      <input
                        type="checkbox"
                        checked={allowShortage}
                        disabled={committing}
                        onChange={(event) => {
                          setAllowShortage(event.target.checked);
                          setCommitError(null);
                        }}
                      />
                      <span>库存不足时扣减到 0 并标记缺货</span>
                    </label>
                    <span>
                      {multiplier === null
                        ? '板数倍率需为 1–9999 的整数。'
                        : blockedCount > 0
                          ? `已勾选的行中有 ${blockedCount} 行需修正后才能扣减。`
                          : shortageBlockedCount > 0
                            ? `有 ${shortageBlockedCount} 项库存不足，请勾选允许扣减到 0 或取消勾选。`
                            : selectedCount === 0
                              ? '请勾选需要扣减的条目并确认匹配仓位。'
                              : `将扣减 ${selectedCount} 项，共 ${checkedEntries.reduce(
                                  (sum, entry) => sum + entry.need,
                                  0,
                                )} 件${shortageCount > 0 ? `，其中 ${shortageCount} 项库存不足扣至 0` : ''}；扣减后可在底部提示条或顶栏撤销。`}
                    </span>
                  </div>
                  <div className="bom-footer-actions">
                    <button
                      type="button"
                      className="btn"
                      onClick={onClose}
                      disabled={committing}
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => void handleCommit()}
                      disabled={canCommit}
                    >
                      {committing ? '正在扣减…' : `确认扣减 ${selectedCount} 项`}
                    </button>
                  </div>
                </div>
              </div>
            </>
          )
        )}
      </div>
    </div>
  );
}
