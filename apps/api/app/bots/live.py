import asyncio
import logging
import threading
from collections import defaultdict
from collections.abc import Iterator
from contextlib import contextmanager, suppress
from typing import Any
from uuid import UUID

import psycopg
from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from psycopg import Connection
from psycopg.rows import DictRow
from starlette.concurrency import run_in_threadpool

from app.bots.events import MAX_EVENTS, find_feed_reader, take_due_events
from app.bots.feed import EVENTS_CHANNEL
from app.bots.tokens import CallingBot, find_calling_bot
from app.core.database import current_time
from app.core.errors import ApiError

TOO_MANY_CONNECTIONS = "Too many requests. Wait a minute and try again."
FIRST_PRIVATE_CLOSE_CODE = 4000
LONGEST_SILENCE_SECONDS = 15
LISTENER_STOP_CHECK_SECONDS = 1
LISTENER_RECONNECT_SECONDS = 5

logger = logging.getLogger("discoin.live")
router = APIRouter(prefix="/events", tags=["bots"])


class FeedSignals:
    def __init__(self, database_url: str) -> None:
        self.database_url = database_url
        self.open_feeds: defaultdict[UUID, set[asyncio.Event]] = defaultdict(set)
        self.stopping = threading.Event()

    def start(self) -> None:
        loop = asyncio.get_running_loop()
        threading.Thread(target=self.keep_listening, args=(loop,), name="feed-signals", daemon=True).start()

    def stop(self) -> None:
        self.stopping.set()

    @contextmanager
    def subscribe(self, bot_id: UUID) -> Iterator[asyncio.Event]:
        signal = asyncio.Event()
        self.open_feeds[bot_id].add(signal)
        try:
            yield signal
        finally:
            self.open_feeds[bot_id].discard(signal)
            if not self.open_feeds[bot_id]:
                del self.open_feeds[bot_id]

    def wake(self, bot_id: UUID) -> None:
        for signal in self.open_feeds.get(bot_id, ()):
            signal.set()

    def keep_listening(self, loop: asyncio.AbstractEventLoop) -> None:
        while not self.stopping.is_set():
            try:
                self.listen(loop)
            except psycopg.OperationalError:
                logger.exception("Lost the database connection that listens for bot events")
                self.stopping.wait(LISTENER_RECONNECT_SECONDS)

    def listen(self, loop: asyncio.AbstractEventLoop) -> None:
        with psycopg.connect(self.database_url, autocommit=True) as connection:
            connection.execute(f"LISTEN {EVENTS_CHANNEL}")

            while not self.stopping.is_set():
                for notice in connection.notifies(timeout=LISTENER_STOP_CHECK_SECONDS):
                    if self.stopping.is_set():
                        return

                    loop.call_soon_threadsafe(self.wake, UUID(notice.payload))


@router.websocket("/live")
async def stream_events(websocket: WebSocket) -> None:
    await websocket.accept()

    try:
        await push_events(websocket)
    except ApiError as refusal:
        await websocket.close(FIRST_PRIVATE_CLOSE_CODE + refusal.status, refusal.message)
    except WebSocketDisconnect:
        return


async def push_events(websocket: WebSocket) -> None:
    reader = await run_in_threadpool(admit_reader, websocket)
    signals: FeedSignals = websocket.app.state.feed_signals

    with signals.subscribe(reader.id) as signal:
        closed = asyncio.create_task(signal_when_closed(websocket, signal))
        try:
            while not closed.done():
                signal.clear()
                events = await run_in_threadpool(take_events, websocket)
                await websocket.send_json({"events": events})

                if len(events) < MAX_EVENTS:
                    await wait_for_signal(signal)
        finally:
            closed.cancel()


async def signal_when_closed(websocket: WebSocket, signal: asyncio.Event) -> None:
    message = await websocket.receive()
    while message["type"] != "websocket.disconnect":
        message = await websocket.receive()

    signal.set()


async def wait_for_signal(signal: asyncio.Event) -> None:
    with suppress(TimeoutError):
        await asyncio.wait_for(signal.wait(), LONGEST_SILENCE_SECONDS)


def admit_reader(websocket: WebSocket) -> CallingBot:
    if websocket.client is None:
        raise RuntimeError("The connection has no client address to rate limit by")

    if not websocket.app.state.address_limiter.admit(websocket.client.host):
        raise ApiError(429, TOO_MANY_CONNECTIONS)

    with websocket.app.state.db_pool.connection() as db:
        return find_reader(db, websocket)


def take_events(websocket: WebSocket) -> list[dict[str, Any]]:
    with websocket.app.state.db_pool.connection() as db:
        reader = find_reader(db, websocket)
        if reader.uses_test_token:
            return []

        return take_due_events(db, reader.id, current_time(), MAX_EVENTS)


def find_reader(db: Connection[DictRow], websocket: WebSocket) -> CallingBot:
    return find_feed_reader(find_calling_bot(db, websocket.headers.get("authorization")), db)
