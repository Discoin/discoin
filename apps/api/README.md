# Discoin API

FastAPI and PostgreSQL. Run every task through nx from the repo root.

| Command | What it does |
| --- | --- |
| `npx nx run api:serve` | API on port 8000, reloading on changes |
| `npx nx run api:worker` | Webhook delivery worker, which also cancels transactions left Pending for 24 hours and deletes expired feed events, webhook tests and test transactions |
| `npx nx run api:seed` | Adds five sample currencies with a month of history |
| `npx nx run api:test` | pytest against a real PostgreSQL |
| `npx nx run api:lint` and `api:format-check` | ruff |

## Layout

The code in `app/` is split by feature. Each feature keeps its routes next to its logic, and `tests/` mirrors the same folders.

| Module | Holds |
| --- | --- |
| `core` | Settings, database access, errors, models shared by every feature, validation, logging, migrations, rate limits, OpenAPI and secret encryption |
| `currencies` | The bonding curve, currency reads, history, the quote endpoint and the sample data seed |
| `transactions` | Creating and undoing transactions (`ledger`), cancelling idle ones (`expiry`), exchange checks, paged lists and the public feed |
| `auth` | Discord login and sessions |
| `me` | The logged in user and their transactions |
| `bots` | API and test tokens, the bot endpoints, the event feed and test transactions (`sandbox`) |
| `webhooks` | Signing, the delivery queue, the worker and the public address check |
| `owners` | Owner access and the bot owner settings |
| `blocking` | Owner and admin blocks, previews and reversals |
| `admin` | Currency and bot administration, bot assignment, removal, admins, the first admin seed and deactivation |

`app/main.py` builds the app with `create_app()` and includes each feature's router.

The API applies migrations from `migrations/` when it starts. Migrations are numbered `.sql` files that only move forward. Add a new file for each change and never edit one that has been applied.

## Settings

Every setting is required. The API refuses to start when one is missing or malformed.

| Variable | Used by | Value |
| --- | --- | --- |
| `DATABASE_URL` | API, worker, seed, tests | PostgreSQL connection URL |
| `REDIS_URL` | API, tests | Redis connection URL, like `redis://localhost:6379/0`. Holds the rate limit counts, so they survive a restart. While Redis is down, every route but `/health` answers `500` |
| `FIRST_ADMIN_IDS` | API | Comma separated Discord user IDs, like `123456789012345678,234567890123456789`. All of them become admins together, only while no admin exists. Later changes to the list are ignored, so use the Admins page instead |
| `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` | API | From the Discord developer portal |
| `DISCORD_REDIRECT_URI` | API | The API's `/auth/discord/callback` URL, registered in the portal |
| `FRONTEND_URL` | API | Where the dashboard is served. Its origin is the only one allowed by CORS and for logged in writes |
| `WEBHOOK_SECRET_KEY` | API, worker | 32 random bytes in base64, used to encrypt webhook secrets at rest |
| `SEED_OWNER_ID` | seed | Discord user ID that owns the sample bots, one per sample currency |

Make a key with `python -c "import base64, os; print(base64.b64encode(os.urandom(32)).decode())"`.

For tests, start a throwaway database and Redis, and point `DATABASE_URL` and `REDIS_URL` at them:

```
docker run -d --name discoin-api-test-pg -e POSTGRES_USER=discoin -e POSTGRES_PASSWORD=discoin -e POSTGRES_DB=discoin -p 55432:5432 postgres:latest
docker run -d --name discoin-api-test-redis -p 56379:6379 redis:latest
DATABASE_URL=postgresql://discoin:discoin@localhost:55432/discoin REDIS_URL=redis://localhost:56379/0 npx nx run api:test
```

Each test works in its own schema and drops it afterwards. Each test also empties the Redis database first, so never point `REDIS_URL` at a Redis that holds real data.

## Deploying the bots release

Migration `0004_bots.sql` moves owners, API tokens and webhooks from currencies to bots. It invents no bots, so read this before deploying.

1. After the migration the database no longer knows who owned which currency. Every currency has no bot, and every owner loses the Bot owner page and its link until an admin registers their bot and assigns their currencies.
2. Every API token, webhook URL and webhook secret is dropped, and webhooks still waiting to be sent are marked dropped. Every integrated bot stops working until an admin registers the bot, an admin assigns its currencies, and the owner generates a new token and sets a webhook on the Bot owner page.
3. Assigning a bot merges the blocks of its currencies with no warning. A user blocked on one currency becomes blocked on all of that bot's currencies.
4. The database has no bot names or bot Discord IDs. Ask each owner for them before registering their bot.

Before deploying, save who owned what. This is the only record of it after the migration, and the migration has no safety net. Run this read only query against the production database and keep the file:

```
docker compose exec -T db psql -U discoin -d discoin -c "\copy (SELECT id, abbreviation, name, owner_id FROM currencies ORDER BY abbreviation) TO STDOUT WITH CSV HEADER" > currency-owners-before-bots.csv
```

Use your own `POSTGRES_USER` and `POSTGRES_DB` if they differ from `discoin`. Check that the file has one line per currency before you deploy.

Tell every bot integrator what changes for them:

1. Their old API token stops working. They generate a new one on the Bot owner page, once an admin has registered their bot.
2. `POST /transactions` now needs `fromCurrencyId`, the bot's own currency the user converts from, next to `toCurrencyId`.
3. `GET /transactions/pending` takes an optional `?currencyId=`, the bot's own currency to list. Without it, the list covers all of the bot's currencies.
4. A bot with several currencies uses one token and one webhook for all of them, and names the currency when it creates a transaction.

## Deploying the Pending expiry release

On its first pass after the deploy, the worker cancels every transaction that has been Pending for 24 hours or more. Count them first with this read only query:

```
docker compose exec -T db psql -U discoin -d discoin -c "SELECT o.abbreviation, count(*) FROM transactions t JOIN currencies o ON o.id = t.to_currency_id WHERE t.status = 'Pending' AND t.submitted_at <= now() - interval '24 hours' GROUP BY o.abbreviation ORDER BY count(*) DESC"
```

A bot that pays users but never marks their transactions Completed will have those transactions given back to the sender as well, so the user is paid twice. Tell the owners of the currencies in the result to mark every transaction they paid before you deploy, and to keep doing it within 24 hours from then on.

## Conventions

- Errors are `{status, message, field}`, with `field` set to the input at fault or `null`. Over a daily cap, incoming or outgoing, the 400 also carries `maxAmount`, the most the user can convert now. Over both, it is the smaller of the two.
- Money is a JSON number with at most 2 decimals.
- A currency code (abbreviation) is exactly 3 or 4 letters A to Z. It is stored in capitals and looked up in any case.
- `GET /auth/discord/login?next=/owner` returns the user to that page after login. `next` must be a path on the dashboard that starts with a single `/`; anything else (`//`, a scheme, backslashes, control characters) is a 400 on `next`.
- `GET /currencies` lists active currencies only. Inactive and removed currencies are never listed, and `GET /currencies/{abbreviation}`, `/currencies/{id}/history` and `/currencies/{id}/transactions` answer 404 for them.
- Every transaction carries `fromCurrency` and `toCurrency`, each `{abbreviation, name, removed}`, next to the two IDs. A removed currency's abbreviation can belong to a newer currency, so show the name for any side with `removed: true`.
- Transaction lists take `limit` (1 to 100, default 50) and `before`, the ID of the last transaction already shown.
- Logged in writes (POST, PUT, PATCH, DELETE with the session cookie) must send the dashboard's `Origin`.
- Requests are limited to 1200 a minute per client address, and dashboard sessions to 300 a minute each. Bot API tokens have no limit of their own. Over a limit, the API answers 429 with `Retry-After`.
- The OpenAPI document is at `/openapi.json`, for tooling. The API serves no Swagger UI or Redoc page. The docs for bot developers are a page on the dashboard at `/docs`, written by hand in `apps/frontend/src/pages/Docs/endpoints.ts`. `tests/core/test_docs.py` fails when a public route is missing from that page, or when the page lists a route that no longer exists.

## Bots and owners

A bot is a name, its Discord bot user ID and the Discord ID of its one owner. Admins register bots on the Admin page; Discoin never guesses them. A bot runs zero or more currencies, and an owner can have several bots. The owner of a currency is the owner of its bot, and only that person sees the currency on the Bot owner page.

- Every new currency needs a bot. A currency made before bots existed starts without one, and an admin picks its bot once from the edit form. After that the bot never changes and can't be cleared; the API answers 409 to any try, even with the same bot.
- When a currency gets its bot, the currency's blocks move to the bot. Two currencies with different block lists on one bot merge, so a user blocked on one of them becomes blocked on all of the bot's currencies. If a user is blocked on both, the earliest block stays and the other is closed with `merged_into` pointing at it. Nothing is deleted.
- A currency without a bot still trades. Its transactions are created Pending as usual, with the daily caps and reserves applied, but no webhook is sent because there is no bot to send it to. They wait at most 24 hours, like any other Pending transaction, and are then cancelled. If the bot is assigned before that, they show in the owner's pending list and in `GET /transactions/pending` for that currency. No `transaction.created` is sent for them afterwards, but the new bot does get `transaction.cancelled` if they expire.
- Changing a bot's owner clears its API token, test token, webhook URL and webhook secret, drops webhooks still waiting to be sent and deletes its feed events. Blocks, a pause, the whole amounts setting and the exchange command stay.
- An owner can pause their bot's exchanges with `PUT /bots/{botId}/pause` and resume them with `DELETE /bots/{botId}/pause`. While a bot is paused, `POST /transactions` and `GET /quote` answer 400 for any conversion into or out of one of its currencies, with `field` set to the paused side. Nothing is cancelled: Pending transactions can still be settled, and webhooks, the event feed, resends, blocks with reversals, undone transactions and the Test button keep working. Test transactions still go through, see Test token. `GET /currencies` doesn't show the pause.
- An owner can turn on whole amounts for their bot with `PUT /bots/{botId}/whole-payouts` and turn it off with `DELETE` on the same path. While it is on, Discoin rounds every payout into one of the bot's currencies down to a whole number, and what is cut off stays in the reserve. An amount worth less than 1 is the usual too small 400, and `maxAmount` for the incoming daily cap is the smallest amount that fills what is left. Bots don't see the setting: quotes and transactions just carry the rounded payout. Transactions made before keep their payout.
- An owner can save the command users type to exchange with their bot, at most 100 characters, with `PUT /bots/{botId}/exchange-command` and `{exchangeCommand}`, and remove it with `DELETE` on the same path. `GET /bots` is public and lists every bot with an active currency, its command and its whole amounts setting, for the user guide and the calculator on the dashboard. It is not part of the API for bots, so it is not in the OpenAPI document.
- The API token, the test token, the webhook URL, the webhook secret, the pause, the whole amounts setting, the exchange command, the blocked users and the pending list belong to the bot, under `/bots/{botId}/...`. The name, the abbreviation and the two daily caps belong to each currency, under `/currencies/{currencyId}/...`.
- A currency can have two daily caps per user, each counting the user's Pending and Completed transactions of the last 24 hours. `dailyCap` is the most one user can receive in the currency, counted from `payout`. `dailyOutgoingCap` is the most one user can send out of it, counted from `amount`. The owner sets them with `PUT /currencies/{currencyId}/daily-cap` and `/daily-outgoing-cap`, and removes them with `DELETE` on the same paths.
- An admin can look at the dashboard as the owner of a bot with `PUT /admin/view-as` and `{ownerId}`, and stop with `DELETE /admin/view-as`. It is kept on the admin's own session, so it ends with a logout, and it stops working when they are no longer an admin. While it is on, every route of the dashboard answers as it would for the owner, changes included, `GET /me` has `viewedByAdmin: true`, and the admin routes are a 403.
- `admin_log` keeps every change an admin makes on the admin routes, and every change they make while they view as an owner. An entry has the admin, the owner they viewed as, the bot or currency, and the values that were sent. Tokens and secrets are only in answers, so they are never in it. It is written in the same database transaction as the change, so a refused change leaves no entry. `GET /admin/log` returns the latest 100. A new dashboard write needs a name in `app/admin/log.py`, and `tests/admin/test_log.py` fails without one.
- `GET /admin/blocks` lists the admin blocks and every open block by a bot owner, with the bot in `blockedFrom` and who made the block in `blockedBy`. `DELETE /admin/bots/{botId}/blocks/{userId}` lifts an owner block. Owners never see who made a block.
- An owner block covers every currency of the bot. A blocked user can't convert into or out of any of them. Blocking cancels the user's Pending transactions into or out of any of the bot's currencies, and can reverse Completed ones: incoming means into one of the bot's currencies, outgoing means out of one, and both means either.
- A block made on a currency before it had a bot keeps applying to that currency until an admin assigns its bot, and then moves to the bot.

Bots send `Authorization: Bearer <token>`. The token identifies the bot, never a currency, so creating a transaction names the bot's own currency it converts from, even when the bot runs only one. The owner page shows the token once when it is generated, and only its hash is stored.

- `POST /transactions` with `{userId, fromCurrencyId, toCurrencyId, amount}` converts from `fromCurrencyId`, which must be one of the bot's currencies.
- `GET /transactions/pending` lists Pending transactions into any of the bot's currencies. Add `?currencyId=<id>` to list only that currency, which must be one of the bot's currencies.
- `GET /transactions/{id}` reads one transaction the bot sent or received, in any status, in the shape of the pending list. It is a 403 for one between other bots and a 404 for an unknown one. The dashboard reads the same path without a token, see `transactions/detail.py`, so the bot route only matches requests with an `Authorization` header.
- `PATCH /transactions/{id}` with `{status: "Completed" | "Refunded"}` settles one whose destination is one of the bot's currencies. A refund runs the payout back through the curve.
- `GET /transactions/undone` lists the undone transactions the bot has not marked handled, and `PUT /transactions/{id}/handled` marks one. See Undone transactions below.
- A missing `fromCurrencyId` or a malformed `currencyId` is a 400 on that field, an inactive currency or one whose bot is paused is a 400 on its side of a new transaction, a currency that doesn't exist or was removed is a 404, and a currency of another bot, or of no bot, is a 403. A PATCH on a transaction into another bot's currency is a 403.
- A removed bot's token fails with the same 401 as an invalid token.

## Pending transactions expire

A transaction still Pending 24 hours after `submittedAt` becomes Cancelled, and its payout runs back through the curve like when an admin deactivates a currency. This holds for every Pending transaction, also when the receiving bot is offline or its currency has no bot.

- The worker looks for them on every pass, about every 2 seconds, before it sends webhooks. It cancels them oldest first, each in its own database transaction. While the worker is stopped nothing expires, and the next pass catches up.
- The receiving bot gets `transaction.cancelled` with no `triggeredBy`. The sending bot gets `transaction.sent.cancelled`, finds the transaction in `GET /transactions/undone` and gives the amount back.
- A PATCH that comes after the cancellation is the usual 400 on `status`. A bot that paid the user but marks it too late has paid for a transaction that is also given back, so it marks right after paying.

## Undone transactions

A transaction is undone when it becomes Refunded, Cancelled or Reversed. `GET /transactions/undone` is a state list like `/transactions/pending`: it returns every undone transaction the calling bot has not marked handled, on whichever side the bot is on. The bot acts on each one, marks it with `PUT /transactions/{id}/handled`, and it stops being listed.

This list, not the event feed and not webhooks, is how a bot recovers an undone transaction it missed. The sending bot also gets a `transaction.sent.refunded`, `transaction.sent.cancelled` or `transaction.sent.reversed` event, but events are kept for 24 hours and can die, so this list stays the record a bot works from.

| Status | Receiving bot (into its currency) | Sending bot (out of its currency) |
| --- | --- | --- |
| Refunded | Not listed, the bot refunded it itself | Listed: give the amount back to the user |
| Cancelled | Listed: stop waiting and don't pay. If the bot paid but didn't mark it within 24 hours, take the payout back from the user | Listed: give the amount back to the user |
| Reversed | Listed: take the payout back from the user | Listed: give the amount back to the user |

- Items have the shape of `/transactions/pending` plus `action`, which says what the calling bot still has to do. `GiveBack`: it sent the transaction, so it gives `amount` back. `TakeBack`: it received the transaction, so it takes `payout` back if it paid. The action follows the table above. A bot must not work its side out from an abbreviation, because a new currency can take the one of a removed currency. A side belongs to the bot that runs that currency now.
- The list is oldest undone first, by `handledAt` then `id`. `limit` is 1 to 100 and defaults to 50. There is no cursor and no `before`: marking is what moves the list on. A full batch means more can be waiting, so the bot marks the batch and calls again. A transaction that is never marked comes back first on every call, so a bot marks every item, even one it can only log.
- `?currencyId=<id>` keeps only transactions where that currency is the bot's side. It follows the rules of `/transactions/pending`: 400 when malformed, 404 when unknown or removed, 403 when another bot's.
- Transactions of inactive and removed currencies stay listed, with `removed: true` on that side. Since the filter answers 404 for a removed currency, a bot reads them without `currencyId`.
- A bot that runs both currencies of a transaction gets two entries with the same ID, one `GiveBack` and one `TakeBack`, and marks each one. For a Refunded one there is only `GiveBack`. A bot therefore keeps its own record by transaction ID and action, not by ID alone.
- `PUT /transactions/{id}/handled?action=GiveBack` marks one entry. It takes no body and answers 204. `action` can be left out by a bot on one side only. A bot on both sides that leaves it out gets a 400 and nothing is marked. A repeat answers 204 and keeps the first time. It is a 404 for an unknown transaction, a 403 when the bot runs neither currency, and a 400 when the transaction is not undone on the bot's side: still Pending or Completed, or Refunded for a bot that only receives it, or when the bot doesn't have that `action`. The list and the mark use one rule, so anything listed can be marked.
- Each side has its own mark. One bot marking a transaction never hides it from the other bot.
- A delivered webhook and a handled feed event mark nothing. A bot that already acted on a `transaction.cancelled`, `transaction.reversed` or `transaction.sent.*` event still finds the transaction here, so it keeps its own record of transaction ID and action, moves coins once, then marks.
- A bot reads the list when it starts, next to `/transactions/pending`, and then about once a minute.
- Marks belong to the transaction, not to the token or the owner. A regenerated token, a new owner and a removed bot leave them as they are, so a new owner starts with the old owner's unhandled items.

The marks are two nullable columns on `transactions`, `receiver_handled_at` and `sender_handled_at`. Marking is one row update that only fills an empty column, so it takes no currency lock and two racing marks keep the first time.

## Test token

Each bot can have a second token, the test token, which starts with `dsc_test_`. Outgoing transactions sent with it are simulated, so an owner can try completed, refunded and cancelled ones without touching the live exchange. The bot's code stays the same, only its token changes. A bot with real users must keep its live token, or it takes their coins and nothing is traded.

| Endpoint | With the test token |
| --- | --- |
| `POST /transactions` | The same checks and errors as live, and a payout from the current rate. Writes only a `test_transactions` row: no reserve, history, webhook or event. Answers 201 with status Pending |
| `GET /transactions/undone` | The bot's Refunded and Cancelled test transactions it has not marked handled, with the usual order, `currencyId` and `limit` |
| `PUT /transactions/{id}/handled` | Marks one of the bot's test transactions. 400 when it is Pending or Completed, 404 for anything else |
| `GET /transactions/{id}` | One of the bot's test transactions. 404 for anything else |
| `GET /transactions/pending` | Always an empty list, after the usual `currencyId` checks |
| `PATCH /transactions/{id}` | 404, nothing comes in on a test token |
| `POST /events/claim` | Always `{events: []}`, also when the bot has a webhook URL. `limit` is still checked |
| `POST /events/{id}/result` | 404 |

- `POST /bots/{botId}/test-token` answers `{token}` once and stores only its hash. A new test token replaces the old one and leaves the API token alone.
- `GET /bots/{botId}/test-transactions` lists the bot's newest 50 test transactions, in the shape of the pending list.
- `PATCH /bots/{botId}/test-transactions/{id}` with `{status: "Completed" | "Refunded" | "Cancelled"}` settles a Pending one. It is a 400 on `status` when it is no longer Pending, and a 404 when it is not this bot's.
- A Completed test transaction only shows on the Bot owner page, because a test transaction writes no `transaction.sent.*` event.
- Live transactions count toward the daily caps of a test transaction, but test transactions never count toward any cap.
- A pause doesn't stop test transactions. An owner can pause the bot, fix it, try it with the test token and then resume.
- The worker deletes a test transaction 24 hours after it was submitted.

`find_calling_bot` in `bots/tokens.py` tells which of the two tokens a request carries. The transaction routes then work on a `LiveLedger` or a `TestLedger`, so neither can reach the other's rows. Both create through `allowed_payout` in `transactions/ledger.py`, which holds every rule both must pass. The pause check is only on the live path. A new bot route must check `uses_test_token` or use the ledger.

To test incoming transactions, use the Test button. See Webhook test below.

## Removing bots and currencies

Admins can remove a currency, or a bot together with all of its currencies. Removal can't be undone and there is no restore.

- Pending transactions into or out of the removed currencies are cancelled and refunded in the same database transaction as the removal. If any step fails, nothing is removed.
- Nothing is deleted. The rows are marked removed, so transactions, history and blocks stay exact. Any request about a removed bot or currency answers 404, and a removed bot's token stops working at once.
- A removed currency's abbreviation, and a removed bot's Discord ID, can be used again. The feeds tell the two apart through `fromCurrency` and `toCurrency`.
- Removing one currency still delivers its `transaction.cancelled` webhooks to its bot, along with any already waiting. Removing a bot clears its tokens and webhook (the `bots_removed_have_no_credentials` constraint enforces it), drops its waiting webhooks and deletes its feed events. Its blocks stay as history and stop applying.

## Webhooks

Each bot has one webhook URL and one secret. The worker posts each `transaction.*` event to the webhook of the receiving currency's bot, and each `transaction.sent.*` event to the webhook of the sending currency's bot, so events for all of a bot's currencies go to the same URL; `fromCurrencyId` and `toCurrencyId` in the transaction tell them apart. The body is `{id, event, test, transaction, triggeredBy?}`, where `test` is `false` on every real event and `true` only on a test sent from the Bot owner page. A bot must check `test` before paying out. On events caused by a block, `triggeredBy` is `{kind: "admins"}` or `{kind: "owner", botId}`, naming the bot whose owner blocked the user.

Events for the receiving bot:

- `transaction.created`: a user converted into one of its currencies. Pay them, then settle it with `PATCH /transactions/{id}`.
- `transaction.cancelled`: a Pending transaction into its currency was cancelled. Don't pay it.
- `transaction.reversed`: a Completed transaction into its currency was reversed. Take the payout back.

Events for the sending bot, about a transaction out of one of its currencies. `transaction.status` is the new status:

- `transaction.sent.completed`: the receiving bot paid the user and marked it Completed.
- `transaction.sent.refunded`: the receiving bot marked it Refunded. Give the amount back to the user.
- `transaction.sent.cancelled`: the Pending transaction was cancelled, by a block, because it was still Pending after 24 hours, or because a currency was deactivated or removed. Give the amount back to the user.
- `transaction.sent.reversed`: the Completed transaction was reversed by a block. Give the amount back to the user.

A bot that runs both currencies gets both events. Creating a transaction sends no event to the sending bot, since it made the request. A sending currency that was removed, or that has no bot, gets no events. The sending side events of a block carry `triggeredBy` like the receiving side ones.

Each request carries `Discoin-Signature: <hex>`. The hex is the HMAC SHA256 of the raw body with the bot's webhook secret. Check it before trusting the request.

Resending a Pending transaction's webhook is open to the owner of the bot that receives it. For a bot with no webhook URL, Resend writes the event to its event feed instead.

## Webhook test

The Test button on the Bot owner page checks the whole round trip: the bot gets a `transaction.created` event with `"test": true`, and the test passes once the bot marks the test transaction with `PATCH /transactions/{id}`.

- The event has the body of a real one, signed the same way on a webhook. Its transaction is made up: a new ID for each test, the owner's Discord ID as `userId`, the nil UUID `00000000-0000-0000-0000-000000000000` as `fromCurrencyId` and `toCurrencyId`, amount 100, payout 10, status Pending. On a webhook, its delivery `id` is 0.
- A bot that ignores `test` pays out on a test. No coins move on Discoin's side, so the bot would be giving its own coins away.
- `POST /bots/{botId}/webhook-test` answers 202 `{testId, path}`. With a webhook URL, `path` is `webhook` and the event is sent before the route answers. An unreachable webhook or an answer that is not 2xx is a 502 with the reason, and no test is kept. Without a webhook URL, `path` is `feed` and the event is added to the bot's event feed.
- `GET /bots/{botId}/webhook-test/{testId}` answers `{state, path, markedStatus}`. `state` is `waiting` while a feed test's event has never been claimed, `delivered` once the webhook answered 2xx or the bot claimed the feed event, and `handled` once the bot marked the test. `markedStatus` is `Completed` or `Refunded` once handled, and null before.
- `PATCH /transactions/{id}` on a test, by the tested bot, answers 200 with the test as a transaction: the chosen status, `handledAt` set, and `fromCurrency` and `toCurrency` both `{abbreviation: "TEST", name: "Test", removed: false}`. Balances, the ledger, events and webhooks are left alone. A second PATCH is the usual 400 on `status`.
- A test lives 10 minutes. After that, and for any other bot, both routes answer 404, the same as for an unknown ID.
- A test is never a transaction: it is not in `/transactions/pending`, `/transactions/undone` or the transaction detail routes, and `PUT /transactions/{id}/handled` answers 404 for it.
- The dashboard polls the GET route every 2 seconds for 60 seconds, then reports the step that failed: the bot never claimed the event from its feed, or it got the test and never marked it.

Tests are rows in `webhook_tests`, which the worker deletes once they expire. On the webhook path the row is committed before the request is sent, so a bot that marks the test while it handles the webhook finds it, and the row is deleted again when the delivery fails. Marking a test locks only its own row, never a currency or a feed.

A delivery gets 8 attempts: the first one and up to 7 retries, waiting 1 minute and doubling each time (1, 2, 4, 8, 16, 32 and 64 minutes, about 2 hours in total). Then it stops, and the bot finds the transaction by polling `GET /transactions/pending` and `GET /transactions/undone`. Webhooks only go to public https addresses.

## Event feed

A bot with no public address gets its events from its feed instead, over a live connection or by asking for them. A bot uses a webhook or the event feed, never both. Each event is written to one place, chosen when it happens: the webhook queue if the bot it goes to has a webhook URL at that moment, the bot's feed if it has none. That holds for every event in Webhooks above, a resend and a test.

### Live feed

`/events/live` is a WebSocket. The bot connects with its normal `Authorization` header, and Discoin sends each event down the connection the moment it happens.

- Every message from Discoin is `{events: [...]}`, with the same events as `POST /events/claim`, at most 100 per message. The first message comes right after connecting and holds what was waiting. An empty list means the connection is alive: one comes after at most 15 seconds without an event. A client that hears nothing for 60 seconds should connect again.
- A sent event is claimed, so the rules for leases, tries and results below apply to it. The bot reports it with `POST /events/{id}/result`. Discoin ignores anything the bot sends over the connection.
- Discoin always accepts the connection and then closes it with a code when it refuses the bot: 4401 for a missing or wrong token, 4409 while the bot has a webhook URL, 4429 for too many requests from one address. The close reason is the text the other routes answer. A regenerated token or a saved webhook URL closes an open feed within 15 seconds, and no event goes out before that check.
- A test token can connect, but gets no events.
- With several connections for one bot, each event goes to one of them.
- Every event write sends a `NOTIFY bot_events` with the bot's ID in the same database transaction. Each API process has one connection that listens for it and wakes the feeds of that bot. If that connection is lost, the process logs it and opens a new one, and the feeds look for events every 15 seconds until then.
- The API pings each connection every 20 seconds and closes it when no answer comes for 120 seconds. A proxy in front of the API has to pass on the `Upgrade` and `Connection` headers, as the dashboard's nginx does.

### Claims and results

- `POST /events/claim?limit=<n>` takes the bot's due events and answers `{events: [...]}` in `id` order. Each event has the webhook body plus its try number, `{id, attempt, event, test, transaction, triggeredBy?}`, where `id` counts up per bot and `attempt` starts at 1. `limit` is 1 to 100 and defaults to 100. A full batch means more are waiting. It is a POST because claiming changes state.
- A claim leases each event it returns: the event is hidden from later claims until the bot reports on it. An event the bot never reports on comes back after the 2 minute lease plus the backoff for that try, and the expired lease counts as a failed try.
- `POST /events/{id}/result` with `{handled: true}` or `{handled: false}` answers 204. `handled` must be a JSON boolean, anything else is a 400. `true` finishes the event for good, and repeating it changes nothing. `false` brings the event back after the backoff, without waiting for the lease to end.
- The backoff is the webhook schedule: 1 minute after the first try, doubling each time (1, 2, 4, 8, 16, 32 and 64 minutes). An event gets 8 tries, the first one and up to 7 retries. After a `false` on the last try, or a last try that was never reported, the event is dead: it is never returned again, and the bot finds the transaction by polling `GET /transactions/pending` and `GET /transactions/undone`.
- A dead event can still be reported `handled: true`. `handled: false` on a handled or dead event is a 409: `This event is already finished.` Reporting an event the bot never claimed is a 409: `Claim this event before reporting it.` An unknown ID, another bot's event and a deleted event are a 404.
- An event that failed never blocks the ones after it. Events can therefore reach the bot out of `id` order, so a handler must not depend on the order.
- While the bot has a webhook URL, both routes answer 409: `This bot has a webhook URL, so its events go to the webhook. Remove the URL on the Bot owner page to read events here.` A client should stop instead of retrying.
- Checks run in this order: 401 for the token, 409 for the webhook URL, then 422 for `limit` or 400 for the event ID and `handled`.
- Events are kept for 24 hours, then the worker deletes them in every state: waiting, claimed, handled or dead. There is no error for that on a claim, which returns whatever is still stored and due. A bot that was offline for more than 24 hours gets no notice that older events are gone, so it reads `GET /transactions/pending` and `GET /transactions/undone` when it starts to catch up.
- Saving a webhook URL deletes the bot's stored events in the same database transaction. The deleted events are not sent to the webhook. IDs are never used twice for a bot.
- Removing the webhook URL makes the feed work again, starting empty. Events already queued for the webhook stay there and fail with `The webhook URL was removed.` until they run out of retries.
- In both directions, `GET /transactions/pending` and `GET /transactions/undone` are how a bot catches up.
- A bot can get an event twice: after stopping between handling and reporting, after a lease that ran out while it was still working, or after a resend. Handlers must be idempotent by transaction ID: skip a transaction ID and event name already handled. When `attempt` is above 1, the bot should also check that the transaction is still Pending before paying out.
- A bot should use the live feed, or claim about every 2 seconds, and report on every event it gets. On start it reads `GET /transactions/pending` and `GET /transactions/undone` first, since the feed only goes back 24 hours.
- A regenerated API token keeps the events and their results. Changing the bot's owner or removing the bot deletes its events.

Each bot has one row in `bot_feeds` holding its event counter. Each event in `bot_events` has a `state` (`pending`, `handled` or `dead`), its `attempt` count and `next_attempt_at`; a claim moves `next_attempt_at` past the lease instead of keeping a separate lease column. Every event write for a bot locks that row until its transaction commits, after all currency and transaction row locks, and in bot ID order when one request writes for several bots. A reader therefore never sees an event before one with a lower ID. The webhook URL is read under the same lock, so an event racing a URL change still takes one path.

## Known limits

- The rate limit counts in fixed one minute windows, so a client can send up to twice the limit across the turn of a minute.
- Behind the dashboard's nginx, the API limits each visitor by the address nginx sees. nginx replaces `X-Forwarded-For` with that address, and compose sets `FORWARDED_ALLOW_IPS` to `*` so uvicorn trusts it. That is safe only while nginx is the one way to reach the API: never publish the API port. If another proxy sits in front of nginx, every visitor shares that proxy's address.
- The worker checks a webhook host's addresses before connecting, but DNS could change between the check and the connection.
- The worker sends one webhook at a time.
- Rotating `WEBHOOK_SECRET_KEY` makes every stored webhook secret unreadable, so owners would need to generate new ones.
- Two identical requests racing for the same block can hit a unique index and get a 500 instead of a 409. A race for the same abbreviation or bot Discord ID gets the usual 409 field error.
- If someone declines on Discord's consent screen, the callback answers 400 because `code` is missing.
