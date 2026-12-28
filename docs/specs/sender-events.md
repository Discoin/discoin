# Events for the sending bot

Status: built on 2026-12-21 at the owner's request. Follows up "Sender side events are out of scope, a possible later spec" in bot-event-feed.md.

## Decisions (owner, 2026-12-21)

- The bot that runs a transaction's from currency gets an event when the transaction is settled or undone.
- Separate event names, so no existing receiving side listener sees them: `transaction.sent.completed`, `transaction.sent.refunded`, `transaction.sent.cancelled`, `transaction.sent.reversed`.
- Refunded and Reversed are included besides Completed and Cancelled, since each tells the sender to give the user's amount back.

## Behaviour

- Written where the status changes, in the same database transaction:
  - `PATCH /transactions/{id}` to Completed or Refunded (apps/api/app/bots/routes.py).
  - Cancel on currency deactivation or removal, and on bot removal (apps/api/app/admin/deactivation.py).
  - Cancel and reverse on a block (apps/api/app/blocking/service.py). These carry `triggeredBy` like the receiving side event.
- Creating a transaction writes no sending side event: the sender made the request.
- Delivery is the existing one, through `enqueue_webhook` in apps/api/app/webhooks/delivery.py: the sending bot's webhook if it has a URL at that moment, else its feed. Same envelope, `test: false`, `transaction.status` is the new status. `webhook_deliveries.currency_id` is the from currency, so `drop_pending_deliveries` and the worker join need no change.
- No event when the from currency is removed or has no bot. A bot running both currencies gets both events.
- Delivery does not count as handled. The sender still marks undone transactions with `PUT /transactions/{id}/handled`; `GET /transactions/undone` is unchanged and stays the catch up path.
- Lock order: cancel and block paths lock the feeds of both sides' bots after all currency and transaction locks, in bot id order (`lock_feeds_of_both_sides` replaces `lock_feeds_receiving`). The PATCH path takes one feed lock, after its currency and transaction locks.

## Storage

Migration `0009_sender_events.sql` widens the `webhook_deliveries.event` check with `sent.completed`, `sent.cancelled`, `sent.refunded`, `sent.reversed`. `bot_events.event` has no check.

## Tests

apps/api/tests/bots/test_sender_events.py: each outcome reaches the sender's feed with the right payload, PATCH adds nothing to the receiver's feed, create sends nothing, block events carry the trigger, the webhook path uses the from currency, a bot on both sides gets both, a botless sender gets nothing, and a cancellation takes the sending and receiving feeds in bot id order. Expected delivery lists in the deactivation, removal and blocking tests now include the sending side.

## Clients

discoin.js and discoin.py add the four names and refuse `Completed` or `Refunded` from a `transaction.sent.*` handler, since only the receiving bot can mark a transaction.
