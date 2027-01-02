ALTER TABLE bots ADD COLUMN exchange_command text CHECK (btrim(exchange_command) <> '');
