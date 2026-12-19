import { useLayoutEffect, useState } from 'react';
import type { CSSProperties, ReactNode, RefObject } from 'react';
import { createPortal } from 'react-dom';

interface FloatingMenuProps {
  open: boolean;
  anchorRef: RefObject<HTMLElement | null>;
  menuRef?: RefObject<HTMLDivElement | null>;
  className?: string;
  maxHeight?: number;
  minWidth?: number;
  children: ReactNode;
}

/**
 * 下拉浮层：渲染到 body 并使用 fixed 定位，避免被表单滚动容器或弹窗裁切。
 * 会在打开、窗口缩放与任意滚动时重新计算位置；空间不足时自动向上展开。
 */
export function FloatingMenu({
  open,
  anchorRef,
  menuRef,
  className = '',
  maxHeight = 240,
  minWidth,
  children,
}: FloatingMenuProps) {
  const [style, setStyle] = useState<CSSProperties>({});

  useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      const anchor = anchorRef.current;
      if (!anchor) return;
      const rect = anchor.getBoundingClientRect();
      const viewportH = window.innerHeight;
      const viewportW = window.innerWidth;
      const gap = 4;
      const spaceBelow = viewportH - rect.bottom - gap - 8;
      const spaceAbove = rect.top - gap - 8;
      const openAbove = spaceBelow < 170 && spaceAbove > spaceBelow;
      const height = Math.min(maxHeight, Math.max(120, openAbove ? spaceAbove : spaceBelow));
      const width = Math.min(
        Math.max(rect.width, minWidth ?? 0),
        Math.max(120, viewportW - 16),
      );
      const left = Math.min(Math.max(8, rect.left), Math.max(8, viewportW - width - 8));
      setStyle(
        openAbove
          ? {
              position: 'fixed',
              left,
              width,
              bottom: Math.max(8, viewportH - rect.top + gap),
              maxHeight: height,
            }
          : {
              position: 'fixed',
              left,
              width,
              top: rect.bottom + gap,
              maxHeight: height,
            },
      );
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [open, anchorRef, maxHeight, minWidth]);

  if (!open) return null;

  return createPortal(
    <div ref={menuRef} className={`dropdown-menu${className ? ` ${className}` : ''}`} style={style}>
      {children}
    </div>,
    document.body,
  );
}
