ALTER TABLE webhook_deliveries DROP CONSTRAINT webhook_deliveries_event_check;
ALTER TABLE webhook_deliveries
    ADD CONSTRAINT webhook_deliveries_event_check CHECK (event IN (
        'created', 'cancelled', 'reversed', 'resend',
        'sent.completed', 'sent.cancelled', 'sent.refunded', 'sent.reversed'
    ));
