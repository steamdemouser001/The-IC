import { useEffect, useState } from 'react';
import type {
  ActivityItem,
  CategoryDef,
  HistoryState,
  InventoryStats,
  Slot,
  StatusFilter,
  StorageSet,
} from '../types';
import {
  STATUS_META,
  STATUS_ORDER,
  getCategoryMeta,
} from '../data/meta';
import {
  formatActivityTime,
  formatDateTime,
  formatQty,
  pad2,
  positionToCoord,
} from '../lib/format';
import {
  CategoryIcon,
  CloseIcon,
  DownloadIcon,
  EditIcon,
  MoveIcon,
  PlusIcon,
  RedoIcon,
  SetsIcon,
  SlidersIcon,
  TrashIcon,
  UndoIcon,
} from './Icons';

interface InspectorProps {
  open: boolean;
  currentSet: StorageSet;
  selectedSlot: Slot | null;
  categories: CategoryDef[];
  submitting: boolean;
  activity: ActivityItem[];
  history: HistoryState;
  historyBusy: boolean;
  stats: InventoryStats;
  statusFilter: StatusFilter;
  onFilterChange: (filter: StatusFilter) => void;
  onUndo: () => void;
  onRedo: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onMove: () => void;
  onQuickAdd: (position: number) => void;
  onManageCategories: () => void;
  onDeselect: () => void;
  onClosePanel: () => void;
}

export function Inspector({
  open,
  currentSet,
  selectedSlot,
  categories,
  submitting,
  activity,
  history,
  historyBusy,
  stats,
  statusFilter,
  onFilterChange,
  onUndo,
  onRedo,
  onEdit,
  onDelete,
  onMove,
  onQuickAdd,
  onManageCategories,
  onDeselect,
  onClosePanel,
}: InspectorProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const selectedPosition = selectedSlot?.position ?? null;

  useEffect(() => {
    setConfirmDelete(false);
  }, [selectedPosition]);

  const headerLabel = selectedSlot ? `仓位 #${pad2(selectedSlot.position)}` : '仓位概览';

  const handleHeaderClose = () => {
    if (selectedSlot) onDeselect();
    else onClosePanel();
  };

  const pct = stats.total > 0 ? Math.round((stats.occupied / stats.total) * 100) : 0;

  return (
    <aside
      className={`inspector${open ? ' is-open' : ''}`}
      aria-label="仓位详情与管理面板"
    >
      <div className="inspector-head">
        <span className="inspector-label">{headerLabel}</span>
        {selectedSlot ? (
          <button
            type="button"
            className="icon-btn"
            onClick={handleHeaderClose}
            aria-label="返回仓位概览"
            title="返回概览"
          >
            <CloseIcon size={16} />
          </button>
        ) : (
          <button
            type="button"
            className="icon-btn inspector-close-mobile"
            onClick={onClosePanel}
            aria-label="关闭面板"
            title="关闭面板"
          >
            <CloseIcon size={16} />
          </button>
        )}
      </div>

      {selectedSlot ? (
        selectedSlot.occupied ? (
          <>
            <div className="inspector-body">
              <SlotDetail slot={selectedSlot} categories={categories} />
            </div>
            <div className="inspector-footer">
              {confirmDelete ? (
                <div className="confirm-box" role="alertdialog" aria-label="确认清空仓位">
                  <p>
                    确定清空仓位 #{pad2(selectedSlot.position)} ·「{selectedSlot.name}」？
                    清空后可在底部提示条中撤销。
                  </p>
                  <div className="confirm-actions">
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => setConfirmDelete(false)}
                      disabled={submitting}
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-danger-solid"
                      onClick={() => {
                        setConfirmDelete(false);
                        onDelete();
                      }}
                      disabled={submitting}
                    >
                      确认清空
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    className="btn btn-primary btn-block"
                    onClick={onEdit}
                    disabled={submitting}
                  >
                    <EditIcon size={14} />
                    编辑仓位
                  </button>
                  <div className="inspector-footer-row">
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={onMove}
                      disabled={submitting}
                      title="把该元器件迁移到当前存储集的指定空仓位"
                    >
                      <MoveIcon size={14} />
                      迁移
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-danger"
                      onClick={() => setConfirmDelete(true)}
                      disabled={submitting}
                    >
                      <TrashIcon size={14} />
                      清空
                    </button>
                  </div>
                </>
              )}
            </div>
          </>
        ) : (
          <EmptySlotView slot={selectedSlot} onQuickAdd={() => onQuickAdd(selectedSlot.position)} />
        )
      ) : (
        <div className="inspector-body overview">
          <div className="ov-head">
            <h2 className="ov-title">仓位总览</h2>
            <span className="ov-grid-tag">10 × 10</span>
          </div>
          <p className="ov-sub">
            <SetsIcon size={13} />
            <span className="ov-sub-name">{currentSet.name}</span>
            {currentSet.note && <span className="ov-sub-note">· {currentSet.note}</span>}
          </p>

          <div className="ov-usage">
            <div className="ov-usage-main">
              <span className="ov-usage-num">
                <b>{stats.occupied}</b>
                <span>/ {stats.total}</span>
              </span>
              <span className="ov-usage-side">
                已占用仓位
                <b>{pct}%</b>
              </span>
            </div>
            <div className="usage-bar" role="img" aria-label={`已使用 ${pct}% 仓位`}>
              {STATUS_ORDER.filter((status) => status !== 'empty').map((status) =>
                stats.byStatus[status] > 0 ? (
                  <i
                    key={status}
                    className="usage-seg"
                    data-status={status}
                    style={{ width: `${(stats.byStatus[status] / Math.max(stats.total, 1)) * 100}%` }}
                  />
                ) : null,
              )}
              <i
                className="usage-seg usage-seg-empty"
                style={{ width: `${(stats.empty / Math.max(stats.total, 1)) * 100}%` }}
              />
            </div>
          </div>

          <section className="ov-section">
            <div className="section-title">
              <span>按状态筛选</span>
              <span className="section-note">点击筛选画布</span>
            </div>
            <div className="status-filter-list" role="group" aria-label="按状态筛选仓位">
              <button
                type="button"
                className={`status-row${statusFilter === 'all' ? ' is-active' : ''}`}
                aria-pressed={statusFilter === 'all'}
                onClick={() => onFilterChange('all')}
              >
                <i className="status-row-dot status-row-dot-all" aria-hidden="true" />
                <span className="status-row-label">全部仓位</span>
                <span className="status-row-count">{stats.total}</span>
              </button>
              {STATUS_ORDER.map((status) => {
                const active = statusFilter === status;
                return (
                  <button
                    key={status}
                    type="button"
                    className={`status-row${active ? ' is-active' : ''}`}
                    data-status={status}
                    aria-pressed={active}
                    title={STATUS_META[status].hint}
                    onClick={() => onFilterChange(active ? 'all' : status)}
                  >
                    <i className="status-row-dot" aria-hidden="true" />
                    <span className="status-row-label">{STATUS_META[status].label}</span>
                    <span className="status-row-count">{stats.byStatus[status]}</span>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="ov-section">
            <div className="section-title">
              <span>分类构成</span>
              <span className="cat-summary-tools">
                <span className="section-note">{stats.occupied} 件在库</span>
                <button
                  type="button"
                  className="section-action"
                  onClick={onManageCategories}
                  title="新增、删除类型或更换图标"
                >
                  <SlidersIcon size={12} />
                  管理类型
                </button>
              </span>
            </div>
            {stats.occupied > 0 ? (
              <div className="cat-summary">
                {categories
                  .filter((category) => (stats.byCategory[category.key] ?? 0) > 0)
                  .map((category) => (
                    <div className="cat-summary-item" key={category.key}>
                      <CategoryIcon icon={category.icon} size={14} />
                      <span className="cat-summary-label">{category.label}</span>
                      <b>{stats.byCategory[category.key]}</b>
                    </div>
                  ))}
              </div>
            ) : (
              <p className="ov-muted">这个存储集还是空的，点击任意虚线格或「快速入库」开始存放元器件。</p>
            )}
          </section>

          <section className="ov-section">
            <div className="section-title">
              <span>最近操作</span>
              <span className="section-note">当前存储集</span>
            </div>
            {activity.length > 0 ? (
              <ul className="activity-list">
                {activity.slice(0, 5).map((item) => (
                  <li key={item.id}>
                    <time dateTime={item.createdAt} title={formatDateTime(item.createdAt)}>
                      {formatActivityTime(item.createdAt)}
                    </time>
                    <span className="activity-copy">
                      {item.username && (
                        <span className="activity-user" title={`操作人：${item.username}`}>
                          {item.username}
                        </span>
                      )}
                      <span className="activity-summary">{item.summary}</span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="ov-muted">暂无操作记录。</p>
            )}
          </section>

          <section className="ov-section">
            <div className="section-title">
              <span>操作回撤</span>
              <span className="section-note">Ctrl+Z / Ctrl+Shift+Z</span>
            </div>
            <div className="history-card">
              <div className="history-actions">
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={!history.canUndo || historyBusy}
                  title={history.canUndo ? `撤销：${history.undoLabel}` : '没有可撤销的操作'}
                  onClick={onUndo}
                >
                  <UndoIcon size={14} />
                  撤销
                  {history.undoCount > 0 && (
                    <span className="history-count">{history.undoCount}</span>
                  )}
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={!history.canRedo || historyBusy}
                  title={history.canRedo ? `重做：${history.redoLabel}` : '没有可重做的操作'}
                  onClick={onRedo}
                >
                  <RedoIcon size={14} />
                  重做
                  {history.redoCount > 0 && (
                    <span className="history-count">{history.redoCount}</span>
                  )}
                </button>
              </div>
              <p className="history-next">
                {history.canUndo ? (
                  <>
                    下一步可撤销：<b>{history.undoLabel}</b>
                  </>
                ) : (
                  '暂无可撤销的操作'
                )}
              </p>
            </div>
          </section>

          <section className="ov-section">
            <div className="section-title">
              <span>快捷操作</span>
            </div>
            <div className="shortcut-list">
              <div>
                <kbd>/</kbd> 搜索
              </div>
              <div>
                <kbd>N</kbd> 快速入库
              </div>
              <div>
                <kbd>滚轮</kbd> 缩放画布
              </div>
              <div>
                <kbd>拖拽</kbd> 平移画布
              </div>
              <div>
                <kbd>双击</kbd> 编辑仓位
              </div>
              <div>
                <kbd>0</kbd> 适应窗口
              </div>
              <div>
                <kbd>Ctrl+Z</kbd> 撤销
              </div>
              <div>
                <kbd>Ctrl+Shift+Z</kbd> 重做
              </div>
            </div>
          </section>

          <div className="ov-footer">
            <a
              className="btn btn-sm"
              href={`/api/sets/${currentSet.id}/export.csv`}
              download
              title="导出当前存储集的 100 个仓位为 CSV"
            >
              <DownloadIcon size={14} />
              导出当前存储集 CSV
            </a>
            <span className="ov-version">THE IC · 1.0</span>
          </div>
        </div>
      )}
    </aside>
  );
}

function SlotDetail({ slot, categories }: { slot: Slot; categories: CategoryDef[] }) {
  const { row, col } = positionToCoord(slot.position);
  const categoryMeta = getCategoryMeta(categories, slot.category);
  const statusMeta = STATUS_META[slot.status];

  return (
    <div className="slot-detail">
      <div className="slot-heading">
        <span className="slot-pos-badge">#{pad2(slot.position)}</span>
        <div className="slot-heading-main">
          <span className="slot-cat-line">
            <CategoryIcon icon={categoryMeta.icon} size={14} />
            {categoryMeta.label}
            <span className="slot-coord">
              · 第 {row} 行 / 第 {col} 列
            </span>
          </span>
          <h2 className="slot-name">{slot.name}</h2>
        </div>
      </div>

      <div className="slot-status-row">
        <span className="status-pill" data-status={slot.status}>
          {statusMeta.label}
        </span>
        <span className="slot-status-hint">{statusMeta.hint}</span>
      </div>

      {slot.value && (
        <div className="slot-param">
          <span className="slot-param-label">参数 / 型号</span>
          <span className="slot-param-value">{slot.value}</span>
        </div>
      )}

      <div className="spec-grid">
        <div className="spec-card">
          <span>封装</span>
          <b>{slot.package || '—'}</b>
        </div>
        <div className="spec-card">
          <span>耐压</span>
          <b>{slot.voltage || '—'}</b>
        </div>
        <div className="spec-card">
          <span>误差</span>
          <b>{slot.tolerance || '—'}</b>
        </div>
        <div className="spec-card">
          <span>库存数量</span>
          <b>
            {formatQty(slot.quantity)} <small>件</small>
          </b>
        </div>
      </div>

      {slot.tags.length > 0 && (
        <section className="slot-section">
          <h3 className="slot-section-title">标签</h3>
          <div className="tag-list">
            {slot.tags.map((tag) => (
              <span className="tag-chip" key={tag}>
                {tag}
              </span>
            ))}
          </div>
        </section>
      )}

      {slot.note && (
        <section className="slot-section">
          <h3 className="slot-section-title">备注</h3>
          <p className="slot-note">{slot.note}</p>
        </section>
      )}

      <p className="slot-updated">最后更新 · {formatDateTime(slot.updatedAt)}</p>
    </div>
  );
}

function EmptySlotView({
  slot,
  onQuickAdd,
}: {
  slot: Slot;
  onQuickAdd: () => void;
}) {
  const { row, col } = positionToCoord(slot.position);
  return (
    <>
      <div className="inspector-body empty-slot-view">
        <div className="empty-slot-card">
          <span className="slot-pos-badge">#{pad2(slot.position)}</span>
          <h2 className="empty-slot-title">空仓位</h2>
          <p className="empty-slot-coord">
            第 {row} 行 / 第 {col} 列 · 当前没有存放元器件
          </p>
          <p className="empty-slot-hint">
            点击下方按钮，或直接点击画布上的虚线格，即可把新元器件放入这个仓位。
          </p>
        </div>
      </div>
      <div className="inspector-footer">
        <button type="button" className="btn btn-primary btn-block" onClick={onQuickAdd}>
          <PlusIcon size={15} />
          加入元器件
        </button>
      </div>
    </>
  );
}
