import { useEffect, useState } from 'react';
import type { RefundItem } from '../../api/client.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { ui } from '../../components/ui.ts';
import { formatInrFromMinor } from '../../lib/money.ts';

type QueueState =
  | { status: 'loading' | 'error' }
  | { status: 'ready'; items: RefundItem[] };

export function RefundQueue() {
  const { api } = useAuth();
  const [state, setState] = useState<QueueState>({ status: 'loading' });
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setState({ status: 'loading' });
    void api.getRefunds({ signal }).then(items => {
      if (!signal.aborted) setState({ status: 'ready', items });
    }).catch(() => {
      if (!signal.aborted) setState({ status: 'error' });
    });
    return () => controller.abort();
  }, [api, revision]);

  return (
    <section aria-label="Pending refunds" className={`${ui.card} space-y-3 p-4`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className={ui.itemTitle}>Pending refunds</h2>
        <button type="button" className={ui.secondary} disabled={state.status === 'loading'}
          onClick={() => setRevision(n => n + 1)}>Refresh refunds</button>
      </div>
      <p className="text-sm text-muted">
        Check the payment in Razorpay before issuing a full refund. Confirmed refunds leave this list automatically on refresh.
      </p>
      {state.status === 'loading' && <p role="status">Loading refunds…</p>}
      {state.status === 'error' && <p role="alert">Could not load refunds. Please retry.</p>}
      {state.status === 'ready' && (state.items.length ? (
        <ul className="divide-y divide-rule">
          {state.items.map(item => (
            <li key={item.paymentId} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0 wrap-anywhere">
                <strong>{item.paymentId}</strong>
                <p className="text-sm text-muted">{item.bookingId ? `Cancelled booking ${item.bookingId}` : 'No tickets allocated'}</p>
              </div>
              <strong className="tabular-nums">{formatInrFromMinor(Number(item.amountMinor))}</strong>
            </li>
          ))}
        </ul>
      ) : <p>No refunds pending.</p>)}
      {state.status === 'ready' && state.items.length === 100 && <p>Showing the oldest 100 payments.</p>}
    </section>
  );
}
