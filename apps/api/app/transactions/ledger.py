from dataclasses import dataclass
from datetime import datetime, timedelta
from decimal import Decimal
from typing import Any
from uuid import UUID, uuid7

from psycopg import Connection
from psycopg.rows import DictRow

from app.bots.feed import lock_feeds_of_both_sides
from app.core.errors import ApiError
from app.currencies.curve import CENT, floor_whole, give_back, max_amount
from app.currencies.queries import record_history
from app.transactions.exchange import (
    ExchangeSide,
    checked_payout,
    lock_exchange_sides,
    require_not_paused,
    unknown_currency,
)
from app.transactions.locking import LockPlan, lock_currencies_first
from app.transactions.queries import returning_with_currencies
from app.webhooks.delivery import enqueue_sender_webhook, enqueue_webhook

DAILY_CAP_WINDOW = timedelta(hours=24)
COUNTED_TOWARD_CAP = ("Pending", "Completed")
NOTHING_LEFT = Decimal("0.00")


@dataclass(frozen=True)
class Order:
    user_id: str
    source_id: UUID
    target_id: UUID
    amount: Decimal


def create_transaction(
    db: Connection[DictRow], user_id: str, source_id: UUID, target_id: UUID, amount: Decimal, now: datetime
) -> dict[str, Any]:
    sides = lock_exchange_sides(db, {source_id, target_id})
    paid_out = allowed_payout(db, Order(user_id, source_id, target_id, amount), sides, now)
    source, target = sides[source_id], sides[target_id]
    require_not_paused(source, target)

    set_reserve(db, source.id, source.curve.reserve + amount, now)
    set_reserve(db, target.id, target.curve.reserve - paid_out, now)

    created = db.execute(
        returning_with_currencies(
            """
            INSERT INTO transactions (id, user_id, from_currency_id, to_currency_id, amount, payout, status, submitted_at)
            VALUES (%s, %s, %s, %s, %s, %s, 'Pending', %s)
            """
        ),
        (uuid7(), user_id, source.id, target.id, amount, paid_out, now),
    ).fetchone()
    enqueue_webhook(db, created, "created", now)

    return created


def allowed_payout(db: Connection[DictRow], order: Order, sides: dict[UUID, ExchangeSide], now: datetime) -> Decimal:
    if order.target_id not in sides:
        raise unknown_currency("toCurrencyId")

    source, target = sides[order.source_id], sides[order.target_id]
    paid_out = checked_payout(order.amount, source, target)
    require_not_blocked(db, order.user_id, source, target)
    caps_left = daily_caps_left(db, order.user_id, source.id, target.id, now)
    require_within_daily_caps(caps_left, order.amount, paid_out, source, target)

    return paid_out


def undo_transaction(
    db: Connection[DictRow], transaction: dict[str, Any], status: str, now: datetime, block_id: int | None = None
) -> dict[str, Any]:
    sides = lock_exchange_sides(db, {transaction["from_currency_id"], transaction["to_currency_id"]})
    source = sides[transaction["from_currency_id"]]
    target = sides[transaction["to_currency_id"]]
    returned = give_back(transaction["payout"], source.curve, target.curve)

    set_reserve(db, target.id, target.curve.reserve + transaction["payout"], now)
    set_reserve(db, source.id, source.curve.reserve - returned, now)

    return db.execute(
        returning_with_currencies("UPDATE transactions SET status = %s, handled_at = %s, block_id = %s WHERE id = %s"),
        (status, now, block_id, transaction["id"]),
    ).fetchone()


def cancel_found(db: Connection[DictRow], plan: LockPlan, now: datetime) -> int:
    pending = lock_currencies_first(db, plan)
    lock_feeds_of_both_sides(db, pending)

    for transaction in pending:
        cancelled = undo_transaction(db, transaction, "Cancelled", now)
        enqueue_webhook(db, cancelled, "cancelled", now)
        enqueue_sender_webhook(db, cancelled, now)

    return len(pending)


def set_reserve(db: Connection[DictRow], currency_id: UUID, reserve: Decimal, now: datetime) -> None:
    db.execute("UPDATE currencies SET reserve = %s WHERE id = %s", (reserve, currency_id))
    record_history(db, currency_id, reserve, now)


def require_not_blocked(db: Connection[DictRow], user_id: str, source: ExchangeSide, target: ExchangeSide) -> None:
    row = db.execute(
        """
        SELECT 1 FROM blocks
        WHERE user_id = %(user_id)s AND unblocked_at IS NULL AND (
            (currency_id IS NULL AND bot_id IS NULL)
            OR currency_id = ANY(%(currency_ids)s)
            OR bot_id IN (SELECT bot_id FROM currencies WHERE id = ANY(%(currency_ids)s))
        )
        LIMIT 1
        """,
        {"user_id": user_id, "currency_ids": [source.id, target.id]},
    ).fetchone()
    if row is not None:
        raise ApiError(403, "This user is blocked from converting these currencies.", "userId")


def daily_caps_left(
    db: Connection[DictRow], user_id: str, source_id: UUID, target_id: UUID, now: datetime
) -> dict[str, Decimal | None]:
    return db.execute(
        """
        SELECT
            (SELECT daily_outgoing_cap FROM currencies WHERE id = %(source_id)s)
                - coalesce(sum(amount) FILTER (WHERE from_currency_id = %(source_id)s), 0) AS outgoing,
            (SELECT daily_cap FROM currencies WHERE id = %(target_id)s)
                - coalesce(sum(payout) FILTER (WHERE to_currency_id = %(target_id)s), 0) AS incoming
        FROM transactions
        WHERE user_id = %(user_id)s AND status = ANY(%(counted)s) AND submitted_at > %(since)s
        """,
        {
            "user_id": user_id,
            "counted": list(COUNTED_TOWARD_CAP),
            "since": now - DAILY_CAP_WINDOW,
            "source_id": source_id,
            "target_id": target_id,
        },
    ).fetchone()


def require_within_daily_caps(
    left: dict[str, Decimal | None], amount: Decimal, paid_out: Decimal, source: ExchangeSide, target: ExchangeSide
) -> None:
    outgoing, incoming = left["outgoing"], left["incoming"]
    exceeded = []

    if outgoing is not None and amount > outgoing:
        exceeded.append((max(outgoing, NOTHING_LEFT), f"{source.abbreviation}'s daily outgoing cap"))

    if incoming is not None and paid_out > incoming:
        exceeded.append((most_sendable(incoming, source, target), f"{target.abbreviation}'s daily cap"))

    if not exceeded:
        return

    most, cap = min(exceeded)
    raise ApiError(
        400,
        f"This would take the user past {cap}. They can send at most {most} {source.abbreviation} right now.",
        "amount",
        maxAmount=float(most),
    )


def most_sendable(cap_left: Decimal, source: ExchangeSide, target: ExchangeSide) -> Decimal | None:
    if not target.whole_payouts:
        return max_amount(cap_left, source.curve, target.curve)

    whole_left = floor_whole(cap_left)
    if whole_left <= 0:
        return NOTHING_LEFT

    # max_amount rounds down, so without the extra cent this amount would pay out one whole coin less.
    return max_amount(whole_left, source.curve, target.curve) + CENT
