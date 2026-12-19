import type { CategoryDef, Lod, Slot } from '../types';
import { STATUS_META, getCategoryMeta } from '../data/meta';
import { describeSlot, formatQty, formatSpecLine, pad2 } from '../lib/format';
import { CategoryIcon, PlusIcon } from './Icons';

interface CellProps {
  slot: Slot;
  categories: CategoryDef[];
  lod: Lod;
  tiny: boolean;
  selected: boolean;
  preview: boolean;
  dimmed: boolean;
  onSelect: (slot: Slot) => void;
  onDoubleClick: (slot: Slot) => void;
}

export function Cell({
  slot,
  categories,
  lod,
  tiny,
  selected,
  preview,
  dimmed,
  onSelect,
  onDoubleClick,
}: CellProps) {
  const position = slot.position;
  const commonProps = {
    type: 'button' as const,
    className: 'cell',
    'data-position': position,
    'data-status': slot.status,
    'data-category': slot.category ?? 'empty',
    'data-lod': lod,
    'data-empty': slot.occupied ? 'false' : 'true',
    'data-selected': selected ? 'true' : undefined,
    'data-preview': preview ? 'true' : undefined,
    'data-dimmed': dimmed ? 'true' : undefined,
    'data-tiny': tiny ? 'true' : undefined,
    'aria-label': describeSlot(slot, categories),
    'aria-pressed': selected,
    onClick: () => onSelect(slot),
    onDoubleClick: () => onDoubleClick(slot),
  };

  if (!slot.occupied) {
    return (
      <button {...commonProps}>
        <span className="cell-index">{pad2(position)}</span>
        {lod !== 'compact' && (
          <span className="cell-empty-center">
            <PlusIcon size={lod === 'standard' ? 14 : 16} />
            {lod !== 'standard' && <span>添加</span>}
          </span>
        )}
      </button>
    );
  }

  const category = slot.category ?? 'other';
  const categoryMeta = getCategoryMeta(categories, category);
  const categoryIcon = categoryMeta.icon;
  const statusMeta = STATUS_META[slot.status];
  const spec = formatSpecLine(slot);
  const secondary =
    slot.value && slot.value !== slot.name
      ? slot.value
      : slot.package || categoryMeta.short;
  const hasValue = Boolean(slot.value && slot.value !== slot.name);

  if (lod === 'compact') {
    return (
      <button {...commonProps}>
        <span className="cell-index">{pad2(position)}</span>
        <CategoryIcon icon={categoryIcon} size={22} className="cell-icon-main" />
        <span className="cell-status-dot" />
        <span className="cell-qty-mini">×{formatQty(slot.quantity)}</span>
      </button>
    );
  }

  if (lod === 'standard') {
    return (
      <button {...commonProps}>
        <span className="cell-head">
          <span className="cell-index">{pad2(position)}</span>
          <CategoryIcon icon={categoryIcon} size={12} className="cell-head-icon" />
          <span className="cell-status-dot" />
        </span>
        <span className="cell-name">{slot.name}</span>
        <span className="cell-sub">
          <span className="cell-sub-text">{secondary}</span>
          <span className="cell-qty">×{formatQty(slot.quantity)}</span>
        </span>
      </button>
    );
  }

  const full = lod === 'full';
  return (
    <button {...commonProps}>
      <span className="cell-head">
        <span className="cell-index">{pad2(position)}</span>
        <span className="cell-cat">
          <CategoryIcon icon={categoryIcon} size={12} />
          {categoryMeta.short}
        </span>
        <span className="cell-status-dot" />
      </span>
      <span className="cell-title">{slot.name}</span>
      {hasValue && <span className="cell-value">{slot.value}</span>}
      {spec && <span className="cell-spec">{spec}</span>}
      {full && slot.note && <span className="cell-note">{slot.note}</span>}
      {full && slot.tags.length > 0 && (
        <span className="cell-tags">
          {slot.tags.slice(0, 3).map((tag) => (
            <span className="cell-tag" key={tag}>
              {tag}
            </span>
          ))}
        </span>
      )}
      <span className="cell-foot">
        <span className="cell-qty-label">
          库存 <b>{formatQty(slot.quantity)}</b>
        </span>
        <span className="cell-status-text">{statusMeta.label}</span>
      </span>
    </button>
  );
}
