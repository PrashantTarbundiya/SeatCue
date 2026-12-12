import { describe, it, expect } from 'vitest';
import {
  formatInrFromMinor,
  formatMinorToDecimalInput,
  parseInrToMinor,
  computeTotalMinor
} from '../money.ts';

describe('money utilities', () => {
  describe('formatInrFromMinor', () => {
    it('keeps the exact paise on large valid booking totals', () => {
      const total = 999_999_999 * 9_007_182;
      expect(formatInrFromMinor(total)).toBe('₹9,00,71,81,99,09,928.18');
    });

    it('formats zero, whole rupees, and paise using en-IN INR currency formatting', () => {
      const expectedZero = new Intl.NumberFormat('en-IN', {
        style: 'currency',
        currency: 'INR'
      }).format(0);
      const expectedWhole = new Intl.NumberFormat('en-IN', {
        style: 'currency',
        currency: 'INR'
      }).format(1500);
      const expectedPaise = new Intl.NumberFormat('en-IN', {
        style: 'currency',
        currency: 'INR'
      }).format(750.5);

      expect(formatInrFromMinor(0)).toBe(expectedZero);
      expect(formatInrFromMinor(150000)).toBe(expectedWhole);
      expect(formatInrFromMinor(75050)).toBe(expectedPaise);
    });
  });

  describe('parseInrToMinor', () => {
    it('converts decimal INR strings to exact integer paise without floating-point rounding drift', () => {
      expect(parseInrToMinor('0')).toEqual({ ok: true, value: 0 });
      expect(parseInrToMinor('0.00')).toEqual({ ok: true, value: 0 });
      expect(parseInrToMinor('750')).toEqual({ ok: true, value: 75000 });
      expect(parseInrToMinor('19.99')).toEqual({ ok: true, value: 1999 });
      expect(parseInrToMinor('1.05')).toEqual({ ok: true, value: 105 });
      expect(parseInrToMinor('10000000')).toEqual({ ok: true, value: 1_000_000_000 });
      expect(parseInrToMinor('10000000.00')).toEqual({ ok: true, value: 1_000_000_000 });
      expect(parseInrToMinor(' 750.5 ')).toEqual({ ok: true, value: 75050 });
    });

    it('rejects negative values, >2 decimal places, malformed text, and amounts above 1,000,000,000 paise', () => {
      expect(parseInrToMinor('').ok).toBe(false);
      expect(parseInrToMinor('-10').ok).toBe(false);
      expect(parseInrToMinor('1.005').ok).toBe(false);
      expect(parseInrToMinor('12.').ok).toBe(false);
      expect(parseInrToMinor('1e5').ok).toBe(false);
      expect(parseInrToMinor('abc').ok).toBe(false);
      expect(parseInrToMinor('10000000.01').ok).toBe(false);
    });
  });

  describe('formatMinorToDecimalInput', () => {
    it('formats minor integer paise back to clean decimal string without float inaccuracies', () => {
      expect(formatMinorToDecimalInput(0)).toBe('0');
      expect(formatMinorToDecimalInput(75000)).toBe('750');
      expect(formatMinorToDecimalInput(75050)).toBe('750.50');
      expect(formatMinorToDecimalInput(1999)).toBe('19.99');
      expect(formatMinorToDecimalInput(5)).toBe('0.05');
    });
  });

  describe('computeTotalMinor', () => {
    it('computes safe exact totals using BigInt and rejects safe-integer overflow', () => {
      expect(computeTotalMinor(75000, 2)).toEqual({ ok: true, value: 150000 });
      expect(computeTotalMinor(0, 50)).toEqual({ ok: true, value: 0 });
      expect(computeTotalMinor(1_000_000_000, 20_000_000).ok).toBe(false);
    });
  });
});
