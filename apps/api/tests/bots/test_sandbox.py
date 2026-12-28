from collections.abc import Callable
from datetime import datetime, timedelta
from uuid import UUID

import psycopg
import pytest
from fastapi.testclient import TestClient
from httpx import Response

from app.bots.sandbox import TEST_TRANSACTION_LIFETIME, delete_expired_test_transactions
from app.bots.tokens import issue_api_token, issue_test_token
from tests.factories import (
    ADMIN_ID,
    NOW,
    OWNER_ID,
    UNKNOWN_ID,
    USER_ID,
    bot_of,
    create_bot,
    create_botless_currency,
    create_transaction,
    deactivate,
    log_in,
)
from tests.webhooks.receiver import connect_webhook

STRANGER_ID = "400000000000000004"
NOW_TEXT = "2026-11-13T12:00:00Z"
JUST_EXPIRED = NOW - TEST_TRANSACTION_LIFETIME - timedelta(seconds=1)
ABOUT_TO_EXPIRE = NOW - TEST_TRANSACTION_LIFETIME
LIVE_TABLES = (
    "currencies",
    "currency_history",
    "transactions",
    "webhook_deliveries",
    "bot_events",
    "bot_feeds",
    "webhook_tests",
)

Headers = dict[str, str]


def bearer(token: str) -> Headers:
    return {"Authorization": f"Bearer {token}"}


class Sandbox:
    def __init__(self, client: TestClient, connection: psycopg.Connection, pair: tuple[UUID, UUID]) -> None:
        self.client = client
        self.connection = connection
        self.rich, self.poor = pair
        self.bot_id = bot_of(connection, self.rich)
        self.other_bot_id = bot_of(connection, self.poor)
        self.live = bearer(issue_api_token(connection, self.bot_id))
        self.test = bearer(issue_test_token(connection, self.bot_id))
        self.other_test = bearer(issue_test_token(connection, self.other_bot_id))
        log_in(client, connection, OWNER_ID)

    def send(self, headers: Headers, **changes: object) -> Response:
        body = {"userId": USER_ID, "fromCurrencyId": str(self.rich), "toCurrencyId": str(self.poor), "amount": 1000}

        return self.client.post("/transactions", headers=headers, json={**body, **changes})

    def send_test(self) -> str:
        return self.send(self.test).json()["id"]

    def settle(self, transaction_id: str, status: str, bot_id: UUID | None = None) -> Response:
        return self.client.patch(
            f"/bots/{self.bot_id if bot_id is None else bot_id}/test-transactions/{transaction_id}",
            json={"status": status},
        )

    def owner_list(self) -> list[dict]:
        return self.client.get(f"/bots/{self.bot_id}/test-transactions").json()

    def undone_ids(self, headers: Headers, **params: object) -> list[str]:
        rows = self.client.get("/transactions/undone", headers=headers, params=params).json()

        return [row["id"] for row in rows]

    def mark(self, headers: Headers, transaction_id: str) -> Response:
        return self.client.put(f"/transactions/{transaction_id}/handled", headers=headers)

    def patch(self, headers: Headers, transaction_id: str) -> Response:
        return self.client.patch(f"/transactions/{transaction_id}", headers=headers, json={"status": "Refunded"})

    def pending_status(self, headers: Headers) -> int:
        return self.client.get("/transactions/pending", headers=headers).status_code

    def rows_of(self, *tables: str) -> dict[str, list[str]]:
        return {
            table: sorted(
                row["stored"] for row in self.connection.execute(f"SELECT t::text AS stored FROM {table} t").fetchall()
            )
            for table in tables
        }


@pytest.fixture
def sandbox(client: TestClient, connection: psycopg.Connection, pair: tuple[UUID, UUID]) -> Sandbox:
    return Sandbox(client, connection, pair)


def test_a_test_transaction_answers_like_a_live_one(sandbox: Sandbox) -> None:
    simulated = sandbox.send(sandbox.test)
    live = sandbox.send(sandbox.live)

    assert (simulated.status_code, live.status_code) == (201, 201)
    assert (simulated.json()["payout"], simulated.json()["status"]) == (99.9, "Pending")
    assert {**simulated.json(), "id": None} == {**live.json(), "id": None}


@pytest.mark.parametrize("receiver_uses", ["webhook", "feed"])
def test_a_test_transaction_leaves_everything_live_untouched(sandbox: Sandbox, receiver_uses: str) -> None:
    if receiver_uses == "webhook":
        connect_webhook(sandbox.connection, sandbox.poor)

    before = sandbox.rows_of(*LIVE_TABLES)

    refunded, completed = sandbox.send_test(), sandbox.send_test()
    sandbox.settle(refunded, "Refunded")
    sandbox.settle(completed, "Completed")
    sandbox.mark(sandbox.test, refunded)

    assert sandbox.rows_of(*LIVE_TABLES) == before


def test_each_token_reads_only_its_own_kind_of_transaction(sandbox: Sandbox) -> None:
    simulated = sandbox.send(sandbox.test).json()
    live = sandbox.send(sandbox.live).json()

    def read(headers: Headers, transaction: dict) -> Response:
        return sandbox.client.get(f"/transactions/{transaction['id']}", headers=headers)

    assert read(sandbox.test, simulated).json() == simulated
    assert read(sandbox.live, live).json() == live
    assert read(sandbox.test, live).status_code == 404
    assert read(sandbox.live, simulated).status_code == 404
    assert read(sandbox.other_test, simulated).status_code == 404


def block_the_user(sandbox: Sandbox) -> None:
    sandbox.connection.execute(
        "INSERT INTO blocks (user_id, reason, blocked_by, blocked_at) VALUES (%s, 'spam', %s, %s)",
        (USER_ID, ADMIN_ID, NOW),
    )


def lower_the_daily_cap(sandbox: Sandbox) -> None:
    sandbox.connection.execute("UPDATE currencies SET daily_cap = 5 WHERE id = %s", (sandbox.poor,))


def lower_the_daily_outgoing_cap(sandbox: Sandbox) -> None:
    sandbox.connection.execute("UPDATE currencies SET daily_outgoing_cap = 5 WHERE id = %s", (sandbox.rich,))


def deactivate_the_target(sandbox: Sandbox) -> None:
    deactivate(sandbox.connection, sandbox.poor)


def change_nothing(sandbox: Sandbox) -> None:
    return None


@pytest.mark.parametrize(
    ("arrange", "changes", "status", "field"),
    [
        pytest.param(block_the_user, {}, 403, "userId", id="blocked user"),
        pytest.param(lower_the_daily_cap, {}, 400, "amount", id="daily cap"),
        pytest.param(lower_the_daily_outgoing_cap, {}, 400, "amount", id="daily outgoing cap"),
        pytest.param(deactivate_the_target, {}, 400, "toCurrencyId", id="inactive currency"),
        pytest.param(change_nothing, {"toCurrencyId": UNKNOWN_ID}, 404, "toCurrencyId", id="unknown currency"),
        pytest.param(change_nothing, {"userId": "12"}, 400, "userId", id="malformed user"),
        pytest.param(change_nothing, {"amount": 0}, 400, "amount", id="amount of zero"),
    ],
)
def test_a_refused_test_transaction_gets_the_live_error(
    sandbox: Sandbox, arrange: Callable[[Sandbox], None], changes: dict, status: int, field: str
) -> None:
    arrange(sandbox)

    simulated, live = sandbox.send(sandbox.test, **changes), sandbox.send(sandbox.live, **changes)

    assert (simulated.status_code, simulated.json()["field"]) == (status, field)
    assert simulated.json() == live.json()
    assert sandbox.owner_list() == []


def test_a_test_token_only_converts_from_its_own_bots_currency(sandbox: Sandbox) -> None:
    sides = {"fromCurrencyId": str(sandbox.poor), "toCurrencyId": str(sandbox.rich)}

    simulated, live = sandbox.send(sandbox.test, **sides), sandbox.send(sandbox.live, **sides)

    assert (simulated.status_code, simulated.json()["field"]) == (403, "fromCurrencyId")
    assert simulated.json() == live.json()


def test_a_paused_bot_can_still_be_tested(sandbox: Sandbox) -> None:
    sandbox.client.put(f"/bots/{sandbox.bot_id}/pause")

    simulated, live = sandbox.send(sandbox.test), sandbox.send(sandbox.live)

    assert (simulated.status_code, live.status_code) == (201, 400)


def test_test_transactions_do_not_count_toward_the_daily_cap(sandbox: Sandbox) -> None:
    sandbox.connection.execute("UPDATE currencies SET daily_cap = 100 WHERE id = %s", (sandbox.poor,))
    sandbox.send_test()

    assert sandbox.send(sandbox.live).status_code == 201


@pytest.mark.parametrize(("status", "is_undone"), [("Completed", False), ("Refunded", True), ("Cancelled", True)])
def test_the_owner_settles_a_test_and_the_bot_reads_and_marks_what_was_undone(
    sandbox: Sandbox, status: str, is_undone: bool
) -> None:
    transaction = sandbox.send_test()
    marked_while_pending = sandbox.mark(sandbox.test, transaction)

    settled = sandbox.settle(transaction, status)
    listed = sandbox.undone_ids(sandbox.test)
    undone = sandbox.client.get("/transactions/undone", headers=sandbox.test).json()
    actions = [row["action"] for row in undone]
    marks = [sandbox.mark(sandbox.test, transaction).status_code for _ in range(2)]

    assert marked_while_pending.status_code == 400
    assert (settled.status_code, settled.json()["status"], settled.json()["handledAt"]) == (200, status, NOW_TEXT)
    assert sandbox.owner_list() == [settled.json()]
    assert listed == ([transaction] if is_undone else [])
    assert actions == (["GiveBack"] if is_undone else [])
    assert marks == ([204, 204] if is_undone else [400, 400])
    assert sandbox.undone_ids(sandbox.test) == []


def test_a_settled_test_cannot_be_settled_again(sandbox: Sandbox) -> None:
    transaction = sandbox.send_test()
    sandbox.settle(transaction, "Completed")

    again = sandbox.settle(transaction, "Refunded")

    assert (again.status_code, again.json()["field"]) == (400, "status")
    assert [row["status"] for row in sandbox.owner_list()] == ["Completed"]


def test_undone_tests_follow_the_currency_filter_and_limit(sandbox: Sandbox) -> None:
    gems = create_botless_currency(sandbox.connection, "GEM", 1_000_000)
    sandbox.connection.execute("UPDATE currencies SET bot_id = %s WHERE id = %s", (sandbox.bot_id, gems))
    from_rich = sandbox.send_test()
    from_gems = sandbox.send(sandbox.test, fromCurrencyId=str(gems)).json()["id"]

    for transaction in (from_rich, from_gems):
        sandbox.settle(transaction, "Refunded")

    refused = sandbox.client.get("/transactions/undone", headers=sandbox.test, params={"currencyId": str(sandbox.poor)})

    assert sandbox.undone_ids(sandbox.test) == [from_rich, from_gems]
    assert sandbox.undone_ids(sandbox.test, limit=1) == [from_rich]
    assert sandbox.undone_ids(sandbox.test, currencyId=str(gems)) == [from_gems]
    assert (refused.status_code, refused.json()["field"]) == (403, "currencyId")


def test_a_live_token_never_sees_or_changes_a_test_transaction(sandbox: Sandbox) -> None:
    transaction = sandbox.send_test()
    sandbox.settle(transaction, "Refunded")
    before = sandbox.rows_of("test_transactions")

    marked, patched = sandbox.mark(sandbox.live, transaction), sandbox.patch(sandbox.live, transaction)

    assert (marked.status_code, patched.status_code) == (404, 404)
    assert sandbox.undone_ids(sandbox.live) == []
    assert sandbox.client.get("/transactions").json() == []
    assert sandbox.client.get(f"/transactions/{transaction}").status_code == 404
    assert sandbox.rows_of("test_transactions") == before


def test_a_test_token_never_sees_or_changes_a_live_transaction(sandbox: Sandbox) -> None:
    undone = str(create_transaction(sandbox.connection, sandbox.rich, sandbox.poor, NOW, "Refunded"))
    incoming = str(create_transaction(sandbox.connection, sandbox.poor, sandbox.rich, NOW, "Pending"))
    webhook_test = sandbox.client.post(f"/bots/{sandbox.bot_id}/webhook-test").json()["testId"]
    event_id = sandbox.client.post("/events/claim", headers=sandbox.live).json()["events"][0]["id"]
    before = sandbox.rows_of(*LIVE_TABLES)

    refusals = [
        sandbox.mark(sandbox.test, undone),
        sandbox.patch(sandbox.test, incoming),
        sandbox.patch(sandbox.test, webhook_test),
        sandbox.settle(incoming, "Completed"),
        sandbox.client.post(f"/events/{event_id}/result", headers=sandbox.test, json={"handled": True}),
    ]

    assert [refusal.status_code for refusal in refusals] == [404] * len(refusals)
    assert sandbox.undone_ids(sandbox.test) == []
    assert sandbox.rows_of(*LIVE_TABLES) == before


def test_another_bots_test_token_never_sees_or_changes_a_test_transaction(sandbox: Sandbox) -> None:
    transaction = sandbox.send_test()
    settled_through_another_bot = sandbox.settle(transaction, "Refunded", sandbox.other_bot_id)
    sandbox.settle(transaction, "Refunded")

    assert settled_through_another_bot.status_code == 404
    assert sandbox.undone_ids(sandbox.other_test) == []
    assert sandbox.mark(sandbox.other_test, transaction).status_code == 404
    assert sandbox.undone_ids(sandbox.test) == [transaction]


@pytest.mark.parametrize("has_webhook_url", [False, True])
def test_nothing_comes_in_on_a_test_token(sandbox: Sandbox, has_webhook_url: bool) -> None:
    create_transaction(sandbox.connection, sandbox.poor, sandbox.rich, NOW, "Pending")
    sandbox.client.post(f"/bots/{sandbox.bot_id}/webhook-test")

    if has_webhook_url:
        connect_webhook(sandbox.connection, sandbox.rich)

    pending = sandbox.client.get("/transactions/pending", headers=sandbox.test)
    foreign = sandbox.client.get(
        "/transactions/pending", headers=sandbox.test, params={"currencyId": str(sandbox.poor)}
    )
    claimed = sandbox.client.post("/events/claim", headers=sandbox.test)
    bad_limit = sandbox.client.post("/events/claim", headers=sandbox.test, params={"limit": 0})

    assert (pending.status_code, pending.json()) == (200, [])
    assert (foreign.status_code, foreign.json()["field"]) == (403, "currencyId")
    assert (claimed.status_code, claimed.json()) == (200, {"events": []})
    assert (bad_limit.status_code, bad_limit.json()["field"]) == (422, "limit")


def test_another_owner_is_refused(sandbox: Sandbox) -> None:
    transaction = sandbox.send_test()
    strangers_bot = create_bot(sandbox.connection, STRANGER_ID)
    log_in(sandbox.client, sandbox.connection, STRANGER_ID)

    refusals = [
        sandbox.client.post(f"/bots/{sandbox.bot_id}/test-token"),
        sandbox.client.get(f"/bots/{sandbox.bot_id}/test-transactions"),
        sandbox.settle(transaction, "Completed"),
        sandbox.settle(transaction, "Completed", strangers_bot),
    ]

    assert [refusal.status_code for refusal in refusals] == [403, 403, 403, 404]


def test_regenerating_the_test_token_kills_only_the_old_test_token(sandbox: Sandbox) -> None:
    token = sandbox.client.post(f"/bots/{sandbox.bot_id}/test-token").json()["token"]
    settings = sandbox.client.get(f"/bots/{sandbox.bot_id}/settings")

    assert token.startswith("dsc_test_")
    assert settings.json()["hasTestToken"] is True
    assert token not in str(sandbox.rows_of("bots"))
    assert sandbox.pending_status(sandbox.test) == 401
    assert sandbox.pending_status(bearer(token)) == 200
    assert sandbox.pending_status(sandbox.live) == 200


def change_the_owner(sandbox: Sandbox) -> Response:
    return sandbox.client.patch(f"/admin/bots/{sandbox.bot_id}", json={"ownerId": STRANGER_ID})


def remove_the_bot(sandbox: Sandbox) -> Response:
    return sandbox.client.delete(f"/admin/bots/{sandbox.bot_id}")


@pytest.mark.parametrize("change", [change_the_owner, remove_the_bot])
def test_an_owner_change_or_a_removal_kills_the_test_token(
    sandbox: Sandbox, change: Callable[[Sandbox], Response]
) -> None:
    log_in(sandbox.client, sandbox.connection, ADMIN_ID)

    assert change(sandbox).is_success
    assert sandbox.pending_status(sandbox.test) == 401


def test_the_owner_list_is_newest_first_and_holds_50(sandbox: Sandbox) -> None:
    sent = [sandbox.send_test() for _ in range(51)]

    assert [row["id"] for row in sandbox.owner_list()] == sent[:0:-1]


def test_the_purge_deletes_expired_test_transactions_only(sandbox: Sandbox) -> None:
    expired, kept = sandbox.send_test(), sandbox.send_test()
    submit_at(sandbox, expired, JUST_EXPIRED)
    submit_at(sandbox, kept, ABOUT_TO_EXPIRE)

    delete_expired_test_transactions(sandbox.connection, NOW)

    assert TEST_TRANSACTION_LIFETIME == timedelta(hours=24)
    assert [row["id"] for row in sandbox.owner_list()] == [kept]


def submit_at(sandbox: Sandbox, transaction_id: str, submitted_at: datetime) -> None:
    sandbox.connection.execute(
        "UPDATE test_transactions SET submitted_at = %s WHERE id = %s", (submitted_at, transaction_id)
    )
