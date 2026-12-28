import json
import logging
from datetime import timedelta

import httpx
import psycopg
import pytest
from cryptography.exceptions import InvalidTag
from fastapi.testclient import TestClient
from redis import Redis

from app.bots.tokens import issue_api_token
from app.core.logs import JsonFormatter
from app.core.rate_limit import RateLimiter
from app.core.secret_box import InvalidKeyError, SecretBox
from app.main import create_app
from app.webhooks.delivery import WebhookSender, deliver_due_webhooks
from app.webhooks.public_transport import PublicAddressTransport
from tests.factories import (
    FRONTEND_ORIGIN,
    NOW,
    OWNER_ID,
    USER_ID,
    WEBHOOK_SECRET_KEY,
    bot_of,
    create_bot,
    create_currency,
    create_transaction,
    log_in,
)
from tests.webhooks.receiver import connect_unreadable_webhook

BOX = SecretBox.from_base64(WEBHOOK_SECRET_KEY)
ONE_DAY_SECONDS = 86_400
LOW_ID = "019a8000-0000-7000-8000-000000000001"
MIDDLE_ID = "019a8000-0000-7000-8000-000000000002"
HIGH_ID = "019a8000-0000-7000-8000-000000000003"


def test_secret_box_round_trips_and_binds_to_its_context() -> None:
    box = SecretBox.from_base64(WEBHOOK_SECRET_KEY)
    sealed = box.seal("whsec_abc", "currency-1")

    assert "whsec_abc" not in sealed
    assert box.open(sealed, "currency-1") == "whsec_abc"
    with pytest.raises(InvalidTag):
        box.open(sealed, "currency-2")


@pytest.mark.parametrize("key", ["c2hvcnQ=", "not base64!"])
def test_startup_rejects_a_bad_webhook_key(
    settings_environment: None, monkeypatch: pytest.MonkeyPatch, key: str
) -> None:
    monkeypatch.setenv("WEBHOOK_SECRET_KEY", key)

    with pytest.raises(InvalidKeyError):
        create_app()


@pytest.mark.parametrize("address", ["127.0.0.1", "10.1.2.3", "169.254.169.254", "::1"])
def test_webhook_transport_refuses_private_addresses(address: str) -> None:
    transport = PublicAddressTransport(resolver=lambda host: [address])

    with httpx.Client(transport=transport) as http, pytest.raises(httpx.ConnectError, match="private address"):
        http.post("https://bot.example.com/hook")


def test_webhook_transport_sends_to_public_addresses(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(httpx.HTTPTransport, "handle_request", lambda transport, request: httpx.Response(204))
    transport = PublicAddressTransport(resolver=lambda host: ["93.184.216.34", "2606:2800:220:1::"])

    with httpx.Client(transport=transport) as http:
        assert http.post("https://bot.example.com/hook").status_code == 204


def test_cors_allows_only_the_dashboard(client: TestClient) -> None:
    preflight = {"Access-Control-Request-Method": "POST"}

    allowed = client.options("/auth/logout", headers={"Origin": FRONTEND_ORIGIN, **preflight})
    refused = client.options("/auth/logout", headers={"Origin": "https://evil.example.com", **preflight})

    assert allowed.headers["access-control-allow-origin"] == FRONTEND_ORIGIN
    assert allowed.headers["access-control-allow-credentials"] == "true"
    assert "access-control-allow-origin" not in refused.headers


@pytest.mark.parametrize("origin", ["https://evil.example.com", None])
def test_session_writes_must_come_from_the_dashboard(
    client: TestClient, connection: psycopg.Connection, origin: str | None
) -> None:
    log_in(client, connection, USER_ID)
    client.headers.pop("Origin")
    headers = {} if origin is None else {"Origin": origin}

    response = client.post("/auth/logout", headers=headers)

    assert response.status_code == 403
    assert connection.execute("SELECT count(*) AS sessions FROM sessions").fetchone()["sessions"] == 1


def test_rate_limit_answers_429_with_retry_after(client: TestClient, redis: Redis) -> None:
    client.app.state.address_limiter = address_limiter(redis, 2)

    statuses = [client.get("/currencies").status_code for _ in range(3)]
    limited = client.get("/currencies")

    assert statuses == [200, 200, 429]
    assert limited.headers["retry-after"] == "60"
    assert limited.json()["status"] == 429
    assert client.get("/health").status_code == 200


@pytest.mark.parametrize("prefix", ["", "/api"])
def test_health_is_never_rate_limited_and_other_paths_are(client: TestClient, redis: Redis, prefix: str) -> None:
    client.app.state.address_limiter = address_limiter(redis, 1)
    proxied = TestClient(client.app, root_path=prefix)

    health = [proxied.get(f"{prefix}/health").status_code for _ in range(3)]
    currencies = [proxied.get(f"{prefix}/currencies").status_code for _ in range(2)]

    assert health == [200, 200, 200]
    assert currencies == [200, 429]


def test_rate_limit_counts_each_credential_separately(redis: Redis) -> None:
    limiter = address_limiter(redis, 1)

    assert limiter.admit("bot-a")
    assert not limiter.admit("bot-a")
    assert limiter.admit("bot-b")


def test_rate_limit_counts_survive_an_api_restart(api_environment: None, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("app.main.ADDRESS_REQUESTS_PER_MINUTE", 1)
    monkeypatch.setattr("app.main.RATE_WINDOW_SECONDS", ONE_DAY_SECONDS)

    with TestClient(create_app()) as before_restart:
        assert before_restart.get("/currencies").status_code == 200

    with TestClient(create_app()) as after_restart:
        assert after_restart.get("/currencies").status_code == 429


def test_transaction_lists_page_with_a_cursor(client: TestClient, connection: psycopg.Connection) -> None:
    oats = create_currency(connection, "OAT", 100_000)
    gems = create_currency(connection, "GEM", 100_000)
    ids = [str(create_transaction(connection, oats, gems, NOW - timedelta(hours=hours))) for hours in range(5)]

    first = client.get("/transactions", params={"limit": 2}).json()
    second = client.get("/transactions", params={"limit": 2, "before": first[-1]["id"]}).json()

    assert [row["id"] for row in first] == ids[:2]
    assert [row["id"] for row in second] == ids[2:4]


def test_transactions_at_the_same_time_list_and_page_by_id(client: TestClient, connection: psycopg.Connection) -> None:
    oats = create_currency(connection, "OAT", 100_000)
    gems = create_currency(connection, "GEM", 100_000)

    for tied_id in (MIDDLE_ID, HIGH_ID, LOW_ID):
        created = create_transaction(connection, oats, gems, NOW)
        connection.execute("UPDATE transactions SET id = %s WHERE id = %s", (tied_id, created))

    listed = client.get("/transactions").json()
    after_first = client.get("/transactions", params={"before": HIGH_ID}).json()

    assert [row["id"] for row in listed] == [HIGH_ID, MIDDLE_ID, LOW_ID]
    assert [row["id"] for row in after_first] == [MIDDLE_ID, LOW_ID]


@pytest.mark.parametrize(
    ("params", "field"),
    [
        ({"limit": 0}, "limit"),
        ({"limit": 101}, "limit"),
        ({"before": "019a6f10-2c41-7b3e-8d12-5f0a9c7e4b21"}, "before"),
    ],
)
def test_bad_page_parameters_are_400(client: TestClient, params: dict, field: str) -> None:
    response = client.get("/transactions", params=params)

    assert (response.status_code, response.json()["field"]) == (400, field)


def test_openapi_documents_the_error_shape_and_no_422(client: TestClient) -> None:
    schema = client.get("/openapi.json").json()

    responses = [operation["responses"] for path in schema["paths"].values() for operation in path.values()]

    assert "ErrorBody" in schema["components"]["schemas"]
    assert "HTTPValidationError" not in schema["components"]["schemas"]
    assert all("422" not in response and "default" in response for response in responses)


def test_logs_are_json_with_extra_fields() -> None:
    record = logging.makeLogRecord({"name": "discoin.http", "msg": "request", "levelname": "INFO", "status": 200})

    entry = json.loads(JsonFormatter().format(record))

    assert (entry["logger"], entry["message"], entry["status"]) == ("discoin.http", "request", 200)


def test_session_has_its_own_limit(client: TestClient, connection: psycopg.Connection, redis: Redis) -> None:
    client.app.state.session_limiter = session_limiter(redis, 1)
    log_in(client, connection, USER_ID)

    assert [client.get("/me").status_code for _ in range(2)] == [200, 429]


def test_bot_token_has_no_limit_of_its_own(client: TestClient, connection: psycopg.Connection, redis: Redis) -> None:
    client.app.state.session_limiter = session_limiter(redis, 1)
    token = issue_api_token(connection, create_bot(connection))

    statuses = [
        client.post("/events/claim", headers={"Authorization": f"Bearer {token}"}).status_code for _ in range(3)
    ]

    assert statuses == [200, 200, 200]


def test_unexpected_errors_use_the_error_shape(api_environment: None, connection: psycopg.Connection) -> None:
    application = create_app()

    @application.get("/explode")
    def explode() -> None:
        raise RuntimeError("boom")

    with TestClient(application, raise_server_exceptions=False) as client:
        response = client.get("/explode")

    assert response.status_code == 500
    assert response.json() == {
        "status": 500,
        "message": "Something went wrong on our side. Try again in a moment.",
        "field": None,
    }
    assert "cache-control" not in response.headers


def test_webhook_transport_reports_unresolvable_hosts() -> None:
    def fail(host: str) -> list[str]:
        raise OSError("name not known")

    transport = PublicAddressTransport(resolver=fail)

    with httpx.Client(transport=transport) as http, pytest.raises(httpx.ConnectError, match="resolve"):
        http.post("https://missing.example.com/hook")


def test_unreadable_secret_is_a_failed_attempt(client: TestClient, connection: psycopg.Connection) -> None:
    rich = create_currency(connection, "RCH", 1_000_000)
    poor = create_currency(connection, "POR", 100_000)
    connect_unreadable_webhook(connection, poor)
    log_in(client, connection, OWNER_ID)
    token = client.post(f"/bots/{bot_of(connection, rich)}/api-token").json()["token"]
    client.post(
        "/transactions",
        headers={"Authorization": f"Bearer {token}"},
        json={"userId": USER_ID, "fromCurrencyId": str(rich), "toCurrencyId": str(poor), "amount": 1000},
    )
    sender = WebhookSender(httpx.Client(transport=httpx.MockTransport(lambda request: httpx.Response(200))), BOX)

    deliver_due_webhooks(connection, sender, NOW)

    row = connection.execute("SELECT state, last_error FROM webhook_deliveries").fetchone()
    assert row["state"] == "pending"
    assert row["last_error"].startswith("The webhook secret could not be read")


def test_openapi_lists_only_the_endpoints_bots_use(client: TestClient) -> None:
    paths = client.get("/openapi.json").json()["paths"]

    assert sorted(paths) == [
        "/currencies",
        "/currencies/{abbreviation}",
        "/currencies/{currency_id}/history",
        "/currencies/{currency_id}/transactions",
        "/events/claim",
        "/events/{event_id}/result",
        "/quote",
        "/transactions",
        "/transactions/pending",
        "/transactions/undone",
        "/transactions/{transaction_id}",
        "/transactions/{transaction_id}/handled",
    ]
    assert sorted(paths["/transactions"]) == ["get", "post"]
    assert sorted(paths["/transactions/{transaction_id}"]) == ["get", "patch"]


def test_the_schema_behind_the_dashboard_proxy_loads_under_its_prefix(client: TestClient) -> None:
    prefix = "/api"
    proxied = TestClient(client.app, base_url="https://testserver", root_path=prefix)

    schema = proxied.get(f"{prefix}/openapi.json").json()

    assert schema["servers"] == [{"url": prefix}]
    assert "/currencies" in schema["paths"]


def address_limiter(redis: Redis, limit: int) -> RateLimiter:
    return RateLimiter(redis, "address", limit, ONE_DAY_SECONDS)


def session_limiter(redis: Redis, limit: int) -> RateLimiter:
    return RateLimiter(redis, "session", limit, ONE_DAY_SECONDS)
