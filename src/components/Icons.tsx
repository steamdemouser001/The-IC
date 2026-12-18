import type { ReactNode } from 'react';
import type { Category } from '../types';

interface IconProps {
  size?: number;
  className?: string;
}

function svgProps(size = 16, className?: string) {
  return {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    className,
    'aria-hidden': true,
    focusable: false as const,
  };
}

const CATEGORY_PATHS: Record<Category, ReactNode> = {
  resistor: (
    <path d="M2 12h3.3l1.5-4.4 2.7 8.8 2.7-8.8 2.7 8.8 1.5-4.4H22" />
  ),
  capacitor: (
    <path d="M2 12h6.3M15.7 12H22M8.8 5.5v13M15.2 5.5v13" />
  ),
  diode: (
    <path d="M2 12h4.6M6.6 6.6l8.4 5.4-8.4 5.4zM15 5.6v12.8M15 12h7" />
  ),
  transistor: (
    <path d="M3 12h5M8 6v12M8 9.4l4.4-3H17M8 14.6l4.4 3H17" />
  ),
  led: (
    <>
      <path d="M2 13.5h3.2M5.2 8.8l6.4 4.7-6.4 4.7zM11.6 8.2v10.6M11.6 13.5h4.4" />
      <path d="M15.5 6.5l2.6-2M17.3 9.4l2.7-2" />
    </>
  ),
  ferrite: (
    <>
      <circle cx="12" cy="12" r="4.6" />
      <path d="M2 12h5.4M16.6 12H22M9.5 9.2c1.7 1.5 1.7 4.1 0 5.6" />
    </>
  ),
  ic: (
    <>
      <rect x="6.5" y="6.5" width="11" height="11" rx="1.2" />
      <path d="M9.5 2.5v4M14.5 2.5v4M9.5 17.5v4M14.5 17.5v4M2.5 9.5h4M2.5 14.5h4M17.5 9.5h4M17.5 14.5h4" />
      <circle cx="10" cy="10" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  connector: (
    <>
      <rect x="4" y="6.5" width="16" height="11" rx="1.5" />
      <path d="M8 3.5v3.2M12 3.5v3.2M16 3.5v3.2M8 17.3v3.2M12 17.3v3.2M16 17.3v3.2" />
    </>
  ),
  other: (
    <path d="M12 2.5l8 4.4v10.2l-8 4.4-8-4.4V6.9l8-4.4zM4 6.9l8 4.4 8-4.4M12 11.3v10.2" />
  ),
};

export function CategoryIcon({
  category,
  size = 18,
  className,
}: IconProps & { category: Category | null | undefined }) {
  return (
    <svg {...svgProps(size, className)}>
      {CATEGORY_PATHS[category ?? 'other']}
    </svg>
  );
}

export function BrandMark({ size = 16, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden
      focusable={false}
    >
      <g fill="currentColor">
        <rect x="2.5" y="2.5" width="5.4" height="5.4" rx="1.2" />
        <rect x="9.3" y="2.5" width="5.4" height="5.4" rx="1.2" opacity="0.32" />
        <rect x="16.1" y="2.5" width="5.4" height="5.4" rx="1.2" />
        <rect x="2.5" y="9.3" width="5.4" height="5.4" rx="1.2" opacity="0.32" />
        <rect x="9.3" y="9.3" width="5.4" height="5.4" rx="1.2" />
        <rect x="16.1" y="9.3" width="5.4" height="5.4" rx="1.2" opacity="0.32" />
        <rect x="2.5" y="16.1" width="5.4" height="5.4" rx="1.2" />
        <rect x="9.3" y="16.1" width="5.4" height="5.4" rx="1.2" opacity="0.32" />
        <rect x="16.1" y="16.1" width="5.4" height="5.4" rx="1.2" />
      </g>
    </svg>
  );
}

export function SearchIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...svgProps(size, className)}>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M16 16l4.5 4.5" />
    </svg>
  );
}

export function PlusIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...svgProps(size, className)}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function MinusIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...svgProps(size, className)}>
      <path d="M5 12h14" />
    </svg>
  );
}

export function FitIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...svgProps(size, className)}>
      <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />
    </svg>
  );
}

export function CloseIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...svgProps(size, className)}>
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

export function EditIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...svgProps(size, className)}>
      <path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" />
    </svg>
  );
}

export function CopyIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...svgProps(size, className)}>
      <rect x="8" y="8" width="12" height="12" rx="2" />
      <path d="M16 8V6a2 2 0 00-2-2H6a2 2 0 00-2 2v8a2 2 0 002 2h2" />
    </svg>
  );
}

export function MoveIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...svgProps(size, className)}>
      <path d="M4 12h14M13 7l5 5-5 5M20 5v14" />
    </svg>
  );
}

export function TrashIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...svgProps(size, className)}>
      <path d="M4 7h16M9 7V4.5h6V7M6.5 7l.8 12.5h9.4L17.5 7M10 11v5M14 11v5" />
    </svg>
  );
}

export function DownloadIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...svgProps(size, className)}>
      <path d="M12 3v12M7.5 10.5L12 15l4.5-4.5M4 20h16" />
    </svg>
  );
}

export function PanelIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...svgProps(size, className)}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M9.5 4v16" />
    </svg>
  );
}

export function ChevronDownIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...svgProps(size, className)}>
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

export function ChevronUpIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...svgProps(size, className)}>
      <path d="M6 15l6-6 6 6" />
    </svg>
  );
}

export function UndoIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...svgProps(size, className)}>
      <path d="M9 14l-5-5 5-5" />
      <path d="M4 9h10.5A5.5 5.5 0 0120 14.5v.5a5 5 0 01-5 5h-4" />
    </svg>
  );
}

export function RedoIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...svgProps(size, className)}>
      <path d="M15 14l5-5-5-5" />
      <path d="M20 9H9.5A5.5 5.5 0 004 14.5v.5a5 5 0 005 5h4" />
    </svg>
  );
}

export function CheckIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...svgProps(size, className)}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

export function SetsIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...svgProps(size, className)}>
      <path d="M12 3l9 4.8-9 4.8-9-4.8L12 3zM3 12l9 4.8 9-4.8M3 16.4l9 4.8 9-4.8" />
    </svg>
  );
}

export function EnterIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...svgProps(size, className)}>
      <path d="M20 4v7a4 4 0 01-4 4H5M9.5 10.5L5 15l4.5 4.5" />
    </svg>
  );
}
