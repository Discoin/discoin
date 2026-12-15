import time

from redis import Redis


class RateLimiter:
    def __init__(self, redis: Redis, scope: str, limit: int, window_seconds: int) -> None:
        self.redis = redis
        self.scope = scope
        self.limit = limit
        self.window_seconds = window_seconds

    def admit(self, key: str) -> bool:
        window = int(time.time() // self.window_seconds)
        counter = f"rate:{self.scope}:{key}:{window}"

        with self.redis.pipeline(transaction=True) as pipe:
            pipe.set(counter, 0, ex=self.window_seconds, nx=True)
            pipe.incr(counter)
            _, hits = pipe.execute()

        return hits <= self.limit
