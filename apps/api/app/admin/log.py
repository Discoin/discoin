import json
from collections.abc import Iterator
from datetime import datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Request
from psycopg.types.json import Jsonb
from pydantic.alias_generators import to_camel

from app.auth.sessions import AdminUser, User, ViewingUser
from app.core.database import Database, Now
from app.core.models import CamelModel

READING_METHODS = {"GET", "HEAD"}
LATEST_ENTRIES = 100
NOT_CHANGES = {"logout", "preview_bot_block", "preview_global_block"}
ADMIN_ACTIONS = {
    "add_bot": "Added a bot",
    "update_bot": "Edited the bot",
    "delete_bot": "Removed the bot",
    "add_currency": "Added a currency",
    "update_currency": "Edited the currency",
    "delete_currency": "Removed the currency",
    "grant_admin": "Made someone an admin",
    "remove_admin": "Removed an admin",
    "block_everywhere": "Blocked a user everywhere",
    "unblock_everywhere": "Unblocked a user everywhere",
    "unblock_for_owner": "Unblocked a user from the bot",
    "view_as_owner": "Started viewing as an owner",
    "stop_viewing": "Stopped viewing as the owner",
}
OWNER_ACTIONS = {
    "pause_exchanges": "Paused exchanges",
    "resume_exchanges": "Resumed exchanges",
    "require_whole_payouts": "Turned whole amounts on",
    "allow_decimal_payouts": "Turned whole amounts off",
    "set_exchange_command": "Saved the exchange command",
    "remove_exchange_command": "Removed the exchange command",
    "regenerate_api_token": "Made a new API token",
    "regenerate_test_token": "Made a new test token",
    "regenerate_webhook_secret": "Made a new webhook secret",
    "set_webhook_url": "Saved the webhook URL",
    "remove_webhook_url": "Removed the webhook URL",
    "send_test_webhook": "Sent a test",
    "resend_webhook": "Resent a transaction",
    "patch_test_transaction": "Settled a test transaction",
    "update_details": "Renamed the currency",
    "set_daily_cap": "Saved the incoming daily cap",
    "remove_daily_cap": "Removed the incoming daily cap",
    "set_daily_outgoing_cap": "Saved the outgoing daily cap",
    "remove_daily_outgoing_cap": "Removed the outgoing daily cap",
    "block_for_bot": "Blocked a user from the bot",
    "unblock_for_bot": "Unblocked a user from the bot",
}
ACTIONS = ADMIN_ACTIONS | OWNER_ACTIONS

router = APIRouter(prefix="/admin/log", tags=["admins"])


class LogEntry(CamelModel):
    id: int
    logged_at: datetime
    admin_name: str
    owner_name: str | None
    action: str
    bot_name: str | None
    currency: str | None
    details: dict[str, Any]


@router.get("")
def get_admin_log(admin: AdminUser, db: Database) -> list[LogEntry]:
    rows = db.execute(
        """
        SELECT l.id, l.logged_at, l.action, l.details,
            coalesce(a.username, l.admin_id) AS admin_name, coalesce(o.username, l.owner_id) AS owner_name,
            b.name AS bot_name, c.abbreviation AS currency
        FROM admin_log l
        LEFT JOIN users a ON a.id = l.admin_id
        LEFT JOIN users o ON o.id = l.owner_id
        LEFT JOIN currencies c ON c.id = l.currency_id
        LEFT JOIN bots b ON b.id = coalesce(l.bot_id, c.bot_id)
        ORDER BY l.id DESC
        LIMIT %s
        """,
        (LATEST_ENTRIES,),
    ).fetchall()

    return [LogEntry.model_validate(row) for row in rows]


async def sent_body(request: Request) -> bytes:
    return await request.body()


def log_admin_change(
    request: Request, user: ViewingUser, body: Annotated[bytes, Depends(sent_body)], db: Database, now: Now
) -> Iterator[None]:
    yield

    change = request.scope["route"].name
    if request.method in READING_METHODS or change in NOT_CHANGES:
        return

    admin_id = acting_admin_id(user, change)
    if admin_id is None:
        return

    targets = dict(request.path_params)
    db.execute(
        """
        INSERT INTO admin_log (admin_id, owner_id, action, bot_id, currency_id, details, logged_at)
        VALUES (%s, %s, %s, %s, %s, %s, %s)
        """,
        (
            admin_id,
            None if user.viewed_by is None else user.id,
            ACTIONS[change],
            targets.pop("bot_id", None),
            targets.pop("currency_id", None),
            Jsonb({to_camel(name): value for name, value in targets.items()} | sent_values(body)),
            now,
        ),
    )


def acting_admin_id(user: User | None, change: str) -> str | None:
    if user is None:
        return None

    if user.is_admin and change in ADMIN_ACTIONS:
        return user.id

    return user.viewed_by


def sent_values(body: bytes) -> dict[str, Any]:
    return json.loads(body) if body else {}
