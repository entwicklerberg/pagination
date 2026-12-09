import type { ReactNode } from 'react';

/** Ключи заменяемых иконок. */
export type IconKey = 'first' | 'last' | 'prev' | 'next' | 'prevStep' | 'nextStep' | 'dots';

function Svg({ children }: { children: ReactNode }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

/** Встроенные SVG-иконки: без зависимостей, цвет берут из `currentColor`, скрыты от скринридера. */
export const defaultIcons: Record<IconKey, ReactNode> = {
  first: (
    <Svg>
      <path d="M4 3v10M12 3L6 8l6 5" />
    </Svg>
  ),
  last: (
    <Svg>
      <path d="M12 3v10M4 3l6 5-6 5" />
    </Svg>
  ),
  prev: (
    <Svg>
      <path d="M10 3L5 8l5 5" />
    </Svg>
  ),
  next: (
    <Svg>
      <path d="M6 3l5 5-5 5" />
    </Svg>
  ),
  prevStep: (
    <Svg>
      <path d="M8 3L3 8l5 5M13 3L8 8l5 5" />
    </Svg>
  ),
  nextStep: (
    <Svg>
      <path d="M3 3l5 5-5 5M8 3l5 5-5 5" />
    </Svg>
  ),
  dots: (
    <Svg>
      <path d="M3 8h.01M8 8h.01M13 8h.01" />
    </Svg>
  ),
};
