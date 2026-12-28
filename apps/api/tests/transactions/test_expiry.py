from datetime import datetime, timedelta
from decimal import Decimal
from uuid import UUID

import psycopg
from fastapi.testclient import TestClient

from app.bots.routes import LiveLedger
from app.transactions.expiry import PENDING_LIFETIME, cancel_idle_transactions
from app.transactions.ledger import create_transaction
from tests.bots.test_bot import bot_headers
from tests.bots.test_feed_locking import run_second_while_first_is_uncommitted
from tests.factories import (
    NOW,
    USER_ID,
    bot_of,
    create_botless_currency,
    feed_events,
    reserve_of,
    status_of,
)
from tests.factories import create_transaction as insert_transaction
from tests.webhooks.receiver import connect_webhook

ONE_SECOND = timedelta(seconds=1)
JUST_IDLE = NOW - PENDING_LIFETIME - ONE_SECOND
NOT_YET_IDLE = NOW - PENDING_LIFETIME + ONE_SECOND


def convert(connection: psycopg.Connection, sides: tuple[UUID, UUID], at: datetime) -> UUID:
    source, target = sides

    return create_transaction(connection, USER_ID, source, target, Decimal(1000), at)["id"]


def test_an_idle_transaction_is_cancelled_and_its_reserves_come_back(
    connection: psycopg.Connection, pair: tuple[UUID, UUID]
) -> None:
    rich, poor = pair
    idle = convert(connection, pair, JUST_IDLE)

    cancelled = cancel_idle_transactions(connection, NOW)

    row = connection.execute("SELECT status, handled_at, block_id FROM transactions WHERE id = %s", (idle,)).fetchone()
    assert cancelled == 1
    assert row == {"status": "Cancelled", "handled_at": NOW, "block_id": None}
    assert reserve_of(connection, poor) == Decimal("100000.00")
    assert reserve_of(connection, rich) == Decimal("1001000.00") - Decimal("999.99")


def test_a_younger_pending_transaction_is_left_alone(connection: psycopg.Connection, pair: tuple[UUID, UUID]) -> None:
    young = convert(connection, pair, NOT_YET_IDLE)

    assert cancel_idle_transactions(connection, NOW) == 0
    assert status_of(connection, young) == "Pending"


def test_an_old_completed_transaction_is_left_alone(connection: psycopg.Connection, pair: tuple[UUID, UUID]) -> None:
    completed = insert_transaction(connection, *pair, JUST_IDLE, "Completed")

    assert cancel_idle_transactions(connection, NOW) == 0
    assert status_of(connection, completed) == "Completed"


def test_both_bots_get_an_event_and_the_sending_bot_finds_it_undone(
    client: TestClient, connection: psycopg.Connection, pair: tuple[UUID, UUID]
) -> None:
    rich, poor = pair
    idle = convert(connection, pair, JUST_IDLE)

    cancel_idle_transactions(connection, NOW)

    undone = client.get("/transactions/undone", headers=bot_headers(connection, rich)).json()
    payload = connection.execute("SELECT payload FROM bot_events WHERE event = 'transaction.cancelled'").fetchone()
    assert feed_events(connection, bot_of(connection, poor)) == [
        (1, "transaction.created"),
        (2, "transaction.cancelled"),
    ]
    assert feed_events(connection, bot_of(connection, rich)) == [(1, "transaction.sent.cancelled")]
    assert "triggeredBy" not in payload["payload"]
    assert [(item["id"], item["status"]) for item in undone] == [(str(idle), "Cancelled")]


def test_a_receiving_bot_with_a_webhook_gets_a_delivery(
    connection: psycopg.Connection, pair: tuple[UUID, UUID]
) -> None:
    _, poor = pair
    connect_webhook(connection, poor)
    convert(connection, pair, JUST_IDLE)

    cancel_idle_transactions(connection, NOW)

    deliveries = connection.execute("SELECT event FROM webhook_deliveries ORDER BY id").fetchall()
    assert [delivery["event"] for delivery in deliveries] == ["created", "cancelled"]


def test_every_idle_transaction_is_cancelled_in_one_call_even_into_a_currency_with_no_bot(
    connection: psycopg.Connection, pair: tuple[UUID, UUID]
) -> None:
    rich, poor = pair
    botless = create_botless_currency(connection, "PBL", 1_000_000)
    idle = [
        convert(connection, (rich, poor), JUST_IDLE - timedelta(days=2)),
        convert(connection, (poor, rich), JUST_IDLE - timedelta(days=1)),
        convert(connection, (rich, botless), JUST_IDLE),
    ]
    young = convert(connection, (rich, poor), NOT_YET_IDLE)

    assert cancel_idle_transactions(connection, NOW) == 3
    assert [status_of(connection, transaction) for transaction in idle] == ["Cancelled"] * 3
    assert status_of(connection, young) == "Pending"


def test_a_transaction_settled_between_the_read_and_the_lock_is_left_alone(
    connection: psycopg.Connection, database_url: str, pair: tuple[UUID, UUID]
) -> None:
    rich, poor = pair
    settled = convert(connection, pair, JUST_IDLE - ONE_SECOND)
    idle = convert(connection, pair, JUST_IDLE)
    receiving_bot = bot_of(connection, poor)
    counts: list[int] = []

    def settle(db: psycopg.Connection) -> None:
        LiveLedger(receiving_bot, db, NOW).settle(settled, "Completed")

    def expire(db: psycopg.Connection) -> None:
        counts.append(cancel_idle_transactions(db, NOW))

    run_second_while_first_is_uncommitted(database_url, connection, settle, expire)

    assert counts == [1]
    assert (status_of(connection, settled), status_of(connection, idle)) == ("Completed", "Cancelled")
    assert reserve_of(connection, rich) > Decimal(1_000_000)
