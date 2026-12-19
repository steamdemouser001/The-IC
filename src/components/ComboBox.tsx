import { useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { CheckIcon } from './Icons';
import { FloatingMenu } from './FloatingMenu';

interface ComboBoxProps {
  id: string;
  value: string;
  options: string[];
  disabled?: boolean;
  placeholder?: string;
  onValueChange: (value: string) => void;
}

/**
 * 可输入的下拉框：支持从预设/历史选项中挑选，也允许自由输入新值。
 * 新值由保存逻辑记录到后端，下次自动出现在候选列表里。
 */
export function ComboBox({
  id,
  value,
  options,
  disabled = false,
  placeholder,
  onValueChange,
}: ComboBoxProps) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listId = useId();

  const keyword = value.trim().toLowerCase();
  const selectedValue = value.trim();
  const filtered =
    typed && keyword
      ? options.filter((option) => option.toLowerCase().includes(keyword))
      : options;

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (rootRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
      setTyped(false);
      setActiveIndex(-1);
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [open]);

  useEffect(() => {
    if (disabled) {
      setOpen(false);
      setTyped(false);
      setActiveIndex(-1);
    }
  }, [disabled]);

  const choose = (option: string) => {
    onValueChange(option);
    setOpen(false);
    setTyped(false);
    setActiveIndex(-1);
  };

  const openMenu = () => {
    if (disabled) return;
    setOpen(true);
    setTyped(false);
    setActiveIndex(-1);
  };

  const closeMenu = () => {
    setOpen(false);
    setTyped(false);
    setActiveIndex(-1);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        setTyped(false);
        setActiveIndex(0);
        return;
      }
      setActiveIndex((index) =>
        filtered.length === 0 ? -1 : (index + 1) % filtered.length,
      );
    } else if (event.key === 'ArrowUp') {
      if (!open) return;
      event.preventDefault();
      setActiveIndex((index) =>
        filtered.length === 0 ? -1 : (index - 1 + filtered.length) % filtered.length,
      );
    } else if (event.key === 'Enter') {
      if (open && activeIndex >= 0 && filtered[activeIndex]) {
        event.preventDefault();
        choose(filtered[activeIndex]);
      }
    } else if (event.key === 'Escape') {
      if (open) {
        event.preventDefault();
        closeMenu();
      }
    }
  };

  return (
    <div className="combo" ref={rootRef}>
      <div className="combo-control">
        <input
          ref={inputRef}
          id={id}
          className="input combo-input"
          type="text"
          value={value}
          maxLength={24}
          placeholder={placeholder ?? '未填写'}
          autoComplete="off"
          role="combobox"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-autocomplete="list"
          aria-activedescendant={
            open && activeIndex >= 0 && filtered[activeIndex]
              ? `${listId}-${activeIndex}`
              : undefined
          }
          disabled={disabled}
          onFocus={openMenu}
          onChange={(event) => {
            onValueChange(event.target.value);
            setTyped(true);
            setOpen(true);
            setActiveIndex(-1);
          }}
          onKeyDown={handleKeyDown}
        />
        <button
          type="button"
          className={`combo-toggle${open ? ' is-open' : ''}`}
          tabIndex={-1}
          disabled={disabled}
          aria-label="展开候选项"
          onClick={() => {
            if (open) closeMenu();
            else {
              openMenu();
              inputRef.current?.focus();
            }
          }}
        />
      </div>
      <FloatingMenu open={open} anchorRef={rootRef} menuRef={menuRef}>
        <ul className="dropdown-list" id={listId} role="listbox">
          {filtered.length === 0 ? (
            <li className="dropdown-empty">无匹配选项，保存后会加入下拉</li>
          ) : (
            filtered.map((option, index) => {
              const active = index === activeIndex;
              const isSelected = option === selectedValue;
              return (
                <li key={option}>
                  <button
                    type="button"
                    id={`${listId}-${index}`}
                    role="option"
                    aria-selected={isSelected}
                    className={`dropdown-option${active ? ' is-active' : ''}${
                      isSelected ? ' is-selected' : ''
                    }`}
                    tabIndex={-1}
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => choose(option)}
                  >
                    <span>{option}</span>
                    {isSelected && <CheckIcon size={13} />}
                  </button>
                </li>
              );
            })
          )}
        </ul>
      </FloatingMenu>
    </div>
  );
}
