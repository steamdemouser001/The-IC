import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { Category, SlotPayload, SlotStatus } from '../types';
import {
  CATEGORY_META,
  CATEGORY_ORDER,
  EDITABLE_STATUSES,
  PACKAGE_SUGGESTIONS,
  STATUS_META,
  TOLERANCE_OPTIONS,
  VOLTAGE_OPTIONS,
} from '../data/meta';
import { parseTagsInput } from '../lib/format';
import { CategoryIcon } from './Icons';

interface SlotFormProps {
  initial?: SlotPayload | null;
  submitLabel: string;
  submitting: boolean;
  error: string | null;
  onSubmit: (payload: SlotPayload) => void;
  onCancel: () => void;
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
  category: Category,
  rawName: string,
): { value: string; unit: string } | null {
  const units = CATEGORY_META[category].valueUnits;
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

function optionList(options: string[], current: string): string[] {
  const value = current.trim();
  if (!value || options.includes(value)) return options;
  return [value, ...options];
}

function normalizeNumericInput(value: string): string {
  return value.trim().replace(/^0+(?=\d)/, '');
}

function initialState(initial?: SlotPayload | null): FormState {
  if (!initial) {
    return {
      category: 'resistor',
      name: '',
      nameValue: '',
      nameUnit: CATEGORY_META.resistor.valueUnits?.[0] ?? '',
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
  const parsed = parseValuedName(initial.category, initial.name);
  return {
    category: initial.category,
    name: initial.name,
    nameValue: parsed?.value ?? '',
    nameUnit: parsed?.unit ?? CATEGORY_META[initial.category].valueUnits?.[0] ?? '',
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
  submitLabel,
  submitting,
  error,
  onSubmit,
  onCancel,
  autoFocusName = false,
}: SlotFormProps) {
  const [form, setForm] = useState<FormState>(() => initialState(initial));
  const [localError, setLocalError] = useState<string | null>(null);
  const uid = useId();
  const nameRef = useRef<HTMLInputElement | null>(null);
  const quantityRef = useRef<HTMLInputElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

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

  const categoryMeta = CATEGORY_META[form.category];
  const valueUnits = categoryMeta.valueUnits;
  const isValued = Boolean(valueUnits && valueUnits.length > 0);
  const quantityValue = form.quantity.trim();
  const isZeroQuantity = quantityValue !== '' && Number(quantityValue) === 0;
  const previewValue = normalizeNumericInput(form.nameValue);
  const namePreview = `${previewValue || '数值'}${form.nameUnit}`;

  const handleCategoryChange = (next: Category) => {
    if (next === form.category) return;
    setForm((previous) => {
      const previousMeta = CATEGORY_META[previous.category];
      const nextMeta = CATEGORY_META[next];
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
          const parsed = parseValuedName(next, previous.name);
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
      category: form.category,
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
            {CATEGORY_ORDER.map((category) => (
              <button
                key={category}
                type="button"
                className={`cat-option${form.category === category ? ' is-active' : ''}`}
                aria-pressed={form.category === category}
                disabled={submitting}
                onClick={() => handleCategoryChange(category)}
              >
                <CategoryIcon category={category} size={15} />
                <span>{CATEGORY_META[category].label}</span>
              </button>
            ))}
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
              <span className="select-wrap value-unit-select">
                <select
                  id={`${uid}-name-unit`}
                  className="select"
                  aria-label={`${categoryMeta.valueLabel ?? '标称值'}单位`}
                  value={form.nameUnit}
                  disabled={submitting}
                  onChange={(event) => update('nameUnit', event.target.value)}
                >
                  {valueUnits.map((unit) => (
                    <option key={unit} value={unit}>
                      {unit}
                    </option>
                  ))}
                </select>
              </span>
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
          <label className="field" htmlFor={`${uid}-package`}>
            <span className="field-label">
              封装
              <span className="optional">下拉选择</span>
            </span>
            <span className="select-wrap">
              <select
                id={`${uid}-package`}
                className="select"
                value={form.package}
                disabled={submitting}
                onChange={(event) => update('package', event.target.value)}
              >
                <option value="">未填写</option>
                {optionList(PACKAGE_SUGGESTIONS, form.package).map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </span>
          </label>
        </div>

        <div className="form-row">
          <label className="field" htmlFor={`${uid}-voltage`}>
            <span className="field-label">
              耐压
              <span className="optional">下拉选择</span>
            </span>
            <span className="select-wrap">
              <select
                id={`${uid}-voltage`}
                className="select"
                value={form.voltage}
                disabled={submitting}
                onChange={(event) => update('voltage', event.target.value)}
              >
                <option value="">未填写</option>
                {optionList(VOLTAGE_OPTIONS, form.voltage).map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </span>
          </label>
          <label className="field" htmlFor={`${uid}-tolerance`}>
            <span className="field-label">
              误差
              <span className="optional">下拉选择</span>
            </span>
            <span className="select-wrap">
              <select
                id={`${uid}-tolerance`}
                className="select"
                value={form.tolerance}
                disabled={submitting}
                onChange={(event) => update('tolerance', event.target.value)}
              >
                <option value="">未填写</option>
                {optionList(TOLERANCE_OPTIONS, form.tolerance).map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </span>
          </label>
        </div>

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
          <label className="field" htmlFor={`${uid}-status`}>
            <span className="field-label">库存状态</span>
            <span className="select-wrap">
              <select
                id={`${uid}-status`}
                className="select"
                value={form.status}
                disabled={submitting}
                onChange={(event) => update('status', event.target.value as SlotStatus)}
              >
                {EDITABLE_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {STATUS_META[status].label}
                  </option>
                ))}
              </select>
            </span>
          </label>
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
