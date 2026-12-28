from uuid import UUID

import psycopg
import pytest
from fastapi.testclient import TestClient

from tests.bots.test_bot import bot_headers, send
from tests.currencies.test_public import quote
from tests.factories import OWNER_ID, bot_of, create_currency, deactivate, log_in, reserve_of

PAUSED_SIDES = [
    pytest.param(0, "RCH", "fromCurrencyId", id="outgoing"),
    pytest.param(1, "POR", "toCurrencyId", id="incoming"),
]


@pytest.fixture(autouse=True)
def as_owner(client: TestClient, connection: psycopg.Connection) -> None:
    log_in(client, connection, OWNER_ID)


def pause(client: TestClient, bot_id: UUID) -> int:
    return client.put(f"/bots/{bot_id}/pause").status_code


def resume(client: TestClient, bot_id: UUID) -> int:
    return client.delete(f"/bots/{bot_id}/pause").status_code


def paused_refusal(abbreviation: str, field: str) -> dict:
    return {
        "status": 400,
        "message": f"{abbreviation} is paused by its bot owner, so it can't be converted right now.",
        "field": field,
    }


@pytest.mark.parametrize(("side", "abbreviation", "field"), PAUSED_SIDES)
def test_a_paused_bot_refuses_new_transactions_and_moves_nothing(
    client: TestClient,
    connection: psycopg.Connection,
    pair: tuple[UUID, UUID],
    side: int,
    abbreviation: str,
    field: str,
) -> None:
    headers = bot_headers(connection, pair[0])
    reserves = [reserve_of(connection, currency_id) for currency_id in pair]
    pause(client, bot_of(connection, pair[side]))

    refused = send(client, headers, pair, 10)

    assert refused == {"http": 400, **paused_refusal(abbreviation, field)}
    assert [reserve_of(connection, currency_id) for currency_id in pair] == reserves
    assert connection.execute("SELECT count(*) AS total FROM transactions").fetchone()["total"] == 0


@pytest.mark.parametrize(("side", "abbreviation", "field"), PAUSED_SIDES)
def test_a_paused_bot_refuses_quotes(
    client: TestClient,
    connection: psycopg.Connection,
    pair: tuple[UUID, UUID],
    side: int,
    abbreviation: str,
    field: str,
) -> None:
    pause(client, bot_of(connection, pair[side]))

    assert quote(client, *pair, "10") == paused_refusal(abbreviation, field)


def test_an_inactive_currency_of_a_paused_bot_is_refused_as_inactive(
    client: TestClient, connection: psycopg.Connection, pair: tuple[UUID, UUID]
) -> None:
    pause(client, bot_of(connection, pair[0]))
    deactivate(connection, pair[0])

    assert "is inactive" in quote(client, *pair, "10")["message"]


def test_pausing_and_resuming_can_be_repeated_and_trading_works_again(
    client: TestClient, connection: psycopg.Connection, pair: tuple[UUID, UUID]
) -> None:
    bot_id = bot_of(connection, pair[0])

    pauses = [pause(client, bot_id), pause(client, bot_id)]
    while_paused = client.get(f"/bots/{bot_id}/settings").json()["exchangesPaused"]
    resumes = [resume(client, bot_id), resume(client, bot_id)]
    after_resume = client.get(f"/bots/{bot_id}/settings").json()["exchangesPaused"]

    assert (pauses, while_paused) == ([204, 204], True)
    assert (resumes, after_resume) == ([204, 204], False)
    assert send(client, bot_headers(connection, pair[0]), pair, 10)["http"] == 201


def test_a_pending_transaction_can_be_completed_while_paused(
    client: TestClient, connection: psycopg.Connection, pair: tuple[UUID, UUID]
) -> None:
    created = send(client, bot_headers(connection, pair[0]), pair, 10)
    pause(client, bot_of(connection, pair[1]))

    completed = client.patch(
        f"/transactions/{created['id']}", headers=bot_headers(connection, pair[1]), json={"status": "Completed"}
    )

    assert (completed.status_code, completed.json()["status"]) == (200, "Completed")


def test_other_bots_keep_trading(client: TestClient, connection: psycopg.Connection, pair: tuple[UUID, UUID]) -> None:
    pause(client, bot_of(connection, create_currency(connection, "OAT", 100_000)))

    assert send(client, bot_headers(connection, pair[0]), pair, 10)["http"] == 201
