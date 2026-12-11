/**
 * Converts PostgreSQL integer or bigint values (returned as string for bigint)
 * to a validated JavaScript safe integer.
 */
export function parseSafeDbInt(value: string | number, fieldName: string): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isSafeInteger(num)) {
    throw new Error(`Database field "${fieldName}" (${String(value)}) exceeds safe integer range.`);
  }
  return num;
}
