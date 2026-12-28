ALTER TABLE currencies ADD COLUMN daily_outgoing_cap numeric(16, 2) CHECK (daily_outgoing_cap > 0);
