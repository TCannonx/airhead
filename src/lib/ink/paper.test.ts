import { expect, test } from 'vitest';
import { contrastRatio } from './contrast';
import { INK_COLORS, PAPER } from './paper';

test('contrastRatio matches WCAG for black on white', () => {
  expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 0);
});
test.each(INK_COLORS)('ink %s (%s) is at least 4.5:1 on the paper', (hex) => {
  expect(contrastRatio(hex, PAPER)).toBeGreaterThanOrEqual(4.5);
});
test.each(['#2563eb', '#dc2626', '#15803d', '#111827'])(
  'legacy stroke colour %s stays readable (>= 4.5:1) on the paper',
  (hex) => expect(contrastRatio(hex, PAPER)).toBeGreaterThanOrEqual(4.5),
);
