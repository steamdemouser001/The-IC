import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { Category, SlotPayload, SlotStatus } from '../types';
import {
  CATEGORY_META,
  CATEGORY_ORDER,
  EDITABLE_STATUSES,
  PACKAGE_SUGGESTIONS,
  STATUS_META,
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
  value: string;
  package: string;
  voltage: string;
  tolerance: string;
  quantity: string;
  status: SlotStatus;
  note: string;
  tags: string;
}

function initialState(initial?: SlotPayload | null): FormState {
  if (!initial) {
    return {
      category: 'resistor',
      name: '',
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
  return {
    category: initial.category,
    name: initial.name,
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
  const quantityValue = form.quantity.trim();
  const isZeroQuantity = quantityValue !== '' && Number(quantityValue) === 0;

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

    const name = form.name.trim();
    if (!name) {
      setLocalError('请填写名称 / 主标识（例如 10kΩ、100nF 或 AO3400）');
      nameRef.current?.focus();
      return;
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
                onClick={() => update('category', category)}
              >
                <CategoryIcon category={category} size={15} />
                <span>{CATEGORY_META[category].label}</span>
              </button>
            ))}
          </div>
        </div>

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
          <span className="field-hint">显示在格子里的主标题，建议填写阻值 / 容值 / 型号。</span>
        </label>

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
              <span className="optional">选填</span>
            </span>
            <input
              id={`${uid}-package`}
              className="input"
              type="text"
              list={`${uid}-packages`}
              value={form.package}
              maxLength={24}
              placeholder="如 0603"
              autoComplete="off"
              disabled={submitting}
              onChange={(event) => update('package', event.target.value)}
            />
          </label>
        </div>
        <datalist id={`${uid}-packages`}>
          {PACKAGE_SUGGESTIONS.map((item) => (
            <option key={item} value={item} />
          ))}
        </datalist>

        <div className="form-row">
          <label className="field" htmlFor={`${uid}-voltage`}>
            <span className="field-label">
              耐压
              <span className="optional">选填</span>
            </span>
            <input
              id={`${uid}-voltage`}
              className="input"
              type="text"
              value={form.voltage}
              maxLength={24}
              placeholder="如 16V"
              autoComplete="off"
              disabled={submitting}
              onChange={(event) => update('voltage', event.target.value)}
            />
          </label>
          <label className="field" htmlFor={`${uid}-tolerance`}>
            <span className="field-label">
              误差
              <span className="optional">选填</span>
            </span>
            <input
              id={`${uid}-tolerance`}
              className="input"
              type="text"
              value={form.tolerance}
              maxLength={24}
              placeholder="如 ±1%"
              autoComplete="off"
              disabled={submitting}
              onChange={(event) => update('tolerance', event.target.value)}
            />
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
