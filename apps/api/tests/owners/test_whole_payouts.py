from decimal import Decimal
from uuid import UUID

import psycopg
import pytest
from fastapi.testclient import TestClient

from tests.bots.test_bot import bot_headers, send
from tests.currencies.test_public import quote
from tests.factories import OWNER_ID, bot_of, log_in, reserve_of


@pytest.fixture(autouse=True)
def whole_payouts_into_poor(client: TestClient, connection: psycopg.Connection, pair: tuple[UUID, UUID]) -> None:
    log_in(client, connection, OWNER_ID)
    assert client.put(f"/bots/{bot_of(connection, pair[1])}/whole-payouts").status_code == 204


def cap_incoming(client: TestClient, currency_id: UUID, cap: float) -> None:
    assert client.put(f"/currencies/{currency_id}/daily-cap", json={"dailyCap": cap}).status_code == 204


def test_a_payout_is_rounded_down_and_the_rest_stays_in_the_reserve(
    client: TestClient, connection: psycopg.Connection, pair: tuple[UUID, UUID]
) -> None:
    quoted = quote(client, *pair, "1000")
    created = send(client, bot_headers(connection, pair[0]), pair, 1000)

    assert (quoted["payout"], created["payout"]) == (99, 99)
    assert reserve_of(connection, pair[1]) == Decimal(99_901)


def test_only_the_receiving_currency_counts(client: TestClient, pair: tuple[UUID, UUID]) -> None:
    rich, poor = pair

    assert quote(client, poor, rich, "0.5")["payout"] == 4.99


def test_an_amount_worth_less_than_one_whole_coin_is_refused(client: TestClient, pair: tuple[UUID, UUID]) -> None:
    assert quote(client, *pair, "5") == {
        "status": 400,
        "message": "This amount is too small to convert. Send more.",
        "field": "amount",
    }


def test_the_owner_can_allow_decimals_again(
    client: TestClient, connection: psycopg.Connection, pair: tuple[UUID, UUID]
) -> None:
    bot_id = bot_of(connection, pair[1])

    while_whole = client.get(f"/bots/{bot_id}/settings").json()["wholePayouts"]
    allowed = client.delete(f"/bots/{bot_id}/whole-payouts").status_code
    after = client.get(f"/bots/{bot_id}/settings").json()["wholePayouts"]

    assert (while_whole, allowed, after) == (True, 204, False)
    assert quote(client, *pair, "1000")["payout"] == 99.9


def test_the_most_a_capped_user_can_send_fills_the_cap(
    client: TestClient, connection: psycopg.Connection, pair: tuple[UUID, UUID]
) -> None:
    headers = bot_headers(connection, pair[0])
    cap_incoming(client, pair[1], 50)

    most = send(client, headers, pair, 1000)["maxAmount"]
    filled = send(client, headers, pair, most)
    nothing_left = send(client, headers, pair, 20)["maxAmount"]

    assert (most, filled["payout"], nothing_left) == (500.26, 50, 0)


def test_less_than_one_whole_coin_left_under_the_cap_is_nothing(
    client: TestClient, connection: psycopg.Connection, pair: tuple[UUID, UUID]
) -> None:
    cap_incoming(client, pair[1], 0.5)

    assert send(client, bot_headers(connection, pair[0]), pair, 1000)["maxAmount"] == 0
