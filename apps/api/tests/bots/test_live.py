from collections.abc import Iterator
from uuid import UUID

import psycopg
import pytest
from fastapi.testclient import TestClient
from starlette.testclient import WebSocketTestSession
from starlette.websockets import WebSocketDisconnect

from app.bots import live
from app.bots.events import EVENTS_GO_TO_THE_WEBHOOK
from app.bots.feed import EVENTS_CHANNEL
from app.bots.tokens import issue_api_token, issue_test_token
from app.core.rate_limit import RateLimiter
from tests.bots.test_events import BAD_TOKEN, NO_TOKEN, Headers, Market

LONGEST_CLOSE_REASON_BYTES = 123


@pytest.fixture
def market(client: TestClient, connection: psycopg.Connection, pair: tuple[UUID, UUID]) -> Market:
    return Market(client, connection, pair)


@pytest.fixture
def feed(market: Market) -> Iterator[WebSocketTestSession]:
    with open_feed(market, market.receiver) as feed:
        yield feed


def open_feed(market: Market, headers: Headers) -> WebSocketTestSession:
    return market.client.websocket_connect("/events/live", headers=headers)


def next_events(feed: WebSocketTestSession) -> list[dict]:
    events = []
    while not events:
        events = feed.receive_json()["events"]

    return events


def close_of(feed: WebSocketTestSession) -> tuple[int, str]:
    with pytest.raises(WebSocketDisconnect) as closed:
        while True:
            feed.receive_json()

    return closed.value.code, closed.value.reason


def wake_feed(market: Market) -> None:
    market.connection.execute("SELECT pg_notify(%s, %s)", (EVENTS_CHANNEL, str(market.receiving_bot)))


def test_an_event_is_sent_the_moment_it_happens(market: Market, feed: WebSocketTestSession) -> None:
    transaction = market.convert()

    [event] = next_events(feed)

    assert (event["id"], event["attempt"], event["event"], event["test"]) == (1, 1, "transaction.created", False)
    assert event["transaction"]["id"] == transaction["id"]


def test_events_from_before_the_connection_come_first(market: Market) -> None:
    market.convert()
    market.convert()

    with open_feed(market, market.receiver) as feed:
        assert [event["id"] for event in next_events(feed)] == [1, 2]


def test_a_sent_event_is_claimed_and_can_be_reported(market: Market, feed: WebSocketTestSession) -> None:
    market.convert()
    [event] = next_events(feed)

    assert market.claim_ids() == []
    assert market.handle(event["id"]).status_code == 204


def test_the_sending_bot_hears_that_its_transaction_was_paid(market: Market) -> None:
    with open_feed(market, market.sender) as feed:
        transaction = market.convert()
        market.client.patch(f"/transactions/{transaction['id']}", headers=market.receiver, json={"status": "Completed"})

        assert [event["event"] for event in next_events(feed)] == ["transaction.sent.completed"]


def test_a_quiet_feed_sends_empty_messages(market: Market, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(live, "LONGEST_SILENCE_SECONDS", 0.01)

    with open_feed(market, market.receiver) as feed:
        assert [feed.receive_json() for _ in range(3)] == [{"events": []}] * 3


@pytest.mark.parametrize("headers", [NO_TOKEN, BAD_TOKEN])
def test_a_bad_token_closes_the_connection(market: Market, headers: Headers) -> None:
    with open_feed(market, headers) as feed:
        code, _ = close_of(feed)

    assert code == 4401


def test_a_webhook_url_closes_the_connection(market: Market) -> None:
    market.save_webhook_url()

    with open_feed(market, market.receiver) as feed:
        assert close_of(feed) == (4409, EVENTS_GO_TO_THE_WEBHOOK)


def test_saving_a_webhook_url_closes_an_open_feed(market: Market, feed: WebSocketTestSession) -> None:
    market.save_webhook_url()
    wake_feed(market)

    assert close_of(feed)[0] == 4409


def test_a_new_token_closes_the_feed_of_the_old_one(market: Market, feed: WebSocketTestSession) -> None:
    issue_api_token(market.connection, market.receiving_bot)
    market.convert()

    assert close_of(feed)[0] == 4401


def test_too_many_connections_are_refused(market: Market) -> None:
    limiter = market.client.app.state.address_limiter
    market.client.app.state.address_limiter = RateLimiter(limiter.redis, "address", 0, 60)

    with open_feed(market, market.receiver) as feed:
        assert close_of(feed) == (4429, live.TOO_MANY_CONNECTIONS)


def test_a_test_token_takes_no_event_from_the_real_feed(market: Market) -> None:
    token = issue_test_token(market.connection, market.receiving_bot)

    with open_feed(market, {"Authorization": f"Bearer {token}"}) as feed:
        feed.receive_json()
        market.convert()

        assert feed.receive_json() == {"events": []}

    assert market.claim_ids() == [1]


def test_every_close_reason_fits_in_a_close_message() -> None:
    assert len(EVENTS_GO_TO_THE_WEBHOOK.encode()) <= LONGEST_CLOSE_REASON_BYTES
    assert len(live.TOO_MANY_CONNECTIONS.encode()) <= LONGEST_CLOSE_REASON_BYTES
