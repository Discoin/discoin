from uuid import UUID

from fastapi import APIRouter

from app.core.database import Database
from app.core.models import CamelModel

router = APIRouter(tags=["bot directory"])


class ListedCurrency(CamelModel):
    abbreviation: str
    name: str


class ListedBot(CamelModel):
    id: UUID
    name: str
    exchange_command: str | None
    whole_payouts: bool
    currencies: list[ListedCurrency]


@router.get("/bots")
def get_trading_bots(db: Database) -> list[ListedBot]:
    rows = db.execute(
        """
        SELECT b.id, b.name, b.exchange_command, b.whole_payouts,
            json_agg(json_build_object('abbreviation', c.abbreviation, 'name', c.name) ORDER BY c.abbreviation)
                AS currencies
        FROM bots b JOIN currencies c ON c.bot_id = b.id
        WHERE b.removed_at IS NULL AND c.removed_at IS NULL AND c.active
        GROUP BY b.id
        ORDER BY b.name, b.id
        """
    ).fetchall()

    return [ListedBot.model_validate(row) for row in rows]
