ALTER TABLE sessions ADD COLUMN viewing_as text CHECK (viewing_as ~ '^[0-9]{17,20}$');
