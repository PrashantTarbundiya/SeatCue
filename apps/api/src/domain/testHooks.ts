import type { PoolClient } from 'pg';

export interface TestHooks {
  beforeSecondWrite?: (flow: 'book' | 'cancel', client: PoolClient) => Promise<void> | void;
  beforeEventInsert?: () => Promise<void> | void;
  beforeEventUpdate?: () => Promise<void> | void;
}
