from uuid import UUID

import psycopg
import pytest
from fastapi.testclient import TestClient

from tests.bots.test_bot import bot_headers
from tests.factories import NOW, UNKNOWN_ID, USER_ID, create_currency, create_transaction, log_in, remove_currency

STATUSES = ["Pending", "Completed", "Refunded", "Cancelled", "Reversed"]


@pytest.mark.parametrize("status", STATUSES)
def test_both_bots_read_a_transaction_with_its_user_in_every_status(
    client: TestClient, connection: psycopg.Connection, pair: tuple[UUID, UUID], status: str
) -> None:
    transaction = create_transaction(connection, *pair, NOW, status)

    for currency in pair:
        read = client.get(f"/transactions/{transaction}", headers=bot_headers(connection, currency))

        assert read.status_code == 200
        assert (read.json()["id"], read.json()["status"]) == (str(transaction), status)
        assert (read.json()["userId"], read.json()["fromCurrency"]["abbreviation"]) == (USER_ID, "RCH")


def test_a_bot_still_reads_a_transaction_of_its_removed_currency(
    client: TestClient, connection: psycopg.Connection, pair: tuple[UUID, UUID]
) -> None:
    transaction = create_transaction(connection, *pair, NOW, "Completed")
    receiver = bot_headers(connection, pair[1])
    remove_currency(connection, pair[1])

    read = client.get(f"/transactions/{transaction}", headers=receiver)

    assert (read.status_code, read.json()["toCurrency"]["removed"]) == (200, True)


def test_a_bot_cant_read_what_isnt_there_or_isnt_its_own(
    client: TestClient, connection: psycopg.Connection, pair: tuple[UUID, UUID]
) -> None:
    transaction = create_transaction(connection, *pair, NOW, "Completed")
    sender = bot_headers(connection, pair[0])
    stranger = bot_headers(connection, create_currency(connection, "GEM", 1_000_000))

    assert client.get(f"/transactions/{transaction}", headers=stranger).status_code == 403
    assert client.get(f"/transactions/{UNKNOWN_ID}", headers=sender).status_code == 404
    assert client.get("/transactions/nope", headers=sender).status_code == 400
    assert client.get(f"/transactions/{transaction}", headers={"Authorization": "Bearer nope"}).status_code == 401


def test_without_a_token_the_dashboard_answer_stays(
    client: TestClient, connection: psycopg.Connection, pair: tuple[UUID, UUID]
) -> None:
    transaction = create_transaction(connection, *pair, NOW, "Cancelled")

    as_a_visitor = client.get(f"/transactions/{transaction}")
    log_in(client, connection, USER_ID)
    as_the_user = client.get(f"/transactions/{transaction}")

    assert (as_a_visitor.status_code, "userId" in as_a_visitor.json()) == (200, False)
    assert as_the_user.json()["cause"] == {"kind": "none"}
