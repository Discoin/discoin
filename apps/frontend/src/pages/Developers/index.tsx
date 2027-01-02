import type { ComponentChildren } from "preact";
import { PageIntro } from "../../components/layout/PageIntro.jsx";
import { TableFrame } from "../../components/shared/TableFrame.jsx";
import { DISCORD_INVITE_URL } from "../../lib/contact.js";
import { usePageTitle } from "../../lib/usePageTitle.js";
import "../../components/layout/Prose.scss";

const PYTHON_LIBRARY_URL = "https://github.com/Discoin/discoin.py";
const JAVASCRIPT_LIBRARY_URL = "https://github.com/Discoin/discoin.js";
const PYTHON_INSTALL = "pip install discoin";
const JAVASCRIPT_INSTALL = "npm install @discoin/discoin.js";

const STATUS_JOBS = [
  {
    status: "Pending",
    receiving: "Pay the user, then mark it. You have 24 hours.",
    sending: "Wait.",
  },
  { status: "Completed", receiving: "Done.", sending: "Done." },
  {
    status: "Refunded",
    receiving: "Done. You turned it down.",
    sending: "Give the amount back.",
  },
  {
    status: "Cancelled",
    receiving: "Don't pay. If you already did, take the payout back.",
    sending: "Give the amount back.",
  },
  {
    status: "Reversed",
    receiving: "Take the payout back.",
    sending: "Give the amount back.",
  },
];

interface QuestionProps {
  id: string;
  title: string;
  children: ComponentChildren;
}

function Question({ id, title, children }: QuestionProps) {
  return (
    <section aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {children}
    </section>
  );
}

function HowItWorks() {
  return (
    <Question id="how-it-works" title="How does an exchange work?">
      <p>
        A user types an exchange command in the bot they have coins in, like{" "}
        <code>/exchange 100 OAT</code>. The other bot pays them, usually within
        minutes. Discoin never holds any coins. Each bot adds and removes coins
        in its own database, and Discoin tells each bot what to do.
      </p>
      <p>
        Our libraries do most of the work for you:{" "}
        <a href={PYTHON_LIBRARY_URL}>discoin.py</a> for Python and{" "}
        <a href={JAVASCRIPT_LIBRARY_URL}>discoin.js</a> for JavaScript and
        TypeScript. See <a href="#libraries">how to install them</a>.
      </p>

      <h3>When your bot sends</h3>
      <ol>
        <li>Take the coins from the user.</li>
        <li>
          Send the transaction to Discoin. The answer has the payout and an ID,
          which make a good receipt.
        </li>
        <li>
          If Discoin turns it down, give the coins back and show the user why.
          Discoin checks the daily caps, blocked users and paused bots for you.
        </li>
        <li>
          Once the other bot has paid, Discoin tells your bot, so you can send
          the user a message.
        </li>
      </ol>

      <h3>When your bot receives</h3>
      <ol>
        <li>Discoin tells your bot who to pay and how much.</li>
        <li>Add the payout to the user's balance.</li>
        <li>
          Mark the transaction Completed. If you can't or don't want to pay, for
          example because the user has no account, mark it Refunded instead.
        </li>
      </ol>
    </Question>
  );
}

function StatusJobsTable() {
  const label = "What each bot does for each status";

  return (
    <TableFrame label={label}>
      <table class="data-table">
        <caption class="visually-hidden">{label}</caption>
        <thead>
          <tr>
            <th scope="col">Status</th>
            <th scope="col">Receiving bot</th>
            <th scope="col">Sending bot</th>
          </tr>
        </thead>
        <tbody>
          {STATUS_JOBS.map((job) => (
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

function Statuses() {
  return (
    <Question id="statuses" title="What can happen to a transaction?">
      <StatusJobsTable />
      <p>
        Discoin cancels a transaction that is still Pending after 24 hours, so
        nobody's coins stay locked.
      </p>
    </Question>
  );
}

function CurrencyValue() {
  return (
    <Question id="value" title="How is the value of my currency set?">
      <p>
        You tell us what a typical user earns in your currency in a week, which
        is the median weekly income. Take it from your database if you can. A
        good guess is fine too. Discoin turns it into the starting reserve of
        your currency.
      </p>
      <p>
        From then on, trades move the value. When many users exchange out of a
        currency, its reserve grows and its value drops. So when coins get easy
        to farm in another bot, they buy less and less of yours.
      </p>
    </Question>
  );
}

function Controls() {
  return (
    <Question id="controls" title="What can I control?">
      <p>
        You set all of this on the <a href="/owner">Bot owner page</a>:
      </p>
      <ul>
        <li>
          <strong>Daily caps.</strong> The most one user can receive and the
          most one user can send in 24 hours, for each currency.
        </li>
        <li>
          <strong>Pause.</strong> Stops every new exchange with your bot, for
          example during maintenance. Pending ones can still be settled.
        </li>
        <li>
          <strong>Blocked users.</strong> Keeps a user away from all currencies
          of your bot. It cancels their Pending transactions, and you can
          reverse their Completed ones.
        </li>
        <li>
          <strong>Whole amounts.</strong> For a bot without decimals. Discoin
          rounds every payout into your currencies down.
        </li>
      </ul>
      <p>
        You can also have your own conditions, like a minimum level. Check them
        when a transaction comes in and mark it Refunded if the user doesn't
        meet them. They get their coins back in the other bot.
      </p>
    </Question>
  );
}

function Abuse() {
  return (
    <Question id="abuse" title="What happens when someone cheats?">
      <p>
        You can block a user from your bot, and Discoin admins can block a user
        from all of Discoin. Both can also reverse what the user already
        exchanged.
      </p>
      <p>
        In a reversal, the bot that paid takes the payout back and the other bot
        gives the amount back. Discoin can't see what a user did with the coins
        inside your bot. If they are already spent or given away, your bot
        decides what to do, like letting the balance go below 0.
      </p>
    </Question>
  );
}

function Testing() {
  return (
    <Question id="testing" title="Can I test without touching my live economy?">
      <p>Yes, in both directions. Use a test copy of your bot.</p>
      <ul>
        <li>
          <strong>Coins going out.</strong> Give the copy the test token from
          the Bot owner page. Discoin checks its transactions like real ones,
          but no coins move. You then complete, refund or cancel each one on the
          Bot owner page. After a refund or a cancel, your bot is told to give
          the coins back.
        </li>
        <li>
          <strong>Coins coming in.</strong> Press Test on the Bot owner page. It
          sends a made up transaction to the bot that runs with the normal
          token. It is marked as a test, so don't pay it. The libraries answer
          it for you and pay nobody.
        </li>
      </ul>
      <p>
        Never give the test token to a bot with real users. It would take their
        coins, and nothing would be exchanged.
      </p>
    </Question>
  );
}

function Offline() {
  return (
    <Question id="offline" title="What if my bot was offline?">
      <p>
        Events are only kept for 24 hours, but your bot doesn't depend on them.
        Discoin also has a list of the transactions your bot still has to pay
        and a list of the undone ones it still has to deal with. The libraries
        read both lists when your bot starts.
      </p>
      <p>
        Your bot can also read one transaction by its ID at any time, in any
        status.
      </p>
    </Question>
  );
}

function Libraries() {
  return (
    <Question id="libraries" title="Which library do I use?">
      <ul>
        <li>
          <a href={PYTHON_LIBRARY_URL}>discoin.py</a> for Python:{" "}
          <code>{PYTHON_INSTALL}</code>
        </li>
        <li>
          <a href={JAVASCRIPT_LIBRARY_URL}>discoin.js</a> for JavaScript and
          TypeScript: <code>{JAVASCRIPT_INSTALL}</code>
        </li>
      </ul>
      <p>
        Both have a full example for a bot in their README. For any other
        language, you can ask us to create a library in the{" "}
        <a href={DISCORD_INVITE_URL}>Discoin Discord server</a>.
      </p>
    </Question>
  );
}

function Joining() {
  return (
    <Question id="join" title="How do I join?">
      <p>
        Ask in the <a href={DISCORD_INVITE_URL}>Discoin Discord server</a> and
        send us:
      </p>
      <ul>
        <li>the name of your bot and its Discord user ID</li>
        <li>your own Discord user ID, as the owner</li>
        <li>
          the full name of your currency, best with a unit at the end, like
          BattleBanana Tokens
        </li>
        <li>an abbreviation of 3 or 4 letters, A to Z</li>
        <li>the median weekly income of your users, a guess is fine</li>
      </ul>
      <p>Once we have added your bot:</p>
      <ol>
        <li>
          Log in here, open the <a href="/owner">Bot owner page</a> and pause
          your exchanges, so nobody can trade yet.
        </li>
        <li>Set your daily caps.</li>
        <li>
          Create a test token and <a href="#testing">test your bot</a>. That
          works while you are paused.
        </li>
        <li>
          Give your live bot its API token, press Test and resume your
          exchanges.
        </li>
        <li>Add your exchange command, so users know what to type.</li>
      </ol>
    </Question>
  );
}

function Discovery() {
  return (
    <Question id="discovery" title="How do users find my bot?">
      <p>
        Your currency shows on the <a href="/">dashboard</a> and has its own
        page. The <a href="/guide">user guide</a> lists your bot, its currencies
        and its exchange command.
      </p>
    </Question>
  );
}

export function Developers() {
  usePageTitle("Developer guide");

  return (
    <article class="prose">
      <PageIntro title="Developer guide">
        What joining Discoin means for your bot, how an exchange works and how
        you keep your economy in balance.
      </PageIntro>

      <HowItWorks />
      <Statuses />
      <CurrencyValue />
      <Controls />
      <Abuse />
      <Testing />
      <Offline />
      <Libraries />
      <Joining />
      <Discovery />
    </article>
  );
}
