from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from typing import Annotated, Any, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from fastapi.routing import APIRoute
from psycopg import Connection
from psycopg.rows import DictRow
from starlette.datastructures import Headers
from starlette.routing import Match
from starlette.types import Scope

from app.bots.sandbox import TestLedger
from app.bots.tokens import Caller
from app.core.database import Database, Now
from app.core.errors import ApiError, not_found
from app.core.models import CamelModel
from app.core.validation import checked_discord_id
from app.transactions.exchange import lock_exchange_sides, unknown_currency
from app.transactions.ledger import Order, create_transaction, undo_transaction
from app.transactions.models import BotTransaction, UndoneAction, UndoneTransaction
from app.transactions.queries import (
    CURRENCY_JOINS,
    DEFAULT_PAGE_SIZE,
    LARGEST_PAGE_SIZE,
    UndoneMark,
    find_transaction_with_user,
    list_pending_into_bot,
    list_pending_into_currency,
    list_undone_for_bot,
    mark_undone_handled,
    returning_with_currencies,
)
from app.webhooks.delivery import enqueue_sender_webhook
from app.webhooks.webhook_tests import LiveTestLookup, MarkedStatus, lock_live_test, mark_test

router = APIRouter(prefix="/transactions", tags=["bots"])

BOT_TRANSACTION_COLUMNS = """
    id, user_id, from_currency_id, to_currency_id, amount, payout, status, submitted_at, handled_at
"""


class NewTransaction(CamelModel):
    user_id: str
    from_currency_id: UUID
    to_currency_id: UUID
    amount: Decimal


class TransactionUpdate(CamelModel):
    status: Literal["Completed", "Refunded"]


@dataclass(frozen=True)
class BotCurrency:
    bot_id: UUID
    currency_id: UUID
    field: str


@dataclass(frozen=True)
class LiveLedger:
    bot_id: UUID
    db: Connection[DictRow]
    now: datetime

    def create(self, order: Order) -> BotTransaction:
        created = create_transaction(self.db, order.user_id, order.source_id, order.target_id, order.amount, self.now)

        return BotTransaction.model_validate(created)

    def find(self, transaction_id: UUID) -> BotTransaction:
        require_a_side_run_by(self.db, transaction_id, self.bot_id)

        return find_transaction_with_user(self.db, transaction_id)

    def pending(self, currency_id: UUID | None) -> list[BotTransaction]:
        if currency_id is None:
            return list_pending_into_bot(self.db, self.bot_id)

        return list_pending_into_currency(self.db, currency_id)

    def undone(self, currency_id: UUID | None, limit: int) -> list[UndoneTransaction]:
        return list_undone_for_bot(self.db, self.bot_id, currency_id, limit)

    def mark_handled(self, transaction_id: UUID, action: UndoneAction | None) -> None:
        require_a_side_run_by(self.db, transaction_id, self.bot_id)
        mark_undone_handled(self.db, UndoneMark(transaction_id, self.bot_id, action), self.now)

    def settle(self, transaction_id: UUID, status: MarkedStatus) -> BotTransaction:
        test = lock_live_test(self.db, LiveTestLookup(test_id=transaction_id, bot_id=self.bot_id, now=self.now))
        if test is not None:
            return mark_pending_test(self.db, test, status, self.now)

        transaction = lock_pending(self.db, require_received_by(self.db, transaction_id, self.bot_id))

        if status == "Refunded":
            settled = undo_transaction(self.db, transaction, "Refunded", self.now)
        else:
            settled = self.db.execute(
                returning_with_currencies(
                    "UPDATE transactions SET status = 'Completed', handled_at = %s WHERE id = %s"
                ),
                (self.now, transaction_id),
            ).fetchone()

        enqueue_sender_webhook(self.db, settled, self.now)

        return BotTransaction.model_validate(settled)


def ledger_of_caller(caller: Caller, db: Database, now: Now) -> LiveLedger | TestLedger:
    if caller.uses_test_token:
        return TestLedger(caller.id, db, now)

    return LiveLedger(caller.id, db, now)


Ledger = Annotated[LiveLedger | TestLedger, Depends(ledger_of_caller)]


@router.post("", status_code=201)
def post_transaction(body: NewTransaction, ledger: Ledger, db: Database) -> BotTransaction:
    user_id = checked_discord_id(body.user_id, "userId")
    source_id = require_bot_currency(db, BotCurrency(ledger.bot_id, body.from_currency_id, "fromCurrencyId"))

    return ledger.create(Order(user_id, source_id, body.to_currency_id, body.amount))


@router.get("/pending")
def get_pending_transactions(
    ledger: Ledger, db: Database, currency_id: Annotated[UUID | None, Query(alias="currencyId")] = None
) -> list[BotTransaction]:
    if currency_id is not None:
        require_bot_currency(db, BotCurrency(ledger.bot_id, currency_id, "currencyId"))

    return ledger.pending(currency_id)


@router.get("/undone")
def get_undone_transactions(
    ledger: Ledger,
    db: Database,
    currency_id: Annotated[UUID | None, Query(alias="currencyId")] = None,
    limit: Annotated[int, Query(ge=1, le=LARGEST_PAGE_SIZE)] = DEFAULT_PAGE_SIZE,
) -> list[UndoneTransaction]:
    if currency_id is not None:
        require_bot_currency(db, BotCurrency(ledger.bot_id, currency_id, "currencyId"))

    return ledger.undone(currency_id, limit)


class BearerRoute(APIRoute):
    def matches(self, scope: Scope) -> tuple[Match, Scope]:
        if "authorization" not in Headers(scope=scope):
            return Match.NONE, {}

        return super().matches(scope)


def get_bot_transaction(transaction_id: UUID, ledger: Ledger) -> BotTransaction:
    return ledger.find(transaction_id)


# The dashboard reads the same path with a session, so this route must only match requests that carry a token.
router.add_api_route("/{transaction_id}", get_bot_transaction, methods=["GET"], route_class_override=BearerRoute)


@router.put("/{transaction_id}/handled", status_code=204)
def put_transaction_handled(transaction_id: UUID, ledger: Ledger, action: UndoneAction | None = None) -> None:
    ledger.mark_handled(transaction_id, action)


@router.patch("/{transaction_id}")
def patch_transaction(transaction_id: UUID, body: TransactionUpdate, ledger: Ledger) -> BotTransaction:
    return ledger.settle(transaction_id, body.status)


def mark_pending_test(
    db: Connection[DictRow], test: dict[str, Any], status: MarkedStatus, now: datetime
) -> BotTransaction:
    if test["marked_status"] is not None:
        raise only_pending_can_be_marked()

    return mark_test(db, test["id"], status, now)


def only_pending_can_be_marked() -> ApiError:
    return ApiError(400, "Only Pending transactions can be marked Completed or Refunded.", "status")


def require_bot_currency(db: Connection[DictRow], claim: BotCurrency) -> UUID:
    currency = db.execute(
        "SELECT bot_id FROM currencies WHERE id = %s AND removed_at IS NULL", (claim.currency_id,)
    ).fetchone()
    if currency is None:
        raise unknown_currency(claim.field)

    if currency["bot_id"] != claim.bot_id:
        raise ApiError(403, "That currency isn't run by this bot. Send one of your own currencies.", claim.field)

    return claim.currency_id


def require_received_by(db: Connection[DictRow], transaction_id: UUID, bot_id: UUID) -> dict[str, Any]:
    transaction = db.execute(
        """
        SELECT t.id, t.from_currency_id, t.to_currency_id, c.bot_id AS receiving_bot_id
        FROM transactions t JOIN currencies c ON c.id = t.to_currency_id
        WHERE t.id = %s
        """,
        (transaction_id,),
    ).fetchone()
    if transaction is None:
        raise not_found("transaction")

    if transaction["receiving_bot_id"] != bot_id:
        raise ApiError(403, "Only the bot receiving this transaction can update it.")

    return transaction


def require_a_side_run_by(db: Connection[DictRow], transaction_id: UUID, bot_id: UUID) -> None:
    transaction = db.execute(
        f"""
        SELECT f.bot_id AS sending_bot_id, o.bot_id AS receiving_bot_id
        FROM transactions t {CURRENCY_JOINS}
        WHERE t.id = %s
        """,
        (transaction_id,),
    ).fetchone()
    if transaction is None:
        raise not_found("transaction")

    if bot_id not in (transaction["sending_bot_id"], transaction["receiving_bot_id"]):
        raise ApiError(403, "Only the bots sending or receiving this transaction can do that.")


def lock_pending(db: Connection[DictRow], transaction: dict[str, Any]) -> dict[str, Any]:
    lock_exchange_sides(db, {transaction["from_currency_id"], transaction["to_currency_id"]})
    locked = db.execute(
        f"SELECT {BOT_TRANSACTION_COLUMNS} FROM transactions WHERE id = %s FOR UPDATE", (transaction["id"],)
    ).fetchone()
    if locked["status"] != "Pending":
        raise only_pending_can_be_marked()

    return locked
