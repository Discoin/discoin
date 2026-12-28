from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Literal
from uuid import UUID, uuid7

from psycopg import Connection
from psycopg.rows import DictRow

from app.core.errors import ApiError, not_found
from app.transactions.exchange import read_exchange_sides
from app.transactions.ledger import Order, allowed_payout
from app.transactions.models import BotTransaction, UndoneAction, UndoneTransaction
from app.transactions.queries import (
    CURRENCY_JOINS,
    DEFAULT_PAGE_SIZE,
    TRANSACTION_COLUMNS_WITH_USER,
    not_undone_for_bot,
    returning_with_currencies,
)
from app.webhooks.webhook_tests import MarkedStatus

TEST_TRANSACTION_LIFETIME = timedelta(hours=24)

SettledStatus = Literal["Completed", "Refunded", "Cancelled"]


@dataclass(frozen=True)
class TestLedger:
    bot_id: UUID
    db: Connection[DictRow]
    now: datetime

    def create(self, order: Order) -> BotTransaction:
        sides = read_exchange_sides(self.db, {order.source_id, order.target_id})
        paid_out = allowed_payout(self.db, order, sides, self.now)
        created = self.db.execute(
            returning_with_currencies(
                """
                INSERT INTO test_transactions
                    (id, bot_id, user_id, from_currency_id, to_currency_id, amount, payout, status, submitted_at)
                VALUES (%s, %s, %s, %s, %s, %s, %s, 'Pending', %s)
                """
            ),
            (
                uuid7(),
                self.bot_id,
                order.user_id,
                order.source_id,
                order.target_id,
                order.amount,
                paid_out,
                self.now,
            ),
        ).fetchone()

        return BotTransaction.model_validate(created)

    def find(self, transaction_id: UUID) -> BotTransaction:
        row = self.db.execute(
            f"""
            SELECT {TRANSACTION_COLUMNS_WITH_USER} FROM test_transactions t {CURRENCY_JOINS}
            WHERE t.id = %s AND t.bot_id = %s
            """,
            (transaction_id, self.bot_id),
        ).fetchone()
        if row is None:
            raise not_found("transaction")

        return BotTransaction.model_validate(row)

    def pending(self, currency_id: UUID | None) -> list[BotTransaction]:
        return []

    def undone(self, currency_id: UUID | None, limit: int) -> list[UndoneTransaction]:
        rows = self.db.execute(
            f"""
            SELECT {TRANSACTION_COLUMNS_WITH_USER}, 'GiveBack' AS action
            FROM test_transactions t {CURRENCY_JOINS}
            WHERE t.bot_id = %(bot_id)s AND t.status IN ('Refunded', 'Cancelled') AND t.sender_handled_at IS NULL
                AND (%(currency_id)s::uuid IS NULL OR t.from_currency_id = %(currency_id)s)
            ORDER BY t.handled_at, t.id
            LIMIT %(limit)s
            """,
            {"bot_id": self.bot_id, "currency_id": currency_id, "limit": limit},
        ).fetchall()

        return [UndoneTransaction.model_validate(row) for row in rows]

    def mark_handled(self, transaction_id: UUID, action: UndoneAction | None) -> None:
        require_test_transaction(self.db, self.bot_id, transaction_id)
        if action == "TakeBack":
            raise not_undone_for_bot()

        marked = self.db.execute(
            """
            UPDATE test_transactions SET sender_handled_at = coalesce(sender_handled_at, %s)
            WHERE id = %s AND status IN ('Refunded', 'Cancelled')
            RETURNING id
            """,
            (self.now, transaction_id),
        ).fetchone()
        if marked is None:
            raise not_undone_for_bot()

    def settle(self, transaction_id: UUID, status: MarkedStatus) -> BotTransaction:
        raise not_found("transaction")


def list_test_transactions(db: Connection[DictRow], bot_id: UUID) -> list[BotTransaction]:
    rows = db.execute(
        f"""
        SELECT {TRANSACTION_COLUMNS_WITH_USER} FROM test_transactions t {CURRENCY_JOINS}
        WHERE t.bot_id = %s
        ORDER BY t.submitted_at DESC, t.id DESC
        LIMIT %s
        """,
        (bot_id, DEFAULT_PAGE_SIZE),
    ).fetchall()

    return [BotTransaction.model_validate(row) for row in rows]


def settle_test_transaction(
    db: Connection[DictRow], bot_id: UUID, transaction_id: UUID, status: SettledStatus, now: datetime
) -> BotTransaction:
    require_test_transaction(db, bot_id, transaction_id)
    settled = db.execute(
        returning_with_currencies(
            "UPDATE test_transactions SET status = %s, handled_at = %s WHERE id = %s AND status = 'Pending'"
        ),
        (status, now, transaction_id),
    ).fetchone()
    if settled is None:
        raise ApiError(400, "This test transaction is no longer Pending.", "status")

    return BotTransaction.model_validate(settled)


def require_test_transaction(db: Connection[DictRow], bot_id: UUID, transaction_id: UUID) -> None:
    row = db.execute(
        "SELECT 1 FROM test_transactions WHERE id = %s AND bot_id = %s", (transaction_id, bot_id)
    ).fetchone()
    if row is None:
        raise not_found("transaction")


def delete_expired_test_transactions(db: Connection[DictRow], now: datetime) -> None:
    db.execute("DELETE FROM test_transactions WHERE submitted_at < %s", (now - TEST_TRANSACTION_LIFETIME,))
