CREATE TABLE admin_log (
    id bigserial PRIMARY KEY,
    admin_id text NOT NULL CHECK (admin_id ~ '^[0-9]{17,20}$'),
    owner_id text CHECK (owner_id ~ '^[0-9]{17,20}$'),
    action text NOT NULL,
    -- No foreign keys: their checks lock the bot and currency rows, which could deadlock with the change being logged.
    bot_id uuid,
    currency_id uuid,
    details jsonb NOT NULL,
    logged_at timestamptz NOT NULL
);
