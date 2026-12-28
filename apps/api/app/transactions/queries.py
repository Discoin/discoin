from dataclasses import dataclass
from datetime import datetime
from typing import Annotated, Any
from uuid import UUID

from fastapi import Depends, Query
from psycopg import Connection
from psycopg.rows import DictRow

from app.core.errors import ApiError, not_found
from app.currencies.queries import require_active_currency
from app.transactions.models import BotTransaction, Transaction, UndoneAction, UndoneTransaction

DEFAULT_PAGE_SIZE = 50
LARGEST_PAGE_SIZE = 100

PUBLIC_TRANSACTION_COLUMNS = """
    t.id, t.from_currency_id, t.to_currency_id, t.amount, t.payout, t.status, t.submitted_at, t.handled_at,
    json_build_object('abbreviation', f.abbreviation, 'name', f.name, 'removed', f.removed_at IS NOT NULL)
        AS from_currency,
    json_build_object('abbreviation', o.abbreviation, 'name', o.name, 'removed', o.removed_at IS NOT NULL)
        AS to_currency
"""
TRANSACTION_COLUMNS_WITH_USER = f"t.user_id, {PUBLIC_TRANSACTION_COLUMNS}"
CURRENCY_JOINS = """
    JOIN currencies f ON f.id = t.from_currency_id
    JOIN currencies o ON o.id = t.to_currency_id
"""
UNDONE_FOR_RECEIVING_BOT = "o.bot_id = %(bot_id)s AND t.status IN ('Cancelled', 'Reversed')"
UNDONE_FOR_SENDING_BOT = "f.bot_id = %(bot_id)s AND t.status IN ('Refunded', 'Cancelled', 'Reversed')"
MARKS_TAKE_BACK = f"({UNDONE_FOR_RECEIVING_BOT} AND %(action)s::text IS DISTINCT FROM 'GiveBack')"
MARKS_GIVE_BACK = f"({UNDONE_FOR_SENDING_BOT} AND %(action)s::text IS DISTINCT FROM 'TakeBack')"


def returning_with_currencies(statement: str) -> str:
    return f"WITH t AS ({statement} RETURNING *) SELECT {TRANSACTION_COLUMNS_WITH_USER} FROM t {CURRENCY_JOINS}"


@dataclass(frozen=True)
class Page:
    limit: int
    before: UUID | None


def page_parameters(
    limit: Annotated[int, Query(ge=1, le=LARGEST_PAGE_SIZE)] = DEFAULT_PAGE_SIZE,
    before: UUID | None = None,
) -> Page:
    return Page(limit=limit, before=before)


PageQuery = Annotated[Page, Depends(page_parameters)]


def list_recent_transactions(db: Connection[DictRow], page: Page) -> list[Transaction]:
    return fetch_page(db, "true", {}, page)


def list_currency_transactions(db: Connection[DictRow], currency_id: UUID, page: Page) -> list[Transaction]:
    require_active_currency(db, currency_id)

    return fetch_page(
        db,
        "(t.from_currency_id = %(currency_id)s OR t.to_currency_id = %(currency_id)s)",
        {"currency_id": currency_id},
        page,
    )


def list_user_transactions(db: Connection[DictRow], user_id: str, page: Page) -> list[Transaction]:
    return fetch_page(db, "t.user_id = %(user_id)s", {"user_id": user_id}, page)


def fetch_page(db: Connection[DictRow], condition: str, parameters: dict[str, Any], page: Page) -> list[Transaction]:
    require_cursor_exists(db, page.before)
    rows = db.execute(
        f"""
        SELECT {PUBLIC_TRANSACTION_COLUMNS} FROM transactions t {CURRENCY_JOINS}
        WHERE {condition}
            AND (
                %(before)s::uuid IS NULL
                OR (t.submitted_at, t.id) < (SELECT submitted_at, id FROM transactions WHERE id = %(before)s)
            )
        ORDER BY t.submitted_at DESC, t.id DESC
        LIMIT %(limit)s
        """,
        {**parameters, "before": page.before, "limit": page.limit},
    ).fetchall()

    return [Transaction.model_validate(row) for row in rows]


def find_transaction(db: Connection[DictRow], transaction_id: UUID) -> Transaction:
    row = db.execute(
        f"SELECT {PUBLIC_TRANSACTION_COLUMNS} FROM transactions t {CURRENCY_JOINS} WHERE t.id = %s", (transaction_id,)
    ).fetchone()
    if row is None:
        raise not_found("transaction")

    return Transaction.model_validate(row)


def find_transaction_with_user(db: Connection[DictRow], transaction_id: UUID) -> BotTransaction:
    row = db.execute(
        f"SELECT {TRANSACTION_COLUMNS_WITH_USER} FROM transactions t {CURRENCY_JOINS} WHERE t.id = %s",
        (transaction_id,),
    ).fetchone()
    if row is None:
        raise not_found("transaction")

    return BotTransaction.model_validate(row)


def require_cursor_exists(db: Connection[DictRow], before: UUID | None) -> None:
    if before is None:
        return

    row = db.execute("SELECT 1 FROM transactions WHERE id = %s", (before,)).fetchone()
    if row is None:
        raise ApiError(400, "No transaction with that ID to page from.", "before")


def list_pending_into_currency(db: Connection[DictRow], currency_id: UUID) -> list[BotTransaction]:
    return list_pending_where(db, "t.to_currency_id = %s", currency_id)


def list_pending_into_bot(db: Connection[DictRow], bot_id: UUID) -> list[BotTransaction]:
    return list_pending_where(db, "o.bot_id = %s", bot_id)


def list_pending_where(db: Connection[DictRow], condition: str, value: UUID) -> list[BotTransaction]:
    rows = db.execute(
        f"""
        SELECT {TRANSACTION_COLUMNS_WITH_USER} FROM transactions t {CURRENCY_JOINS}
        WHERE {condition} AND t.status = 'Pending'
        ORDER BY t.submitted_at, t.id
        """,
        (value,),
    ).fetchall()

    return [BotTransaction.model_validate(row) for row in rows]


def list_undone_for_bot(
    db: Connection[DictRow], bot_id: UUID, currency_id: UUID | None, limit: int
) -> list[UndoneTransaction]:
    rows = db.execute(
        f"""
        SELECT {TRANSACTION_COLUMNS_WITH_USER}, 'GiveBack' AS action FROM transactions t {CURRENCY_JOINS}
        WHERE {UNDONE_FOR_SENDING_BOT} AND t.sender_handled_at IS NULL
            AND (%(currency_id)s::uuid IS NULL OR t.from_currency_id = %(currency_id)s)
        UNION ALL
        SELECT {TRANSACTION_COLUMNS_WITH_USER}, 'TakeBack' AS action FROM transactions t {CURRENCY_JOINS}
        WHERE {UNDONE_FOR_RECEIVING_BOT} AND t.receiver_handled_at IS NULL
            AND (%(currency_id)s::uuid IS NULL OR t.to_currency_id = %(currency_id)s)
        ORDER BY handled_at, id, action
        LIMIT %(limit)s
        """,
        {"bot_id": bot_id, "currency_id": currency_id, "limit": limit},
    ).fetchall()

    return [UndoneTransaction.model_validate(row) for row in rows]


@dataclass(frozen=True)
class UndoneMark:
    transaction_id: UUID
    bot_id: UUID
    action: UndoneAction | None


def mark_undone_handled(db: Connection[DictRow], mark: UndoneMark, now: datetime) -> None:
    marked = db.execute(
        f"""
        UPDATE transactions t SET
            receiver_handled_at = CASE
                WHEN {MARKS_TAKE_BACK} THEN coalesce(t.receiver_handled_at, %(now)s)
                ELSE t.receiver_handled_at
            END,
            sender_handled_at = CASE
                WHEN {MARKS_GIVE_BACK} THEN coalesce(t.sender_handled_at, %(now)s)
                ELSE t.sender_handled_at
            END
        FROM currencies f, currencies o
        WHERE t.id = %(transaction_id)s AND f.id = t.from_currency_id AND o.id = t.to_currency_id
            AND ({MARKS_TAKE_BACK} OR {MARKS_GIVE_BACK})
        RETURNING {MARKS_TAKE_BACK} AND {MARKS_GIVE_BACK} AS marks_both_sides
        """,
        {"transaction_id": mark.transaction_id, "bot_id": mark.bot_id, "action": mark.action, "now": now},
    ).fetchone()
    if marked is None:
        raise not_undone_for_bot()

    if marked["marks_both_sides"]:
        raise ApiError(400, "Your bot runs both currencies. Send action=GiveBack or action=TakeBack.", "action")


def not_undone_for_bot() -> ApiError:
    return ApiError(400, "This transaction was not undone on your bot's side, so there is nothing to mark handled.")
