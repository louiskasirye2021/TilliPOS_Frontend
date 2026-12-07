-- 003 Tables, business days, orders, payments and till sync.
--
-- Orders, lines and payments are created on the till (often offline) with
-- UUID v7 ids made on the device, then pushed. Each push carries operations
-- with their own id; sync_ops remembers them so a resend never doubles a sale.

CREATE TABLE dining_tables (
  id            uuid PRIMARY KEY,
  business_id   uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  branch_id     uuid NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  name          text NOT NULL,                  -- "6", "Terrace 2", "Room 104"
  area          text,                           -- Terrace, Inside, VIP…
  colour        text,                           -- for number + colour schemes
  seats         int,
  sort          int NOT NULL DEFAULT 0,
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (branch_id, name, colour)
);
CREATE INDEX dining_tables_business ON dining_tables(business_id);

CREATE TABLE business_days (
  id              uuid PRIMARY KEY,
  business_id     uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  branch_id       uuid NOT NULL REFERENCES branches(id),
  day             date NOT NULL,
  status          text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  opened_at       timestamptz NOT NULL DEFAULT now(),
  opened_by       uuid NOT NULL REFERENCES users(id),
  starting_float  bigint NOT NULL CHECK (starting_float >= 0),
  closed_at       timestamptz,
  closed_by       uuid REFERENCES users(id),
  expected_cash   bigint,
  counted_cash    bigint,
  close_note      text,
  UNIQUE (branch_id, day)
);
-- Only one open day per branch.
CREATE UNIQUE INDEX business_days_one_open ON business_days(branch_id) WHERE status = 'open';

CREATE TABLE orders (
  id              uuid PRIMARY KEY,                -- made on the till
  business_id     uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  branch_id       uuid NOT NULL REFERENCES branches(id),
  day_id          uuid NOT NULL REFERENCES business_days(id),
  device_id       uuid REFERENCES devices(id),
  table_id        uuid REFERENCES dining_tables(id),
  table_label     text,                            -- as shown when opened ("6 Yellow", "Takeaway")
  waiter_id       uuid NOT NULL REFERENCES users(id),
  receipt_no      text NOT NULL,                   -- B1-T2-0042, made on the till
  status          text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'paid', 'credit', 'void')),
  customer_name   text,
  customer_phone  text,
  discount_percent numeric(5,2) NOT NULL DEFAULT 0,
  subtotal        bigint NOT NULL DEFAULT 0,
  discount        bigint NOT NULL DEFAULT 0,
  total           bigint NOT NULL DEFAULT 0,
  vat             bigint NOT NULL DEFAULT 0,
  opened_at       timestamptz NOT NULL,            -- device time
  closed_at       timestamptz,
  closed_by       uuid REFERENCES users(id),
  void_reason     text,
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, receipt_no)
);
CREATE INDEX orders_open ON orders(business_id, branch_id, status);
CREATE INDEX orders_day ON orders(day_id);
CREATE TRIGGER orders_touch BEFORE UPDATE ON orders FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE order_lines (
  id            uuid PRIMARY KEY,                  -- made on the till
  business_id   uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  order_id      uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id    uuid NOT NULL REFERENCES products(id),
  name          text NOT NULL,                     -- product name at the time
  unit_price    bigint NOT NULL CHECK (unit_price >= 0),
  quantity      int NOT NULL CHECK (quantity > 0),
  vat_exempt    boolean NOT NULL DEFAULT false,
  station       text NOT NULL DEFAULT 'none',
  note          text,
  added_by      uuid NOT NULL REFERENCES users(id),
  added_at      timestamptz NOT NULL,
  voided_at     timestamptz,
  voided_by     uuid REFERENCES users(id),
  void_reason   text
);
CREATE INDEX order_lines_order ON order_lines(order_id);

CREATE TABLE payments (
  id            uuid PRIMARY KEY,                  -- made on the till
  business_id   uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  order_id      uuid NOT NULL REFERENCES orders(id),
  branch_id     uuid NOT NULL REFERENCES branches(id),
  day_id        uuid NOT NULL REFERENCES business_days(id),
  method        text NOT NULL CHECK (method IN ('cash', 'mtn', 'airtel', 'card', 'bank', 'credit')),
  tendered      bigint NOT NULL CHECK (tendered > 0),   -- what the customer handed over
  amount        bigint NOT NULL CHECK (amount >= 0),    -- what it paid of the bill (cash minus change)
  reference     text,                                   -- MoMo transaction id, card slip…
  taken_by      uuid NOT NULL REFERENCES users(id),
  taken_at      timestamptz NOT NULL
);
CREATE INDEX payments_day ON payments(day_id, method);

-- Every operation a till has pushed, so a resend is recognised and skipped.
CREATE TABLE sync_ops (
  id            uuid PRIMARY KEY,
  business_id   uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  device_id     uuid NOT NULL REFERENCES devices(id),
  type          text NOT NULL,
  result        text NOT NULL,                      -- ok | rejected
  error         text,
  received_at   timestamptz NOT NULL DEFAULT now()
);

-- What each till last reported: End Day waits until none has work left to send.
ALTER TABLE devices ADD COLUMN last_sync_at timestamptz, ADD COLUMN pending_ops int NOT NULL DEFAULT 0;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['dining_tables', 'business_days', 'orders', 'order_lines', 'payments', 'sync_ops'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (business_id = app_business_id()) WITH CHECK (business_id = app_business_id())', t || '_isolation', t);
  END LOOP;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON dining_tables TO tilli_app;
GRANT SELECT, INSERT, UPDATE ON business_days, orders, order_lines TO tilli_app;
GRANT SELECT, INSERT ON payments, sync_ops TO tilli_app;
