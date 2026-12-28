from datetime import timedelta
from decimal import Decimal
from uuid import UUID

import psycopg
import pytest
from fastapi.testclient import TestClient

from app.bots.tokens import issue_api_token
from tests.bots.test_feed_locking import run_second_while_first_is_uncommitted, trade
from tests.factories import (
    NOW,
    UNKNOWN_ID,
    USER_ID,
    bot_of,
    create_botless_currency,
    deactivate,
    remove_currency,
    reserve_of,
)
from tests.factories import create_transaction as insert_transaction

OTHER_USER_ID = "400000000000000004"
A_DAY = timedelta(hours=24)
ONE_SECOND = timedelta(seconds=1)


def bot_headers(connection: psycopg.Connection, currency_id: UUID) -> dict[str, str]:
    return {"Authorization": f"Bearer {issue_api_token(connection, bot_of(connection, currency_id))}"}


def send(
    client: TestClient, headers: dict[str, str], sides: tuple[UUID, UUID], amount: float | str, user_id: str = USER_ID
) -> dict:
    source, target = sides
    response = client.post(
        "/transactions",
        headers=headers,
        json={"userId": user_id, "fromCurrencyId": str(source), "toCurrencyId": str(target), "amount": amount},
    )

    return {"http": response.status_code, **response.json()}


def pending_into(client: TestClient, headers: dict[str, str], currency_id: UUID) -> dict:
    response = client.get("/transactions/pending", headers=headers, params={"currencyId": str(currency_id)})

    return {"http": response.status_code, "body": response.json()}


def test_create_applies_the_curve_and_saves(
    client: TestClient, connection: psycopg.Connection, pair: tuple[UUID, UUID]
) -> None:
    rich, poor = pair

    created = send(client, bot_headers(connection, rich), pair, 1000)

    assert created["http"] == 201
    assert created["payout"] == 99.9
    assert created["userId"] == USER_ID
    assert created["status"] == "Pending" and created["handledAt"] is None
    assert created["fromCurrency"] == {"abbreviation": "RCH", "name": "RCH coin", "removed": False}
    assert created["toCurrency"] == {"abbreviation": "POR", "name": "POR coin", "removed": False}
    assert reserve_of(connection, rich) == Decimal("1001000.00")
    assert reserve_of(connection, poor) == Decimal("99900.10")
    history = connection.execute("SELECT count(*) AS points FROM currency_history").fetchone()
    assert history["points"] == 4


@pytest.mark.parametrize("amount", [12.5, "12.5", "12.50"])
def test_create_takes_the_amount_as_a_json_number_or_string(
    client: TestClient, connection: psycopg.Connection, pair: tuple[UUID, UUID], amount: float | str
) -> None:
    created = send(client, bot_headers(connection, pair[0]), pair, amount)

    assert (created["http"], created["amount"]) == (201, 12.5)


def test_create_needs_a_valid_token(client: TestClient, pair: tuple[UUID, UUID]) -> None:
    assert send(client, {}, pair, 10)["http"] == 401
    assert send(client, {"Authorization": "Bearer nope"}, pair, 10)["http"] == 401


def test_create_needs_the_source_currency(
    client: TestClient, connection: psycopg.Connection, pair: tuple[UUID, UUID]
) -> None:
    rich, poor = pair

    response = client.post(
        "/transactions",
        headers=bot_headers(connection, rich),
        json={"userId": USER_ID, "toCurrencyId": str(poor), "amount": 10},
    )

    assert (response.status_code, response.json()["field"]) == (400, "fromCurrencyId")


@pytest.mark.parametrize("state", ["unknown", "removed"])
@pytest.mark.parametrize(("side", "field"), [(0, "fromCurrencyId"), (1, "toCurrencyId")])
def test_create_rejects_a_currency_that_does_not_exist(
    client: TestClient, connection: psycopg.Connection, pair: tuple[UUID, UUID], side: int, field: str, state: str
) -> None:
    headers = bot_headers(connection, pair[0])
    sides = list(pair)

    if state == "unknown":
        sides[side] = UNKNOWN_ID
    else:
        remove_currency(connection, pair[side])

    response = send(client, headers, (sides[0], sides[1]), 10)

    assert (response["http"], response["field"]) == (404, field)


@pytest.mark.parametrize("owner", ["another bot", "no bot"])
def test_create_rejects_a_source_the_bot_does_not_run(
    client: TestClient, connection: psycopg.Connection, pair: tuple[UUID, UUID], owner: str
) -> None:
    rich, poor = pair
    source = rich if owner == "another bot" else create_botless_currency(connection, "PBL", 1_000_000)

    response = send(client, bot_headers(connection, poor), (source, poor), 10)

    assert (response["http"], response["field"]) == (403, "fromCurrencyId")
    assert reserve_of(connection, poor) == Decimal(100_000)


@pytest.mark.parametrize(
    ("currency", "status"), [("malformed", 400), ("unknown", 404), ("removed", 404), ("another bot's", 403)]
)
def test_pending_needs_one_of_the_bots_live_currencies(
    client: TestClient, connection: psycopg.Connection, pair: tuple[UUID, UUID], currency: str, status: int
) -> None:
    rich, poor = pair
    headers = bot_headers(connection, rich)
    params = {
        "malformed": {"currencyId": "nope"},
        "unknown": {"currencyId": UNKNOWN_ID},
        "removed": {"currencyId": str(rich)},
        "another bot's": {"currencyId": str(poor)},
    }[currency]

    if currency == "removed":
        remove_currency(connection, rich)

    response = client.get("/transactions/pending", headers=headers, params=params)

    assert (response.status_code, response.json()["field"]) == (status, "currencyId")


def test_a_bot_with_several_currencies_uses_each_of_them(
    client: TestClient, connection: psycopg.Connection, pair: tuple[UUID, UUID]
) -> None:
    rich, poor = pair
    gems = create_botless_currency(connection, "GEM", 1_000_000)
    connection.execute("UPDATE currencies SET bot_id = %s WHERE id = %s", (bot_of(connection, rich), gems))
    headers = bot_headers(connection, rich)

    from_rich = send(client, headers, (rich, poor), 10)
    from_gems = send(client, headers, (gems, poor), 10)
    into_rich = send(client, bot_headers(connection, poor), (poor, rich), 10)
    into_gems = send(client, bot_headers(connection, poor), (poor, gems), 10)

    assert (from_rich["fromCurrencyId"], from_gems["fromCurrencyId"]) == (str(rich), str(gems))
    assert [row["id"] for row in pending_into(client, headers, rich)["body"]] == [into_rich["id"]]
    assert [row["id"] for row in pending_into(client, headers, gems)["body"]] == [into_gems["id"]]
    every_currency = client.get("/transactions/pending", headers=headers).json()
    assert sorted(row["id"] for row in every_currency) == sorted([into_rich["id"], into_gems["id"]])
    completed = client.patch(f"/transactions/{into_gems['id']}", headers=headers, json={"status": "Completed"})
    assert completed.json()["status"] == "Completed"


def test_token_is_stored_as_a_hash_only(client: TestClient, connection: psycopg.Connection, pair: tuple) -> None:
    rich, _ = pair
    token = issue_api_token(connection, bot_of(connection, rich))

    assert token not in str(connection.execute("SELECT * FROM bots").fetchall())


@pytest.mark.parametrize(
    ("body", "field"),
    [
        ({"userId": "12", "amount": 10}, "userId"),
        ({"userId": USER_ID, "amount": 0}, "amount"),
        ({"userId": USER_ID, "amount": 1_000_000_001}, "amount"),
        ({"userId": USER_ID, "amount": 0.01}, "amount"),
        ({"userId": USER_ID}, "amount"),
    ],
)
def test_create_rejects_bad_input(
    client: TestClient, connection: psycopg.Connection, pair: tuple[UUID, UUID], body: dict, field: str
) -> None:
    rich, poor = pair

    response = client.post(
        "/transactions",
        headers=bot_headers(connection, rich),
        json={"fromCurrencyId": str(rich), "toCurrencyId": str(poor), **body},
    )

    assert response.status_code == 400
    assert response.json()["field"] == field
    assert reserve_of(connection, rich) == Decimal(1_000_000)


def test_create_rejects_converting_into_itself(
    client: TestClient, connection: psycopg.Connection, pair: tuple[UUID, UUID]
) -> None:
    rich, _ = pair

    assert send(client, bot_headers(connection, rich), (rich, rich), 10)["field"] == "toCurrencyId"


@pytest.mark.parametrize(("side", "field"), [("source", "fromCurrencyId"), ("target", "toCurrencyId")])
def test_create_rejects_an_inactive_currency(
    client: TestClient, connection: psycopg.Connection, pair: tuple[UUID, UUID], side: str, field: str
) -> None:
    rich, poor = pair
    deactivate(connection, rich if side == "source" else poor)

    response = send(client, bot_headers(connection, rich), pair, 10)

    assert (response["http"], response["field"]) == (400, field)


@pytest.mark.parametrize(
    ("bot_of_currency", "currency", "target"),
    [
        (None, None, "POR"),
        (None, "RCH", "POR"),
        (None, "POR", "POR"),
        ("RCH", None, "POR"),
        ("POR", None, "POR"),
        ("POR", None, "GEM"),
    ],
    ids=["global", "source currency", "target currency", "source bot", "target bot", "other currency of the bot"],
)
def test_create_rejects_a_blocked_user(
    client: TestClient,
    connection: psycopg.Connection,
    pair: tuple[UUID, UUID],
    bot_of_currency: str | None,
    currency: str | None,
    target: str,
) -> None:
    rich, poor = pair
    gems = create_botless_currency(connection, "GEM", 1_000_000)
    connection.execute("UPDATE currencies SET bot_id = %s WHERE id = %s", (bot_of(connection, poor), gems))
    currencies = {"RCH": rich, "POR": poor, "GEM": gems}
    blocked_bot = None if bot_of_currency is None else bot_of(connection, currencies[bot_of_currency])
    blocked_currency = None if currency is None else currencies[currency]
    connection.execute(
        """
        INSERT INTO blocks (user_id, bot_id, currency_id, reason, blocked_by, blocked_at)
        VALUES (%s, %s, %s, 'spam', %s, %s)
        """,
        (USER_ID, blocked_bot, blocked_currency, USER_ID, NOW),
    )

    response = send(client, bot_headers(connection, rich), (rich, currencies[target]), 10)

    assert (response["http"], response["field"]) == (403, "userId")


def test_unblocked_user_can_convert_again(
    client: TestClient, connection: psycopg.Connection, pair: tuple[UUID, UUID]
) -> None:
    rich, _ = pair
    connection.execute(
        """
        INSERT INTO blocks (user_id, reason, blocked_by, blocked_at, unblocked_by, unblocked_at)
        VALUES (%s, 'spam', %s, %s, %s, %s)
        """,
        (USER_ID, USER_ID, NOW, USER_ID, NOW),
    )

    assert send(client, bot_headers(connection, rich), pair, 10)["http"] == 201


def test_daily_cap_rejects_with_the_most_the_user_can_send(
    client: TestClient, connection: psycopg.Connection, pair: tuple[UUID, UUID]
) -> None:
    rich, poor = pair
    connection.execute("UPDATE currencies SET daily_cap = 50 WHERE id = %s", (poor,))
    headers = bot_headers(connection, rich)

    rejected = send(client, headers, pair, 1000)

    assert rejected["http"] == 400
    assert rejected["field"] == "amount"
    assert rejected["maxAmount"] == 500.25
    assert send(client, headers, pair, 500.25)["http"] == 201
    assert send(client, headers, pair, 20)["maxAmount"] == 0.1


def test_daily_cap_counts_only_this_user_in_the_last_day(
    client: TestClient, connection: psycopg.Connection, pair: tuple[UUID, UUID]
) -> None:
    rich, poor = pair
    connection.execute("UPDATE currencies SET daily_cap = 10.5 WHERE id = %s", (poor,))
    insert_transaction(connection, rich, poor, NOW - A_DAY)
    insert_transaction(connection, rich, poor, NOW - A_DAY + ONE_SECOND, user_id=OTHER_USER_ID)
    headers = bot_headers(connection, rich)

    assert send(client, headers, pair, 10)["http"] == 201
    assert send(client, headers, pair, 10, user_id=OTHER_USER_ID)["http"] == 400


def test_daily_cap_ignores_refunded_transactions(
    client: TestClient, connection: psycopg.Connection, pair: tuple[UUID, UUID]
) -> None:
    rich, poor = pair
    connection.execute("UPDATE currencies SET daily_cap = 50 WHERE id = %s", (poor,))
    created = send(client, bot_headers(connection, rich), pair, 500)
    client.patch(f"/transactions/{created['id']}", headers=bot_headers(connection, poor), json={"status": "Refunded"})

    assert send(client, bot_headers(connection, rich), pair, 500)["http"] == 201


def test_daily_outgoing_cap_rejects_with_what_is_left_of_it(
    client: TestClient, connection: psycopg.Connection, pair: tuple[UUID, UUID]
) -> None:
    rich, _ = pair
    connection.execute("UPDATE currencies SET daily_outgoing_cap = 112.5 WHERE id = %s", (rich,))
    headers = bot_headers(connection, rich)
    send(client, headers, pair, 100)

    rejected = send(client, headers, pair, 12.51)

    assert (rejected["http"], rejected["field"], rejected["maxAmount"]) == (400, "amount", 12.5)
    assert rejected["message"] == (
        "This would take the user past RCH's daily outgoing cap. They can send at most 12.50 RCH right now."
    )
    assert send(client, headers, pair, 12.5)["http"] == 201


def test_daily_outgoing_cap_lowered_below_what_was_sent_leaves_nothing(
    client: TestClient, connection: psycopg.Connection, pair: tuple[UUID, UUID]
) -> None:
    rich, poor = pair
    insert_transaction(connection, rich, poor, NOW)
    connection.execute("UPDATE currencies SET daily_outgoing_cap = 50 WHERE id = %s", (rich,))

    assert send(client, bot_headers(connection, rich), pair, 10)["maxAmount"] == 0


def test_daily_outgoing_cap_counts_only_this_user_and_currency_in_the_last_day(
    client: TestClient, connection: psycopg.Connection, pair: tuple[UUID, UUID]
) -> None:
    rich, poor = pair
    connection.execute("UPDATE currencies SET daily_outgoing_cap = 100 WHERE id = %s", (rich,))
    insert_transaction(connection, rich, poor, NOW - A_DAY)
    insert_transaction(connection, poor, rich, NOW)
    insert_transaction(connection, rich, poor, NOW - A_DAY + ONE_SECOND, user_id=OTHER_USER_ID)
    headers = bot_headers(connection, rich)

    assert send(client, headers, pair, 100)["http"] == 201
    assert send(client, headers, pair, 10, user_id=OTHER_USER_ID)["http"] == 400


@pytest.mark.parametrize("status", ["Refunded", "Cancelled"])
def test_daily_outgoing_cap_ignores_undone_transactions(
    client: TestClient, connection: psycopg.Connection, pair: tuple[UUID, UUID], status: str
) -> None:
    rich, poor = pair
    connection.execute("UPDATE currencies SET daily_outgoing_cap = 100 WHERE id = %s", (rich,))
    insert_transaction(connection, rich, poor, NOW, status=status)

    assert send(client, bot_headers(connection, rich), pair, 100)["http"] == 201


@pytest.mark.parametrize(
    ("outgoing_cap", "max_amount", "cap_name"),
    [(400, 400, "RCH's daily outgoing cap"), (600, 500.25, "POR's daily cap")],
    ids=["outgoing is tighter", "incoming is tighter"],
)
def test_over_both_daily_caps_answers_with_the_tighter_one(
    client: TestClient,
    connection: psycopg.Connection,
    pair: tuple[UUID, UUID],
    outgoing_cap: int,
    max_amount: float,
    cap_name: str,
) -> None:
    rich, poor = pair
    connection.execute("UPDATE currencies SET daily_outgoing_cap = %s WHERE id = %s", (outgoing_cap, rich))
    connection.execute("UPDATE currencies SET daily_cap = 50 WHERE id = %s", (poor,))
    headers = bot_headers(connection, rich)

    rejected = send(client, headers, pair, 1000)

    assert rejected["maxAmount"] == max_amount
    assert cap_name in rejected["message"]
    assert send(client, headers, pair, max_amount)["http"] == 201


def test_pending_lists_incoming_transactions_for_the_currency(
    client: TestClient, connection: psycopg.Connection, pair: tuple[UUID, UUID]
) -> None:
    rich, poor = pair
    created = send(client, bot_headers(connection, rich), pair, 10)

    incoming = pending_into(client, bot_headers(connection, poor), poor)["body"]
    outgoing = pending_into(client, bot_headers(connection, rich), rich)["body"]

    assert [transaction["id"] for transaction in incoming] == [created["id"]]
    assert incoming[0]["userId"] == USER_ID
    assert outgoing == []


def test_target_bot_completes_a_transaction(
    client: TestClient, connection: psycopg.Connection, pair: tuple[UUID, UUID]
) -> None:
    rich, poor = pair
    created = send(client, bot_headers(connection, rich), pair, 10)

    response = client.patch(
        f"/transactions/{created['id']}", headers=bot_headers(connection, poor), json={"status": "Completed"}
    )

    assert response.json()["status"] == "Completed"
    assert response.json()["handledAt"] == "2026-11-13T12:00:00Z"


def test_refund_runs_the_payout_back_through_the_curve(
    client: TestClient, connection: psycopg.Connection, pair: tuple[UUID, UUID]
) -> None:
    rich, poor = pair
    created = send(client, bot_headers(connection, rich), pair, 1000)

    response = client.patch(
        f"/transactions/{created['id']}", headers=bot_headers(connection, poor), json={"status": "Refunded"}
    )

    assert response.json()["status"] == "Refunded"
    assert reserve_of(connection, poor) == Decimal("100000.00")
    assert reserve_of(connection, rich) == Decimal("1001000.00") - Decimal("999.99")


def test_only_the_target_bot_can_update(
    client: TestClient, connection: psycopg.Connection, pair: tuple[UUID, UUID]
) -> None:
    rich, _ = pair
    headers = bot_headers(connection, rich)
    created = send(client, headers, pair, 10)

    response = client.patch(f"/transactions/{created['id']}", headers=headers, json={"status": "Completed"})

    assert response.status_code == 403


def test_updating_an_unknown_transaction_is_404(
    client: TestClient, connection: psycopg.Connection, pair: tuple[UUID, UUID]
) -> None:
    rich, _ = pair

    response = client.patch(
        f"/transactions/{UNKNOWN_ID}", headers=bot_headers(connection, rich), json={"status": "Completed"}
    )

    assert response.status_code == 404


def test_handled_transaction_cannot_change_again(
    client: TestClient, connection: psycopg.Connection, pair: tuple[UUID, UUID]
) -> None:
    rich, poor = pair
    created = send(client, bot_headers(connection, rich), pair, 10)
    headers = bot_headers(connection, poor)
    client.patch(f"/transactions/{created['id']}", headers=headers, json={"status": "Completed"})

    response = client.patch(f"/transactions/{created['id']}", headers=headers, json={"status": "Refunded"})

    assert (response.status_code, response.json()["field"]) == (400, "status")


@pytest.mark.parametrize("status", ["Pending", "Cancelled", "Reversed"])
def test_bot_can_only_set_completed_or_refunded(
    client: TestClient, connection: psycopg.Connection, pair: tuple[UUID, UUID], status: str
) -> None:
    rich, poor = pair
    created = send(client, bot_headers(connection, rich), pair, 10)

    response = client.patch(
        f"/transactions/{created['id']}", headers=bot_headers(connection, poor), json={"status": status}
    )

    assert (response.status_code, response.json()["field"]) == (400, "status")


def test_concurrent_transactions_do_not_lose_updates(
    database_url: str, connection: psycopg.Connection, pair: tuple[UUID, UUID]
) -> None:
    rich, poor = pair

    run_second_while_first_is_uncommitted(database_url, connection, trade(rich, poor), trade(rich, poor))

    payouts = connection.execute("SELECT sum(payout) AS paid, sum(amount) AS sent FROM transactions").fetchone()

    assert reserve_of(connection, rich) == Decimal(1_000_000) + payouts["sent"]
    assert reserve_of(connection, poor) == Decimal(100_000) - payouts["paid"]
    assert connection.execute("SELECT count(*) AS created FROM transactions").fetchone()["created"] == 2
