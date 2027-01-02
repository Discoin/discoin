# Discoin client library specification

This document is the complete specification of a Discoin client library. It works for any programming language. Libraries built from it in different languages have the same types, the same methods, the same errors and the same behaviour. Only the spelling follows each language.

You are implementing this library in the language you were asked for. This document is all you need.

## 1. Rules for the implementer

1. **MUST** and **MUST NOT** are strict. Where a choice is left to the language, the text says so. Everywhere else, do what is written.
2. Build everything in this document and nothing else. No extra methods, options, caches, events, helpers or fallbacks. Section 13 lists what to leave out on purpose.
3. Never hide a problem. When data is missing or malformed, raise the error this document names. Never put a default value in its place.
4. If this document and the usual habits of the language disagree on spelling, the language wins. If they disagree on behaviour, this document wins.
5. Write the tests of section 11 along with the library. The library is done when section 12 is met.
6. Every choice is made here, except one: you may propose other third party packages. See "Third party packages" below. Don't reopen anything else.

### Spelling

Names here are written in `camelCase` for methods and fields and `PascalCase` for types. Change them to the convention of the language and nothing more: `createTransaction` is `create_transaction` in Python and Rust, and `CreateTransaction` in Go and C#. Don't shorten, translate or reorder names. Error types end in `Error`, or in `Exception` where the language expects that.

A field has the name it has in the JSON, in the spelling of the language: `fromCurrencyId` is `from_currency_id` in Python. `change24h` is `change_24h` in snake case and `Change24h` in Pascal case.

### Language choices

| Language | Style | HTTP | WebSocket | JSON | Money type | Logger |
| --- | --- | --- | --- | --- | --- | --- |
| TypeScript, JavaScript | async, ES modules, Node 22 or later | built in `fetch` | built in `WebSocket`, with its `headers` option | built in | `Decimal` from `decimal.js` | `console` |
| Python | `asyncio`, Python 3.10 or later | `aiohttp` | `aiohttp` | built in | `Decimal` | `logging` |
| C# | `async`, .NET 8 or later | `HttpClient` | `ClientWebSocket` | `System.Text.Json` | `decimal` | `ILogger` from `Microsoft.Extensions.Logging.Abstractions` |
| Java | blocking, Java 17 or later | `java.net.http` | `java.net.http` | Jackson | `BigDecimal` | `System.Logger` |
| Kotlin | `suspend` functions | `java.net.http` | `java.net.http` | `kotlinx.serialization` | `BigDecimal` | `System.Logger` |
| Go | blocking, `context.Context` first | `net/http` | `github.com/coder/websocket` | `encoding/json` | `decimal.Decimal` from `github.com/shopspring/decimal` | `*slog.Logger` |
| Rust | async on `tokio` | `reqwest` | `tokio-tungstenite` | `serde_json` | `Decimal` from `rust_decimal` | `tracing` |
| PHP | blocking, PHP 8.2 or later | cURL extension | `phrity/websocket` | built in | `BigDecimal` from `brick/math` | `LoggerInterface` from `psr/log` |
| Ruby | blocking | `net/http` | `async-websocket` | built in | `BigDecimal` | `Logger` |

For any other language: use async if most libraries of that language are async, use the standard library for HTTP, WebSocket and JSON if it has them, and otherwise the most used package for each. In every language, the only runtime dependencies are the packages of the table, or the ones the user chose instead, and the usual date and time package where the standard library has none.

In an async library, the methods a bot overrides (section 8) are async too.

### Third party packages

The third party packages in the table, such as `aiohttp` or Jackson, are the default. If you know a better one for this language, propose it to the user **before you write code**:

- Name the package and say in one or two sentences what it does better for this library.
- Propose it only if the library can still do everything in this document with it. For an HTTP package, that means above all telling a connection that was never made from one that broke (section 7), a limit on the whole attempt, reusing connections and never repeating a POST by itself. A WebSocket package has to send request headers, give the close code and reason, and take messages of 1 MB.
- The user decides. Never switch on your own. Without an answer, use the table.
- For a language that isn't in the table, propose the packages you need in the same way, and go on with your proposal if there is no answer.

Whatever is chosen, the library behaves the same from the outside. No type or error of a package appears in its public names, except the money type, the logger and what the language uses for cancelling. Bots build on the money type, so its package can't change after the first release without a new major version.

The rest of the table is fixed: the style, the oldest supported version, and what is built into the language. Money is always an exact decimal, whatever package it comes from.

## 2. Background

Discoin is an exchange for the currencies of Discord bots. A user of one bot converts coins into the currency of another bot. Discoin itself never holds a user's coins. Each bot adds and removes coins in its own database, and Discoin records what each bot has to do.

- A **currency** belongs to one bot. A bot can run several currencies. People know a currency by its **abbreviation**, like `OAT`, which is unique among the currencies in use. The API works with IDs, which nobody sees. So the methods of the library take abbreviations and find the IDs themselves.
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

`Refunded`, `Cancelled` and `Reversed` are called **undone**. Discoin keeps a list of undone transactions for each bot, on both sides, until the bot marks each one handled. Events report them too, but an event can be missed and the list can't. So the library works from the list, and an event only tells it to look at once.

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

A bot that runs both currencies gets the events of both sides. A bot gets no event for creating a transaction. A bot gets its events from its **live feed**: it opens one connection, and the API sends each event down it the moment it happens. The bot never asks for events. It only reports what it did with each one.

The live feed can be closed for a bot, because its owner has the events sent to a URL of their own. The transactions of that bot are then handled there, and the library MUST NOT touch them. It is only used to create transactions. Section 9 says how.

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

### UndoneTransaction

Everything a Transaction has, plus one thing the bot still has to do. Only the undone list has this field.

| Field | Type | Meaning |
| --- | --- | --- |
| `action` | string | See the constants below |

| Action | What the bot does |
| --- | --- |
| `GiveBack` | It sent this transaction: give `amount` back to the user |
| `TakeBack` | It received this transaction: take `payout` back from the user, if the bot paid it |

A bot that runs both currencies gets the transaction twice, once for each action. Both entries have the same `id`, so an entry is only identified by `id` and `action` together.

### EventTransaction

The same as Transaction without `fromCurrency` and `toCurrency`. It is a copy of the transaction from the moment the event was written, so its status can be out of date. It has no abbreviations. The transactions of the pending and undone lists do.

### TransactionEvent

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | integer | ID of the event in the feed |
| `attempt` | integer | How many times the feed has handed this event out, starting at 1 |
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
| `UndoneAction` | `GiveBack`, `TakeBack` |

These are groups of string constants, not enum types, because the fields are plain strings. Name each constant after its value, without the `transaction.` prefix: `TransactionStatus.Pending`, `EventName.Created`, `EventName.SentCompleted`, `TriggerKind.Owner`, in the spelling of the language.

## 4. Client

One type, `DiscoinClient`. It is created with these options, passed the way the language usually passes named options:

| Option | Default | Meaning |
| --- | --- | --- |
| `token` | none, required | The bot's API token or test token |
| `baseUrl` | `https://discoin.dev/api` | No slash at the end. Remove one if given |
| `timeoutSeconds` | 30 | Above 0. Limit for one attempt, from connecting to the last byte of the answer. If the HTTP client also has a shorter limit for connecting that can't be changed, leave it |
| `maxRetries` | 5 | 0 or more. How many times a failed request is sent again. 0 turns retries off |
| `liveFeed` | true | Whether this client handles the transactions of the bot. Turn it off when something else handles them, and this client only creates transactions. See section 9 |
| `logger` | the global logger of the language, or standard error if it has none, as in C#, PHP and Ruby | Leave the option out if libraries of that language always use a global logger. Where loggers have names, the name is `discoin` |

- An option that is left out takes its default. A 0 that was given is a 0. In a language where an unset number looks like 0 and an unset boolean like false, such as Go, use a form that can tell the two apart.
- These raise the language's usual error for a bad argument when the client is created: a token that is empty or has a character outside visible ASCII (0x21 to 0x7E), such as a space or a line break; a `baseUrl` that isn't an http or https URL; a `timeoutSeconds` or `maxRetries` out of range. The error text MUST NOT contain the token.
- **Test token warning**: when the token starts with `dsc_test_`, creating the client MUST log one warning with exactly this text: `This client uses a Discoin test token. Its transactions are simulated and no coins move.`
- One client MUST be safe to use from many tasks at once, or many threads in a blocking library, and MUST reuse connections.
- If the HTTP client of the language has to be closed, the client has a `close` method and works with the language's usual construct for that (`async with`, `using`, `defer`).
- Never write the token to a log or into an error message.
- Where the language has a usual way to cancel (`AbortSignal`, `CancellationToken`, `context.Context`, task cancellation), every method supports it, and cancelling also ends a wait between retries. A cancelled call ends the way cancelled calls end in that language, not with a `DiscoinError`.

### Requests

- Send `Accept: application/json` and `User-Agent: discoin-<language>/<version of the library>`. The language is one of `javascript` (also for TypeScript), `python`, `csharp`, `java`, `kotlin`, `go`, `rust`, `php` or `ruby`, or the lowercase name of another language. Headers the HTTP client adds by itself are fine.
- Send `Authorization: Bearer <token>` on the methods marked "token" in section 5 and on the live feed, and on nothing else.
- Send bodies as JSON with `Content-Type: application/json`. A request without a body has no `Content-Type`.
- Percent encode every value placed in a path or a query.
- A path value that is empty, `.` or `..` raises the language's usual error for a bad argument, without a request. URL rules would turn it into another route.
- Leave an optional query parameter out when it isn't given.
- Write money in a query in plain decimal notation, without an exponent: `12.5`. For a JSON body, see "Sending money" in section 3.
- Don't follow redirects. If the WebSocket package can't turn that off, leave it for the live feed only.
- Turn off retries the HTTP client does by itself. If that isn't possible, make sure it never repeats a POST.
- **Don't check arguments the API checks.** Pass the user ID, the amount, the limits, the abbreviations and the IDs on as they are, and raise the error the API answers. The rules then live in one place and are the same for every language. The one exception is an amount with an exponent above 100 or below -100, where the money type can hold one: raise the usual argument error before any request. Written out, `1e-999999999` is a gigabyte of zeros.

## 5. Methods

`id` in a path is the method's argument. Any 2xx is a success. A method that returns nothing ignores the body: those answers are a 204 with an empty body, although they carry `Content-Type: application/json`.

| Method | Request | Token | Returns |
| --- | --- | --- | --- |
| `listCurrencies()` | `GET /currencies` | no | list of Currency |
| `getCurrency(abbreviation)` | `GET /currencies/{abbreviation}` | no | Currency |
| `getQuote(fromCurrency, toCurrency, amount)` | `GET /quote?fromCurrencyId=&toCurrencyId=&amount=` | no | money, the `payout` field |
| `createTransaction(newTransaction)` | `POST /transactions` with `userId`, `fromCurrencyId`, `toCurrencyId` and `amount` | token | Transaction |
| `getTransaction(id)` | `GET /transactions/{id}` | token | Transaction |
| `listPendingTransactions(currency?)` | `GET /transactions/pending?currencyId=` | token | list of Transaction |
| `completeTransaction(id)` | `PATCH /transactions/{id}` with `{"status": "Completed"}` | token | Transaction |
| `refundTransaction(id)` | `PATCH /transactions/{id}` with `{"status": "Refunded"}` | token | Transaction |
| `listUndoneTransactions(currency?, limit?)` | `GET /transactions/undone?currencyId=&limit=` | token | list of UndoneTransaction |
| `markTransactionHandled(id, action)` | `PUT /transactions/{id}/handled?action=`, no body | token | nothing |
| `run()` | section 9 | token | nothing, runs until stopped |

`newTransaction` has the fields `userId`, `fromCurrency`, `toCurrency` and `amount`, all required. Pass them by name: as an object, keyword arguments or a struct. Group optional arguments the way the language usually does.

### Abbreviations

`fromCurrency`, `toCurrency` and `currency` are abbreviations, in any case. No method takes a currency ID. Before the request of the table, the library gets the ID of each one with `GET /currencies/{abbreviation}`:

- Look them up one after the other, `fromCurrency` first, so that two unknown ones give the same error in every language.
- An unknown, inactive or removed currency makes the lookup answer 404, with a message like `No currency called ZZZ.` Raise that `ApiError`, and don't send the request of the table.
- Look them up on every call and never keep an ID. An owner can change an abbreviation, and another currency can take the old one. A kept ID would then send coins to the wrong currency.
- The lookups follow the general retry rules of section 7, also for `createTransaction`. Nothing was created yet when one fails.
- An error of the API names its own fields: `fromCurrencyId` stands for the `fromCurrency` argument, `toCurrencyId` for `toCurrency`, and `currencyId` for `currency`. Pass `field` on as it came.

A normal bot calls `run`, `createTransaction`, `getTransaction`, `getQuote`, `listCurrencies` and `getCurrency`. A client with `liveFeed` off doesn't need `run`. `run` uses the methods from `listPendingTransactions` to `markTransactionHandled` by itself. They are public for bots that need something else, and their documentation comments say so.

What the documentation comment of each method must tell its users:

- **listCurrencies**: only active currencies.
- **getCurrency**: any case. 404 when no active currency has that abbreviation.
- **Every method that takes an abbreviation**: 404 when no active currency has it. An empty one, `.` and `..` raise the bad argument error of section 4 before any request, so a bot that passes on what a user typed handles that error too.
- **getQuote**: what the conversion would pay right now. The rate moves with every trade, so the real payout can differ.
- **createTransaction**: `fromCurrency` must be one of the bot's own currencies. `amount` is above 0, at most 1,000,000,000, with at most 2 decimals. Take the coins from the user first. See section 7 for what to do when it fails. Don't cancel it: a call that is cancelled after it was sent may still have created the transaction, so treat it like an `OutcomeUnknownError`.
- **getTransaction**: one transaction the bot sent or received, in any status. Good for showing a user what became of theirs. It also returns the transactions of other users, so compare `userId` with the user who asks before showing it. 403 when it belongs to other bots, 404 when it doesn't exist. Don't move coins because of its answer: that happens in `onTransactionReceived` and `onTransactionUndone`. With a test token, only the bot's own test transactions exist.
- **listPendingTransactions**: transactions into the bot's currencies that wait for it, oldest first. All of them, without pages. `currency` keeps only those into that currency of the bot.
- **completeTransaction, refundTransaction**: only for a Pending transaction into one of the bot's currencies. A 400 means it is no longer Pending.
- **listUndoneTransactions**: oldest undone first, on both sides. Give coins back and take them back from this list, not from events, and only as `action` says. `limit` is 1 to 100, and the API uses 50 without one. An entry stays on the list until it is marked, so there are no pages. `currency` keeps only the entries where that currency is the bot's side. Transactions of an inactive or removed currency only show without it.
- **markTransactionHandled**: marks one entry of the undone list. `action` is the one of the entry and is required. Safe to repeat. A 400 means the bot doesn't have that action.

## 6. Errors

Every error of the library extends `DiscoinError`, except bad arguments and cancelling. In a language without inheritance, use one error type with these variants.

| Error | When | Fields |
| --- | --- | --- |
| `ApiError` | The API answered with a status that is not 2xx | below |
| `NetworkError` | No answer: the connection failed, broke or timed out, also in the middle of a 2xx answer | the original error as the cause |
| `InvalidDataError` | A 2xx answer that is not JSON, or doesn't match section 3 | the original error as the cause, if there is one |
| `OutcomeUnknownError` | Only from `createTransaction`, see section 7 | the `ApiError`, `NetworkError` or `InvalidDataError` it stands for, as the cause |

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
| 404 | The currency or transaction doesn't exist |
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

After a lost answer, a repeated `completeTransaction` or `refundTransaction` can answer 400, because the first one did arrive. The methods don't hide that. `run` deals with it, see section 9.

### createTransaction

The API has no way to recognize a repeated `POST /transactions`. Sending it twice can convert the user's coins twice. So that request has its own rules. The two lookups before it follow the rules above:

| What happened | What the library does |
| --- | --- |
| 429 | Nothing was created. Wait and send again, like above |
| The connection was never made: name not found, connection refused, TLS failed | Nothing was sent. Send again, like above, and raise `NetworkError` in the end |
| Any other 3xx or 4xx | Raise `ApiError`. Nothing was created |
| 5xx, any timeout, a connection that broke before the status came, a 2xx that breaks off or can't be read | Raise `OutcomeUnknownError` at once. Never send again |
| It isn't certain that the connection was never made | Treat it as sent: raise `OutcomeUnknownError` |

A timeout always counts as sent, also when it came while connecting, and also when the operating system gave up before `timeoutSeconds` and the HTTP client calls it a failed connection, like `ETIMEDOUT`. HTTP clients differ in how they report that, and the libraries must not.

## 8. Handling transactions

A bot makes its own class from `DiscoinClient` and overrides what happens to a transaction. `DiscoinClient` itself is a normal class, not an abstract one: it can be created and used for everything but `run` without overriding anything. The library does everything around it: it listens for events, catches up after the bot was offline, tries again, and tells Discoin what the bot did.

| Method to override | Called with | When | Returns |
| --- | --- | --- | --- |
| `onTransactionReceived(transaction)`, required | Transaction | A user converted into one of the bot's currencies. Give them `payout` | `TransactionStatus.Completed` when the user was paid, or `TransactionStatus.Refunded` when the bot turns it down |
| `onTransactionUndone(transaction)`, required | UndoneTransaction | A transaction on either side was Refunded, Cancelled or Reversed. Give coins back or take them back, as `action` says. Called once for each action | nothing |
| `onTransactionPaid(transaction)`, optional | EventTransaction | The other bot paid the user of a transaction this bot sent. Moves no coins, good for a message to the user. Does nothing if not overridden | nothing |

- **Raising** means "not done". The transaction comes again after about a minute, also for `onTransactionPaid`. Raising is anything that ends the method other than returning: also a panic in Go or Rust, an `Error` in PHP, and a cancel or timeout error from inside the method while `run` itself was not stopped. It is logged with the transaction ID and never ends `run`. A request to end the whole program, like `sys.exit` or Ctrl+C in Python, is not one of them: let it through.
- Any other answer from `onTransactionReceived`, nothing included, counts as raising. A bot that forgets to return must not complete anything.
- The same transaction can come more than once, for example when the bot stopped between paying and answering. Section 10 shows how a bot deals with that.
- `run` calls `onTransactionReceived` and `onTransactionUndone` one at a time, never two at once.
- **In a language without inheritance**, such as Go and Rust, the three methods are an interface or trait called `TransactionHandler`, and the bot passes its own to `run`. In Rust, `onTransactionPaid` has a default that does nothing. In Go, it is required.
- Bots add their own methods and fields to the class. So everything private in `DiscoinClient` must be hidden from it in the strongest way the language has, like `#name` in JavaScript or two underscores in Python. A bot must not be able to replace it by accident.
- The methods take the transaction and nothing else. Only in Go do they take a `context.Context` first, one that stopping `run` doesn't cancel.

The documentation comment of `onTransactionUndone` tells users: raise only when trying again can help. The API lists the oldest 100 and has no pages, so a transaction that always raises stays at the front. If the bot can never deal with one, log it and return.

## 9. run

`run()` handles the transactions of the bot until it is stopped. It opens the live feed, and the API sends the events. Nothing here asks for events, and the lists are only read when there is a reason to.

### The connection

- It is a WebSocket to `<baseUrl>/events/live`, with `ws` for `http` and `wss` for `https`, and with the `Authorization` and `User-Agent` headers. `timeoutSeconds` limits how long connecting may take.
- Every message of the API is text with a JSON object, `{"events": [...]}`: a list of 0 to 100 TransactionEvent. The library sends no messages.
- Messages that came in before the connection closed are handled first, in order. Then the close code counts.
- The first message comes right after connecting. It says that the API accepted the bot, and it holds the events that were waiting. An open connection alone says nothing yet, because the API refuses a bot by closing the connection after opening it.
- An empty list means the connection is alive. The API sends one after at most 15 seconds without an event. When 60 seconds of waiting bring no message, the connection is lost, even if nothing says so. Only a message counts, not a WebSocket ping: the API also pings every 20 seconds, and a timeout that starts again at every ping never ends.
- Every event is reported with `POST /events/{id}/result` and `{"handled": true}` or `{"handled": false}`, sent like a method of section 5 that returns nothing. `true` finishes the event. `false` brings it back after 1 minute, then 2, 4, 8, 16, 32 and 64. After 8 tries the API stops sending it.

| Close code | Meaning | What `run` does |
| --- | --- | --- |
| 4401 | The token is missing, wrong or was replaced | Raises `ApiError` with status 401, the close reason as `message`, and null for the other fields |
| 4409 | The live feed is closed for this bot | Logs the warning below and returns |
| 4429 | Too many requests from this IP address | Waits 60 seconds and connects again |
| Any other, no code, or no connection at all | The network, the API or its proxy failed | Waits and connects again |

The wait before connecting again is 1 second, then 2, 4, 8, 16, and never more than 30. It starts at 1 again after a connection that brought a message the library could read. The 60 seconds after a 4429 don't count as one of these waits. There is no limit on the tries, and `maxRetries` doesn't apply. Log each one as a warning, in this form: `The live feed was interrupted: <reason>. Connecting again in 2 seconds`.

### The loop

```
run():
    if liveFeed is off: return
    if onTransactionReceived or onTransactionUndone isn't overridden: raise the language's usual error

    repeat until stopped:
        connect
        for each message, in the order received, one at a time, until the connection ends:
            for each event of the message, in order, one at a time:
                handled = handleEvent(event)
                    it raises: log an error with the event ID, handled = false
                report the event
                    on DiscoinError: log a warning with the event ID, go to the next one

            if a pass is due:
                settlePending()
                settleUndone()
        do what the table above says

A pass is due:
    after the first message of each connection
    after a message with an event for which handleEvent asked for one
    60 seconds after a pass that left something undone, at the next message
    with a test token, also 60 seconds after any pass, at the next message, because a test token gets no events

settlePending():
    for each transaction of listPendingTransactions(), in the order received, one at a time:
        answer = onTransactionReceived(transaction)
            it raises: log an error with the transaction ID, go to the next one
        answer is neither Completed nor Refunded: log an error with the transaction ID, go to the next one
        completeTransaction(transaction.id) or refundTransaction(transaction.id), as the answer says
            on ApiError with status 400: go to the next one     # no longer Pending. If it was cancelled, settleUndone gets it
            on any other DiscoinError: log a warning with the transaction ID, go to the next one

settleUndone():
    repeat:
        for each transaction of listUndoneTransactions(limit 100), in the order received, one at a time:
            onTransactionUndone(transaction)
                it raises: log an error with the transaction ID, go to the next one
            markTransactionHandled(transaction.id, transaction.action)
                on DiscoinError: log a warning with the transaction ID, go to the next one
    as long as 100 came and all 100 were marked

handleEvent(event):
    if event.test:
        if event.event is transaction.created: completeTransaction(event.transaction.id)      # pays nobody
            on ApiError with status 400 or 404: ignore it       # marked before, or older than 10 minutes
            it worked: log at info level "Answered the test from the Bot owner page."
    else if event.event is transaction.sent.completed: onTransactionPaid(event.transaction)
    else if event.event is one of the other six names of section 3: ask for a new pass
    return true
```

`settlePending`, `settleUndone` and `handleEvent` are not public. Their names are only for this document.

- An event is only a signal to look at the lists now. The lists are the truth, so nothing is lost when an event is missed, comes twice or comes late.
- **The first message comes first.** The lists are never read before it, because only that message proves that this client is the one to handle the transactions. If something else handles them, reading the lists would pay users twice.
- **A pass left something undone** when a list couldn't be read, or when a transaction on it wasn't completed, refunded or marked. A 400 on completing or refunding doesn't count.
- **Items that can't be decoded:** `run` decodes each item of a list and each event of a message on its own. A bad one is logged as an error and skipped, and a bad event is reported as `false` if it has an integer `id`. A message that isn't an object with a list called `events` ends the connection, like a network failure.
- **Failed lists:** an `ApiError` with a 3xx or 4xx status other than 429 ends `run` and is raised. It doesn't get better by waiting. After any other `DiscoinError`, also for an answer without a list, log an error and go on. The pass comes again after 60 seconds.
- **With `liveFeed` off,** `run` returns at once. It sends no request, calls no method of the bot, logs nothing, and doesn't ask for the methods to be overridden. The client is then only used to create transactions, get quotes and list currencies.
- **When the live feed is closed for this bot,** the API closes the connection with 4409. `run` logs one warning with exactly this text, with the option name in the spelling of the language, and returns. At the start, that is before it read a list or called a method of the bot. When the feed is closed later, the connection ends within 15 seconds.

```
The live feed is off: Discoin sends the events of this bot to the URL set on the Bot owner page, so this client handles no transactions. Remove that URL to use the live feed, or turn off the liveFeed option to hide this warning.
```

- **Stopping** uses the language's way to cancel, and `run` then ends the way a cancelled call ends in that language. In a language without one, such as PHP or Ruby, `run` takes an optional function `shouldStop`. It is called before each item and once a second during every wait, for a message, before connecting again and between retries of a list, and `run` returns when it answers true.
- A stop never cuts a transaction or event in half. From the call of a method of the bot until its answer, mark or report was sent, retries included, both finish. Then `run` closes the connection with code 1000 and ends.
- Call `run` once per bot, in one place.

## 10. Using it in a bot

The README MUST contain this example, written in the language, with short comments. `store` is the bot's own database and belongs to the bot author. The library doesn't contain it.

Three rules keep coins right, and the README states them:

1. Save the transaction ID in the same database transaction that moves the coins, and check it first. Discoin can hand a bot the same transaction twice. So never pay an ID that was paid or undone before, and never do the same action twice for one ID.
2. Move coins only in `onTransactionReceived` and `onTransactionUndone`, and when a user starts a conversion. Never in `onTransactionPaid`.
3. Let only one thing handle the transactions of a bot. That is one `run`, or something else and no `run`.

```
class MyBot extends DiscoinClient:
    onTransactionReceived(t):
        store.payOnce(t.id, t.userId, t.toCurrency.abbreviation, t.payout)      # does nothing if t.id was paid or undone before
        return TransactionStatus.Completed

    onTransactionUndone(t):
        in one database transaction, only if t.action was not done for t.id before:
            if t.action is GiveBack: give t.amount back to t.userId
            if t.action is TakeBack and store.wasPaid(t.id): take t.payout back from t.userId
            save that t.action was done for t.id

    onTransactionPaid(t):
        tell the user that t.id was paid             # moves no coins

bot = new MyBot(token)
bot.run()                                            # in the background, next to the Discord bot

convert(userId, amount, from, to):                   # from and to are abbreviations, like "OAT"
    if amount isn't above 0: tell the user and return        # taking a negative amount would give coins away
    store.take(userId, from, amount)
    try t = bot.createTransaction(userId, from, to, amount)
    on OutcomeUnknownError, or when the call was cancelled:
        log it for the bot owner                 # it may exist, so keep the coins and don't send again
        tell the user the conversion is being checked
        return
    on any other DiscoinError, or a bad argument:
        store.give(userId, from, amount)         # nothing was created
        tell the user: the message of an ApiError, or that the conversion isn't possible right now
        return
    tell the user t.payout and t.id
```

- Never work out the side of the bot from an abbreviation. When a currency is removed, another bot can take its abbreviation, and the bot would then give a user coins it never took. `action` is always right.
- Send texts from Discoin to Discord with mentions turned off. The name of a currency and the message of an `ApiError` can contain `@everyone` or whatever the user typed.
- Keep the `DiscoinClient` class apart from the Discord bot's own class. Discord libraries have methods with the same names, like `run` and `close` in discord.py.
- `run` runs until it is stopped, so start it in a task, thread or process of its own, and log the error when it ends.
- To turn a transaction down, save its ID as turned down, return `TransactionStatus.Refunded`, and do the same whenever that ID comes again. Never turn down an ID that was paid, and never pay one that was turned down: Discoin doesn't tell the receiving bot about a refund it made itself.
- After an `OutcomeUnknownError`, the user can look for the transaction under My transactions on the Discoin website.

### Live feed example

The library MUST also ship a program that runs on its own, without Discord, and prints every transaction of a bot as it happens. It is called `live_feed`, in the spelling of the language, and lives in the `examples` folder. It is the first thing a new user runs, and the README links to it and shows how to start it.

```
# Prints every transaction of your bot live.
# WARNING: it completes real transactions and pays nobody.
# Use it with a bot that has no real users. A real bot moves coins, see the README.

class LiveFeed extends DiscoinClient:
    onTransactionReceived(t):
        print "RECEIVED  <payout> <to> for user <userId>, from <amount> <from>  <id>"
        return TransactionStatus.Completed           # a real bot pays the user first

    onTransactionUndone(t):
        print "<STATUS>  <amount> <from> to <payout> <to> of user <userId>  <id>"

    onTransactionPaid(t):
        print "PAID      <payout> to user <userId>  <id>"

main:
    token = environment variable DISCOIN_TOKEN, required
    baseUrl = environment variable DISCOIN_URL, the default of the library if it isn't set
    show the info lines of the library
    print "Listening for transactions. Press Ctrl+C to stop."
    run until it ends or until Ctrl+C, then print "Stopped."
```

`<from>` and `<to>` are abbreviations, and `<STATUS>` is the status in capitals, like `CANCELLED`. A line starts with the local time, like `14:02:11`.

Its comment tells users what they can try:

- Press Test on the Bot owner page. The library answers the test and logs it.
- Convert into one of the bot's currencies from another bot. `RECEIVED` appears at once.
- With a test token, send a transaction and cancel it on the Bot owner page. `CANCELLED` appears after about a minute, because a test token gets no events.
- If the live feed is closed for the bot, the library warns about it, and the program ends.

### Test token

The Bot owner page also gives out a test token, which starts with `dsc_test_`. The library needs no special case for it beyond the warning in section 4. The README explains what it does:

- `createTransaction` checks everything like a real one and answers a `Pending` transaction, but no coins move on Discoin.
- The owner completes, refunds or cancels it on the Bot owner page. Refunded and cancelled ones then show in `listUndoneTransactions`.
- `run` works, but only `onTransactionUndone` is ever called: the pending list and the feed are always empty with a test token. Completing, refunding and reporting answer 404.
- Test transactions are deleted after 24 hours.
- Never give a test token to a bot with real users. It would take their coins, and nothing would be traded.

To test incoming transactions, the owner presses Test on the Bot owner page. That sends an event with `test` set to true to the bot with the normal token.

## 11. Tests

Write these tests against a local server for HTTP and WebSocket, inside the test process or in one the tests start, never against the real API. Waits MUST NOT really pass in tests: put the wait, and the clock that measures the 60 seconds of section 9, behind something the tests can replace and record. That seam is internal, not a public option.

Base data for the tests:

```json
{"id": "019a7c3e-5b21-7a4f-9c3d-2e81f0a9b6d4", "fromCurrencyId": "0198a1c2-7f3e-7b10-9a4d-3c5e8f1b2a60", "toCurrencyId": "0198a1c2-7f3e-7c22-8b5e-4d6f9a2c3b71", "amount": 250.0, "payout": 23.5, "status": "Pending", "submittedAt": "2026-11-20T14:02:11Z", "handledAt": null, "fromCurrency": {"abbreviation": "OAT", "name": "Oats", "removed": false}, "toCurrency": {"abbreviation": "TKT", "name": "Tickets", "removed": false}, "userId": "123456789012345678"}
```

```json
{"id": "0198a1c2-7f3e-7b10-9a4d-3c5e8f1b2a60", "abbreviation": "OAT", "name": "Oats", "reserve": 1250000.0, "active": true, "change24h": 0.0213, "valueHistory": [0.97, 0.99, 1.02, 1.01, 1.04]}
```

```json
{"events": [{"id": 41, "attempt": 1, "event": "transaction.created", "test": false, "transaction": {"id": "019a7c3e-5b21-7a4f-9c3d-2e81f0a9b6d4", "userId": "123456789012345678", "fromCurrencyId": "0198a1c2-7f3e-7b10-9a4d-3c5e8f1b2a60", "toCurrencyId": "0198a1c2-7f3e-7c22-8b5e-4d6f9a2c3b71", "amount": 250.0, "payout": 23.5, "status": "Pending", "submittedAt": "2026-11-20T14:02:11.507000Z", "handledAt": null}}]}
```

In the undone list, the base transaction also has `"action": "GiveBack"`.

**Requests**

1. Each method of section 5 sends the right verb, path, query and body, and returns the decoded value. One table driven test. In this and every other test, the server answers the lookups of section 5 with the base currency, and with a second one called `TKT` that has the `toCurrencyId` of the base transaction.
2. The token header is on the token methods and not on the three public ones.
3. Optional parameters that aren't given are not in the query.
4. `getCurrency("a b/c")` requests `/currencies/a%20b%2Fc`. An empty abbreviation, `.` and `..` raise the usual argument error and send nothing, also as the `toCurrency` of `createTransaction`.
5. A base URL with a slash at the end gives the same paths as one without.

**Data**

6. A timestamp without a fraction and one with 6 digits both decode to the right moment in UTC.
7. An unknown status, an unknown event name and an extra field are kept or ignored, without an error. The base event decodes to all its fields, with a null `triggeredBy`. With a `handledAt` and with `"triggeredBy": {"kind": "owner", "botId": "019a8b20-1a01-7c10-9e01-6a1b2c3d4e01"}` added, both decode too.
8. A transaction without `payout` and one with a number as `userId` raise `InvalidDataError`. An event without `attempt` is logged as an error and reported as `false`.
9. A 204 with a JSON content type and no body is a success.

**Errors and retries**

10. A daily cap 400 gives an `ApiError` with `status`, `message`, `field` and `maxAmount`, and is sent once.
11. A 502 with an HTML body gives an `ApiError` with status 502 and the message `HTTP 502`, after 6 requests and the waits 1, 2, 4, 8, 16.
12. A 429 with `Retry-After: 60` followed by a 200 succeeds after one wait of 60.
13. `createTransaction` whose `POST` answers 500 raises `OutcomeUnknownError` after 1 `POST`, and a check for `ApiError` doesn't match it.
14. `createTransaction` whose `POST` gets its connection closed without an answer, and one whose `POST` times out, raise `OutcomeUnknownError` after 1 `POST`.
15. `createTransaction` raises `NetworkError` after the waits 1, 2, 4, 8, 16 when nothing listens on the port, and also when the server stops listening right after it answered both lookups with `Connection: close`.
16. `createTransaction` whose `POST` answers 429 and then 201 returns the transaction.

**run**

17. A pending transaction goes to `onTransactionReceived`. The answer `Completed` completes it and `Refunded` refunds it. A method that raises, and one that returns nothing, send neither, and the next transaction is still handed over.
18. When the API closes the first connection with 4409, `run` logs the warning of section 9 once and returns. With 4401 it raises an `ApiError` with status 401 and the close reason. In both cases transactions wait on both lists, and `run` has not read a list or called a method of the bot.
19. A message with a `transaction.created` event reports it as `true` and reads both lists again. A message without events doesn't. After a method that raised, the lists are read again at the first message after 60 seconds, and with a test token after every 60 seconds.
20. The same transaction comes twice on the undone list, as `GiveBack` and as `TakeBack`. `onTransactionUndone` gets both, and each one is marked with its own `action`. A transaction whose `onTransactionUndone` returned is marked handled. One where it raised and one that can't be decoded are not marked, and the next one is still handed over.
21. A test event is completed, and `onTransactionReceived` isn't called. A `transaction.sent.completed` event calls `onTransactionPaid`, and is reported as `false` when that raises.
22. `run` ends when it is stopped while it waits for a message, and when it is stopped while it waits to connect again. When stopped while `onTransactionReceived` runs, the transaction is still completed and no other method of the bot is called.

**Tokens**

23. A `dsc_test_` token logs the warning once. Another token logs nothing.
24. An empty token and a token with a line break at the end raise the usual argument error, and its text doesn't contain the token.

**Money**

25. A `reserve` of `99999999999999.98` decodes to exactly that. The sum of the amounts `0.1` and `0.2` is sent by `createTransaction` and `getQuote` as exactly `0.3`. Where the language doesn't check types by itself, a float as the amount raises the usual argument error and sends nothing. So does the amount `1e-101`, where the money type can hold it.

**Abbreviations**

26. `createTransaction` from `oat` to `TKT` looks up `oat`, then `TKT`, and posts their two IDs. Called again, it looks both up again. When the second lookup answers 404, it raises that `ApiError` and posts nothing.

**Bots**

27. `run` raises before any request when `onTransactionReceived` or `onTransactionUndone` isn't overridden, and the same client can still list the currencies. Skip this one in a language without inheritance.
28. With `liveFeed` off, `run` returns at once, sends no request and logs nothing, also when no method is overridden. The same client can still create a transaction.

**Connection**

29. The live feed is opened once, with the token header, at `/events/live` of the base URL. While it is quiet, `run` sends no request at all, however many empty messages come.
30. After a connection that broke, `run` connects again after 1 second and reads both lists after the first message. When no connection can be made, the waits are 1, 2, 4, 8, 16, 30 and 30. After 60 seconds without a message it connects again too, and after a 4429 it waits 60 seconds.

## 12. Done means

- Every type, method and error of this document exists, with the same names in the spelling of the language.
- All 30 tests of section 11 exist and pass. Name or number them so that each can be found.
- The formatter and linter that are standard for the language pass.
- Every public name has a documentation comment.
- The package is called `discoin`, or the closest name the language allows. Its first version is 0.1.0. It has no license unless you were told one, and you point that out at the end.
- The `live_feed` example of section 10 exists and starts. If you have a token and an API to try it with, say what it printed. If not, say that it wasn't tried.
- The README has: how to install it, a first request in a few lines, the example and the three rules of section 10, the first table of section 6 with the fields of `ApiError`, the retry rules of section 7 in short, and the test token part of section 10.

At the end, report anything in this document that was unclear, contradicted itself or could not be done in the language, and what you did about it. Don't settle such a point silently.

## 13. Left out on purpose

Don't build any of these:

- Other routes of the API. It has more, for its own website, and they can change without notice.
- Methods or options that take a currency ID.
- Caching of currencies, their IDs or quotes.
- Calculating payouts in the library. Always ask for a quote.
- Storage, saved state or duplicate detection. Those belong to the bot, next to its coins.
- A method to override for every event name. The three of section 8 are enough, and more would let a bot move coins twice.
- Any other way to receive events than the live feed. The API can also hand events out one request at a time, with `POST /events/claim`. Don't use it.
- Discord integration.
- Circuit breakers, queues of requests or rate limiting on the client side.
- Reading the token from an environment variable or a file. Only the example does that.
