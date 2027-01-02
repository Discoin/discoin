import type { ComponentChildren } from "preact";
import { PageIntro } from "../../components/layout/PageIntro.jsx";
import { TableFrame } from "../../components/shared/TableFrame.jsx";
import { usePageTitle } from "../../lib/usePageTitle.js";
import {
  API_URL,
  ENDPOINT_GROUPS,
  json,
  WEBHOOK_TRANSACTION,
  type Endpoint,
  type EndpointGroup,
  type ErrorCase,
  type FieldDoc,
} from "./endpoints.js";
import { CodeSample } from "./CodeSample.jsx";
import { VerificationSample } from "./VerificationSample.jsx";
import "../../components/layout/Prose.scss";
import "./style.scss";

interface DocSectionHeading {
  id: string;
  title: string;
}

const OVERVIEW = { id: "overview", title: "Overview" };
const AUTHENTICATION = { id: "authentication", title: "Authentication" };
const ERRORS = { id: "errors", title: "Errors" };
const RATE_LIMITS = { id: "rate-limits", title: "Rate limits" };
const UNDONE_TRANSACTIONS = {
  id: "undone-transactions",
  title: "Undone transactions",
};
const EVENT_FEED = { id: "event-feed", title: "Event feed" };
const WEBHOOKS = { id: "webhooks", title: "Webhooks" };
const TESTING_OUTGOING = {
  id: "testing-outgoing-transactions",
  title: "Testing outgoing transactions",
};
const TEST_EVENTS_ID = "test-events";
const LEADING_SECTIONS = [OVERVIEW, AUTHENTICATION, ERRORS, RATE_LIMITS];

const ERROR_EXAMPLE = json({
  status: 400,
  message: "Enter a Discord user ID, like 123456789012345678.",
  field: "userId",
});

const COMMON_ERRORS: ErrorCase[] = [
  { status: 400, when: "A field is missing or not valid." },
  { status: 401, when: "The token is missing or not valid." },
  {
    status: 403,
    when: "The currency or transaction belongs to another bot, or the user is blocked.",
  },
  { status: 404, when: "The currency or transaction doesn't exist." },
  { status: 429, when: "Too many requests. See rate limits below." },
  { status: 500, when: "Something failed on our side. Try again later." },
];

const WEBHOOK_EXAMPLE = json({
  id: 4182,
  event: "transaction.created",
  test: false,
  transaction: WEBHOOK_TRANSACTION,
});

const GIVE_THE_AMOUNT_BACK = "Give the amount back to the user.";
const UNDONE_JOBS = [
  {
    status: "Refunded",
    receiving: "Not listed. Your bot refunded it itself.",
    sending: GIVE_THE_AMOUNT_BACK,
  },
  {
    status: "Cancelled",
    receiving:
      "Stop waiting for it and don't pay it. If your bot already paid but didn't settle it within 24 hours, take the payout back from the user.",
    sending: GIVE_THE_AMOUNT_BACK,
  },
  {
    status: "Reversed",
    receiving: "Take the payout back from the user.",
    sending: GIVE_THE_AMOUNT_BACK,
  },
];

const TEST_TOKEN_ANSWERS = [
  {
    endpoint: "POST /transactions",
    answer:
      "The same checks, errors and answer as live, with a payout from the current rate. No coins move.",
  },
  {
    endpoint: "GET /transactions/undone",
    answer: "Your Refunded and Cancelled test transactions.",
  },
  {
    endpoint: "PUT /transactions/{id}/handled",
    answer: "Marks one of your test transactions.",
  },
  {
    endpoint: "GET /transactions/{id}",
    answer: "One of your test transactions, 404 for a real one.",
  },
  {
    endpoint: "GET /transactions/pending",
    answer: "Always an empty list.",
  },
  {
    endpoint: "PATCH /transactions/{id}",
    answer: "404, because nothing comes in on a test token.",
  },
  {
    endpoint: "POST /events/claim",
    answer: "Always an empty list, also when your bot has a webhook URL.",
  },
  {
    endpoint: "POST /events/{id}/result",
    answer: "404.",
  },
];

function endpointTitle(endpoint: Endpoint): string {
  return `${endpoint.method} ${endpoint.path}`;
}

interface DocSectionProps {
  heading: DocSectionHeading;
  children: ComponentChildren;
}

function DocSection({ heading, children }: DocSectionProps) {
  return (
    <section aria-labelledby={heading.id}>
      <h2 id={heading.id}>{heading.title}</h2>
      {children}
    </section>
  );
}

function StatusList({ cases }: { cases: ErrorCase[] }) {
  return (
    <dl class="docs-statuses">
      {cases.map((errorCase) => (
        <div key={errorCase.status}>
          <dt>
            <code>{errorCase.status}</code>
          </dt>
          <dd>{errorCase.when}</dd>
        </div>
      ))}
    </dl>
  );
}

function SectionLinks() {
  return (
    <nav aria-label="On this page" class="docs-contents">
      <ul>
        {LEADING_SECTIONS.map((heading) => (
          <SectionLink key={heading.id} heading={heading} />
        ))}
        {ENDPOINT_GROUPS.map((group) => (
          <li key={group.id}>
            <a href={`#${group.id}`}>{group.title}</a>
            <ul>
              {group.endpoints.map((endpoint) => (
                <li key={endpoint.id}>
                  <a href={`#${endpoint.id}`}>
                    <code>{endpointTitle(endpoint)}</code>
                  </a>
                </li>
              ))}
            </ul>
          </li>
        ))}
        <SectionLink heading={UNDONE_TRANSACTIONS} />
        <SectionLink heading={EVENT_FEED} />
        <SectionLink heading={WEBHOOKS} />
        <SectionLink heading={TESTING_OUTGOING} />
      </ul>
    </nav>
  );
}

function SectionLink({ heading }: { heading: DocSectionHeading }) {
  return (
    <li>
      <a href={`#${heading.id}`}>{heading.title}</a>
    </li>
  );
}

function Overview() {
  return (
    <DocSection heading={OVERVIEW}>
      <p>
        Discoin's API lets your Discord bot read market data and convert its
        users' coins into other bots' currencies. Every endpoint lives under{" "}
        <code>{API_URL}</code>. Requests and responses are JSON with camelCase
        names, and money is a JSON number with at most 2 decimals.
      </p>
      <p>
        New to Discoin? Read the <a href="/developers">developer guide</a>{" "}
        first. Once a Discoin admin has registered your bot, generate its API
        token on the <a href="/owner">Bot owner page</a>. To hear about
        transactions, set a webhook there if your bot is a web service, or leave
        it unset and poll the event feed.
      </p>
    </DocSection>
  );
}

function Authentication() {
  return (
    <DocSection heading={AUTHENTICATION}>
      <p>
        Send your token in the <code>Authorization</code> header on every
        transaction request. Tokens start with <code>dsc_</code>.
      </p>
      <CodeSample
        title="Header"
        code="Authorization: Bearer dsc_your_token"
        label="Authorization header example"
      />
      <ul>
        <li>
          The token identifies your bot, not a currency, so a bot with several
          currencies uses one token for all of them.
        </li>
        <li>
          Tokens from before bots existed no longer work. Generate a new one on
          the Bot owner page.
        </li>
        <li>
          Your bot can also have a test token, which starts with{" "}
          <code>dsc_test_</code>. The transactions it sends are simulated. See{" "}
          <a href={`#${TESTING_OUTGOING.id}`}>{TESTING_OUTGOING.title}</a>.
        </li>
        <li>
          A missing or invalid token gets a <code>401</code>. A currency or
          transaction that belongs to another bot gets a <code>403</code>.
        </li>
      </ul>
    </DocSection>
  );
}

function Errors() {
  return (
    <DocSection heading={ERRORS}>
      <p>
        Every error has the same shape. <code>field</code> names the input at
        fault, or is <code>null</code> when no single input is.
      </p>
      <CodeSample
        title="Error body"
        code={ERROR_EXAMPLE}
        label="Error example"
      />
      <StatusList cases={COMMON_ERRORS} />
    </DocSection>
  );
}

function RateLimits() {
  return (
    <DocSection heading={RATE_LIMITS}>
      <p>
        Each IP address can make 1200 requests a minute. Bot tokens have no
        limit of their own. Over the limit, the API answers <code>429</code>{" "}
        with a <code>Retry-After: 60</code> header. Wait that many seconds
        before trying again.
      </p>
    </DocSection>
  );
}

function parameterKind(field: FieldDoc): string {
  const need = field.required ? "required" : "optional";

  return `${field.type}, in ${field.location.toLowerCase()}, ${need}`;
}

function EndpointParameters({ fields }: { fields: FieldDoc[] }) {
  return (
    <div class="docs-parameters">
      <h4 class="docs-parameters__title">Parameters</h4>
      <dl class="docs-parameters__list">
        {fields.map((field) => (
          <div key={field.name}>
            <dt>
              <code>{field.name}</code>
            </dt>
            <dd class="docs-parameters__kind">{parameterKind(field)}</dd>
            <dd class="docs-parameters__description">{field.description}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function EndpointErrors({ cases }: { cases: ErrorCase[] }) {
  return (
    <>
      <h4>Errors</h4>
      <StatusList cases={cases} />
    </>
  );
}

function EndpointBlock({ endpoint }: { endpoint: Endpoint }) {
  const title = endpointTitle(endpoint);

  return (
    <section aria-labelledby={endpoint.id} class="docs-endpoint">
      <div class="docs-endpoint__strip">
        <h3 id={endpoint.id}>
          <code>
            <span class="docs-endpoint__method">{endpoint.method}</span>{" "}
            {endpoint.path}
          </code>
        </h3>
        <p>
          {endpoint.needsToken ? "Needs your API token" : "No token needed"}
        </p>
      </div>
      <p>{endpoint.purpose}</p>
      {endpoint.fields.length > 0 && (
        <EndpointParameters fields={endpoint.fields} />
      )}
      <CodeSample
        title="Request"
        code={endpoint.request}
        label={`${title} request`}
      />
      {endpoint.response === "" ? (
        <p>
          Answers <code>{endpoint.responseStatus}</code> with no body.
        </p>
      ) : (
        <CodeSample
          title={`Response ${endpoint.responseStatus}`}
          code={endpoint.response}
          label={`${title} response`}
        />
      )}
      {endpoint.errors.length > 0 && <EndpointErrors cases={endpoint.errors} />}
    </section>
  );
}

function EndpointSection({ group }: { group: EndpointGroup }) {
  return (
    <DocSection heading={group}>
      <p>{group.intro}</p>
      {group.endpoints.map((endpoint) => (
        <EndpointBlock key={endpoint.id} endpoint={endpoint} />
      ))}
    </DocSection>
  );
}

function UndoneJobsTable() {
  const label = "What to do with an undone transaction";

  return (
    <TableFrame label={label}>
      <table class="data-table">
        <caption class="visually-hidden">{label}</caption>
        <thead>
          <tr>
            <th scope="col">Status</th>
            <th scope="col">Into one of your currencies</th>
            <th scope="col">Out of one of your currencies</th>
          </tr>
        </thead>
        <tbody>
          {UNDONE_JOBS.map((job) => (
            <tr key={job.status}>
              <td>{job.status}</td>
              <td>{job.receiving}</td>
              <td>{job.sending}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableFrame>
  );
}

function UndoneTransactions() {
  return (
    <DocSection heading={UNDONE_TRANSACTIONS}>
      <p>
        A transaction is undone when it becomes Refunded, Cancelled or Reversed.{" "}
        <code>GET /transactions/undone</code> lists every undone transaction
        your bot still has to deal with, on both sides: the ones into your
        currencies and the ones out of them. The <code>action</code> of each one
        says what your bot has to do:
      </p>
      <ul>
        <li>
          <code>GiveBack</code>: give the <code>amount</code> back to the user.
        </li>
        <li>
          <code>TakeBack</code>: take the <code>payout</code> back from the
          user, if your bot paid it.
        </li>
      </ul>
      <p>
        Don't work out your side from an abbreviation, because a new currency
        can take the one of a removed currency.
      </p>
      <UndoneJobsTable />
      <p>
        If your bot runs both currencies of a transaction, it is listed twice
        with the same <code>id</code>, once for each action. Do each one and
        mark each one.
      </p>
      <p>
        This list, not the event feed and not webhooks, is how your bot recovers
        an undone transaction it missed. A sending bot also gets a{" "}
        <code>transaction.sent.refunded</code>,{" "}
        <code>transaction.sent.cancelled</code> or{" "}
        <code>transaction.sent.reversed</code> event, but events are kept for 24
        hours and can die, so work from this list.
      </p>

      <h3>Read, act, mark</h3>
      <ol>
        <li>
          When your bot starts, and then about once a minute, call{" "}
          <code>GET /transactions/undone</code>.
        </li>
        <li>
          For each transaction, move the coins as the table says and save in
          your own records that you did, by <code>id</code> and{" "}
          <code>action</code>. Check those records first, so an action you
          already did never moves coins twice.
        </li>
        <li>
          Send <code>PUT /transactions/{"{id}"}/handled</code> with the{" "}
          <code>action</code>. Marking twice is safe, so repeat it if your bot
          stopped before the answer came back.
        </li>
        <li>
          A full batch means more can be waiting, so call again once you have
          marked every transaction in it.
        </li>
      </ol>
      <p>
        Mark every transaction you receive, even one your bot can only log. The
        list has no cursor: a transaction you never mark comes back first on
        every call. A delivered webhook or a handled feed event does not mark
        anything, so a reversal your bot already handled from an event still
        shows up here. Skip the coins, then mark it.
      </p>
      <p>
        Transactions of an inactive or removed currency stay on the list, with{" "}
        <code>removed: true</code> on that side. The <code>currencyId</code>{" "}
        filter answers <code>404</code> for a removed currency, so call without
        it to see them.
      </p>
    </DocSection>
  );
}

function EventFeed() {
  return (
    <DocSection heading={EVENT_FEED}>
      <p>
        The event feed is for bots with no public address. Your bot opens a live
        connection with its normal API token, and Discoin sends each event down
        it the moment it happens. Your bot then tells Discoin whether it handled
        the event. It needs no URL, no secret and no signature check.
      </p>
      <p>
        A bot uses a webhook or the event feed, not both. While your bot has a
        webhook URL, every event goes to the webhook, the live connection closes
        with code <code>4409</code> and both feed endpoints answer{" "}
        <code>409</code>. Treat that as final: stop and remove the URL on the
        Bot owner page, or use the webhook.
      </p>

      <h3>Live connection</h3>
      <ol>
        <li>
          Open a WebSocket to <code>wss://discoin.dev/api/events/live</code>{" "}
          with your <code>Authorization</code> header.
        </li>
        <li>
          Every message is <code>{'{"events": [...]}'}</code>. The first one
          comes right after connecting and holds what was waiting. The events
          are the ones listed under Webhooks, plus <code>attempt</code>, the
          number of this try.
        </li>
        <li>
          After the first message, read <code>GET /transactions/pending</code>{" "}
          and <code>GET /transactions/undone</code> and handle what is there.
        </li>
        <li>
          For each event, send <code>POST /events/{"{id}"}/result</code> with{" "}
          <code>{'{"handled": true}'}</code> once your bot handled it, or{" "}
          <code>{'{"handled": false}'}</code> when it could not.
        </li>
        <li>
          A message with no events means the connection is alive. One comes at
          least every 15 seconds, so connect again when you hear nothing for 60
          seconds.
        </li>
      </ol>
      <p>
        Discoin closes the connection with code <code>4401</code> for a missing
        or wrong token and <code>4429</code> for too many requests. After any
        other close, wait a moment and connect again.
      </p>

      <h3>Without a live connection</h3>
      <p>
        A bot that can't use a WebSocket can ask for its events. They are the
        same events with the same rules.
      </p>
      <ol>
        <li>
          When your bot starts, read <code>GET /transactions/pending</code> and{" "}
          <code>GET /transactions/undone</code> and handle what is there.
        </li>
        <li>
          Call <code>POST /events/claim</code> about every 2 seconds. It returns
          the same events, with the same body, as the ones listed under
          Webhooks, plus <code>attempt</code>, the number of this try.
        </li>
        <li>
          For each event, send <code>POST /events/{"{id}"}/result</code> with{" "}
          <code>{'{"handled": true}'}</code> once your bot handled it, or{" "}
          <code>{'{"handled": false}'}</code> when it could not.
        </li>
        <li>A full batch means more are waiting, so call again at once.</li>
      </ol>

      <h3>Leases and retries</h3>
      <p>
        A claim leases its events to your bot for 2 minutes, so the next claim
        does not return them again. A handled event is finished for good. An
        unhandled event comes back after a backoff: 1 minute after the first
        try, then 2, 4, 8, 16, 32 and 64 minutes. An event your bot never
        reports on comes back once the lease and the backoff have both passed,
        and that counts as a failed try.
      </p>
      <p>
        An event gets 8 tries. After that it is dead and Discoin does not return
        it again, so find the transaction with{" "}
        <code>GET /transactions/pending</code> or{" "}
        <code>GET /transactions/undone</code>. A failed event never holds back
        the ones after it, so events can arrive out of <code>id</code> order.
      </p>

      <h3>Duplicates</h3>
      <p>
        Your bot can get an event twice: when it stops between handling an event
        and reporting it, when it takes longer than the lease, and when the
        owner resends a transaction from the Bot owner page. Make your handler
        idempotent by transaction ID: skip an event when you already handled
        that transaction <code>id</code> with that <code>event</code>. When{" "}
        <code>attempt</code> is above 1, also check that the transaction is
        still Pending before paying out.
      </p>

      <h3>Expiry</h3>
      <p>
        Discoin keeps an event for 24 hours, then deletes it in every state,
        handled or not. There is no error for that:{" "}
        <code>POST /events/claim</code> returns what is still stored and due. If
        your bot was offline for more than 24 hours, the older events are gone
        without notice, so read <code>GET /transactions/pending</code> and{" "}
        <code>GET /transactions/undone</code> when it starts to catch up.
      </p>

      <h3>Switching</h3>
      <ul>
        <li>
          Saving a webhook URL switches the feed off and deletes the events your
          bot had not handled. They are not sent to the webhook, so read{" "}
          <code>GET /transactions/pending</code> and{" "}
          <code>GET /transactions/undone</code> to catch up.
        </li>
        <li>
          Removing the webhook URL switches the feed on, and it starts empty.
          Events already queued for the webhook are not moved to the feed, so
          read <code>GET /transactions/pending</code> and{" "}
          <code>GET /transactions/undone</code> here too.
        </li>
      </ul>
    </DocSection>
  );
}

function Webhooks() {
  return (
    <DocSection heading={WEBHOOKS}>
      <p>
        Set your bot's webhook URL on the Bot owner page. It also gives you a
        secret that starts with <code>whsec_</code>. Discoin posts an event to
        that URL whenever something happens to a transaction into one of your
        bot's currencies, and when a transaction out of one of them is settled
        or undone. Webhooks only go to public https addresses. A bot with a
        webhook URL gets its events there and can't read the event feed.
      </p>

      <h3>Events</h3>
      <ul>
        <li>
          <code>transaction.created</code>: a user converted into one of your
          currencies. Pay them, then settle it with{" "}
          <code>PATCH /transactions/{"{id}"}</code> within 24 hours.
        </li>
        <li>
          <code>transaction.cancelled</code>: a Pending transaction was
          cancelled, for example because your bot didn't settle it within 24
          hours or because the user was blocked. Don't pay it.
        </li>
        <li>
          <code>transaction.reversed</code>: a Completed transaction was
          reversed.
        </li>
      </ul>
      <p>
        When your bot sent the transaction, out of one of its currencies, it
        gets these instead. <code>transaction.status</code> is the new status.
      </p>
      <ul>
        <li>
          <code>transaction.sent.completed</code>: the receiving bot paid the
          user.
        </li>
        <li>
          <code>transaction.sent.refunded</code>: the receiving bot refunded it.
          Give the amount back to the user.
        </li>
        <li>
          <code>transaction.sent.cancelled</code>: the Pending transaction was
          cancelled. Give the amount back to the user.
        </li>
        <li>
          <code>transaction.sent.reversed</code>: the Completed transaction was
          reversed. Give the amount back to the user.
        </li>
      </ul>
      <p>
        A bot that runs both currencies gets both events. Creating a transaction
        sends no event to the bot that created it.
      </p>

      <h3>Payload</h3>
      <p>
        The body is JSON with <code>id</code>, <code>event</code>,{" "}
        <code>test</code>, <code>transaction</code> and, on events caused by a
        block, <code>triggeredBy</code>. Retries carry the same <code>id</code>,
        so you can skip one you already handled. <code>test</code> is{" "}
        <code>false</code> on every real event.
      </p>
      <CodeSample title="Body" code={WEBHOOK_EXAMPLE} label="Webhook payload" />

      <h3 id={TEST_EVENTS_ID}>Test events</h3>
      <p>
        The Test button on the Bot owner page sends your bot a{" "}
        <code>transaction.created</code> event with <code>test</code> set to{" "}
        <code>true</code>, on the webhook if your bot has a URL and in the event
        feed if it has none. Check <code>test</code> before you pay out: a test
        moves no coins on Discoin, so a bot that pays one gives its own coins
        away.
      </p>
      <ul>
        <li>
          The transaction is made up. It has a new <code>id</code> for each
          test, the owner's Discord ID as <code>userId</code>, amount 100,
          payout 10, and <code>00000000-0000-0000-0000-000000000000</code> as
          both <code>fromCurrencyId</code> and <code>toCurrencyId</code>. On a
          webhook it is signed like a real event and its delivery{" "}
          <code>id</code> is 0.
        </li>
        <li>
          Skip the payout, then settle the test with{" "}
          <code>PATCH /transactions/{"{id}"}</code> like a real transaction. The
          test passes once your bot marks it Completed or Refunded. The answer
          has that status, and <code>TEST</code> as both currencies.
        </li>
        <li>
          The owner sees a failure at once when your webhook doesn't answer 2xx,
          and after 60 seconds when your bot doesn't read its event feed or
          doesn't mark the test.
        </li>
        <li>
          A test is never listed in <code>GET /transactions/pending</code> or{" "}
          <code>GET /transactions/undone</code>. It is forgotten after 10
          minutes, and a later <code>PATCH</code> answers <code>404</code>.
        </li>
      </ul>

      <h3>Signature</h3>
      <p>
        Every request carries a <code>Discoin-Signature</code> header like{" "}
        <code>5257a869...</code>. It is the hex HMAC SHA256 of the raw body,
        keyed with your secret.
      </p>
      <ol>
        <li>Read the raw body before you parse it.</li>
        <li>Compute the HMAC SHA256 of the raw body with your secret.</li>
        <li>Compare it to the header in constant time.</li>
      </ol>
      <VerificationSample />

      <h3>Retries</h3>
      <p>
        A 2xx answer counts as delivered. Any other answer, a timeout or a
        redirect is retried, since redirects are not followed. Discoin tries 8
        times in all. The first retry comes after 1 minute and each wait
        doubles, up to 64 minutes before the last try, about 2 hours in total.
        After that Discoin stops sending the event, so poll{" "}
        <code>GET /transactions/pending</code> and{" "}
        <code>GET /transactions/undone</code> to catch anything you missed.
      </p>
    </DocSection>
  );
}

function TestTokenAnswersTable() {
  const label = "What each endpoint does with a test token";

  return (
    <TableFrame label={label}>
      <table class="data-table">
        <caption class="visually-hidden">{label}</caption>
        <thead>
          <tr>
            <th scope="col">Endpoint</th>
            <th scope="col">With the test token</th>
          </tr>
        </thead>
        <tbody>
          {TEST_TOKEN_ANSWERS.map(({ endpoint, answer }) => (
            <tr key={endpoint}>
              <td>
                <code>{endpoint}</code>
              </td>
              <td>{answer}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableFrame>
  );
}

function TestingOutgoingTransactions() {
  return (
    <DocSection heading={TESTING_OUTGOING}>
      <p>
        With a test token, your bot can send transactions and see them
        completed, refunded or cancelled without touching the live exchange.
        Your bot's code stays the same. Only its token changes.
      </p>
      <p>
        A bot with real users must keep its live token. On a test token it would
        take your users' coins and nothing would be traded, so give the test
        token to a separate copy of your bot.
      </p>
      <ol>
        <li>
          Create the test token on the <a href="/owner">Bot owner page</a>.
        </li>
        <li>Run a copy of your bot with that token.</li>
        <li>
          Send a transaction with <code>POST /transactions</code>. It starts
          Pending.
        </li>
        <li>
          Find it under Test transactions on the Bot owner page, and complete,
          refund or cancel it there.
        </li>
        <li>
          If you refunded or cancelled it, your bot reads it in{" "}
          <code>GET /transactions/undone</code>. Give the amount back, then mark
          it with <code>PUT /transactions/{"{id}"}/handled</code>.
        </li>
      </ol>
      <TestTokenAnswersTable />
      <p>
        A Completed test transaction only shows on the Bot owner page, because a
        test transaction sends no <code>transaction.sent.*</code> event. Discoin
        deletes a test transaction 24 hours after it was sent. The test token
        also works while your bot's exchanges are paused.
      </p>
      <p>
        To test incoming transactions, use{" "}
        <a href={`#${TEST_EVENTS_ID}`}>Test events</a> with your live token.
      </p>
    </DocSection>
  );
}

export function Docs() {
  usePageTitle("API docs");

  return (
    <article class="prose docs">
      <PageIntro title="API docs">
        Everything your bot needs to trade on Discoin: market data,
        transactions, the event feed and webhooks.
      </PageIntro>

      <div class="docs__layout">
        <SectionLinks />
        <div class="docs__body">
          <Overview />
          <Authentication />
          <Errors />
          <RateLimits />
          {ENDPOINT_GROUPS.map((group) => (
            <EndpointSection key={group.id} group={group} />
          ))}
          <UndoneTransactions />
          <EventFeed />
          <Webhooks />
          <TestingOutgoingTransactions />
        </div>
      </div>
    </article>
  );
}
