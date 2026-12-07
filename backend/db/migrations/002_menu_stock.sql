-- 002 Menu and stock.
-- The menu (categories, products) is shared by every branch of a business;
-- prices can be overridden per branch. Stock is kept per branch and only
-- changes through stock_movements, so every number can be explained.

CREATE TABLE categories (
  id            uuid PRIMARY KEY,
  business_id   uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name          text NOT NULL,
  -- Where tickets for this category go: kitchen | grill | bar | none
  station       text NOT NULL DEFAULT 'none' CHECK (station IN ('kitchen', 'grill', 'bar', 'none')),
  sort          int NOT NULL DEFAULT 0,
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, name)
);
CREATE INDEX categories_business ON categories(business_id);

CREATE TABLE products (
  id             uuid PRIMARY KEY,
  business_id    uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  category_id    uuid NOT NULL REFERENCES categories(id),
  name           text NOT NULL,
  price          bigint NOT NULL CHECK (price >= 0),           -- shillings
  cost           bigint CHECK (cost >= 0),                      -- for profit reports
  vat_exempt     boolean NOT NULL DEFAULT false,
  track_stock    boolean NOT NULL DEFAULT true,                 -- false for cooked food, cocktails…
  unit           text NOT NULL DEFAULT 'pc',                    -- pc, bottle, plate, tot…
  reorder_level  int,
  barcode        text,
  active         boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, name)
);
CREATE INDEX products_business ON products(business_id);
CREATE TRIGGER products_touch BEFORE UPDATE ON products FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE branch_prices (
  business_id   uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  branch_id     uuid NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  product_id    uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  price         bigint NOT NULL CHECK (price >= 0),
  PRIMARY KEY (branch_id, product_id)
);

-- Current stock per branch (a cache of the movements; kept in step by the API in one transaction).
CREATE TABLE stock_levels (
  business_id   uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  branch_id     uuid NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  product_id    uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  quantity      numeric(12,3) NOT NULL DEFAULT 0,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (branch_id, product_id)
);

-- Every change to stock. Never edited or deleted; a mistake is fixed with a new movement.
CREATE TABLE stock_movements (
  id            uuid PRIMARY KEY,
  business_id   uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  branch_id     uuid NOT NULL REFERENCES branches(id),
  product_id    uuid NOT NULL REFERENCES products(id),
  kind          text NOT NULL CHECK (kind IN ('opening', 'received', 'sale', 'sale_reversed', 'damaged', 'count_adjust', 'transfer_in', 'transfer_out', 'correction')),
  quantity      numeric(12,3) NOT NULL CHECK (quantity <> 0),   -- + adds stock, − removes
  unit_cost     bigint,
  reason        text,
  ref_id        uuid,                                          -- order line, count, transfer…
  user_id       uuid REFERENCES users(id),
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX stock_movements_lookup ON stock_movements(business_id, branch_id, product_id, created_at DESC);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['categories', 'products', 'branch_prices', 'stock_levels', 'stock_movements'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (business_id = app_business_id()) WITH CHECK (business_id = app_business_id())', t || '_isolation', t);
  END LOOP;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON categories, products, branch_prices TO tilli_app;
GRANT SELECT, INSERT, UPDATE ON stock_levels TO tilli_app;
GRANT SELECT, INSERT ON stock_movements TO tilli_app;
