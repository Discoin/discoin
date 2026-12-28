# Discoin client library specification

This document is the complete specification of a Discoin client library. It works for any programming language. Libraries built from it in different languages have the same types, the same methods, the same errors and the same behaviour. Only the spelling follows each language.

You are implementing this library in the language you were asked for. This document is all you need.

## 1. Rules for the implementer

1. **MUST** and **MUST NOT** are strict. Where a choice is left to the language, the text says so. Everywhere else, do what is written.
2. Build everything in this document and nothing else. No extra methods, options, caches, events, helpers or fallbacks. Section 14 lists what to leave out on purpose.
3. Never hide a problem. When data is missing or malformed, raise the error this document names. Never put a default value in its place.
4. If this document and the usual habits of the language disagree on spelling, the language wins. If they disagree on behaviour, this document wins.
5. Write the tests of section 12 along with the library. The library is done when section 13 is met.
6. Every choice is made here, except one: you may propose other third party packages. See "Third party packages" below. Don't reopen anything else.

### Spelling

Names here are written in `camelCase` for methods and fields and `PascalCase` for types. Change them to the convention of the language and nothing more: `createTransaction` is `create_transaction` in Python and Rust, and `CreateTransaction` in Go and C#. Don't shorten, translate or reorder names. Error types end in `Error`, or in `Exception` where the language expects that.

A field has the name it has in the JSON, in the spelling of the language: `fromCurrencyId` is `from_currency_id` in Python. `change24h` is `change_24h` in snake case and `Change24h` in Pascal case.

### Language choices

| Language | Style | HTTP | JSON | Money type | Logger |
| --- | --- | --- | --- | --- | --- |
| TypeScript, JavaScript | async, ES modules, Node 20 or later | built in `fetch` | built in | `Decimal` from `decimal.js` | `console` |
| Python | `asyncio`, Python 3.10 or later | `aiohttp` | built in | `Decimal` | `logging` |
| C# | `async`, .NET 8 or later | `HttpClient` | `System.Text.Json` | `decimal` | `ILogger` from `Microsoft.Extensions.Logging.Abstractions` |
| Java | blocking, Java 17 or later | `java.net.http` | Jackson | `BigDecimal` | `System.Logger` |
| Kotlin | `suspend` functions | `java.net.http` | `kotlinx.serialization` | `BigDecimal` | `System.Logger` |
| Go | blocking, `context.Context` first | `net/http` | `encoding/json` | `decimal.Decimal` from `github.com/shopspring/decimal` | `*slog.Logger` |
| Rust | async on `tokio` | `reqwest` | `serde_json` | `Decimal` from `rust_decimal` | `tracing` |
| PHP | blocking, PHP 8.2 or later | cURL extension | built in | `BigDecimal` from `brick/math` | `LoggerInterface` from `psr/log` |
| Ruby | blocking | `net/http` | built in | `BigDecimal` | `Logger` |

For any other language: use async if most libraries of that language are async, use the standard library for HTTP and JSON if it has them, and otherwise the most used package for each. In every language, the only runtime dependencies are the packages of the table, or the ones the user chose instead, and the usual date and time package where the standard library has none.

In an async library, handlers are async too.

### Third party packages

The third party packages in the table, such as `aiohttp` or Jackson, are the default. If you know a better one for this language, propose it to the user **before you write code**:

- Name the package and say in one or two sentences what it does better for this library.
- Propose it only if the library can still do everything in this document with it. For an HTTP package, that means above all telling a connection that was never made from one that broke (section 7), a limit on the whole attempt, reusing connections and never repeating a POST by itself.
- The user decides. Never switch on your own. Without an answer, use the table.
- For a language that isn't in the table, propose the packages you need in the same way, and go on with your proposal if there is no answer.

Whatever is chosen, the library behaves the same from the outside. No type or error of a package appears in its public names, except the money type, the logger and what the language uses for cancelling. Bots build on the money type, so its package can't change after the first release without a new major version.

The rest of the table is fixed: the style, the oldest supported version, and what is built into the language. Money is always an exact decimal, whatever package it comes from.

## 2. Background

Discoin is an exchange for the currencies of Discord bots. A user of one bot converts coins into the currency of another bot. Discoin itself never holds a user's coins. Each bot adds and removes coins in its own database, and Discoin records what each bot has to do.

- A **currency** belongs to one bot. A bot can run several currencies.
- A **transaction** converts an `amount` of one currency into a `payout` in another, for one Discord user. The **sending bot** runs the currency it comes from. The **receiving bot** runs the currency it goes to. One bot can be both.
- The **token** identifies a bot, not a currency.

### Life of a transaction

1. The sending bot takes `amount` coins from the user and creates the transaction. It is `Pending`.
2. The receiving bot gives the user `payout` coins and marks it `Completed`. If it can't pay, it marks it `Refunded`.

| Status | Meaning | Receiving bot | Sending bot |
| --- | --- | --- | --- |
| `Pending` | Waiting for the receiving bot | Pay `payout`, then complete it | Wait |
| `Completed` | The receiving bot paid | Done | Done. An event tells it |
| `Refunded` | The receiving bot turned it down | Done | Give `amount` back |
| `Cancelled` | Discoin cancelled it while it was Pending | Don't pay. If it already paid, take `payout` back | Give `amount` back |
| `Reversed` | Discoin undid it after it was Completed | Take `payout` back | Give `amount` back |

Discoin cancels a transaction when it is still Pending 24 hours after `submittedAt`, when the user is blocked, or when a currency or bot is deactivated or removed.

`Refunded`, `Cancelled` and `Reversed` are called **undone**. Discoin keeps a list of undone transactions for each bot, on both sides, until the bot marks each one handled. Events report them too, but an event can be missed and the list can't. So a bot gives back and takes back coins from the list, never from an event.

### How a bot hears about transactions

Discoin writes an **event** for each side of a transaction:

| Goes to | Event | When |
| --- | --- | --- |
| Receiving bot | `transaction.created` | A user converted into its currency |
| Receiving bot | `transaction.cancelled` | It became Cancelled |
| Receiving bot | `transaction.reversed` | It became Reversed |
| Sending bot | `transaction.sent.completed` | The receiving bot completed it |
| Sending bot | `transaction.sent.refunded` | The receiving bot refunded it |
| Sending bot | `transaction.sent.cancelled` | It became Cancelled |
| Sending bot | `transaction.sent.reversed` | It became Reversed |

A bot that runs both currencies gets the events of both sides. A bot gets no event for creating a transaction. A bot gets its events in one of two ways, never both:

- **Webhook**: the owner sets an https URL, and Discoin posts each event to it, signed.
- **Event feed**: the bot has no URL, claims its events with a request and reports what it did with each one.

## 3. Data types

### General rules

- **IDs** of currencies, transactions and bots are UUIDs. Discord user IDs are 17 to 20 digits. Both MUST be strings, everywhere. A Discord ID doesn't fit in a double, so never turn it into a number.
- **Event IDs and attempts** are integers. Use a 64 bit type where the language has one.
- **Money** is an exact decimal in every language, never a float, because bots add and subtract it. Use the type of the table in section 1. For another language, use the decimal type of the standard library, or the most used decimal package if there is none. A method that takes money takes that type only. Where the language doesn't check types by itself, like Python and JavaScript, anything else raises the usual argument error before a request is sent, because the API can't see that a float was already rounded. Never round.
- **Reading money:** the API sends JSON numbers. Make the decimal from the text of the number. If the JSON parser only gives a float, as in JavaScript and PHP, make it from the shortest text that gives that float back, like `String(value)` in JavaScript or `BigDecimal::fromFloatShortest` in PHP. That is the text the API sent. Never use the binary value of the float.
- **Sending money:** the API takes a JSON number or a JSON string, and both keep every digit. Send whichever the JSON writer makes from a decimal without going through a float, always in plain notation without an exponent: `12.5` or `"12.5"`.
- **Timestamps** become the usual date and time type of the language, in UTC. The API sends ISO 8601 with a `Z` and either no fraction or 6 digits: `2026-11-20T14:02:11Z` or `2026-11-20T15:30:00.250000Z`. Accept any fraction of up to 9 digits, and drop the digits the type can't hold. Anything else raises `InvalidDataError`.
- **Statuses, event names and trigger kinds** are plain strings in the models, with named constants for the known values. A value the library doesn't know MUST be kept as it came and MUST NOT raise an error. The API can add values later.
- **Extra JSON fields** are ignored.
- **A missing field, or one of the wrong type,** raises `InvalidDataError`. Only the fields marked "or null" may be null. Where a table says the field can be absent, absent and null both give null.
- **Check presence and type only.** Don't check the format of an ID or an abbreviation, or the length of a list.
- Models are read only where the language allows it.

### Currency

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | string | UUID |
| `abbreviation` | string | 3 or 4 capital letters, like `OAT` |
| `name` | string | Like `Oats` |
| `reserve` | money | Coins in the exchange. More coins means a lower value |
| `active` | boolean | Always true in the public list |
| `change24h` | float | Change in value over 24 hours, as a ratio: `0.0213` is up 2.13% |
| `valueHistory` | list of float | One value a day for the last 7 days, oldest first. The last item is the value now. At most 8 items, and fewer for a new currency |

`change24h` and `valueHistory` are 64 bit floats in every language. They are rates to show, not coins.

### CurrencyLabel

| Field | Type | Meaning |
| --- | --- | --- |
| `abbreviation` | string | |
| `name` | string | |
| `removed` | boolean | True when the currency was removed. Its abbreviation may now belong to another currency, so show the name |

### Transaction

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | string | UUID. Also the user's receipt |
| `userId` | string | Discord ID of the user |
| `fromCurrencyId` | string | |
| `toCurrencyId` | string | |
| `fromCurrency` | CurrencyLabel | |
| `toCurrency` | CurrencyLabel | |
| `amount` | money | Coins sent, in the "from" currency |
| `payout` | money | Coins to pay, in the "to" currency |
| `status` | string | See the constants below |
| `submittedAt` | timestamp | |
| `handledAt` | timestamp or null | When it left Pending. Null while Pending, never absent |

### EventTransaction

The same as Transaction without `fromCurrency` and `toCurrency`. It is a copy of the transaction from the moment the event was written, so its status can be out of date.

### TransactionEvent

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | integer | ID of the event in the feed, or of the delivery on a webhook. 0 on a webhook test |
| `attempt` | integer or null | How many times the feed has handed this event out, starting at 1. Required on an event from the feed. Always null on an event from a webhook, where the JSON has no such field |
| `event` | string | See the constants below |
| `test` | boolean | True only for the Test button on the Bot owner page |
| `transaction` | EventTransaction | |
| `triggeredBy` | Trigger or null | Who caused it. Can be absent |

### Trigger

| Field | Type | Meaning |
| --- | --- | --- |
| `kind` | string | `admins` or `owner`: who blocked the user |
| `botId` | string or null | The bot whose owner blocked the user. Can be absent |

### Constants

| Group | Values |
| --- | --- |
| `TransactionStatus` | `Pending`, `Completed`, `Refunded`, `Cancelled`, `Reversed` |
| `EventName` | `transaction.created`, `transaction.cancelled`, `transaction.reversed`, `transaction.sent.completed`, `transaction.sent.refunded`, `transaction.sent.cancelled`, `transaction.sent.reversed` |
| `TriggerKind` | `admins`, `owner` |

These are groups of string constants, not enum types, because the fields are plain strings. Name each constant after its value, without the `transaction.` prefix: `TransactionStatus.Pending`, `EventName.Created`, `EventName.SentCompleted`, `TriggerKind.Owner`, in the spelling of the language.

## 4. Client

One type, `DiscoinClient`. It is created with these options, passed the way the language usually passes named options:

| Option | Default | Meaning |
| --- | --- | --- |
| `token` | none, required | The bot's API token or test token |
| `baseUrl` | `https://discoin.dev/api` | No slash at the end. Remove one if given |
| `timeoutSeconds` | 30 | Above 0. Limit for one attempt, from connecting to the last byte of the answer |
| `maxRetries` | 5 | 0 or more. How many times a failed request is sent again. 0 turns retries off |
| `logger` | the global logger of the language, or standard error if it has none, as in C#, PHP and Ruby | Leave the option out if libraries of that language always use a global logger. Where loggers have names, the name is `discoin` |

- An option that is left out takes its default. A 0 that was given is a 0. In a language where an unset number looks like 0, such as Go, use a form that can tell the two apart.
- These raise the language's usual error for a bad argument when the client is created: a token that is empty or has a character outside visible ASCII (0x21 to 0x7E), such as a space or a line break; a `baseUrl` that isn't an http or https URL; a `timeoutSeconds` or `maxRetries` out of range. The error text MUST NOT contain the token.
- **Test token warning**: when the token starts with `dsc_test_`, creating the client MUST log one warning with exactly this text: `This client uses a Discoin test token. Its transactions are simulated and no coins move.`
- One client MUST be safe to use from many tasks at once, or many threads in a blocking library, and MUST reuse connections.
- If the HTTP client of the language has to be closed, the client has a `close` method and works with the language's usual construct for that (`async with`, `using`, `defer`).
- Never write the token or the webhook secret to a log or into an error message.
- Where the language has a usual way to cancel (`AbortSignal`, `CancellationToken`, `context.Context`, task cancellation), every method supports it, and cancelling also ends a wait between retries. A cancelled call ends the way cancelled calls end in that language, not with a `DiscoinError`.

### Requests

- Send `Accept: application/json` and `User-Agent: discoin-<language>/<version of the library>`. The language is one of `javascript` (also for TypeScript), `python`, `csharp`, `java`, `kotlin`, `go`, `rust`, `php` or `ruby`, or the lowercase name of another language. Headers the HTTP client adds by itself are fine.
- Send `Authorization: Bearer <token>` on the methods marked "token" in section 5, and on no others.
- Send bodies as JSON with `Content-Type: application/json`. A request without a body has no `Content-Type`.
- Percent encode every value placed in a path or a query.
- A path value that is empty, `.` or `..` raises the language's usual error for a bad argument, without a request. URL rules would turn it into another route.
- Leave an optional query parameter out when it isn't given.
- Write money in a query in plain decimal notation, without an exponent: `12.5`. For a JSON body, see "Sending money" in section 3.
- Don't follow redirects.
- Turn off retries the HTTP client does by itself. If that isn't possible, make sure it never repeats a POST.
- **Don't check arguments the API checks.** Pass the user ID, the amount, the limits and the IDs on as they are, and raise the error the API answers. The rules then live in one place and are the same for every language.

## 5. Methods

`id` in a path is the method's argument. Any 2xx is a success. A method that returns nothing ignores the body: those answers are a 204 with an empty body, although they carry `Content-Type: application/json`.

| Method | Request | Token | Returns |
| --- | --- | --- | --- |
| `listCurrencies()` | `GET /currencies` | no | list of Currency |
| `getCurrency(abbreviation)` | `GET /currencies/{abbreviation}` | no | Currency |
| `getQuote(fromCurrencyId, toCurrencyId, amount)` | `GET /quote?fromCurrencyId=&toCurrencyId=&amount=` | no | money, the `payout` field |
| `createTransaction(newTransaction)` | `POST /transactions` | token | Transaction |
| `listPendingTransactions(currencyId?)` | `GET /transactions/pending?currencyId=` | token | list of Transaction |
| `completeTransaction(id)` | `PATCH /transactions/{id}` with `{"status": "Completed"}` | token | Transaction |
| `refundTransaction(id)` | `PATCH /transactions/{id}` with `{"status": "Refunded"}` | token | Transaction |
| `listUndoneTransactions(currencyId?, limit?)` | `GET /transactions/undone?currencyId=&limit=` | token | list of Transaction |
| `markTransactionHandled(id)` | `PUT /transactions/{id}/handled`, no body | token | nothing |
| `claimEvents(limit?)` | `POST /events/claim?limit=`, no body | token | list of TransactionEvent, from the `events` field |
| `reportEvent(id, handled)` | `POST /events/{id}/result` with `{"handled": true}` or `{"handled": false}` | token | nothing |
| `runEventLoop(handler)` | section 8 | token | nothing, runs until stopped |
| `runUndoneLoop(handler)` | section 9 | token | nothing, runs until stopped |

`newTransaction` has the fields `userId`, `fromCurrencyId`, `toCurrencyId` and `amount`, all required. Pass them by name: as an object, keyword arguments or a struct. Group optional arguments the way the language usually does.

What the documentation comment of each method must tell its users:

- **listCurrencies**: only active currencies.
- **getCurrency**: any case. 404 when no active currency has that abbreviation. Use it, or `listCurrencies`, to turn what a user typed into an ID. The other methods take IDs. An empty abbreviation, `.` and `..` raise the bad argument error of section 4, so a bot that passes on what a user typed handles that error too.
- **getQuote**: what the conversion would pay right now. The rate moves with every trade, so the real payout can differ.
- **createTransaction**: `fromCurrencyId` must be one of the bot's own currencies. `amount` is above 0, at most 1,000,000,000, with at most 2 decimals. Take the coins from the user first. See section 7 for what to do when it fails. Don't cancel it: a call that is cancelled after it was sent may still have created the transaction, so treat it like an `OutcomeUnknownError`.
- **listPendingTransactions**: transactions into the bot's currencies that wait for it, oldest first. All of them, without pages.
- **completeTransaction, refundTransaction**: only for a Pending transaction into one of the bot's currencies. A 400 means it is no longer Pending.
- **listUndoneTransactions**: oldest undone first, on both sides. Give coins back and take them back from this list, not from events. `limit` is 1 to 100, and the API uses 50 without one. A transaction stays on the list until it is marked, so there are no pages.
- **markTransactionHandled**: safe to repeat.
- **claimEvents**: hides the returned events from later claims for 2 minutes. `limit` is 1 to 100, and the API uses 100 without one. If one event can't be decoded, the call raises `InvalidDataError` for all of them.
- **reportEvent**: `true` finishes the event. `false` brings it back later: after 1 minute, then 2, 4, 8, 16, 32 and 64. After 8 tries the API stops sending it.

## 6. Errors

Every error of the library extends `DiscoinError`, except bad arguments and cancelling. In a language without inheritance, use one error type with these variants.

| Error | When | Fields |
| --- | --- | --- |
| `ApiError` | The API answered with a status that is not 2xx | below |
| `NetworkError` | No answer: the connection failed, broke or timed out, also in the middle of a 2xx answer | the original error as the cause |
| `InvalidDataError` | A 2xx answer or a webhook body that is not JSON, or doesn't match section 3 | the original error as the cause, if there is one |
| `OutcomeUnknownError` | Only from `createTransaction`, see section 7 | the `ApiError`, `NetworkError` or `InvalidDataError` it stands for, as the cause |
| `InvalidSignatureError` | Only from `parseWebhook`, see section 10 | |

Fields of `ApiError`:

| Field | Type | Meaning |
| --- | --- | --- |
| `status` | integer | HTTP status of the answer, not the one in the body |
| `message` | string | A sentence meant for people. Fit to show to a user |
| `field` | string or null | The input at fault, like `amount` or `toCurrencyId` |
| `maxAmount` | money or null | The most the user can send right now. Only on a 400 for a daily cap. It can be 0 |
| `retryAfter` | integer or null | Seconds, from the `Retry-After` header, whatever the body is. Null when the header is missing or not a whole number |

The API answers every error with this body. `maxAmount` is left out except for a daily cap.

```json
{"status": 400, "message": "This would take the user past TKT's daily cap. They can send at most 191.02 OAT right now.", "field": "amount", "maxAmount": 191.02}
```

A proxy in front of the API can answer without that body, for example a 502 with HTML. The body is usable when it is a JSON object whose `message` is a string, whose `field` is a string, null or absent, and whose `maxAmount` is a number, null or absent. When it isn't, or when the connection breaks or times out after the status and before the end of the body, raise `ApiError` with the HTTP status, the message `HTTP <status>`, and null for `field` and `maxAmount`.

The printed text of an `ApiError` is `<message> (status <status>, field <field>)`, or `<message> (status <status>)` when `field` is null. In a language where an error has one built in message, like `message` in JavaScript or `getMessage()` in Java, that one is the bare sentence, and the longer text is what printing the error gives. In Go, `Error()` gives the longer text and the `Message` field the bare sentence.

An `OutcomeUnknownError` MUST NOT be mistaken for its cause. Where matching an error type also matches its causes, like `errors.As` in Go, keep the cause in a field and don't unwrap to it. A bot that takes it for an `ApiError` would give coins back for a transaction that exists.

Statuses:

| Status | Meaning |
| --- | --- |
| 400 | An input is wrong, a currency is inactive or paused by its owner, a daily cap is reached, or the transaction is not in the right state |
| 401 | The token is missing or not valid |
| 403 | The currency or transaction belongs to another bot, or the user is blocked |
| 404 | The currency, transaction or event doesn't exist |
| 409 | On the event feed: the bot has a webhook URL, or the event was never claimed or is already finished |
| 422 | `limit` of `claimEvents` is out of range |
| 429 | More than 1200 requests in a minute from this IP address. `Retry-After` says how long to wait |
| 5xx | The API or its proxy failed |

Don't make a separate error type for each status. Callers check `status`.

## 7. Retries

Every method except `createTransaction` is safe to send twice, so the library sends it again after:

- a `NetworkError`
- a 5xx
- a 429

Anything else is raised at once.

- The wait before retry number `n` is `2^(n-1)` seconds: 1, 2, 4, 8, 16, and never more than 30. No random part.
- After a 429 with `retryAfter`, wait that many seconds instead, also when it is more than 30. It still counts as a retry. After a 5xx, don't use `retryAfter`.
- After `maxRetries` retries, raise the last error.
- Log each retry as a warning, in this form: `GET /currencies failed: <printed text of the error>. Retrying in 2 seconds`. The path is without the base URL and the query.

After a lost answer, a repeated `completeTransaction` or `refundTransaction` can answer 400, because the first one did arrive. Don't hide that in the library. Section 11 shows how a bot deals with it. In the same way, a repeated `reportEvent` can answer 409, and the events of a claim whose answer was lost come back by themselves a few minutes later.

### createTransaction

The API has no way to recognize a repeated `POST /transactions`. Sending it twice can convert the user's coins twice. So it has its own rules:

| What happened | What the library does |
| --- | --- |
| 429 | Nothing was created. Wait and send again, like above |
| The connection was never made: name not found, connection refused, TLS failed | Nothing was sent. Send again, like above, and raise `NetworkError` in the end |
| Any other 3xx or 4xx | Raise `ApiError`. Nothing was created |
| 5xx, any timeout, a connection that broke before the status came, a 2xx that breaks off or can't be read | Raise `OutcomeUnknownError` at once. Never send again |
| It isn't certain that the connection was never made | Treat it as sent: raise `OutcomeUnknownError` |

A timeout always counts as sent, also when it came while connecting, and also when the operating system gave up before `timeoutSeconds` and the HTTP client calls it a failed connection, like `ETIMEDOUT`. HTTP clients differ in how they report that, and the libraries must not.

## 8. Event loop

`runEventLoop(handler)` serves a bot that has no webhook URL. The handler gets one TransactionEvent. Returning means it was handled. Raising means it was not.

```
repeat until stopped:
    events = claimEvents(limit 100), but decode each event on its own
        on ApiError with a 3xx or 4xx status other than 429: raise it and end the loop
        on any other DiscoinError, also an answer without a list of events:
            log an error, wait 30 seconds, start over

    for each event, in the order received, one at a time:
        if stopped: return
        if the event can't be decoded: log an error, handled = false
        else: call handler(event)
            it returns: handled = true
            it raises: log an error with the event ID, handled = false
        reportEvent(event.id, handled)
            on DiscoinError: log a warning with the event ID, go on

    if fewer than 100 events came: wait 2 seconds
```

- An event that can't be decoded and has no integer `id` is logged and skipped, since it can't be reported.
- A 409 on the claim means the bot has a webhook URL, and a 401 means the token is wrong. Neither gets better by waiting. That is why the loop ends.
- **Stopping** uses the language's way to cancel, and the loop then ends the way a cancelled call ends in that language. In a language without one, such as PHP or Ruby, both loops take an optional function `shouldStop`. The loop calls it before each item and once a second during every wait, retry waits of the claim or the list included, and returns when it answers true.
- When a stop comes while the handler runs, the handler finishes and the event is reported as usual, retries included. Then the loop ends. The stop never cancels the handler or the report after it, so a context or token the handler receives is not the one that was cancelled. If the language can't keep a handler running through a cancel, leave the event unreported: it comes back.
- **Raising** is anything that ends the handler other than returning: also a panic in Go or Rust, an `Error` in PHP, and a cancel or timeout error from inside the handler while the loop itself was not stopped. None of them ends the loop. A request to end the whole program, like `sys.exit` or Ctrl+C in Python, is not one of them: let it through.
- Run one event loop per bot.

## 9. Undone loop

`runUndoneLoop(handler)` serves every bot, with or without a webhook URL. The handler gets one Transaction. Returning means the bot has moved its coins, and the loop marks the transaction handled. Raising means it has not, and the transaction comes back on the next pass.

```
repeat until stopped:
    batch = listUndoneTransactions(limit 100), but decode each transaction on its own
        on ApiError with a 3xx or 4xx status other than 429: raise it and end the loop
        on any other DiscoinError, also an answer that isn't a list:
            log an error, wait 60 seconds, start over

    for each transaction, in the order received, one at a time:
        if stopped: return
        if the transaction can't be decoded: log an error, go to the next one
        call handler(transaction)
            it raises: log an error with the transaction ID, go to the next one
        markTransactionHandled(transaction.id)
            on DiscoinError: log a warning with the transaction ID, go to the next one

    if 100 came and all 100 were marked: start over at once
    otherwise: wait 60 seconds
```

The first pass starts at once. Stopping and raising work like in section 8, with the mark in place of the report.

The API lists the oldest 100 and has no pages, so a transaction whose handler always raises stays at the front. The documentation comment tells users: raise only when trying again can help. If the bot can never deal with a transaction, log it and return.

## 10. Webhooks

A function that needs no client: `parseWebhook(body, signature, secret)`, returning a TransactionEvent.

- `body`: the raw bytes of the request, before any parsing.
- `signature`: the value of the `Discoin-Signature` header, or null when it is missing.
- `secret`: the webhook secret from the Bot owner page. It starts with `whsec_`. Use the whole string as the key, prefix included. An empty secret raises the language's usual error for a bad argument, because anybody could sign with it.

Steps:

1. Compute the HMAC SHA-256 of `body` with the UTF-8 bytes of `secret` as the key, as lowercase hex.
2. Compare it with `signature` in constant time. If it is missing or different, raise `InvalidSignatureError`.
3. Only then parse the JSON. If it can't be read, raise `InvalidDataError`.

Test vector. The body is this one line of 463 bytes, without a line break at the end:

```
{"id":4182,"event":"transaction.cancelled","test":false,"transaction":{"id":"019a7c3e-5b21-7a4f-9c3d-2e81f0a9b6d4","fromCurrencyId":"0198a1c2-7f3e-7b10-9a4d-3c5e8f1b2a60","toCurrencyId":"0198a1c2-7f3e-7c22-8b5e-4d6f9a2c3b71","amount":250.0,"payout":23.5,"status":"Cancelled","submittedAt":"2026-11-20T14:02:11Z","handledAt":"2026-11-20T15:30:00.250000Z","userId":"412358906715234305"},"triggeredBy":{"kind":"owner","botId":"019a8b20-1a01-7c10-9e01-6a1b2c3d4e01"}}
```

- Secret: `whsec_spec_example_secret`
- Signature: `394386a03519e2acf8aa07844710317d86d302fd12a1dbc279438929c7244bbc`

What the README must tell webhook users:

- Answer 2xx within 10 seconds. Anything else, a redirect included, counts as failed.
- Discoin tries 8 times in all, waiting 1, 2, 4, 8, 16, 32 and 64 minutes. A retry has the same `id`.
- Answer 401 when `parseWebhook` raises `InvalidSignatureError`.
- Run `onEvent` of section 11 before answering, and answer 500 when it raises. Discoin then sends the event again. The same happens when it takes longer than 10 seconds, which does no harm because of rule 1 of section 11.

The library starts no web server.

## 11. Using it in a bot

The README MUST contain this example, written in the language, with short comments. `store` is the bot's own database and belongs to the bot author. The library doesn't contain it.

Three rules keep coins right, and the README states them:

1. Save the transaction ID in the same database transaction that moves the coins, and check it first. Discoin can tell a bot the same thing twice, and both loops can meet the same transaction. So never pay an ID that was paid or undone before, and never undo one twice.
2. Never pay a test event.
3. Keep both loops running, or a webhook handler and the undone loop.

```
start:
    try settlePending(), on any error: log it and go on
    run at the same time:
        client.runEventLoop(onEvent)
        client.runUndoneLoop(onUndone)

onEvent(event):
    if event.event is "transaction.sent.completed":
        tell the user that event.transaction.id was paid     # moves no coins
        return
    if event.event is not "transaction.created": return      # undone: the undone loop moves the coins
    if event.test:
        client.completeTransaction(event.transaction.id)     # passes the test, pays nobody
        return
    settlePending()

settlePending():
    for t in client.listPendingTransactions():
        store.payOnce(t.id, t.userId, t.toCurrencyId, t.payout)      # does nothing if t.id was paid or undone before
        try client.completeTransaction(t.id)
        on ApiError with status 400: continue    # no longer Pending. If it was cancelled, onUndone takes the payout back
        if anything else fails, payOnce included: log it with t.id and continue
    if something failed: raise                   # the event then comes back and the rest is tried again

onUndone(t):
    in one database transaction, only if t.id was not undone before:
        if t.fromCurrencyId is mine: give t.amount back to t.userId
        if t.toCurrencyId is mine and store.wasPaid(t.id): take t.payout back from t.userId
        save that t.id was undone

convert(userId, amount, from, to):
    store.take(userId, from.id, amount)
    try t = client.createTransaction(userId, from.id, to.id, amount)
    on OutcomeUnknownError, or when the call was cancelled:
        log it for the bot owner                 # it may exist, so keep the coins and don't send again
        tell the user the conversion is being checked
        return
    on ApiError or NetworkError:
        store.give(userId, from.id, amount)      # nothing was created
        tell the user: the message of the ApiError, or that Discoin can't be reached
        return
    tell the user t.payout and t.id
```

- In a language that can't run two endless loops at the same time, such as PHP, run each one in its own process with the same database.
- Every undone transaction comes as an event and in the undone list. Only `onUndone` moves coins for it.
- The event is only a signal. The pending list is the truth, so a bot that was offline, or that gets an event twice, still pays each transaction once.
- With a webhook, replace `runEventLoop` with a web route that calls `parseWebhook` and then `onEvent`.
- After an `OutcomeUnknownError`, the user can look for the transaction under My transactions on the Discoin website.

### Test token

The Bot owner page also gives out a test token, which starts with `dsc_test_`. The library needs no special case for it beyond the warning in section 4. The README explains what it does:

- `createTransaction` checks everything like a real one and answers a `Pending` transaction, but no coins move on Discoin.
- The owner completes, refunds or cancels it on the Bot owner page. Refunded and cancelled ones then show in `listUndoneTransactions`.
- `listPendingTransactions` and `claimEvents` are always empty, so both loops run but no event comes, not even `transaction.sent.completed`. Completing, refunding and reporting answer 404.
- Test transactions are deleted after 24 hours.
- Never give a test token to a bot with real users. It would take their coins, and nothing would be traded.

To test incoming transactions, the owner presses Test on the Bot owner page. That sends an event with `test` set to true to the bot with the normal token.

## 12. Tests

Write these tests against a local HTTP server, inside the test process or in one the tests start, never against the real API. Waits MUST NOT really pass in tests: put the wait behind something the tests can replace and record. That seam is internal, not a public option.

Base data for the tests:

```json
{"id": "019a7c3e-5b21-7a4f-9c3d-2e81f0a9b6d4", "fromCurrencyId": "0198a1c2-7f3e-7b10-9a4d-3c5e8f1b2a60", "toCurrencyId": "0198a1c2-7f3e-7c22-8b5e-4d6f9a2c3b71", "amount": 250.0, "payout": 23.5, "status": "Pending", "submittedAt": "2026-11-20T14:02:11Z", "handledAt": null, "fromCurrency": {"abbreviation": "OAT", "name": "Oats", "removed": false}, "toCurrency": {"abbreviation": "TKT", "name": "Tickets", "removed": false}, "userId": "412358906715234305"}
```

```json
{"id": "0198a1c2-7f3e-7b10-9a4d-3c5e8f1b2a60", "abbreviation": "OAT", "name": "Oats", "reserve": 1250000.0, "active": true, "change24h": 0.0213, "valueHistory": [0.97, 0.99, 1.02, 1.01, 1.04]}
```

```json
{"events": [{"id": 41, "attempt": 1, "event": "transaction.created", "test": false, "transaction": {"id": "019a7c3e-5b21-7a4f-9c3d-2e81f0a9b6d4", "userId": "412358906715234305", "fromCurrencyId": "0198a1c2-7f3e-7b10-9a4d-3c5e8f1b2a60", "toCurrencyId": "0198a1c2-7f3e-7c22-8b5e-4d6f9a2c3b71", "amount": 250.0, "payout": 23.5, "status": "Pending", "submittedAt": "2026-11-20T14:02:11.507000Z", "handledAt": null}}]}
```

**Requests**

1. Each method of section 5 sends the right verb, path, query and body, and returns the decoded value. One table driven test.
2. The token header is on the token methods and not on the three public ones.
3. Optional parameters that aren't given are not in the query.
4. `getCurrency("a b/c")` requests `/currencies/a%20b%2Fc`. An empty abbreviation, `.` and `..` raise the usual argument error and send nothing.
5. A base URL with a slash at the end gives the same paths as one without.

**Data**

6. A timestamp without a fraction and one with 6 digits both decode to the right moment in UTC.
7. An unknown status, an unknown event name and an extra field are kept or ignored, without an error.
8. A transaction without `payout`, one with a number as `userId`, and a claimed event without `attempt` raise `InvalidDataError`.
9. A 204 with a JSON content type and no body is a success.

**Errors and retries**

10. A daily cap 400 gives an `ApiError` with `status`, `message`, `field` and `maxAmount`, and is sent once.
11. A 502 with an HTML body gives an `ApiError` with status 502 and the message `HTTP 502`, after 6 requests and the waits 1, 2, 4, 8, 16.
12. A 429 with `Retry-After: 60` followed by a 200 succeeds after one wait of 60.
13. `createTransaction` on a 500 raises `OutcomeUnknownError` after 1 request, and a check for `ApiError` doesn't match it.
14. `createTransaction` whose connection is closed without an answer, and one that times out, raise `OutcomeUnknownError` after 1 request.
15. `createTransaction` on a port where nothing listens raises `NetworkError` after the waits 1, 2, 4, 8, 16.
16. `createTransaction` on a 429 followed by a 201 returns the transaction.

**Loops**

17. The event loop reports `true` for a handler that returns and `false` for one that raises, and still calls the handler for the next event.
18. The event loop raises the `ApiError` when a claim answers 409 or 302, and goes on after a claim that failed with a 500 on every try.
19. The event loop claims again at once after 100 events, and waits 2 seconds after fewer.
20. The undone loop marks a transaction whose handler returned. It doesn't mark one whose handler raised or one that can't be decoded, and goes on with the next.
21. The undone loop waits 60 seconds after 100 transactions of which one failed.
22. Both loops end when they are stopped during a wait. When stopped while a handler runs, the event is still reported and no other handler is called.

**Webhooks and tokens**

23. The test vector of section 10 is accepted and decodes to the right event, with a null `attempt`.
24. A changed body, a wrong signature and a missing signature raise `InvalidSignatureError`.
25. A `dsc_test_` token logs the warning once. Another token logs nothing.
26. An empty token, a token with a line break at the end and an empty webhook secret raise the usual argument error, and its text doesn't contain the token.

**Money**

27. A `reserve` of `99999999999999.98` decodes to exactly that. The sum of the amounts `0.1` and `0.2` is sent by `createTransaction` and `getQuote` as exactly `0.3`. Where the language doesn't check types by itself, a float as the amount raises the usual argument error and sends nothing.

## 13. Done means

- Every type, method and error of this document exists, with the same names in the spelling of the language.
- All 27 tests of section 12 exist and pass. Name or number them so that each can be found.
- The formatter and linter that are standard for the language pass.
- Every public name has a documentation comment.
- The package is called `discoin`, or the closest name the language allows. Its first version is 0.1.0. It has no license unless you were told one, and you point that out at the end.
- The README has: how to install it, a first request in a few lines, the example and the three rules of section 11, the webhook notes of section 10, the first table of section 6 with the fields of `ApiError`, the retry rules of section 7 in short, and the test token part of section 11.

At the end, report anything in this document that was unclear, contradicted itself or could not be done in the language, and what you did about it. Don't settle such a point silently.

## 14. Left out on purpose

Don't build any of these:

- Other routes of the API. It has more, for its own website, and they can change without notice.
- Methods that take an abbreviation where this document says ID.
- Caching of currencies or quotes.
- Calculating payouts in the library. Always ask for a quote.
- Storage, saved state or duplicate detection. Those belong to the bot, next to its coins.
- A web server or web framework plugin for webhooks.
- Discord integration.
- Circuit breakers, queues of requests or rate limiting on the client side.
- Reading the token from an environment variable or a file.
