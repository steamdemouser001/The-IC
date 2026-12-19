import { useEffect, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import type { CategoryDef } from '../types';
import { CATEGORY_ICON_PRESETS } from '../data/meta';
import { CategoryIcon, CloseIcon, PlusIcon, SlidersIcon } from './Icons';

interface CategoryManagerModalProps {
  categories: CategoryDef[];
  usageCounts: Record<string, number>;
  onCreate: (label: string, icon: string) => Promise<void>;
  onUpdateIcon: (key: string, icon: string) => Promise<void>;
  onDelete: (key: string) => Promise<void>;
  onClose: () => void;
}

interface IconPickerProps {
  value: string;
  disabled?: boolean;
  onChange: (icon: string) => void;
}

function IconPicker({ value, disabled = false, onChange }: IconPickerProps) {
  return (
    <div className="icon-picker" role="group" aria-label="选择图标">
      {CATEGORY_ICON_PRESETS.map((preset) => {
        const active = preset.id === value;
        return (
          <button
            key={preset.id}
            type="button"
            className={`icon-pick${active ? ' is-active' : ''}`}
            aria-pressed={active}
            aria-label={`图标：${preset.label}`}
            title={preset.label}
            disabled={disabled}
            onClick={() => onChange(preset.id)}
          >
            <CategoryIcon icon={preset.id} size={18} />
            <span>{preset.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export function CategoryManagerModal({
  categories,
  usageCounts,
  onCreate,
  onUpdateIcon,
  onDelete,
  onClose,
}: CategoryManagerModalProps) {
  const [newLabel, setNewLabel] = useState('');
  const [newIcon, setNewIcon] = useState('module');
  const [adding, setAdding] = useState(false);
  const [updatingKey, setUpdatingKey] = useState<string | null>(null);
  const [deletingKey, setDeletingKey] = useState<string | null>(null);
  const [editingIconKey, setEditingIconKey] = useState<string | null>(null);
  const [pendingDeleteKey, setPendingDeleteKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const openedAtRef = useRef(Date.now());

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [onClose]);

  const handleBackdropDown = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;
    if (Date.now() - openedAtRef.current < 250) return;
    onClose();
  };

  const getErrorMessage = (caught: unknown) =>
    caught instanceof Error ? caught.message : '操作失败，请稍后重试';

  const handleAdd = async () => {
    const label = newLabel.trim();
    if (!label || adding) return;
    setAdding(true);
    setError(null);
    try {
      await onCreate(label, newIcon);
      setNewLabel('');
      setPendingDeleteKey(null);
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setAdding(false);
    }
  };

  const handleUpdateIcon = async (key: string, icon: string) => {
    if (updatingKey) return;
    setUpdatingKey(key);
    setError(null);
    try {
      await onUpdateIcon(key, icon);
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setUpdatingKey(null);
    }
  };

  const handleDelete = async (key: string) => {
    if (deletingKey) return;
    if (pendingDeleteKey !== key) {
      setPendingDeleteKey(key);
      return;
    }
    setDeletingKey(key);
    setError(null);
    try {
      await onDelete(key);
      setPendingDeleteKey(null);
      if (editingIconKey === key) setEditingIconKey(null);
    } catch (caught) {
      setError(getErrorMessage(caught));
      setPendingDeleteKey(null);
    } finally {
      setDeletingKey(null);
    }
  };

  return (
    <div className="modal-backdrop modal-stack" onMouseDown={handleBackdropDown} role="presentation">
      <div
        className="modal modal-category"
        role="dialog"
        aria-modal="true"
        aria-labelledby="category-manager-title"
      >
        <div className="modal-head">
          <div>
            <h2 id="category-manager-title" className="modal-title">
              管理元器件类型
            </h2>
            <p className="modal-sub">
              新增或删除类型，并为每个类型从预设图标中挑选图标。已被占用的类型需先清空相关仓位才能删除。
            </p>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="关闭类型管理"
          >
            <CloseIcon size={16} />
          </button>
        </div>

        <div className="category-modal-body">
          {error && (
            <div className="form-error" role="alert">
              {error}
            </div>
          )}

          <section className="category-section">
            <div className="category-section-head">
              <span>新增类型</span>
              <span className="section-note">名称最多 16 个字符</span>
            </div>
            <div className="category-add-row">
              <input
                className="input"
                type="text"
                value={newLabel}
                maxLength={16}
                placeholder="如 电感、传感器、结构件"
                autoComplete="off"
                disabled={adding}
                onChange={(event) => {
                  setNewLabel(event.target.value);
                  setError(null);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    void handleAdd();
                  }
                }}
              />
              <button
                type="button"
                className="btn btn-primary"
                disabled={adding || newLabel.trim().length === 0}
                onClick={() => void handleAdd()}
              >
                <PlusIcon size={14} />
                {adding ? '添加中…' : '添加类型'}
              </button>
            </div>
            <div className="category-icon-label">
              <SlidersIcon size={13} />
              选择图标
              <span className="category-icon-preview">
                <CategoryIcon icon={newIcon} size={18} />
                {CATEGORY_ICON_PRESETS.find((preset) => preset.id === newIcon)?.label ?? newIcon}
              </span>
            </div>
            <IconPicker value={newIcon} disabled={adding} onChange={setNewIcon} />
          </section>

          <section className="category-section">
            <div className="category-section-head">
              <span>已有类型</span>
              <span className="section-note">{categories.length} 个</span>
            </div>
            <ul className="category-manage-list">
              {categories.map((category) => {
                const usage = usageCounts[category.key] ?? 0;
                const isOther = category.key === 'other';
                const editing = editingIconKey === category.key;
                const deleting = deletingKey === category.key;
                const confirmDelete = pendingDeleteKey === category.key;
                const deleteDisabled = isOther || usage > 0 || Boolean(deletingKey);
                return (
                  <li key={category.key} className="category-manage-item">
                    <div className="category-manage-row">
                      <span className="category-manage-icon">
                        <CategoryIcon icon={category.icon} size={18} />
                      </span>
                      <span className="category-manage-name">
                        {category.label}
                        {category.builtIn && <small>内置</small>}
                      </span>
                      <span className={`category-manage-usage${usage > 0 ? ' is-used' : ''}`}>
                        {usage > 0 ? `占用 ${usage}` : '未使用'}
                      </span>
                      <button
                        type="button"
                        className={`btn btn-sm${editing ? ' is-active' : ''}`}
                        aria-expanded={editing}
                        disabled={Boolean(updatingKey)}
                        onClick={() => {
                          setEditingIconKey(editing ? null : category.key);
                          setPendingDeleteKey(null);
                          setError(null);
                        }}
                      >
                        更换图标
                      </button>
                      <button
                        type="button"
                        className={`btn btn-sm${confirmDelete ? ' btn-danger' : ''}`}
                        disabled={deleteDisabled}
                        title={
                          isOther
                            ? '「其他」是兜底类型，不能删除'
                            : usage > 0
                              ? `仍有 ${usage} 个仓位使用该类型，无法删除`
                              : confirmDelete
                                ? '再次点击确认删除'
                                : '删除该类型'
                        }
                        onClick={() => void handleDelete(category.key)}
                      >
                        {deleting ? '删除中…' : confirmDelete ? '确认删除' : '删除'}
                      </button>
                    </div>
                    {editing && (
                      <div className="category-manage-picker">
                        <IconPicker
                          value={category.icon}
                          disabled={updatingKey === category.key}
                          onChange={(icon) => void handleUpdateIcon(category.key, icon)}
                        />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
