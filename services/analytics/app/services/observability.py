"""Structured logging, service metrics, and sliding-window rate limiting."""

from __future__ import annotations

import json
import logging
import time
from collections import defaultdict
from dataclasses import dataclass, field

logger = logging.getLogger("medicore.analytics")


def emit_structured_log(event: str, **fields: object) -> None:
    """Logs operational metadata without raw prompts, PII, or secrets."""
    payload = {"event": event, **fields}
    logger.info(json.dumps(payload, default=str))


@dataclass
class ServiceMetrics:
    total_requests: int = 0
    retrieval_requests: int = 0
    error_count: int = 0
    fallback_count: int = 0
    rate_limited_count: int = 0
    total_latency_ms: float = 0.0
    prompt_tokens: int = 0
    completion_tokens: int = 0

    def record_request(self, latency_ms: float, *, error: bool = False) -> None:
        self.total_requests += 1
        self.total_latency_ms += latency_ms
        if error:
            self.error_count += 1

    def record_retrieval(
        self,
        *,
        prompt_tokens: int,
        completion_tokens: int,
        fallback_used: bool,
    ) -> None:
        self.retrieval_requests += 1
        self.prompt_tokens += prompt_tokens
        self.completion_tokens += completion_tokens
        if fallback_used:
            self.fallback_count += 1

    def snapshot(self) -> dict[str, int | float]:
        avg_latency = (
            round(self.total_latency_ms / self.total_requests, 2)
            if self.total_requests > 0
            else 0.0
        )
        return {
            "total_requests": self.total_requests,
            "retrieval_requests": self.retrieval_requests,
            "error_count": self.error_count,
            "fallback_count": self.fallback_count,
            "rate_limited_count": self.rate_limited_count,
            "average_latency_ms": avg_latency,
            "prompt_tokens": self.prompt_tokens,
            "completion_tokens": self.completion_tokens,
        }


@dataclass
class SlidingWindowRateLimiter:
    max_requests: int
    window_seconds: int
    _buckets: dict[str, list[float]] = field(
        default_factory=lambda: defaultdict(list)
    )

    def allow(self, key: str, now: float | None = None) -> bool:
        current = now if now is not None else time.monotonic()
        cutoff = current - self.window_seconds
        recent = [ts for ts in self._buckets[key] if ts > cutoff]
        if len(recent) >= self.max_requests:
            self._buckets[key] = recent
            return False
        recent.append(current)
        self._buckets[key] = recent
        return True
