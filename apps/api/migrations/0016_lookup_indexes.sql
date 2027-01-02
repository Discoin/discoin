CREATE INDEX blocks_open_by_user ON blocks (user_id) WHERE unblocked_at IS NULL;
CREATE INDEX blocks_open_by_bot ON blocks (bot_id) WHERE unblocked_at IS NULL;

CREATE INDEX transactions_undone_for_sender ON transactions (from_currency_id, handled_at, id)
    WHERE status IN ('Refunded', 'Cancelled', 'Reversed') AND sender_handled_at IS NULL;
CREATE INDEX transactions_undone_for_receiver ON transactions (to_currency_id, handled_at, id)
    WHERE status IN ('Cancelled', 'Reversed') AND receiver_handled_at IS NULL;
DROP INDEX transactions_undone_unhandled;

CREATE INDEX users_admins ON users (created_at, id) WHERE is_admin;
