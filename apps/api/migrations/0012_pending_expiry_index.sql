CREATE INDEX transactions_pending_submitted_at ON transactions (submitted_at) WHERE status = 'Pending';
