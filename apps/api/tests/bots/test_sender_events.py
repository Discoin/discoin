import json
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
from uuid import UUID

import psycopg
import pytest
from fastapi.testclient import TestClient

from app.admin.deactivation import deactivate_currency
from app.bots.feed import lock_feed
from app.transactions.ledger import create_transaction
from app.webhooks.delivery import deliver_due_webhooks
from tests.admin.test_lock_order import wait_until_blocked_on_a_lock
from tests.bots.test_events import Market, token_headers
from tests.bots.test_feed_locking import committing, open_connection
from tests.factories import NOW, USER_ID, bot_of, create_botless_currency, create_currency, feed_events
from tests.webhooks.receiver import Receiver, connect_webhook


class SenderMarket(Market):
    def __init__(self, client: TestClient, connection: psycopg.Connection, pair: tuple[UUID, UUID]) -> None:
        super().__init__(client, connection, pair)
        self.sending_bot = bot_of(connection, self.rich)

    def settle(self, transaction_id: str, status: str) -> dict:
        response = self.client.patch(f"/transactions/{transaction_id}", headers=self.receiver, json={"status": status})

        return response.json()

    def sender_events(self) -> list[dict]:
        return self.claim(self.sender).json()["events"]

    def sender_event_names(self) -> list[str]:
        return [event["event"] for event in self.sender_events()]


@pytest.fixture
def market(client: TestClient, connection: psycopg.Connection, pair: tuple[UUID, UUID]) -> SenderMarket:
    return SenderMarket(client, connection, pair)


@pytest.mark.parametrize("status", ["Completed", "Refunded"])
def test_settling_a_transaction_tells_the_sending_bot(market: SenderMarket, status: str) -> None:
    settled = market.settle(market.convert()["id"], status)

    events = market.sender_events()

    assert [(event["event"], event["test"]) for event in events] == [(f"transaction.sent.{status.lower()}", False)]
    assert "triggeredBy" not in events[0]
    assert events[0]["transaction"] == {
        "id": settled["id"],
        "userId": USER_ID,
        "fromCurrencyId": str(market.rich),
        "toCurrencyId": str(market.poor),
        "amount": 1000.0,
        "payout": 99.9,
        "status": status,
        "submittedAt": settled["submittedAt"],
        "handledAt": settled["handledAt"],
    }


def test_settling_adds_nothing_to_the_receiving_bots_feed(market: SenderMarket) -> None:
    market.settle(market.convert()["id"], "Completed")

    assert market.stored_events() == [(1, "transaction.created")]


def test_creating_a_transaction_tells_the_sending_bot_nothing(market: SenderMarket) -> None:
    market.convert()

    assert market.sender_events() == []


def test_deactivating_a_currency_tells_the_sending_bot_its_pending_transaction_was_cancelled(
    market: SenderMarket,
) -> None:
    market.convert()

    market.as_admin().patch(f"/admin/currencies/{market.poor}", json={"active": False})

    events = market.sender_events()
    assert [event["event"] for event in events] == ["transaction.sent.cancelled"]
    assert events[0]["transaction"]["status"] == "Cancelled"
    assert "triggeredBy" not in events[0]


def test_a_block_tells_the_sending_bot_what_it_cancelled_and_reversed_and_who_did_it(market: SenderMarket) -> None:
    market.settle(market.convert()["id"], "Completed")
    market.convert()
    market.sender_events()

    market.as_admin().post("/admin/blocks", json={"userId": USER_ID, "reason": "Spam", "reverse": {"window": "all"}})

    events = market.sender_events()
    assert [(event["event"], event["transaction"]["status"]) for event in events] == [
        ("transaction.sent.cancelled", "Cancelled"),
        ("transaction.sent.reversed", "Reversed"),
    ]
    assert [event["triggeredBy"] for event in events] == [{"kind": "admins"}, {"kind": "admins"}]


def test_a_sending_bot_with_a_webhook_url_gets_its_events_on_the_webhook(market: SenderMarket) -> None:
    connect_webhook(market.connection, market.rich)
    receiver = Receiver([200])

    market.settle(market.convert()["id"], "Completed")
    deliver_due_webhooks(market.connection, receiver.sender(), market.now)

    deliveries = market.connection.execute("SELECT event, currency_id, state FROM webhook_deliveries").fetchall()
    assert deliveries == [{"event": "sent.completed", "currency_id": market.rich, "state": "delivered"}]
    assert [json.loads(request.content)["event"] for request in receiver.requests] == ["transaction.sent.completed"]
    assert feed_events(market.connection, market.sending_bot) == []


def test_a_bot_on_both_sides_gets_the_receiving_and_the_sending_event(
    client: TestClient, connection: psycopg.Connection
) -> None:
    oats = create_currency(connection, "OAT", 1_000_000)
    barley = create_botless_currency(connection, "BAR", 100_000)
    connection.execute("UPDATE currencies SET bot_id = %s WHERE id = %s", (bot_of(connection, oats), barley))
    created = create_transaction(connection, USER_ID, oats, barley, Decimal(1000), NOW)

    client.patch(
        f"/transactions/{created['id']}",
        headers=token_headers(connection, bot_of(connection, oats)),
        json={"status": "Completed"},
    )

    assert feed_events(connection, bot_of(connection, oats)) == [
        (1, "transaction.created"),
        (2, "transaction.sent.completed"),
    ]


def test_a_sending_currency_without_a_bot_gets_no_event(client: TestClient, connection: psycopg.Connection) -> None:
    botless = create_botless_currency(connection, "BRL", 1_000_000)
    oats = create_currency(connection, "OAT", 100_000)
    created = create_transaction(connection, USER_ID, botless, oats, Decimal(1000), NOW)

    response = client.patch(
        f"/transactions/{created['id']}",
        headers=token_headers(connection, bot_of(connection, oats)),
        json={"status": "Completed"},
    )

    assert response.status_code == 200
    assert connection.execute("SELECT count(*) AS events FROM bot_events").fetchone() == {"events": 1}


def test_a_cancellation_takes_the_sending_and_receiving_feeds_in_bot_id_order(
    client: TestClient, connection: psycopg.Connection, database_url: str
) -> None:
    source = create_currency(connection, "SRC", 1_000_000)
    target = create_currency(connection, "TGT", 1_000_000)
    sending_bot, receiving_bot = bot_of(connection, source), bot_of(connection, target)
    create_transaction(connection, USER_ID, source, target, Decimal(1000), NOW)

    with (
        ThreadPoolExecutor(max_workers=1) as pool,
        open_connection(database_url) as cancelling_db,
        open_connection(database_url) as holder,
        open_connection(database_url) as prober,
    ):
        lock_feed(holder, sending_bot)
        cancelling = pool.submit(committing(lambda db: deactivate_currency(db, target, NOW), cancelling_db))
        wait_until_blocked_on_a_lock(connection, cancelling_db.info.backend_pid)
        prober.execute("SELECT 1 FROM bot_feeds WHERE bot_id = %s FOR NO KEY UPDATE NOWAIT", (receiving_bot,))
        prober.rollback()
        holder.rollback()
        cancelling.result()

    assert sending_bot < receiving_bot
    assert feed_events(connection, sending_bot) == [(1, "transaction.sent.cancelled")]
    assert feed_events(connection, receiving_bot) == [(1, "transaction.created"), (2, "transaction.cancelled")]
