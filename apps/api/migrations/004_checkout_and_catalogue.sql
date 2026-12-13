-- Expired orders retain their gateway reference for late payment reconciliation.
ALTER TABLE payment_orders
  DROP CONSTRAINT payment_orders_event_id_fkey,
  ALTER COLUMN event_id DROP NOT NULL,
  ADD CONSTRAINT payment_orders_event_id_fkey FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE SET NULL,
  DROP CONSTRAINT payment_orders_status_check,
  ADD CONSTRAINT payment_orders_status_check CHECK (status IN ('created','paid','failed','refund_required','refunded'));

UPDATE payment_orders p SET status = 'refund_required'
FROM bookings b WHERE p.booking_id = b.id AND b.status = 'cancelled' AND p.status = 'paid';

CREATE INDEX payment_open_event_idx ON payment_orders (event_id, created_at) WHERE status = 'created';
CREATE INDEX payment_refund_queue_idx ON payment_orders (created_at, id) WHERE status = 'refund_required';
CREATE INDEX events_category_start_idx ON events (lower(category), starts_at, id);
CREATE INDEX bookings_event_time_idx ON bookings (event_id, booked_at DESC, id DESC);
CREATE INDEX bookings_status_time_idx ON bookings (status, booked_at DESC, id DESC);

CREATE TABLE mutation_receipts (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  request_key text NOT NULL,
  operation text NOT NULL,
  response jsonb,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (user_id, request_key)
);
CREATE INDEX mutation_receipts_age_idx ON mutation_receipts (created_at);
