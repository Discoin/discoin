from uuid import UUID

import psycopg
import pytest
from fastapi.testclient import TestClient

from tests.factories import (
    ADMIN_ID,
    NOW,
    OWNER_ID,
    USER_ID,
    bot_name,
    bot_of,
    create_bot,
    create_currency,
    create_transaction,
    log_in,
)


@pytest.fixture
def oats(connection: psycopg.Connection, as_admin: None) -> UUID:
    return create_currency(connection, "OAT", 100_000)


def view_as(client: TestClient, owner_id: str) -> int:
    return client.put("/admin/view-as", json={"ownerId": owner_id}).status_code


def test_an_admin_sees_what_the_owner_sees(client: TestClient, connection: psycopg.Connection, oats: UUID) -> None:
    bot_id = bot_of(connection, oats)
    gems = create_currency(connection, "GEM", 100_000)
    trade = create_transaction(connection, oats, gems, NOW, user_id=OWNER_ID)

    started = view_as(client, OWNER_ID)
    me = client.get("/me").json()

    assert started == 204
    assert (me["userId"], me["isAdmin"], me["viewedByAdmin"]) == (OWNER_ID, False, True)
    assert bot_name(connection, bot_id) in [bot["name"] for bot in me["ownedBots"]]
    assert client.get(f"/bots/{bot_id}/settings").status_code == 200
    assert [listed["id"] for listed in client.get("/me/transactions").json()] == [str(trade)]
    assert client.get("/admin/bots").status_code == 403


def test_a_change_made_while_viewing_works_and_is_logged(
    client: TestClient, connection: psycopg.Connection, oats: UUID
) -> None:
    connection.execute("INSERT INTO users (id, username) VALUES (%s, 'Oat farmer')", (OWNER_ID,))
    view_as(client, OWNER_ID)

    saved = client.put(f"/currencies/{oats}/daily-cap", json={"dailyCap": 250}).status_code
    cap = client.get(f"/currencies/{oats}/settings").json()["dailyCap"]
    client.delete("/admin/view-as")
    stopped, change, started = client.get("/admin/log").json()

    assert (saved, cap) == (204, 250)
    assert [started["action"], stopped["action"]] == ["Started viewing as an owner", "Stopped viewing as the owner"]
    assert started["details"] == {"ownerId": OWNER_ID}
    assert {name: change[name] for name in change if name not in ("id", "loggedAt")} == {
        "adminName": ADMIN_ID,
        "ownerName": "Oat farmer",
        "action": "Saved the incoming daily cap",
        "botName": bot_name(connection, bot_of(connection, oats)),
        "currency": "OAT",
        "details": {"dailyCap": 250},
    }


def test_stopping_gives_the_admin_their_own_view_back(client: TestClient, oats: UUID) -> None:
    view_as(client, OWNER_ID)

    stopped = client.delete("/admin/view-as").status_code
    me = client.get("/me").json()

    assert stopped == 204
    assert (me["userId"], me["isAdmin"], me["viewedByAdmin"]) == (ADMIN_ID, True, False)


def test_an_owner_who_never_logged_in_can_be_viewed(
    client: TestClient, connection: psycopg.Connection, as_admin: None
) -> None:
    create_bot(connection, USER_ID)
    view_as(client, USER_ID)

    me = client.get("/me").json()

    assert (me["userId"], me["username"], me["isAdmin"]) == (USER_ID, None, False)


def test_losing_admin_access_ends_the_view(client: TestClient, connection: psycopg.Connection, oats: UUID) -> None:
    view_as(client, OWNER_ID)
    connection.execute("UPDATE users SET is_admin = false WHERE id = %s", (ADMIN_ID,))

    me = client.get("/me").json()

    assert (me["userId"], me["viewedByAdmin"]) == (ADMIN_ID, False)


def test_only_admins_can_view_as_an_owner(client: TestClient, connection: psycopg.Connection) -> None:
    create_bot(connection, OWNER_ID)
    log_in(client, connection, USER_ID)

    assert view_as(client, OWNER_ID) == 403
    assert client.get("/me").json()["userId"] == USER_ID


@pytest.mark.parametrize(("owner_id", "status"), [("nope", 400), (USER_ID, 404)], ids=["malformed", "owns no bot"])
def test_only_bot_owners_can_be_viewed(client: TestClient, as_admin: None, owner_id: str, status: int) -> None:
    refused = client.put("/admin/view-as", json={"ownerId": owner_id})

    assert (refused.status_code, refused.json()["field"]) == (status, "ownerId")
