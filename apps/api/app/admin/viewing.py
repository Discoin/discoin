from typing import Annotated

from fastapi import APIRouter, Cookie
from psycopg import Connection
from psycopg.rows import DictRow

from app.auth.sessions import SESSION_COOKIE, AdminUser, LoggedInUser, hash_secret
from app.core.database import Database
from app.core.errors import ApiError
from app.core.models import CamelModel
from app.core.validation import checked_discord_id

router = APIRouter(prefix="/admin/view-as", tags=["admins"])

SessionToken = Annotated[str, Cookie(alias=SESSION_COOKIE)]


class ViewedOwner(CamelModel):
    owner_id: str


@router.put("", status_code=204)
def view_as_owner(admin: AdminUser, body: ViewedOwner, session: SessionToken, db: Database) -> None:
    owner_id = checked_discord_id(body.owner_id, "ownerId")
    require_bot_owner(db, owner_id)
    db.execute("UPDATE sessions SET viewing_as = %s WHERE token_hash = %s", (owner_id, hash_secret(session)))


@router.delete("", status_code=204)
def stop_viewing(viewed_owner: LoggedInUser, session: SessionToken, db: Database) -> None:
    if viewed_owner.viewed_by is None:
        raise ApiError(403, "You are not viewing as a bot owner.")

    db.execute("UPDATE sessions SET viewing_as = NULL WHERE token_hash = %s", (hash_secret(session),))


def require_bot_owner(db: Connection[DictRow], user_id: str) -> None:
    row = db.execute("SELECT 1 FROM bots WHERE owner_id = %s AND removed_at IS NULL LIMIT 1", (user_id,)).fetchone()
    if row is None:
        raise ApiError(404, "No bot owner with that ID.", "ownerId")
