from uuid import UUID

import psycopg
import pytest
from fastapi.testclient import TestClient

from app.owners.routes import MAX_COMMAND_LENGTH
from tests.factories import (
    NOW,
    OWNER_ID,
    bot_of,
    create_bot,
    create_botless_currency,
    create_currency,
    deactivate,
    log_in,
    remove_currency,
)

COMMAND = "!exchange <amount> <currency>"


@pytest.fixture
def bot_id(client: TestClient, connection: psycopg.Connection) -> UUID:
    log_in(client, connection, OWNER_ID)

    return bot_of(connection, create_currency(connection, "OAT", 100_000))


def save_command(client: TestClient, bot_id: UUID, command: str) -> dict:
    response = client.put(f"/bots/{bot_id}/exchange-command", json={"exchangeCommand": command})

    return {"http": response.status_code, **(response.json() if response.content else {})}


def test_the_owner_sets_and_removes_the_command(client: TestClient, bot_id: UUID) -> None:
    saved = save_command(client, bot_id, f"  {COMMAND} ")
    while_set = client.get(f"/bots/{bot_id}/settings").json()["exchangeCommand"]
    removed = client.delete(f"/bots/{bot_id}/exchange-command").status_code
    after_removal = client.get(f"/bots/{bot_id}/settings").json()["exchangeCommand"]

    assert (saved["http"], while_set) == (204, COMMAND)
    assert (removed, after_removal) == (204, None)


def rename_bot(connection: psycopg.Connection, bot_id: UUID, name: str) -> None:
    connection.execute("UPDATE bots SET name = %s WHERE id = %s", (name, bot_id))


@pytest.mark.parametrize(
    ("command", "message"),
    [
        ("  ", "Enter a command."),
        ("x" * (MAX_COMMAND_LENGTH + 1), "The command can have at most 100 characters."),
    ],
    ids=["blank", "too long"],
)
def test_a_bad_command_is_refused(client: TestClient, bot_id: UUID, command: str, message: str) -> None:
    assert save_command(client, bot_id, command) == {
        "http": 400,
        "status": 400,
        "message": message,
        "field": "exchangeCommand",
    }


def test_everyone_sees_the_bots_with_an_active_currency_and_their_commands(
    client: TestClient, connection: psycopg.Connection, bot_id: UUID
) -> None:
    save_command(client, bot_id, COMMAND)
    gems = create_botless_currency(connection, "GEM", 100_000)
    connection.execute("UPDATE currencies SET bot_id = %s WHERE id = %s", (bot_id, gems))
    silent_bot = bot_of(connection, create_currency(connection, "TKT", 100_000))
    rename_bot(connection, bot_id, "Harvest bot")
    rename_bot(connection, silent_bot, "Ticket bot")
    deactivate(connection, create_currency(connection, "OFF", 100_000))
    remove_currency(connection, create_currency(connection, "GNE", 100_000))
    removed_bot = bot_of(connection, create_currency(connection, "RMV", 100_000))
    connection.execute("UPDATE bots SET removed_at = %s WHERE id = %s", (NOW, removed_bot))
    create_bot(connection)
    client.cookies.clear()

    listed = client.get("/bots").json()

    assert listed == [
        {
            "id": str(bot_id),
            "name": "Harvest bot",
            "exchangeCommand": COMMAND,
            "wholePayouts": False,
            "currencies": [
                {"abbreviation": "GEM", "name": "GEM coin"},
                {"abbreviation": "OAT", "name": "OAT coin"},
            ],
        },
        {
            "id": str(silent_bot),
            "name": "Ticket bot",
            "exchangeCommand": None,
            "wholePayouts": False,
            "currencies": [{"abbreviation": "TKT", "name": "TKT coin"}],
        },
    ]
