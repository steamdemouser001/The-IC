import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type {
  Category,
  CategoryDef,
  FieldOptions,
  SlotPayload,
  SlotStatus,
} from '../types';
import {
  EDITABLE_STATUSES,
  PACKAGE_SUGGESTIONS,
  STATUS_META,
  TOLERANCE_OPTIONS,
  VOLTAGE_OPTIONS,
  getCategoryMeta,
  sortCategories,
} from '../data/meta';
import { parseTagsInput } from '../lib/format';
import { CategoryIcon, SlidersIcon } from './Icons';
import { ComboBox } from './ComboBox';
import { Dropdown } from './Dropdown';

interface SlotFormProps {
  initial?: SlotPayload | null;
  categories: CategoryDef[];
  fieldOptions?: FieldOptions;
  submitLabel: string;
  submitting: boolean;
  error: string | null;
  onSubmit: (payload: SlotPayload) => void;
  onCancel: () => void;
  onManageCategories: () => void;
  autoFocusName?: boolean;
}

interface FormState {
  category: Category;
  name: string;
  nameValue: string;
  nameUnit: string;
  value: string;
  package: string;
  voltage: string;
  tolerance: string;
  quantity: string;
  status: SlotStatus;
  note: string;
  tags: string;
}

const UNIT_ALIASES: Record<string, string[]> = {
  Ω: ['ω', 'ohm', 'r'],
  kΩ: ['kω', 'kohm', 'k'],
  MΩ: ['mω', 'mohm', 'm'],
  pF: ['pf'],
  nF: ['nf'],
  µF: ['µf', 'μf', 'uf'],
};

const NUMERIC_PATTERN = /^\d+(?:\.\d+)?$/;

/** 把“10kΩ / 4.7µF”这类名称解析为数值与单位，便于再次编辑。 */
function parseValuedName(
  meta: CategoryDef,
  rawName: string,
): { value: string; unit: string } | null {
  const units = meta.valueUnits;
  if (!units) return null;
  const name = rawName.trim();
  if (!name) return null;

  const lower = name.toLowerCase();
  const ordered = [...units].sort((a, b) => b.length - a.length);
  for (const unit of ordered) {
    const aliases = UNIT_ALIASES[unit] ?? [unit.toLowerCase()];
    for (const alias of aliases) {
      if (!lower.endsWith(alias)) continue;
      const numeric = name.slice(0, name.length - alias.length).trim();
      if (NUMERIC_PATTERN.test(numeric)) {
        return { value: numeric, unit };
      }
    }
  }
  if (NUMERIC_PATTERN.test(name)) {
    return { value: name, unit: units[0] };
  }
  return null;
}

function optionList(
  options: string[],
  current: string,
  extra: string[] = [],
): string[] {
  const seen = new Set<string>();
  const list: string[] = [];
  for (const raw of [...options, ...extra]) {
    const item = raw.trim();
    if (!item || seen.has(item)) continue;
    seen.add(item);
    list.push(item);
  }
  const value = current.trim();
  if (value && !seen.has(value)) list.unshift(value);
  return list;
}

const EMPTY_FIELD_OPTIONS: FieldOptions = { package: [], voltage: [], tolerance: [] };

function normalizeNumericInput(value: string): string {
  return value.trim().replace(/^0+(?=\d)/, '');
}

function initialState(
  categories: CategoryDef[],
  initial?: SlotPayload | null,
): FormState {
  const fallback =
    categories.find((category) => category.key === 'resistor') ??
    categories.find((category) => category.key === 'other') ??
    categories[0];
  if (!initial) {
    const initialKey = fallback?.key ?? 'other';
    const initialMeta = getCategoryMeta(categories, initialKey);
    return {
      category: initialKey,
      name: '',
      nameValue: '',
      nameUnit: initialMeta.valueUnits?.[0] ?? '',
      value: '',
      package: '',
      voltage: '',
      tolerance: '',
      quantity: '1',
      status: 'ok',
      note: '',
      tags: '',
    };
  }
  const initialMeta = getCategoryMeta(categories, initial.category);
  const parsed = parseValuedName(initialMeta, initial.name);
  return {
    category: initial.category,
    name: initial.name,
    nameValue: parsed?.value ?? '',
    nameUnit: parsed?.unit ?? initialMeta.valueUnits?.[0] ?? '',
    value: initial.value,
    package: initial.package,
    voltage: initial.voltage,
    tolerance: initial.tolerance,
    quantity: String(initial.quantity),
    status: initial.status,
    note: initial.note,
    tags: initial.tags.join(', '),
  };
}

export function SlotForm({
  initial,
  categories,
  fieldOptions = EMPTY_FIELD_OPTIONS,
  submitLabel,
  submitting,
  error,
  onSubmit,
  onCancel,
  onManageCategories,
  autoFocusName = false,
}: SlotFormProps) {
  const [form, setForm] = useState<FormState>(() => initialState(categories, initial));
  const [localError, setLocalError] = useState<string | null>(null);
  const uid = useId();
  const nameRef = useRef<HTMLInputElement | null>(null);
  const quantityRef = useRef<HTMLInputElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  // 若当前选中的类型被删除，自动回退到兜底类型
  const categoryExists = categories.some((category) => category.key === form.category);
  const activeCategory = categoryExists
    ? form.category
    : categories.find((category) => category.key === 'other')?.key ??
      categories[0]?.key ??
      'other';

  const displayError = localError ?? error;

  useEffect(() => {
    if (displayError) {
      scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [displayError]);

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((previous) => ({ ...previous, [key]: value }));
    setLocalError(null);
  }

  const selectedCategory = activeCategory === form.category ? form.category : activeCategory;
  const categoryMeta = getCategoryMeta(categories, selectedCategory);

  useEffect(() => {
    if (categoryExists) return;
    setForm((previous) => ({
      ...previous,
      category: activeCategory,
      nameUnit: getCategoryMeta(categories, activeCategory).valueUnits?.[0] ?? '',
    }));
  }, [categoryExists, activeCategory, categories]);
  const orderedCategories = sortCategories(categories);
  const valueUnits = categoryMeta.valueUnits;
  const isValued = Boolean(valueUnits && valueUnits.length > 0);
  const quantityValue = form.quantity.trim();
  const isZeroQuantity = quantityValue !== '' && Number(quantityValue) === 0;
  const previewValue = normalizeNumericInput(form.nameValue);
  const namePreview = `${previewValue || '数值'}${form.nameUnit}`;

  const handleCategoryChange = (next: Category) => {
    if (next === selectedCategory) return;
    setForm((previous) => {
      const previousMeta = getCategoryMeta(categories, previous.category);
      const nextMeta = getCategoryMeta(categories, next);
      let name = previous.name;
      let nameValue = previous.nameValue;
      let nameUnit = previous.nameUnit;

      if (previousMeta.valueUnits && !nextMeta.valueUnits) {
        const numeric = normalizeNumericInput(previous.nameValue);
        name = numeric ? `${numeric}${previous.nameUnit}` : previous.name;
      }
      if (nextMeta.valueUnits) {
        if (previousMeta.valueUnits) {
          nameUnit = nextMeta.valueUnits[0];
        } else {
          const parsed = parseValuedName(nextMeta, previous.name);
          if (parsed) {
            nameValue = parsed.value;
            nameUnit = parsed.unit;
          } else {
            const trimmed = previous.name.trim();
            nameValue = NUMERIC_PATTERN.test(trimmed) ? trimmed : '';
            nameUnit = nextMeta.valueUnits[0];
          }
        }
      }
      return { ...previous, category: next, name, nameValue, nameUnit };
    });
    setLocalError(null);
  };

  const handleQuantityChange = (value: string) => {
    setForm((previous) => ({
      ...previous,
      quantity: value,
      status:
        value.trim() !== '' &&
        Number(value) === 0 &&
        previous.status === 'ok'
          ? 'out'
          : previous.status,
    }));
    setLocalError(null);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;

    let name: string;
    if (isValued && valueUnits) {
      const numeric = normalizeNumericInput(form.nameValue);
      if (!NUMERIC_PATTERN.test(numeric)) {
        setLocalError(
          `请填写${categoryMeta.valueLabel ?? '标称值'}（非负数字，例如 10 或 4.7）`,
        );
        nameRef.current?.focus();
        return;
      }
      const unit = valueUnits.includes(form.nameUnit) ? form.nameUnit : valueUnits[0];
      name = `${numeric}${unit}`;
    } else {
      name = form.name.trim();
      if (!name) {
        setLocalError('请填写名称 / 主标识（例如 10kΩ、100nF 或 AO3400）');
        nameRef.current?.focus();
        return;
      }
    }

    const rawQuantity = form.quantity.trim();
    const quantity = rawQuantity === '' ? Number.NaN : Number(rawQuantity);
    if (!Number.isInteger(quantity) || quantity < 0 || quantity > 99999) {
      setLocalError('数量必须是 0–99999 之间的整数');
      quantityRef.current?.focus();
      return;
    }

    const tags = parseTagsInput(form.tags);
    if (tags.length > 8) {
      setLocalError('标签最多填写 8 个，请用逗号分隔');
      return;
    }
    const longTag = tags.find((tag) => tag.length > 24);
    if (longTag) {
      setLocalError(`标签「${longTag.slice(0, 12)}…」超过 24 个字符`);
      return;
    }

    let status = form.status;
    if (quantity === 0 && status === 'ok') status = 'out';

    setLocalError(null);
    onSubmit({
      category: selectedCategory,
      name,
      value: form.value.trim(),
      package: form.package.trim(),
      voltage: form.voltage.trim(),
      tolerance: form.tolerance.trim(),
      quantity,
      status,
      note: form.note.trim(),
      tags,
    });
  };

  return (
    <form className="slot-form" onSubmit={handleSubmit} noValidate>
      <div className="form-scroll" ref={scrollRef}>
        {displayError && (
          <div className="form-error" role="alert">
            {displayError}
          </div>
        )}

        <div className="field" role="group" aria-labelledby={`${uid}-cat-label`}>
          <span className="field-label" id={`${uid}-cat-label`}>
            元器件类别
          </span>
          <div className="cat-picker">
            {orderedCategories.map((category) => (
              <button
                key={category.key}
                type="button"
                className={`cat-option${selectedCategory === category.key ? ' is-active' : ''}`}
                aria-pressed={selectedCategory === category.key}
                disabled={submitting}
                onClick={() => handleCategoryChange(category.key)}
              >
                <CategoryIcon icon={category.icon} size={15} />
                <span>{category.label}</span>
              </button>
            ))}
            <button
              type="button"
              className="cat-option cat-option-manage"
              disabled={submitting}
              title="新增、删除类型或更换图标"
              onClick={onManageCategories}
            >
              <SlidersIcon size={15} />
              <span>管理类型</span>
            </button>
          </div>
        </div>

        {isValued && valueUnits ? (
          <div className="field">
            <label className="field-label" htmlFor={`${uid}-name-value`}>
              {categoryMeta.valueLabel ?? '标称值'}
              <em className="required">必填</em>
            </label>
            <div className="value-unit-row">
              <input
                ref={nameRef}
                id={`${uid}-name-value`}
                className="input"
                type="text"
                inputMode="decimal"
                value={form.nameValue}
                maxLength={12}
                placeholder="如 10 或 4.7"
                autoComplete="off"
                autoFocus={autoFocusName}
                disabled={submitting}
                onChange={(event) => update('nameValue', event.target.value)}
              />
              <div className="value-unit-select">
                <Dropdown
                  id={`${uid}-name-unit`}
                  value={form.nameUnit}
                  options={valueUnits.map((unit) => ({ value: unit, label: unit }))}
                  ariaLabel={`${categoryMeta.valueLabel ?? '标称值'}单位`}
                  disabled={submitting}
                  onChange={(value) => update('nameUnit', value)}
                />
              </div>
            </div>
            <span className="field-hint">
              名称固定带单位，将生成「{namePreview}」；可切换{' '}
              {valueUnits.join(' / ')} 数量级。
            </span>
          </div>
        ) : (
          <label className="field" htmlFor={`${uid}-name`}>
            <span className="field-label">
              名称 / 主标识
              <em className="required">必填</em>
            </span>
            <input
              ref={nameRef}
              id={`${uid}-name`}
              className="input"
              type="text"
              value={form.name}
              maxLength={80}
              placeholder={`如 ${categoryMeta.namePlaceholder.replace(/^如\s*/, '')}`}
              autoComplete="off"
              autoFocus={autoFocusName}
              disabled={submitting}
              onChange={(event) => update('name', event.target.value)}
            />
            <span className="field-hint">显示在格子里的主标题，建议填写型号或名称。</span>
          </label>
        )}

        <div className="form-row">
          <label className="field" htmlFor={`${uid}-value`}>
            <span className="field-label">
              参数 / 型号
              <span className="optional">选填</span>
            </span>
            <input
              id={`${uid}-value`}
              className="input"
              type="text"
              value={form.value}
              maxLength={80}
              placeholder={categoryMeta.valuePlaceholder}
              autoComplete="off"
              disabled={submitting}
              onChange={(event) => update('value', event.target.value)}
            />
          </label>
          <div className="field">
            <label className="field-label" htmlFor={`${uid}-package`}>
              封装
              <span className="optional">可选可输入</span>
            </label>
            <ComboBox
              id={`${uid}-package`}
              value={form.package}
              options={optionList(
                PACKAGE_SUGGESTIONS,
                form.package,
                fieldOptions.package,
              )}
              placeholder="未填写，或输入新封装"
              disabled={submitting}
              onValueChange={(value) => update('package', value)}
            />
          </div>
        </div>

        <div className="form-row">
          <div className="field">
            <label className="field-label" htmlFor={`${uid}-voltage`}>
              耐压
              <span className="optional">可选可输入</span>
            </label>
            <ComboBox
              id={`${uid}-voltage`}
              value={form.voltage}
              options={optionList(
                VOLTAGE_OPTIONS,
                form.voltage,
                fieldOptions.voltage,
              )}
              placeholder="未填写，或输入新耐压"
              disabled={submitting}
              onValueChange={(value) => update('voltage', value)}
            />
          </div>
          <div className="field">
            <label className="field-label" htmlFor={`${uid}-tolerance`}>
              误差
              <span className="optional">可选可输入</span>
            </label>
            <ComboBox
              id={`${uid}-tolerance`}
              value={form.tolerance}
              options={optionList(
                TOLERANCE_OPTIONS,
                form.tolerance,
                fieldOptions.tolerance,
              )}
              placeholder="未填写，或输入新误差"
              disabled={submitting}
              onValueChange={(value) => update('tolerance', value)}
            />
          </div>
        </div>
        <p className="form-hint">
          封装、耐压、误差可从下拉选择，也可直接输入；保存后新值会自动加入下拉供后续使用。
        </p>

        <div className="form-row">
          <label className="field" htmlFor={`${uid}-quantity`}>
            <span className="field-label">
              库存数量
              <span className="optional">件</span>
            </span>
            <input
              ref={quantityRef}
              id={`${uid}-quantity`}
              className="input"
              type="number"
              inputMode="numeric"
              min={0}
              max={99999}
              step={1}
              value={form.quantity}
              placeholder="1"
              disabled={submitting}
              onChange={(event) => handleQuantityChange(event.target.value)}
            />
          </label>
          <div className="field">
            <label className="field-label" htmlFor={`${uid}-status`}>
              库存状态
            </label>
            <Dropdown
              id={`${uid}-status`}
              value={form.status}
              options={EDITABLE_STATUSES.map((status) => ({
                value: status,
                label: STATUS_META[status].label,
              }))}
              disabled={submitting}
              onChange={(value) => update('status', value as SlotStatus)}
            />
          </div>
        </div>
        {isZeroQuantity && (
          <p className="form-hint form-hint-warn">
            数量为 0，保存时会自动标记为「缺货」。
          </p>
        )}

        <label className="field" htmlFor={`${uid}-tags`}>
          <span className="field-label">
            标签
            <span className="optional">逗号分隔，最多 8 个</span>
          </span>
          <input
            id={`${uid}-tags`}
            className="input"
            type="text"
            value={form.tags}
            maxLength={220}
            placeholder="如 贴片, 低噪, 项目 A"
            autoComplete="off"
            disabled={submitting}
            onChange={(event) => update('tags', event.target.value)}
          />
        </label>

        <label className="field" htmlFor={`${uid}-note`}>
          <span className="field-label">
            备注
            <span className="optional">选填</span>
          </span>
          <textarea
            id={`${uid}-note`}
            className="textarea"
            value={form.note}
            maxLength={500}
            rows={2}
            placeholder="替代料、用途、购买批次等补充信息…"
            disabled={submitting}
            onChange={(event) => update('note', event.target.value)}
          />
        </label>
      </div>

      <div className="form-actions">
        <button type="button" className="btn" onClick={onCancel} disabled={submitting}>
          取消
        </button>
        <button type="submit" className="btn btn-primary form-submit" disabled={submitting}>
          {submitting ? '保存中…' : submitLabel}
        </button>
      </div>
    </form>
  );
}
