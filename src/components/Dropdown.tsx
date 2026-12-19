import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { CheckIcon } from './Icons';
import { FloatingMenu } from './FloatingMenu';

export interface DropdownOption {
  value: string;
  label: string;
}

interface DropdownProps {
  id?: string;
  value: string;
  options: DropdownOption[];
  ariaLabel?: string;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  onChange: (value: string) => void;
}

/** 全局统一的单选下拉框：按钮触发器 + 浮层菜单，支持键盘操作。 */
export function Dropdown({
  id,
  value,
  options,
  ariaLabel,
  placeholder = '请选择',
  disabled = false,
  className = '',
  onChange,
}: DropdownProps) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const listId = useId();

  const selectedIndex = useMemo(
    () => options.findIndex((option) => option.value === value),
    [options, value],
  );
  const selected = selectedIndex >= 0 ? options[selectedIndex] : null;

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (rootRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
      setActiveIndex(-1);
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [open]);

  useEffect(() => {
    if (disabled) {
      setOpen(false);
      setActiveIndex(-1);
    }
  }, [disabled]);

  const openMenu = (preferredIndex = selectedIndex) => {
    if (disabled) return;
    setOpen(true);
    setActiveIndex(preferredIndex >= 0 ? preferredIndex : options.length > 0 ? 0 : -1);
  };

  const closeMenu = () => {
    setOpen(false);
    setActiveIndex(-1);
  };

  const choose = (option: DropdownOption) => {
    onChange(option.value);
    closeMenu();
  };

  const handleTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!open) openMenu();
      else setActiveIndex((index) => (options.length === 0 ? -1 : (index + 1) % options.length));
    } else if (event.key === 'ArrowUp') {
      if (!open) {
        event.preventDefault();
        openMenu();
        return;
      }
      event.preventDefault();
      setActiveIndex((index) =>
        options.length === 0 ? -1 : (index - 1 + options.length) % options.length,
      );
    } else if (event.key === 'Enter' || event.key === ' ') {
      if (open) {
        event.preventDefault();
        const option = options[activeIndex];
        if (option) {
          choose(option);
        } else {
          closeMenu();
        }
      }
    } else if (event.key === 'Escape' && open) {
      event.preventDefault();
      closeMenu();
    }
  };

  return (
    <div className={`dropdown${className ? ` ${className}` : ''}`} ref={rootRef}>
      <button
        type="button"
        id={id}
        className={`dropdown-trigger${open ? ' is-open' : ''}`}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={ariaLabel}
        onClick={() => {
          if (open) closeMenu();
          else openMenu();
        }}
        onKeyDown={handleTriggerKeyDown}
      >
        <span className={`dropdown-value${selected ? '' : ' is-placeholder'}`}>
          {selected?.label ?? placeholder}
        </span>
      </button>
      <FloatingMenu open={open} anchorRef={rootRef} menuRef={menuRef}>
        <ul className="dropdown-list" id={listId} role="listbox" aria-label={ariaLabel}>
          {options.map((option, index) => {
            const active = index === activeIndex;
            const isSelected = option.value === value;
            return (
              <li key={option.value}>
                <button
                  type="button"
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
                  <span>{option.label}</span>
                  {isSelected && <CheckIcon size={13} />}
                </button>
              </li>
            );
          })}
        </ul>
      </FloatingMenu>
    </div>
  );
}
