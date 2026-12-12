CREATE TABLE payment_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  event_id uuid NOT NULL,
  tickets integer NOT NULL,
  unit_price_minor bigint NOT NULL,
  amount_minor bigint NOT NULL,
  currency text NOT NULL DEFAULT 'INR',
  razorpay_order_id text NOT NULL,
  razorpay_payment_id text NULL,
  razorpay_signature text NULL,
  status text NOT NULL DEFAULT 'created',
  booking_id uuid NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  paid_at timestamptz NULL,
  CONSTRAINT payment_orders_user_id_fkey FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT payment_orders_event_id_fkey FOREIGN KEY (event_id) REFERENCES events (id) ON DELETE RESTRICT,
  CONSTRAINT payment_orders_booking_id_fkey FOREIGN KEY (booking_id) REFERENCES bookings (id) ON DELETE RESTRICT,
  CONSTRAINT payment_orders_tickets_check CHECK (tickets > 0),
  CONSTRAINT payment_orders_unit_price_minor_check CHECK (unit_price_minor >= 0),
  CONSTRAINT payment_orders_amount_minor_check CHECK (
    amount_minor > 0 AND amount_minor = unit_price_minor * tickets
  ),
  CONSTRAINT payment_orders_currency_check CHECK (currency = 'INR'),
  CONSTRAINT payment_orders_razorpay_order_id_unique UNIQUE (razorpay_order_id),
  CONSTRAINT payment_orders_razorpay_payment_id_unique UNIQUE (razorpay_payment_id),
  CONSTRAINT payment_orders_booking_id_unique UNIQUE (booking_id),
  CONSTRAINT payment_orders_status_check CHECK (
    status IN ('created', 'paid', 'failed', 'refund_required')
  )
);

CREATE INDEX payment_orders_user_id_created_at_idx ON payment_orders (user_id, created_at DESC);
CREATE INDEX payment_orders_event_id_idx ON payment_orders (event_id);
