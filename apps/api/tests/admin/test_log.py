from uuid import UUID

import psycopg
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.admin.log import ACTIONS, NOT_CHANGES, READING_METHODS
from app.main import DASHBOARD_ROUTES
from tests.factories import ADMIN_ID, OWNER_ID, USER_ID, bot_of, create_bot, create_currency, log_in


def logged_actions(client: TestClient) -> list[str]:
    return [entry["action"] for entry in client.get("/admin/log").json()]


def test_every_dashboard_change_has_a_name_in_the_log() -> None:
    dashboard = FastAPI()

    for module in DASHBOARD_ROUTES:
        dashboard.include_router(module.router)

    writes = {
        operation["summary"].lower().replace(" ", "_")
        for operations in dashboard.openapi()["paths"].values()
        for method, operation in operations.items()
        if method.upper() not in READING_METHODS
    }

    assert writes == set(ACTIONS) | NOT_CHANGES


def test_a_change_on_the_admin_page_is_logged_with_what_was_sent(
    client: TestClient, connection: psycopg.Connection, as_admin: None
) -> None:
    client.post("/admin/blocks", json={"userId": USER_ID, "reason": "Sold accounts."})
    client.delete(f"/admin/blocks/{USER_ID}")

    unblocked, blocked = client.get("/admin/log").json()

    assert (blocked["action"], blocked["details"]) == (
        "Blocked a user everywhere",
        {"userId": USER_ID, "reason": "Sold accounts."},
    )
    assert (unblocked["action"], unblocked["details"]) == ("Unblocked a user everywhere", {"userId": USER_ID})
    assert (blocked["ownerName"], blocked["botName"], blocked["currency"]) == (None, None, None)


def test_a_bot_change_names_the_bot(client: TestClient, connection: psycopg.Connection, as_admin: None) -> None:
    bot_id = create_bot(connection)
    client.patch(f"/admin/bots/{bot_id}", json={"name": "Renamed bot"})

    [entry] = client.get("/admin/log").json()

    assert (entry["action"], entry["botName"]) == ("Edited the bot", "Renamed bot")
    assert entry["details"] == {"name": "Renamed bot"}


def test_a_refused_change_and_a_preview_are_not_logged(
    client: TestClient, connection: psycopg.Connection, as_admin: None
) -> None:
    refused = client.post("/admin/blocks", json={"userId": "nope", "reason": "x"}).status_code
    preview = {"userId": USER_ID, "reason": "x", "reverse": {"window": "24h"}}
    previewed = client.post("/admin/blocks/preview", json=preview).status_code

    assert (refused, previewed, logged_actions(client)) == (400, 200, [])


def test_owners_and_admins_changing_their_own_bot_are_not_logged(
    client: TestClient, connection: psycopg.Connection, as_admin: None
) -> None:
    oats: UUID = create_currency(connection, "OAT", 100_000)
    bot_id = bot_of(connection, oats)
    connection.execute("UPDATE bots SET owner_id = %s WHERE id = %s", (ADMIN_ID, bot_id))

    paused = client.put(f"/bots/{bot_id}/pause").status_code

    assert (paused, logged_actions(client)) == (204, [])


def test_only_admins_read_the_log(client: TestClient, connection: psycopg.Connection) -> None:
    log_in(client, connection, OWNER_ID)

    assert client.get("/admin/log").status_code == 403
