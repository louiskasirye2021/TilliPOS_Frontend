-- 001 Foundation: platform tables, businesses, branches, people, devices,
-- settings and the activity log, with row-level security.
--
-- Two kinds of table:
--   platform  shared by all of Tilli (plans, accounts, verification codes).
--             No business_id. The app reaches them only through the API.
--   business  every row carries business_id. Row-level security allows only
--             rows whose business_id matches app.business_id, which the API
--             sets at the start of every transaction. A query that forgets a
--             WHERE clause still cannot see another business's data.
--
-- Money is bigint in the smallest unit (shillings). IDs are uuid, made by the
-- app (UUID v7) so offline devices can create rows without clashing.

CREATE EXTENSION IF NOT EXISTS citext;

-- The business this transaction is working for; NULL when unset.
CREATE OR REPLACE FUNCTION app_business_id() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.business_id', true), '')::uuid
$$;

CREATE OR REPLACE FUNCTION touch_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at := now(); RETURN NEW; END $$;

-- ===================== PLATFORM =====================

CREATE TABLE plans (
  code            text PRIMARY KEY,                -- starter | business | pro
  name            text NOT NULL,
  monthly_price   bigint NOT NULL CHECK (monthly_price >= 0),
  yearly_price    bigint NOT NULL CHECK (yearly_price >= 0),
  max_branches    int,                             -- NULL = unlimited
  max_devices     int,
  max_staff       int,
  features        text[] NOT NULL DEFAULT '{}',
  active          boolean NOT NULL DEFAULT true,
  sort            int NOT NULL DEFAULT 0
);

INSERT INTO plans (code, name, monthly_price, yearly_price, max_branches, max_devices, max_staff, features, sort) VALUES
  ('starter',  'Starter',   60000,  600000, 1,    2,    8,    '{}', 1),
  ('business', 'Business', 120000, 1200000, 1,    5,    25,   '{kitchen,exports,priority_support}', 2),
  ('pro',      'Pro',      250000, 2500000, NULL, NULL, NULL, '{kitchen,exports,priority_support,efris,accounts,concessions,tenants,transfers}', 3);

-- A person who signs in with a phone or email and password (owners,
-- managers). One person can own or run several businesses.
CREATE TABLE accounts (
  id                 uuid PRIMARY KEY,
  name               text NOT NULL,
  phone              text NOT NULL UNIQUE,         -- E.164, e.g. +256772000000
  email              citext UNIQUE,
  password_hash      text NOT NULL,
  phone_verified_at  timestamptz,
  failed_logins      int NOT NULL DEFAULT 0,
  locked_until       timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER accounts_touch BEFORE UPDATE ON accounts FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE verification_codes (
  id           uuid PRIMARY KEY,
  account_id   uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  purpose      text NOT NULL CHECK (purpose IN ('verify_phone', 'reset_password')),
  code_hash    text NOT NULL,
  attempts     int NOT NULL DEFAULT 0,
  expires_at   timestamptz NOT NULL,
  used_at      timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX verification_codes_account ON verification_codes(account_id, purpose);

CREATE TABLE refresh_tokens (
  id           uuid PRIMARY KEY,
  account_id   uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  token_hash   text NOT NULL UNIQUE,
  expires_at   timestamptz NOT NULL,
  revoked_at   timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- ===================== BUSINESS =====================

CREATE TABLE businesses (
  id              uuid PRIMARY KEY,
  name            text NOT NULL,
  kind            text NOT NULL CHECK (kind IN ('bar', 'restaurant', 'cafe', 'lounge', 'hotel_bar', 'takeaway', 'retail')),
  country         text NOT NULL DEFAULT 'UG',
  currency        text NOT NULL DEFAULT 'UGX',
  time_zone       text NOT NULL DEFAULT 'Africa/Kampala',
  tin             text,
  vat_registered  boolean NOT NULL DEFAULT false,
  vat_rate        numeric(5,2) NOT NULL DEFAULT 18.00,
  prices_include_vat boolean NOT NULL DEFAULT true,
  status          text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'read_only', 'closed')),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER businesses_touch BEFORE UPDATE ON businesses FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE branches (
  id              uuid PRIMARY KEY,
  business_id     uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name            text NOT NULL,
  address         text,
  phone           text,
  -- How tables are named here: numbers | number_colour | area_number | names | rooms | none
  table_scheme    text NOT NULL DEFAULT 'numbers'
                  CHECK (table_scheme IN ('numbers', 'number_colour', 'area_number', 'names', 'rooms', 'none')),
  day_cutoff_hour int NOT NULL DEFAULT 6 CHECK (day_cutoff_hour BETWEEN 0 AND 12),
  receipt_prefix  text NOT NULL,                   -- e.g. B1 (devices add their own number: B1-T2-0001)
  active          boolean NOT NULL DEFAULT true,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, receipt_prefix)
);
CREATE INDEX branches_business ON branches(business_id);
CREATE TRIGGER branches_touch BEFORE UPDATE ON branches FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE subscriptions (
  id                   uuid PRIMARY KEY,
  business_id          uuid NOT NULL UNIQUE REFERENCES businesses(id) ON DELETE CASCADE,
  plan_code            text NOT NULL REFERENCES plans(code),
  cycle                text NOT NULL DEFAULT 'monthly' CHECK (cycle IN ('monthly', 'yearly')),
  status               text NOT NULL CHECK (status IN ('trial', 'active', 'grace', 'read_only', 'cancelled')),
  trial_ends_at        timestamptz,
  current_period_end   timestamptz,
  grace_ends_at        timestamptz,
  efris_addon          boolean NOT NULL DEFAULT false,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER subscriptions_touch BEFORE UPDATE ON subscriptions FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- Editable permission sets (Owner, Manager, Cashier, Waiter, Kitchen, …).
CREATE TABLE roles (
  id            uuid PRIMARY KEY,
  business_id   uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name          text NOT NULL,
  permissions   text[] NOT NULL DEFAULT '{}',
  max_discount_percent int NOT NULL DEFAULT 0 CHECK (max_discount_percent BETWEEN 0 AND 100),
  is_owner      boolean NOT NULL DEFAULT false,    -- the Owner role can't be edited or deleted
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, name)
);
CREATE INDEX roles_business ON roles(business_id);

-- Everyone who works in the business. Owners and managers link to an
-- account (password sign-in); staff sign in on a till with a PIN.
CREATE TABLE users (
  id               uuid PRIMARY KEY,
  business_id      uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  account_id       uuid REFERENCES accounts(id),
  name             text NOT NULL,
  phone            text,
  role_id          uuid NOT NULL REFERENCES roles(id),
  pin_hash         text,
  failed_pins      int NOT NULL DEFAULT 0,
  locked_until     timestamptz,
  active           boolean NOT NULL DEFAULT true,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, account_id)
);
CREATE INDEX users_business ON users(business_id);
CREATE TRIGGER users_touch BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- Which branches a person works at.
CREATE TABLE user_branches (
  business_id   uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  branch_id     uuid NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, branch_id)
);

-- Phones, tablets and computers registered as tills. A device is locked to
-- one branch; staff sign in on it with their PIN.
CREATE TABLE devices (
  id               uuid PRIMARY KEY,
  business_id      uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  branch_id        uuid NOT NULL REFERENCES branches(id),
  name             text NOT NULL,                  -- "Till 2 · Terrace"
  number           int NOT NULL,                   -- used in receipt numbers: B1-T2-…
  token_hash       text NOT NULL UNIQUE,
  blocked_at       timestamptz,
  last_seen_at     timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (branch_id, number)
);
CREATE INDEX devices_business ON devices(business_id);

-- Settings: business-wide (branch_id NULL) with optional per-branch overrides.
CREATE TABLE settings (
  business_id   uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  branch_id     uuid REFERENCES branches(id) ON DELETE CASCADE,
  key           text NOT NULL,
  value         jsonb NOT NULL,
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX settings_key ON settings(business_id, COALESCE(branch_id, '00000000-0000-0000-0000-000000000000'::uuid), key);

-- Every important action: who, what, when, on which device. Never edited.
CREATE TABLE activity_log (
  id            uuid PRIMARY KEY,
  business_id   uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  branch_id     uuid REFERENCES branches(id),
  user_id       uuid REFERENCES users(id),
  device_id     uuid REFERENCES devices(id),
  action        text NOT NULL,
  details       jsonb NOT NULL DEFAULT '{}',
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX activity_log_business_time ON activity_log(business_id, created_at DESC);

-- ===================== ROW-LEVEL SECURITY =====================

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['branches', 'subscriptions', 'roles', 'users', 'user_branches', 'devices', 'settings', 'activity_log'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I USING (business_id = app_business_id()) WITH CHECK (business_id = app_business_id())', t || '_isolation', t);
  END LOOP;
END $$;

ALTER TABLE businesses ENABLE ROW LEVEL SECURITY;
ALTER TABLE businesses FORCE ROW LEVEL SECURITY;
CREATE POLICY businesses_isolation ON businesses USING (id = app_business_id()) WITH CHECK (id = app_business_id());

-- The activity log can be added to, never changed.
CREATE POLICY activity_log_no_update ON activity_log AS RESTRICTIVE FOR UPDATE USING (false);
CREATE POLICY activity_log_no_delete ON activity_log AS RESTRICTIVE FOR DELETE USING (false);

-- ===================== WHAT THE APP ROLE MAY DO =====================
-- tilli_app is the role the API connects as. It is not the table owner and
-- has no BYPASSRLS, so every policy above applies to it.
GRANT SELECT ON plans TO tilli_app;
GRANT SELECT, INSERT, UPDATE ON accounts, verification_codes, refresh_tokens TO tilli_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON businesses, branches, subscriptions, roles, users, user_branches, devices, settings TO tilli_app;
GRANT SELECT, INSERT ON activity_log TO tilli_app;
GRANT EXECUTE ON FUNCTION app_business_id() TO tilli_app;

-- Signing in happens before we know the business. These two functions run
-- with the owner's rights and return only what sign-in needs.

-- Which businesses an account can open, and with which role.
CREATE OR REPLACE FUNCTION account_memberships(p_account uuid)
RETURNS TABLE (business_id uuid, business_name text, user_id uuid, role_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT b.id, b.name, u.id, r.name
  FROM users u JOIN businesses b ON b.id = u.business_id JOIN roles r ON r.id = u.role_id
  WHERE u.account_id = p_account AND u.active AND b.status <> 'closed'
  ORDER BY b.created_at
$$;
REVOKE ALL ON FUNCTION account_memberships(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION account_memberships(uuid) TO tilli_app;

-- Which business and branch a device token belongs to.
CREATE OR REPLACE FUNCTION device_by_token(p_token_hash text)
RETURNS TABLE (device_id uuid, business_id uuid, branch_id uuid, blocked boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT d.id, d.business_id, d.branch_id, d.blocked_at IS NOT NULL FROM devices d WHERE d.token_hash = p_token_hash
$$;
REVOKE ALL ON FUNCTION device_by_token(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION device_by_token(text) TO tilli_app;
