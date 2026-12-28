ALTER TABLE bots ADD COLUMN test_token_hash text UNIQUE;

ALTER TABLE bots DROP CONSTRAINT bots_removed_have_no_credentials;
ALTER TABLE bots
    ADD CONSTRAINT bots_removed_have_no_credentials CHECK (
        removed_at IS NULL
        OR (
            api_token_hash IS NULL
            AND test_token_hash IS NULL
            AND webhook_url IS NULL
            AND webhook_secret_sealed IS NULL
        )
    );

CREATE TABLE test_transactions (
    id uuid PRIMARY KEY,
    bot_id uuid NOT NULL REFERENCES bots (id),
    user_id text NOT NULL CHECK (user_id ~ '^[0-9]{17,20}$'),
    from_currency_id uuid NOT NULL REFERENCES currencies (id),
    to_currency_id uuid NOT NULL REFERENCES currencies (id),
    amount numeric(16, 2) NOT NULL CHECK (amount > 0),
    payout numeric(16, 2) NOT NULL CHECK (payout > 0),
    status text NOT NULL CHECK (status IN ('Pending', 'Completed', 'Refunded', 'Cancelled')),
    submitted_at timestamptz NOT NULL,
    handled_at timestamptz,
    sender_handled_at timestamptz,
    CHECK (from_currency_id <> to_currency_id),
    CHECK ((status = 'Pending') = (handled_at IS NULL))
);

CREATE INDEX test_transactions_bot_submitted_at ON test_transactions (bot_id, submitted_at DESC, id DESC);
CREATE INDEX test_transactions_submitted_at ON test_transactions (submitted_at);
