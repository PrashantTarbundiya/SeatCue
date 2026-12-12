export const MAX_TICKET_PRICE_MINOR = 1_000_000_000;

const INR_CURRENCY_FORMATTER = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR'
});

export type ParseResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

/**
 * Formats integer paise using en-IN INR currency formatting.
 */
export function formatInrFromMinor(minor: number): string {
  if (!Number.isSafeInteger(minor) || minor < 0) {
    return INR_CURRENCY_FORMATTER.format(0);
  }
  // Format the two paise digits separately to avoid rounding large receipts.
  const paise = String(minor % 100).padStart(2, '0');
  return INR_CURRENCY_FORMATTER.formatToParts(Math.floor(minor / 100))
    .map((part) => part.type === 'fraction' ? paise : part.value)
    .join('');
}

/**
 * Parses a decimal INR string into integer paise using exact string/BigInt math
 * so binary floating-point rounding never shifts prices.
 */
export function parseInrToMinor(raw: string): ParseResult<number> {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: false, error: 'Enter a price in INR.' };
  }

  if (trimmed.startsWith('-')) {
    return { ok: false, error: 'Price cannot be negative.' };
  }

  if (!/^\d+(?:\.\d+)?$/.test(trimmed)) {
    return {
      ok: false,
      error: 'Enter a valid non-negative INR amount (for example 750 or 750.50).'
    };
  }

  const [wholePart = '0', fracPart = ''] = trimmed.split('.');
  if (fracPart.length > 2) {
    return { ok: false, error: 'Enter at most 2 decimal places (paise).' };
  }

  const paise = BigInt(wholePart) * 100n + BigInt(fracPart.padEnd(2, '0'));
  if (paise > BigInt(MAX_TICKET_PRICE_MINOR)) {
    return {
      ok: false,
      error: 'Price cannot exceed ₹1,00,00,000.00 (1,000,000,000 paise).'
    };
  }

  return { ok: true, value: Number(paise) };
}

/**
 * Converts stored integer paise back to an editable decimal INR input string.
 */
export function formatMinorToDecimalInput(minor: number): string {
  if (!Number.isSafeInteger(minor) || minor < 0) {
    return '0';
  }
  const whole = Math.floor(minor / 100);
  const paise = minor % 100;
  if (paise === 0) {
    return String(whole);
  }
  return `${whole}.${String(paise).padStart(2, '0')}`;
}

/**
 * Multiplies unit price (paise) by ticket count using BigInt and rejects
 * totals that exceed JavaScript's safe integer range.
 */
export function computeTotalMinor(unitPriceMinor: number, tickets: number): ParseResult<number> {
  if (
    !Number.isSafeInteger(unitPriceMinor) ||
    unitPriceMinor < 0 ||
    !Number.isSafeInteger(tickets) ||
    tickets < 0
  ) {
    return { ok: false, error: 'Invalid price or quantity.' };
  }

  const total = BigInt(unitPriceMinor) * BigInt(tickets);
  if (total > BigInt(Number.MAX_SAFE_INTEGER)) {
    return { ok: false, error: 'Estimated total exceeds the maximum supported INR amount.' };
  }

  return { ok: true, value: Number(total) };
}
