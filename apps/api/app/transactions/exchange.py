from dataclasses import dataclass
from decimal import Decimal
from typing import Any
from uuid import UUID

from psycopg import Connection
from psycopg.rows import DictRow

from app.core.errors import ApiError
from app.core.validation import checked_amount
from app.currencies.curve import CurveSide, floor_whole, payout


@dataclass(frozen=True)
class ExchangeSide:
    id: UUID
    abbreviation: str
    active: bool
    removed: bool
    paused: bool
    whole_payouts: bool
    curve: CurveSide


EXCHANGE_SIDE_COLUMNS = """
    id, abbreviation, active, removed_at IS NOT NULL AS removed, reserve, worth,
    EXISTS (SELECT 1 FROM bots WHERE bots.id = currencies.bot_id AND bots.exchanges_paused) AS paused,
    EXISTS (SELECT 1 FROM bots WHERE bots.id = currencies.bot_id AND bots.whole_payouts) AS whole_payouts
"""
EXCHANGE_SIDES_QUERY = f"SELECT {EXCHANGE_SIDE_COLUMNS} FROM currencies WHERE id = ANY(%s) ORDER BY id"


def load_exchange_side(db: Connection[DictRow], currency_id: UUID, field: str) -> ExchangeSide:
    row = db.execute(f"SELECT {EXCHANGE_SIDE_COLUMNS} FROM currencies WHERE id = %s", (currency_id,)).fetchone()
    if row is None:
        raise unknown_currency(field)

    return to_exchange_side(row)


def lock_exchange_sides(db: Connection[DictRow], currency_ids: set[UUID]) -> dict[UUID, ExchangeSide]:
    return fetch_exchange_sides(db, f"{EXCHANGE_SIDES_QUERY} FOR NO KEY UPDATE", currency_ids)


def read_exchange_sides(db: Connection[DictRow], currency_ids: set[UUID]) -> dict[UUID, ExchangeSide]:
    return fetch_exchange_sides(db, EXCHANGE_SIDES_QUERY, currency_ids)


def fetch_exchange_sides(db: Connection[DictRow], query: str, currency_ids: set[UUID]) -> dict[UUID, ExchangeSide]:
    rows = db.execute(query, (list(currency_ids),)).fetchall()

    return {row["id"]: to_exchange_side(row) for row in rows}


def to_exchange_side(row: dict[str, Any]) -> ExchangeSide:
    return ExchangeSide(
        id=row["id"],
        abbreviation=row["abbreviation"],
        active=row["active"],
        removed=row["removed"],
        paused=row["paused"],
        whole_payouts=row["whole_payouts"],
        curve=CurveSide(reserve=row["reserve"], worth=row["worth"]),
    )


def unknown_currency(field: str) -> ApiError:
    return ApiError(404, "No currency with that ID.", field)


def checked_payout(amount: Decimal, source: ExchangeSide, target: ExchangeSide) -> Decimal:
    checked_amount(amount, "amount", "amount")

    if source.id == target.id:
        raise ApiError(400, "Pick a different currency to convert into.", "toCurrencyId")

    for side, field in ((source, "fromCurrencyId"), (target, "toCurrencyId")):
        require_tradeable(side, field)

    result = payout(amount, source.curve, target.curve)

    if target.whole_payouts:
        result = floor_whole(result)

    if result == 0:
        raise ApiError(400, "This amount is too small to convert. Send more.", "amount")

    return result


def require_tradeable(side: ExchangeSide, field: str) -> None:
    if side.removed:
        raise unknown_currency(field)

    if not side.active:
        raise ApiError(400, f"{side.abbreviation} is inactive, so it can't be converted right now.", field)


def require_not_paused(source: ExchangeSide, target: ExchangeSide) -> None:
    for side, field in ((source, "fromCurrencyId"), (target, "toCurrencyId")):
        if side.paused:
            raise ApiError(
                400, f"{side.abbreviation} is paused by its bot owner, so it can't be converted right now.", field
            )
