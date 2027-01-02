import { PageIntro } from "../../components/layout/PageIntro.jsx";
import { DISCORD_INVITE_URL } from "../../lib/contact.js";
import { usePageTitle } from "../../lib/usePageTitle.js";
import { ExchangeCommands } from "./ExchangeCommands.jsx";
import "../../components/layout/Prose.scss";

const GITHUB_URL = "https://github.com/Discoin/discoin";
const SPECIAL_DRAWING_RIGHTS_URL =
  "https://en.wikipedia.org/wiki/Special_drawing_rights";
const NOT_PAID_ID = "not-paid";

function HowToExchange() {
  return (
    <section aria-labelledby="exchange">
      <h2 id="exchange">How can I exchange currency?</h2>
      <ol>
        <li>
          Use the exchange command of the bot you have coins in. They are all
          listed below.
        </li>
        <li>
          Discoin converts your coins at the rate of that moment. Every exchange
          moves the rate, and a bigger one moves it more. The calculator on the{" "}
          <a href="/">dashboard</a> shows what you would get.
        </li>
        <li>
          The other bot pays you, usually within 5 minutes.{" "}
          <a href={`#${NOT_PAID_ID}`}>What if it doesn't?</a>
        </li>
      </ol>

      <h3>Exchange commands</h3>
      <p>
        In a command, fill in how many coins you send and the 3 or 4 letter code
        of the currency you want, like <code>OAT</code>.
      </p>
      <ExchangeCommands />
      <p>
        Some currencies only pay out whole amounts. A payout into one of them is
        rounded down, and the calculator shows the rounded amount.
      </p>
    </section>
  );
}

function Rules() {
  return (
    <section aria-labelledby="rules">
      <h2 id="rules">What is not allowed?</h2>
      <p>
        Discoin is meant to add to what you earn in each bot. Investing is fine,
        but everything has a limit. Please exchange reasonably and responsibly,
        so the economy of every bot stays healthy.
      </p>
      <p>
        The actions below are prohibited. Each bot owner decides what happens to
        users who do them. They can block you and reverse your transactions.
      </p>
      <ul>
        <li>
          Exchanging coins that were acquired illicitly. This includes coins
          from:
          <ul>
            <li>automation, like macros and selfbots</li>
            <li>exploiting a bot in a way its owner didn't intend</li>
            <li>other users who acquired them illicitly</li>
            <li>
              anything else that breaks the terms of a bot, of Discord or of
              anyone else involved
            </li>
          </ul>
        </li>
        <li>Automating transactions, with macros, selfbots or other tools.</li>
        <li>
          Exploiting Discoin in a way its developers didn't intend, like pump
          and dump.
        </li>
        <li>Anything that can count as unlawful access to computers.</li>
      </ul>
    </section>
  );
}

function WhatIsADiscoin() {
  return (
    <section aria-labelledby="discoins">
      <h2 id="discoins">Can I get or spend Discoins?</h2>
      <p>
        No. Discoin is only the unit used to work out exchange rates and
        reserves, so it exists during a transaction and in statistics. The
        closest thing in the real world is the{" "}
        <a href={SPECIAL_DRAWING_RIGHTS_URL}>special drawing rights</a> (XDR).
      </p>
    </section>
  );
}

function TransactionRecord() {
  return (
    <section aria-labelledby="record">
      <h2 id="record">Can I see my transactions?</h2>
      <p>
        Yes. Log in with Discord and open{" "}
        <a href="/transactions">My transactions</a>. The{" "}
        <a href="/">dashboard</a> also shows the latest transactions of
        everyone, without user IDs.
      </p>
    </section>
  );
}

function NotPaid() {
  return (
    <section aria-labelledby={NOT_PAID_ID}>
      <h2 id={NOT_PAID_ID}>I did not receive my payment!</h2>
      <p>
        Find the transaction in <a href="/transactions">My transactions</a> and
        check its status:
      </p>
      <ul>
        <li>
          <strong>Pending.</strong> The receiving bot hasn't paid you yet. It
          may be offline. If it takes more than 24 hours, the transaction is
          Cancelled.
        </li>
        <li>
          <strong>Completed.</strong> The receiving bot says it paid you.
        </li>
        <li>
          <strong>Refunded.</strong> The receiving bot turned the transaction
          down. The bot you sent from gives your coins back.
        </li>
        <li>
          <strong>Cancelled.</strong> The transaction was stopped before you
          were paid. The bot you sent from gives your coins back.
        </li>
        <li>
          <strong>Reversed.</strong> A bot owner or a Discoin admin undid the
          transaction after you were paid. The payout is taken back, and the bot
          you sent from gives your coins back.
        </li>
      </ul>
      <p>
        If it is still Pending after 5 minutes, or it says Completed and you got
        nothing, contact the developer of the receiving bot. If your coins don't
        come back, contact the developer of the bot you sent from. You can also
        ask in the <a href={DISCORD_INVITE_URL}>Discoin Discord server</a>.
      </p>
    </section>
  );
}

function TurnedDown() {
  return (
    <section aria-labelledby="turned-down">
      <h2 id="turned-down">Why was my exchange turned down?</h2>
      <ul>
        <li>
          <strong>Exchanges are paused.</strong> A bot owner can pause all
          exchanges with their bot. Try again later.
        </li>
        <li>
          <strong>You reached a daily cap.</strong> A bot owner can limit how
          much of a currency each user sends or receives in 24 hours.
        </li>
        <li>
          <strong>The amount is too small.</strong> It wouldn't buy anything in
          the other currency, so send more.
        </li>
        <li>
          <strong>You are blocked.</strong> Bot owners and Discoin admins can
          block users who break <a href="#rules">the rules</a>.
        </li>
      </ul>
    </section>
  );
}

function Support() {
  return (
    <section aria-labelledby="support">
      <h2 id="support">How can I support Discoin?</h2>
      <p>
        Discoin is a cooperative project, made by many developers from all over
        the world.
      </p>
      <ul>
        <li>
          Spread the word. Show this guide to the developers of your favorite
          bots and ask them to add Discoin. The{" "}
          <a href="/developers">developer guide</a> tells them how.
        </li>
        <li>
          Discoin is <a href={GITHUB_URL}>open source</a>, so you can review the
          code or improve it.
        </li>
      </ul>

      <h3>Credits</h3>
      <ul>
        <li>
          <a href="https://github.com/DeveloperAnonymous">DeveloperAnonymous</a>{" "}
          (BattleBanana) and <a href="https://github.com/Theelx">theelx</a>{" "}
          (TheelUtil) made Discoin and its libraries. They host and maintain
          them.
        </li>
        <li>
          <a href="https://austinhuang.me">Austin Huang</a> (DTel) developed the
          concept, the reserve math and the first user documentation, with help
          from <a href="https://github.com/mitchell3514">Mitchell Rademaker</a>{" "}
          (DTel).
        </li>
        <li>
          ImRock (<a href="https://welcomer.gg">Welcomer</a>) created the
          Discoin logo.
        </li>
      </ul>
    </section>
  );
}

export function Guide() {
  usePageTitle("User guide");

  return (
    <article class="prose">
      <PageIntro title="User guide">
        How to exchange coins between Discord bots, and answers to the questions
        we get most.
      </PageIntro>

      <HowToExchange />
      <Rules />
      <NotPaid />
      <TurnedDown />
      <TransactionRecord />
      <WhatIsADiscoin />
      <Support />
    </article>
  );
}
