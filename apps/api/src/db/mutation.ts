import type { Pool, PoolClient } from 'pg';
import { AppError, validationError } from '../domain/errors.js';
import { withTransaction } from './pool.js';

export interface MutationKey {
  userId: string;
  key?: string;
}

// Insert and response share the business transaction. Concurrent duplicates wait
// on the unique index and see either the committed receipt or a rolled-back slot.
export function runMutation<T>(
  pool: Pool, identity: MutationKey | undefined, operation: string,
  perform: (client: PoolClient) => Promise<T>
): Promise<T> {
  if (identity?.key === undefined) return withTransaction(pool, perform);
  const { userId, key } = identity;
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(key)) {
    throw validationError('Invalid Idempotency-Key header.');
  }
  return withTransaction(pool, async client => {
    const claim = await client.query(
      `INSERT INTO mutation_receipts(user_id, request_key, operation) VALUES ($1,$2,$3)
       ON CONFLICT DO NOTHING`, [userId, key, operation]
    );
    if (!claim.rowCount) {
      const result = await client.query<{ operation: string; response: T }>(
        'SELECT operation, response FROM mutation_receipts WHERE user_id=$1 AND request_key=$2',
        [userId, key]
      );
      const previous = result.rows[0];
      if (!previous || previous.operation !== operation) {
        throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'This request key was used for another operation.');
      }
      return previous.response;
    }
    const response = await perform(client);
    await client.query(
      'UPDATE mutation_receipts SET response=$3 WHERE user_id=$1 AND request_key=$2',
      [userId, key, response]
    );
    return response;
  });
}
