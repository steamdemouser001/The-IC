import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  ChangeEvent,
  DragEvent,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
} from 'react';
import { ApiError, api } from '../api';
import type {
  CategoryDef,
  ImportCommitResponse,
  ImportCommitRow,
  ImportFormat,
  ImportPreviewResponse,
  ImportPreviewRow,
  Slot,
  SlotStatus,
  ToastMessage,
} from '../types';
import { EDITABLE_STATUSES, STATUS_META } from '../data/meta';
import { pad2, parseTagsInput } from '../lib/format';
import { Dropdown } from './Dropdown';
import {
  AlertIcon,
  BookIcon,
  CheckIcon,
  CloseIcon,
  TrashIcon,
  UploadIcon,
} from './Icons';

interface ImportModalProps {
  setId: number;
  setName: string;
  currentSlots: Slot[];
  categories: CategoryDef[];
  onClose: () => void;
  onImported: (payload: ImportCommitResponse) => void;
  onToast: (message: string, tone?: ToastMessage['tone']) => void;
}

interface EditableImportRow extends ImportPreviewRow {
  serverIssues: string[];
}

const FORMAT_LABELS: Record<ImportFormat, string> = {
  merged: '合并表格式',
  generic: '通用表格',
  mixed: '混合格式',
  unknown: '未识别格式',
};

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const POSITION_RE = /^\d{1,3}$/;

function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return '操作失败，请稍后重试';
}

function parsePositionValue(raw: string): number | null {
  const text = raw.trim();
  if (!POSITION_RE.test(text)) return null;
  const value = Number(text);
  return Number.isInteger(value) && value >= 1 && value <= 100 ? value : null;
}

function extraServerIssues(issues: string[]): string[] {
  return issues.filter(
    (issue) =>
      !/^(缺少仓位位置|位置「|类别「|缺少元器件类别|缺少型号或名称|缺少元器件名称|数量「|状态「)/.test(
        issue,
      ),
  );
}

function validateTags(raw: string): string[] {
  const issues: string[] = [];
  const tags = parseTagsInput(raw);
  if (tags.length > 8) issues.push('标签最多填写 8 个');
  if (tags.some((tag) => tag.length > 24)) issues.push('单个标签不能超过 24 个字符');
  return issues;
}

function dynamicIssues(
  row: ImportPreviewRow,
  categories: CategoryDef[],
  positionCounts: Map<number, number>,
): string[] {
  const issues: string[] = [];
  const position = parsePositionValue(row.position);
  if (position === null) {
    issues.push('位置需为 1–100 的整数');
  } else if ((positionCounts.get(position) ?? 0) > 1) {
    issues.push(`位置 #${pad2(position)} 在导入列表中重复`);
  }
  if (!categories.some((category) => category.key === row.category)) {
    issues.push('请选择有效的元器件类别');
  }
  if (!row.name.trim()) issues.push('请填写元器件名称');
  if (row.name.trim().length > 80) issues.push('名称不能超过 80 个字符');
  if (row.value.trim().length > 80) issues.push('参数 / 型号不能超过 80 个字符');
  if (row.package.trim().length > 24) issues.push('封装不能超过 24 个字符');
  if (row.voltage.trim().length > 24) issues.push('耐压不能超过 24 个字符');
  if (row.tolerance.trim().length > 24) issues.push('误差不能超过 24 个字符');
  const qtyText = row.quantity.trim();
  if (!/^\d+$/.test(qtyText) || Number(qtyText) > 99999) {
    issues.push('数量需为 0–99999 的整数');
  }
  if (!EDITABLE_STATUSES.includes(row.status as SlotStatus)) {
    issues.push('请选择库存状态');
  }
  if (row.note.trim().length > 500) issues.push('备注不能超过 500 个字符');
  issues.push(...validateTags(row.tags));
  return issues;
}

export function ImportModal({
  setId,
  setName,
  currentSlots,
  categories,
  onClose,
  onImported,
  onToast,
}: ImportModalProps) {
  const [stage, setStage] = useState<'pick' | 'preview'>('pick');
  const [preview, setPreview] = useState<ImportPreviewResponse | null>(null);
  const [rows, setRows] = useState<EditableImportRow[]>([]);
  const [overwrite, setOverwrite] = useState(false);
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
    if (reading) return;
    const lowerName = file.name.toLowerCase();
    if (!lowerName.endsWith('.xlsx') && !lowerName.endsWith('.csv')) {
      setReadError('仅支持导入 .xlsx 或 .csv 文件');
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
      const result = await api.previewImport(file);
      setPreview(result);
      setRows(
        result.rows.map((row) => ({
          ...row,
          serverIssues: extraServerIssues(row.issues),
        })),
      );
      setOverwrite(false);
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
    const file = event.dataTransfer.files?.[0];
    if (file) void handleFile(file);
  };

  const openFilePicker = () => {
    if (reading || committing) return;
    fileInputRef.current?.click();
  };

  const patchRow = (key: string, field: keyof ImportPreviewRow, value: string) => {
    if (committing) return;
    setCommitError(null);
    setRows((previous) =>
      previous.map((row) =>
        row.key === key
          ? { ...row, [field]: value, serverIssues: [], issues: [] }
          : row,
      ),
    );
  };

  const removeRow = (key: string) => {
    if (committing) return;
    setCommitError(null);
    setRows((previous) => previous.filter((row) => row.key !== key));
  };

  const categoryOptions = useMemo(
    () => categories.map((category) => ({ value: category.key, label: category.label })),
    [categories],
  );
  const statusOptions = useMemo(
    () =>
      EDITABLE_STATUSES.map((status) => ({
        value: status,
        label: STATUS_META[status].label,
      })),
    [],
  );

  const positionCounts = useMemo(() => {
    const counts = new Map<number, number>();
    for (const row of rows) {
      const position = parsePositionValue(row.position);
      if (position !== null) counts.set(position, (counts.get(position) ?? 0) + 1);
    }
    return counts;
  }, [rows]);

  const evaluated = useMemo(
    () =>
      rows.map((row) => {
        const issues = Array.from(
          new Set([...dynamicIssues(row, categories, positionCounts), ...row.serverIssues]),
        );
        const position = parsePositionValue(row.position);
        const existing =
          position !== null
            ? currentSlots.find((slot) => slot.position === position && slot.occupied)
            : undefined;
        return { row, issues, position, existing };
      }),
    [rows, categories, positionCounts, currentSlots],
  );

  const invalidCount = evaluated.filter((entry) => entry.issues.length > 0).length;
  const validCount = evaluated.length - invalidCount;
  const occupiedValidCount = evaluated.filter(
    (entry) => entry.issues.length === 0 && entry.existing,
  ).length;
  const skippedCount = overwrite ? 0 : occupiedValidCount;
  const importableCount = validCount - skippedCount;

  const handleCommit = async () => {
    if (committing || !preview) return;
    if (invalidCount > 0) {
      setCommitError(`还有 ${invalidCount} 行需要修正或移除`);
      return;
    }
    const payloadRows: ImportCommitRow[] = evaluated
      .filter((entry) => entry.issues.length === 0 && (overwrite || !entry.existing))
      .map(({ row, position }) => ({
        position: position as number,
        category: row.category,
        name: row.name.trim(),
        value: row.value.trim(),
        package: row.package.trim(),
        voltage: row.voltage.trim(),
        tolerance: row.tolerance.trim(),
        quantity: Number(row.quantity),
        status: row.status as SlotStatus,
        note: row.note.trim(),
        tags: parseTagsInput(row.tags),
      }));
    if (payloadRows.length === 0) {
      setCommitError('没有可写入的仓位：目标仓位均已被占用，可勾选「覆盖已有仓位」或移除后重试');
      return;
    }
    setCommitting(true);
    setCommitError(null);
    try {
      const result = await api.commitImport(setId, payloadRows, overwrite);
      if (result.imported === 0) {
        setCommitError(
          `没有仓位被写入${result.skipped ? `（跳过 ${result.skipped} 个已有仓位）` : ''}`,
        );
        return;
      }
      onToast(
        `已导入 ${result.imported} 条仓位${
          result.skipped ? `，跳过 ${result.skipped} 个已有仓位` : ''
        }`,
        'success',
      );
      onImported(result);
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
        className="modal modal-import"
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-title"
        aria-describedby="import-sub"
      >
        <div className="modal-head">
          <div>
            <h2 id="import-title" className="modal-title">
              导入元器件数据
            </h2>
            <p id="import-sub" className="modal-sub">
              导入到存储集「{setName}」。支持 .xlsx / .csv；无法识别的数据会标红，
              可在下方逐项修改后再确认导入。
              <a
                className="token-wiki-link"
                href="/wiki?doc=import"
                target="_blank"
                rel="noreferrer"
              >
                <BookIcon size={12} />
                导入说明
              </a>
            </p>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            disabled={committing}
            aria-label="关闭导入"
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
          <div className="import-pick">
            <div
              className={`import-dropzone${dragging ? ' is-dragging' : ''}${
                reading ? ' is-busy' : ''
              }`}
              role="button"
              tabIndex={0}
              aria-label="选择或拖拽 .xlsx / .csv 文件"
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
                  <p className="import-drop-title">正在识别文件内容…</p>
                  <p className="import-drop-sub">解析工作表、列结构与仓位位置</p>
                </>
              ) : (
                <>
                  <span className="import-drop-icon" aria-hidden="true">
                    <UploadIcon size={24} />
                  </span>
                  <p className="import-drop-title">点击选择文件，或把文件拖到这里</p>
                  <p className="import-drop-sub">
                    支持《合并表.xlsx》多工作表格式与通用单表（表头自动映射）
                  </p>
                  <p className="import-drop-meta">.xlsx / .csv · 最大 5MB · 单次最多 500 行</p>
                </>
              )}
            </div>
            {readError && (
              <div className="form-error import-banner-error" role="alert">
                <AlertIcon size={14} />
                <span>{readError}</span>
              </div>
            )}
            <div className="import-pick-tips">
              <span>识别规则与表头示例：</span>
              <a href="/wiki?doc=import" target="_blank" rel="noreferrer">
                查看 Wiki · 导入功能说明
              </a>
            </div>
          </div>
        ) : (
          preview && (
            <>
              <div className="import-toolbar">
                <div className="import-toolbar-info">
                  <span className="import-file-name" title={preview.fileName}>
                    {preview.fileName}
                  </span>
                  <span className="import-format-tag">{FORMAT_LABELS[preview.format]}</span>
                  <span className="import-toolbar-count">
                    共 {rows.length} 行 · 可导入 {importableCount}
                    {skippedCount > 0 ? ` · 跳过 ${skippedCount}` : ''}
                    {invalidCount > 0 ? ` · 需修正 ${invalidCount}` : ''}
                  </span>
                </div>
                <div className="import-toolbar-actions">
                  <label className="import-overwrite">
                    <input
                      type="checkbox"
                      checked={overwrite}
                      disabled={committing || reading}
                      onChange={(event) => {
                        setOverwrite(event.target.checked);
                        setCommitError(null);
                      }}
                    />
                    <span>覆盖已有仓位</span>
                  </label>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={openFilePicker}
                    disabled={committing || reading}
                  >
                    <UploadIcon size={13} />
                    {reading ? '识别中…' : '重新选择文件'}
                  </button>
                </div>
              </div>

              {readError && (
                <div className="form-error import-banner-error" role="alert">
                  <AlertIcon size={14} />
                  <span>{readError}</span>
                </div>
              )}

              <div className="import-list">
                {evaluated.length === 0 ? (
                  <div className="modal-empty">
                    <p className="modal-empty-title">导入列表已清空</p>
                    <p>重新选择文件，或关闭窗口后在表格中调整数据。</p>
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
                  evaluated.map(({ row, issues, position, existing }, index) => {
                    const invalid = issues.length > 0;
                    const willSkip = !invalid && Boolean(existing) && !overwrite;
                    const willOverwrite = !invalid && Boolean(existing) && overwrite;
                    const posText = position !== null ? `#${pad2(position)}` : '';
                    return (
                      <article
                        key={row.key}
                        className={`import-row${invalid ? ' is-invalid' : ''}${
                          willSkip ? ' is-skip' : ''
                        }`}
                      >
                        <div className="import-row-head">
                          <div className="import-row-title">
                            <span className="import-row-index">{index + 1}</span>
                            <span className="import-row-source">
                              {row.sourceSheet} · 第 {row.sourceRow} 行
                            </span>
                            {posText && (
                              <span className="import-row-target">→ 仓位 {posText}</span>
                            )}
                          </div>
                          <div className="import-row-side">
                            {invalid ? (
                              <span className="import-badge is-error">
                                <AlertIcon size={11} />
                                需修正 {issues.length}
                              </span>
                            ) : (
                              <span className="import-badge is-ok">
                                <CheckIcon size={11} />
                                已识别
                              </span>
                            )}
                            {willOverwrite && existing && (
                              <span
                                className="import-badge is-warn"
                                title={`原仓位：${existing.name}`}
                              >
                                覆盖原仓位：{existing.name}
                              </span>
                            )}
                            {willSkip && existing && (
                              <span
                                className="import-badge is-muted"
                                title={`原仓位：${existing.name}`}
                              >
                                已有仓位，将跳过
                              </span>
                            )}
                            <button
                              type="button"
                              className="icon-btn import-remove"
                              onClick={() => removeRow(row.key)}
                              disabled={committing}
                              aria-label={`移除第 ${index + 1} 行`}
                              title="移除该行"
                            >
                              <TrashIcon size={14} />
                            </button>
                          </div>
                        </div>

                        {invalid && (
                          <ul className="import-row-issues">
                            {issues.map((issue) => (
                              <li key={issue}>
                                <AlertIcon size={11} />
                                <span>{issue}</span>
                              </li>
                            ))}
                          </ul>
                        )}

                        <div className="import-fields">
                          <label className="import-field import-field-pos">
                            <span>位置</span>
                            <input
                              className="input import-input"
                              type="text"
                              inputMode="numeric"
                              maxLength={3}
                              value={row.position}
                              placeholder="1–100"
                              disabled={committing}
                              onChange={(event) =>
                                patchRow(row.key, 'position', event.target.value)
                              }
                            />
                          </label>
                          <div className="import-field">
                            <span>类别</span>
                            <Dropdown
                              className="import-dropdown"
                              value={row.category}
                              options={categoryOptions}
                              placeholder="请选择类别"
                              disabled={committing}
                              ariaLabel="元器件类别"
                              onChange={(value) => patchRow(row.key, 'category', value)}
                            />
                          </div>
                          <label className="import-field import-field-name">
                            <span>名称</span>
                            <input
                              className="input import-input"
                              type="text"
                              maxLength={80}
                              value={row.name}
                              placeholder="如 10kΩ / 1N4148WS"
                              disabled={committing}
                              onChange={(event) => patchRow(row.key, 'name', event.target.value)}
                            />
                          </label>
                          <label className="import-field import-field-value">
                            <span>参数 / 型号</span>
                            <input
                              className="input import-input"
                              type="text"
                              maxLength={80}
                              value={row.value}
                              placeholder="选填"
                              disabled={committing}
                              onChange={(event) => patchRow(row.key, 'value', event.target.value)}
                            />
                          </label>
                          <label className="import-field">
                            <span>封装</span>
                            <input
                              className="input import-input"
                              type="text"
                              maxLength={24}
                              value={row.package}
                              placeholder="如 0603"
                              disabled={committing}
                              onChange={(event) =>
                                patchRow(row.key, 'package', event.target.value)
                              }
                            />
                          </label>
                          <label className="import-field">
                            <span>耐压</span>
                            <input
                              className="input import-input"
                              type="text"
                              maxLength={24}
                              value={row.voltage}
                              placeholder="如 16V"
                              disabled={committing}
                              onChange={(event) =>
                                patchRow(row.key, 'voltage', event.target.value)
                              }
                            />
                          </label>
                          <label className="import-field">
                            <span>误差</span>
                            <input
                              className="input import-input"
                              type="text"
                              maxLength={24}
                              value={row.tolerance}
                              placeholder="如 ±1%"
                              disabled={committing}
                              onChange={(event) =>
                                patchRow(row.key, 'tolerance', event.target.value)
                              }
                            />
                          </label>
                          <label className="import-field import-field-qty">
                            <span>数量</span>
                            <input
                              className="input import-input"
                              type="text"
                              inputMode="numeric"
                              maxLength={5}
                              value={row.quantity}
                              placeholder="1"
                              disabled={committing}
                              onChange={(event) =>
                                patchRow(row.key, 'quantity', event.target.value)
                              }
                            />
                          </label>
                          <div className="import-field">
                            <span>状态</span>
                            <Dropdown
                              className="import-dropdown"
                              value={row.status}
                              options={statusOptions}
                              placeholder="请选择状态"
                              disabled={committing}
                              ariaLabel="库存状态"
                              onChange={(value) => patchRow(row.key, 'status', value)}
                            />
                          </div>
                          <label className="import-field import-field-tags">
                            <span>标签（逗号分隔）</span>
                            <input
                              className="input import-input"
                              type="text"
                              maxLength={220}
                              value={row.tags}
                              placeholder="选填，如 常用, 电源"
                              disabled={committing}
                              onChange={(event) => patchRow(row.key, 'tags', event.target.value)}
                            />
                          </label>
                          <label className="import-field import-field-note">
                            <span>备注</span>
                            <input
                              className="input import-input"
                              type="text"
                              maxLength={500}
                              value={row.note}
                              placeholder="选填"
                              disabled={committing}
                              onChange={(event) => patchRow(row.key, 'note', event.target.value)}
                            />
                          </label>
                        </div>
                      </article>
                    );
                  })
                )}
              </div>

              <div className="import-footer">
                {commitError && (
                  <div className="form-error import-banner-error" role="alert">
                    <AlertIcon size={14} />
                    <span>{commitError}</span>
                  </div>
                )}
                <div className="import-footer-row">
                  <div className="import-footer-meta">
                    {invalidCount > 0
                      ? `仍有 ${invalidCount} 行需修正或移除，修正后才能导入。`
                      : importableCount === 0
                        ? '没有可写入的仓位：可勾选「覆盖已有仓位」或调整列表。'
                        : `将向「${setName}」写入 ${importableCount} 条仓位${
                            skippedCount > 0 ? `，跳过 ${skippedCount} 个已有仓位` : ''
                          }，导入后可在底部提示条撤销。`}
                  </div>
                  <div className="import-footer-actions">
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
                      disabled={
                        committing ||
                        reading ||
                        evaluated.length === 0 ||
                        invalidCount > 0 ||
                        importableCount === 0
                      }
                    >
                      {committing ? '正在导入…' : `确认导入 ${importableCount} 条`}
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
