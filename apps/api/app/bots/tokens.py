import secrets
from dataclasses import dataclass
from typing import Annotated
from uuid import UUID

from fastapi import Depends, Header
from psycopg import Connection
from psycopg.rows import DictRow

from app.auth.sessions import hash_secret
from app.core.database import Database
from app.core.errors import ApiError

TOKEN_PREFIX = "dsc_"
TEST_TOKEN_PREFIX = "dsc_test_"
BEARER_PREFIX = "Bearer "


@dataclass(frozen=True)
class CallingBot:
    id: UUID
    uses_test_token: bool


def issue_api_token(db: Connection[DictRow], bot_id: UUID) -> str:
    token = new_token(TOKEN_PREFIX)
    db.execute("UPDATE bots SET api_token_hash = %s WHERE id = %s", (hash_secret(token), bot_id))

    return token


def issue_test_token(db: Connection[DictRow], bot_id: UUID) -> str:
    token = new_token(TEST_TOKEN_PREFIX)
    db.execute("UPDATE bots SET test_token_hash = %s WHERE id = %s", (hash_secret(token), bot_id))

    return token


def new_token(prefix: str) -> str:
    return prefix + secrets.token_urlsafe(24)


def find_calling_bot(db: Database, authorization: Annotated[str | None, Header()] = None) -> CallingBot:
    if authorization is None or not authorization.startswith(BEARER_PREFIX):
        raise ApiError(401, "Send your bot's API token as Authorization: Bearer <token>.")

    token = authorization.removeprefix(BEARER_PREFIX)

    bot = db.execute(
        """
        SELECT id, test_token_hash IS NOT DISTINCT FROM %(token_hash)s AS uses_test_token
        FROM bots
        WHERE (api_token_hash = %(token_hash)s OR test_token_hash = %(token_hash)s) AND removed_at IS NULL
        """,
        {"token_hash": hash_secret(token)},
    ).fetchone()
    if bot is None:
        raise ApiError(401, "That API token isn't valid. Regenerate it on the bot owner page.")

    return CallingBot(**bot)


Caller = Annotated[CallingBot, Depends(find_calling_bot)]
