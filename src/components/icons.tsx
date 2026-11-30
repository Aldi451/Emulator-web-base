/**
 * icons.tsx — minimal inline icon set (24px grid, stroke-based).
 * Hand-drawn paths; no external icon font/dependency.
 */

import type { SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function base({ size = 20, ...props }: IconProps): SVGProps<SVGSVGElement> {
  return {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
    ...props,
  };
}

export const IconLibrary = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="12" cy="12" r="9" />
    <circle cx="12" cy="12" r="2.6" />
    <path d="M12 2.6v3.4M12 18v3.4M2.6 12H6M18 12h3.4" opacity="0.7" />
  </svg>
);

export const IconPlay = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M8 5.5v13l11-6.5-11-6.5z" fill="currentColor" stroke="none" />
  </svg>
);

export const IconPause = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M9 5v14M15 5v14" strokeWidth="2.6" />
  </svg>
);

export const IconGamepad = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M7.5 8h9a5 5 0 0 1 4.9 5.9l-.4 2.7a3.4 3.4 0 0 1-6 1.5l-.8-1.1H9.8l-.8 1.1a3.4 3.4 0 0 1-6-1.5l-.4-2.7A5 5 0 0 1 7.5 8z" />
    <path d="M8.2 11v3M6.7 12.5h3M14.8 11.2h.01M17 13.6h.01" strokeWidth="2" />
  </svg>
);

export const IconChip = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="6" y="6" width="12" height="12" rx="2" />
    <path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3" />
  </svg>
);

export const IconSearch = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="11" cy="11" r="6.5" />
    <path d="m20 20-4.8-4.8" />
  </svg>
);

export const IconSettings = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="12" cy="12" r="3.2" />
    <path d="M12 2.5l1.2 2.6 2.8.5 2 2.3-1.2 2.5 1.2 2.5-2 2.3-2.8.5L12 21.5l-1.2-2.6-2.8-.5-2-2.3 1.2-2.5-1.2-2.5 2-2.3 2.8-.5L12 2.5z" opacity="0.9" />
  </svg>
);

export const IconFile = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M7 3h7l4 4v14H7z" />
    <path d="M14 3v4h4" opacity="0.8" />
  </svg>
);

export const IconFolder = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M3.5 7a2 2 0 0 1 2-2h4l2 2.2h7a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V7z" />
  </svg>
);

export const IconDownload = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M12 3v12" />
    <path d="m7.5 11 4.5 4.5L16.5 11" />
    <path d="M4 20h16" opacity="0.8" />
  </svg>
);

export const IconTrash = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M4.5 6.5h15M9.5 6V4h5v2M6.5 6.5l1 13.5h9l1-13.5" />
  </svg>
);

export const IconCamera = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M4 8.5h3l1.6-2.4h6.8L17 8.5h3V19H4z" />
    <circle cx="12" cy="13.4" r="3.6" />
  </svg>
);

export const IconSave = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M5 4h11l3 3v13H5z" />
    <path d="M8.5 4v5h7V4M8.5 20v-6.5h7V20" opacity="0.85" />
  </svg>
);

export const IconLoad = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M12 3v12" />
    <path d="m7.5 8 4.5-4.5L16.5 8" />
    <path d="M5 13v7h14v-7" opacity="0.9" />
  </svg>
);

export const IconTerminal = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <path d="m7 10 3 2.5L7 15M12.5 15h4.5" />
  </svg>
);

export const IconRefresh = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M20 5v6h-6" />
    <path d="M20 11a8 8 0 1 0 .4 5.4" />
  </svg>
);

export const IconFullscreen = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
  </svg>
);

export const IconInfo = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v5.5" strokeWidth="2" />
    <path d="M12 7.6h.01" strokeWidth="2.4" />
  </svg>
);

export const IconDisc = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="12" cy="12" r="9" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);

export const IconX = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M6 6l12 12M18 6L6 18" strokeWidth="2.2" />
  </svg>
);

export const IconCheck = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="m5 12.5 4.5 4.5L19 7.5" strokeWidth="2.2" />
  </svg>
);

export const IconChevron = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="m9 6 6 6-6 6" />
  </svg>
);

export const IconCopy = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="8.5" y="8.5" width="11" height="11" rx="1.6" />
    <path d="M5.5 15.5v-11h11" opacity="0.85" />
  </svg>
);

export const IconUpload = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M12 20V8" />
    <path d="m7.5 12.5 4.5-4.5 4.5 4.5" />
    <path d="M4 4h16" opacity="0.8" />
  </svg>
);

export const IconDatabase = (p: IconProps) => (
  <svg {...base(p)}>
    <ellipse cx="12" cy="6.2" rx="7.5" ry="3" />
    <path d="M4.5 6.2v11.6c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3V6.2" />
    <path d="M4.5 12c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3" opacity="0.8" />
  </svg>
);

export const IconVolume = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M4 10v4h3.5L12 18V6l-4.5 4H4z" fill="currentColor" stroke="none" />
    <path d="M15.5 9.5a4 4 0 0 1 0 5M18.2 7.2a8 8 0 0 1 0 9.6" />
  </svg>
);

export const IconKeyboard = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="2.5" y="7" width="19" height="10" rx="2" />
    <path d="M6.5 10.5h.01M10 10.5h.01M13.5 10.5h.01M17 10.5h.01M6.5 13.5h.01M17 13.5h.01M9.5 13.5h5" strokeWidth="1.6" />
  </svg>
);

export const IconMonitor = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="3" y="4.5" width="18" height="12" rx="2" />
    <path d="M9 20.5h6M12 16.5v4" />
  </svg>
);

export const IconCpu = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="7" y="7" width="10" height="10" rx="1.6" />
    <path d="M10 3.5v2.5M14 3.5v2.5M10 18v2.5M14 18v2.5M3.5 10H6M3.5 14H6M18 10h2.5M18 14h2.5" />
  </svg>
);
