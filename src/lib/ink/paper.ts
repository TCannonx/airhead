/**
 * Handwriting is drawn on light paper in every theme (Task 19.1): ink colours
 * are data stored with each stroke, so the page must not follow the theme.
 */
export const PAPER = '#fdfcf7';
export const PAPER_DOT = '#d9d6cc';

/** The default ink: also the colour of text boxes. */
export const INK_BLACK = '#111827';

export const INK_COLORS: readonly [hex: string, name: string][] = [
  [INK_BLACK, 'Black'],
  ['#2563eb', 'Blue'],
  ['#dc2626', 'Red'],
  ['#15803d', 'Green'],
];

export const HIGHLIGHTER = { color: '#facc15', width: 18, opacity: 0.35 };

/** Inline style for the page element: paper with a faint dot grid. */
export const PAPER_STYLE = {
  backgroundColor: PAPER,
  backgroundImage: `radial-gradient(${PAPER_DOT} 1px, transparent 1px)`,
  backgroundSize: '24px 24px',
} as const;
