CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  password_hash text NOT NULL,
  role text NOT NULL DEFAULT 'user',
  CONSTRAINT users_email_unique UNIQUE (email),
  CONSTRAINT users_email_nonblank CHECK (btrim(email) <> '' AND email = lower(btrim(email))),
  CONSTRAINT users_password_hash_nonblank CHECK (btrim(password_hash) <> ''),
  CONSTRAINT users_role_check CHECK (role IN ('user', 'admin'))
);

CREATE TABLE events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL,
  name text NOT NULL,
  venue text NOT NULL,
  category text NOT NULL,
  starts_at timestamptz NOT NULL,
  ticket_price_minor bigint NOT NULL,
  capacity integer NOT NULL,
  seats_available integer NOT NULL,
  CONSTRAINT events_code_unique UNIQUE (code),
  CONSTRAINT events_code_normalized CHECK (btrim(code) <> '' AND code = upper(btrim(code))),
  CONSTRAINT events_name_nonblank CHECK (btrim(name) <> ''),
  CONSTRAINT events_venue_nonblank CHECK (btrim(venue) <> ''),
  CONSTRAINT events_category_check CHECK (
    category IN ('concert', 'conference', 'sports', 'theatre', 'other')
  ),
  CONSTRAINT events_ticket_price_minor_check CHECK (ticket_price_minor >= 0),
  CONSTRAINT events_capacity_check CHECK (capacity >= 0),
  CONSTRAINT events_seats_available_check CHECK (
    seats_available >= 0 AND seats_available <= capacity
  )
);

CREATE INDEX events_starts_at_id_idx ON events (starts_at ASC, id ASC);

CREATE TABLE bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  event_id uuid NOT NULL,
  tickets integer NOT NULL,
  unit_price_minor bigint NOT NULL,
  total_price_minor bigint NOT NULL,
  booked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  status text NOT NULL DEFAULT 'confirmed',
  cancelled_at timestamptz NULL,
  CONSTRAINT bookings_user_id_fkey FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT bookings_event_id_fkey FOREIGN KEY (event_id) REFERENCES events (id) ON DELETE RESTRICT,
  CONSTRAINT bookings_tickets_check CHECK (tickets > 0),
  CONSTRAINT bookings_unit_price_minor_check CHECK (unit_price_minor >= 0),
  CONSTRAINT bookings_total_price_minor_check CHECK (
    total_price_minor >= 0 AND total_price_minor = unit_price_minor * tickets
  ),
  CONSTRAINT bookings_status_check CHECK (status IN ('confirmed', 'cancelled')),
  CONSTRAINT bookings_cancelled_at_status_check CHECK (
    (status = 'confirmed' AND cancelled_at IS NULL)
    OR (status = 'cancelled' AND cancelled_at IS NOT NULL)
  )
);

CREATE INDEX bookings_user_id_booked_at_id_idx ON bookings (user_id, booked_at DESC, id DESC);
CREATE INDEX bookings_event_id_idx ON bookings (event_id);
