import type { ReactNode } from 'react';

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

const CATEGORY_PATHS: Record<string, ReactNode> = {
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
  inductor: (
    <>
      <path d="M2 12h3M19 12h3" />
      <path d="M5 12a2 2 0 014 0a2 2 0 014 0a2 2 0 014 0" />
    </>
  ),
  crystal: (
    <>
      <rect x="8" y="6" width="8" height="12" rx="1" />
      <path d="M4.5 6v12M19.5 6v12M2 12h2.5M19.5 12H22" />
    </>
  ),
  switch: (
    <>
      <path d="M2.5 12h5M16.5 12h5M9 12l7-4" />
      <circle cx="8" cy="12" r="1.4" />
      <circle cx="16" cy="12" r="1.4" />
    </>
  ),
  battery: (
    <>
      <rect x="3" y="7" width="16" height="10" rx="1.5" />
      <path d="M21 10v4M7 12h4M9 10v4" />
    </>
  ),
  sensor: (
    <>
      <circle cx="12" cy="12" r="2" />
      <path d="M8 8a5.7 5.7 0 000 8M16 8a5.7 5.7 0 010 8M5.2 5.2a9.6 9.6 0 000 13.6M18.8 5.2a9.6 9.6 0 010 13.6" />
    </>
  ),
  module: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="1.5" />
      <path d="M7 9h4v3H7zM14 9h3M14 13h3M7 15h10" />
    </>
  ),
  fuse: (
    <>
      <rect x="5" y="8" width="14" height="8" rx="2" />
      <path d="M2 12h3M19 12h3M9 12h6" />
    </>
  ),
  antenna: (
    <>
      <path d="M12 4v12M8 16l-3.5 4.5M16 16l3.5 4.5" />
      <path d="M7 7a7 7 0 0110 0M9.4 9.6a3.7 3.7 0 015.2 0" />
    </>
  ),
  other: (
    <path d="M12 2.5l8 4.4v10.2l-8 4.4-8-4.4V6.9l8-4.4zM4 6.9l8 4.4 8-4.4M12 11.3v10.2" />
  ),
};

export function CategoryIcon({
  icon,
  category,
  size = 18,
  className,
}: IconProps & { icon?: string; category?: string | null }) {
  const key = icon ?? category ?? 'other';
  return (
    <svg {...svgProps(size, className)}>
      {CATEGORY_PATHS[key] ?? CATEGORY_PATHS.other}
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

export function SlidersIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...svgProps(size, className)}>
      <path d="M4 7h9M16.5 7H20M4 17h3.5M11 17h9" />
      <circle cx="14.8" cy="7" r="1.8" />
      <circle cx="9.3" cy="17" r="1.8" />
    </svg>
  );
}

export function UserIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...svgProps(size, className)}>
      <circle cx="12" cy="8" r="3.6" />
      <path d="M4.8 20c.6-3.7 3.4-6 7.2-6s6.6 2.3 7.2 6" />
    </svg>
  );
}

export function UsersIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...svgProps(size, className)}>
      <circle cx="9" cy="8.5" r="3.2" />
      <path d="M2.8 19.5c.5-3.2 2.9-5.2 6.2-5.2s5.7 2 6.2 5.2" />
      <path d="M15.4 5.7a3 3 0 010 5.7M17.2 14.7c2.2.4 3.7 1.9 4.1 4.5" />
    </svg>
  );
}

export function ShieldIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...svgProps(size, className)}>
      <path d="M12 3l7.2 2.8v5.3c0 4.3-2.8 7.8-7.2 9.9-4.4-2.1-7.2-5.6-7.2-9.9V5.8L12 3z" />
      <path d="M9 12.1l2.1 2.1 4-4.2" />
    </svg>
  );
}

export function KeyIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...svgProps(size, className)}>
      <circle cx="7.5" cy="15.5" r="3.7" />
      <path d="M10.1 12.9l9.4-9.4M16.2 6.8l2.6 2.6M13.4 9.6l2.2 2.2" />
    </svg>
  );
}

export function LogoutIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...svgProps(size, className)}>
      <path d="M10 4H5.6A1.6 1.6 0 004 5.6v12.8A1.6 1.6 0 005.6 20H10" />
      <path d="M15.5 8l4 4-4 4M9.5 12h10" />
    </svg>
  );
}

export function RefreshIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...svgProps(size, className)}>
      <path d="M20.5 12a8.5 8.5 0 01-14.1 6.4L4 16" />
      <path d="M3.5 12a8.5 8.5 0 0114.1-6.4L20 8" />
      <path d="M20 3.5V8h-4.5" />
      <path d="M4 20.5V16h4.5" />
    </svg>
  );
}

export function DatabaseIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...svgProps(size, className)}>
      <ellipse cx="12" cy="6" rx="7.5" ry="3" />
      <path d="M4.5 6v6c0 1.66 3.36 3 7.5 3s7.5-1.34 7.5-3V6" />
      <path d="M4.5 12v6c0 1.66 3.36 3 7.5 3s7.5-1.34 7.5-3v-6" />
    </svg>
  );
}

export function ActivityIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...svgProps(size, className)}>
      <path d="M3 12h4l2.4-6.5 4.8 13L17 12h4" />
    </svg>
  );
}

export function ClockIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...svgProps(size, className)}>
      <circle cx="12" cy="12" r="8.3" />
      <path d="M12 7.5V12l3.2 2" />
    </svg>
  );
}

export function ServerIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...svgProps(size, className)}>
      <rect x="3.5" y="4" width="17" height="7" rx="1.8" />
      <rect x="3.5" y="13" width="17" height="7" rx="1.8" />
      <circle cx="7" cy="7.5" r=".9" fill="currentColor" stroke="none" />
      <circle cx="7" cy="16.5" r=".9" fill="currentColor" stroke="none" />
      <path d="M11 7.5h5M11 16.5h5" />
    </svg>
  );
}

export function AlertIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...svgProps(size, className)}>
      <path d="M12 3.5l9 15.5H3l9-15.5z" />
      <path d="M12 9.5v4.5" />
      <circle cx="12" cy="16.8" r=".8" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function LockIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...svgProps(size, className)}>
      <rect x="5" y="10.5" width="14" height="9.5" rx="2" />
      <path d="M8.2 10.5V7.6a3.8 3.8 0 017.6 0v2.9" />
      <circle cx="12" cy="15.2" r="1.1" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function UploadIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...svgProps(size, className)}>
      <path d="M12 15.5V4M7.5 8.5L12 4l4.5 4.5M4 20h16" />
    </svg>
  );
}

export function BookIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...svgProps(size, className)}>
      <path d="M4 5.2c2.7-.8 5.4-.5 8 1 2.6-1.5 5.3-1.8 8-1v13c-2.7-.8-5.4-.5-8 1-2.6-1.5-5.3-1.8-8-1v-13z" />
      <path d="M12 6.2v13" />
    </svg>
  );
}

export function GithubIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...svgProps(size, className)}>
      <path
        d="M12 .5C5.73.5.5 5.73.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.55 0-.27-.01-1.17-.02-2.12-3.2.7-3.88-1.36-3.88-1.36-.52-1.33-1.28-1.68-1.28-1.68-1.04-.71.08-.7.08-.7 1.15.08 1.76 1.18 1.76 1.18 1.02 1.75 2.68 1.25 3.33.96.1-.74.4-1.25.72-1.54-2.55-.29-5.24-1.28-5.24-5.68 0-1.25.45-2.28 1.18-3.08-.12-.29-.51-1.46.11-3.05 0 0 .96-.31 3.15 1.18a10.9 10.9 0 015.74 0c2.19-1.49 3.15-1.18 3.15-1.18.62 1.59.23 2.76.11 3.05.73.8 1.18 1.83 1.18 3.08 0 4.41-2.69 5.39-5.25 5.67.41.35.77 1.05.77 2.12 0 1.53-.01 2.76-.01 3.14 0 .3.21.67.8.55A11.51 11.51 0 0023.5 12C23.5 5.73 18.27.5 12 .5z"
        fill="currentColor"
        stroke="none"
      />
    </svg>
  );
}
