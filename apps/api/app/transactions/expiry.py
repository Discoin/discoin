from datetime import datetime, timedelta
from typing import Any
from uuid import UUID

from psycopg import Connection, sql
from psycopg.rows import DictRow

from app.transactions.ledger import cancel_found
from app.transactions.locking import LockPlan

PENDING_LIFETIME = timedelta(hours=24)


def cancel_idle_transactions(db: Connection[DictRow], now: datetime) -> int:
    cancelled = 0

    for transaction_id in idle_transaction_ids(db, now):
        with db.transaction():
            cancelled += cancel_found(db, plan_for(db, transaction_id), now)

    return cancelled


def idle_transaction_ids(db: Connection[DictRow], now: datetime) -> list[UUID]:
    rows = db.execute(
        "SELECT id FROM transactions WHERE status = 'Pending' AND submitted_at <= %s ORDER BY submitted_at, id",
        (now - PENDING_LIFETIME,),
    ).fetchall()

    return [row["id"] for row in rows]


def plan_for(db: Connection[DictRow], transaction_id: UUID) -> LockPlan:
    return LockPlan(frozenset(), lambda lock: find_still_pending(db, transaction_id, lock))


def find_still_pending(db: Connection[DictRow], transaction_id: UUID, lock: sql.Composable) -> list[dict[str, Any]]:
    query = sql.SQL(
        """
        SELECT t.id, t.from_currency_id, t.to_currency_id, t.payout
        FROM transactions t
        WHERE t.id = %s AND t.status = 'Pending'
        {lock}
        """
    ).format(lock=lock)

    return db.execute(query, (transaction_id,)).fetchall()
