"""Typed, resumable, idempotent AI data and knowledge processing pipeline."""

from __future__ import annotations

import hashlib
import json
import math
import re
import time
from pathlib import Path
from typing import Any, Protocol

from pydantic import BaseModel, Field, ValidationError

EMBEDDING_DIMENSIONS = 64
_CONTROL_CHARS = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_MULTISPACE = re.compile(r"\s+")
_TOKEN_RE = re.compile(r"[a-z0-9]{2,}")


class EmbeddingError(Exception):
    """Raised by an embedder when generation fails."""

    def __init__(self, code: str, message: str, retryable: bool = False) -> None:
        super().__init__(message)
        self.code = code
        self.retryable = retryable


class Embedder(Protocol):
    version: str
    dimensions: int

    def embed(self, text: str) -> list[float]: ...


class DeterministicEmbedder:
    """Offline-safe deterministic 64-dimensional normalized vector embedder."""

    def __init__(
        self, version: str = "deterministic-v1", dimensions: int = EMBEDDING_DIMENSIONS
    ) -> None:
        self.version = version
        self.dimensions = dimensions

    def embed(self, text: str) -> list[float]:
        vector = [0.0] * self.dimensions
        tokens = _TOKEN_RE.findall(text.lower())
        if not tokens:
            vector[0] = 1.0
            return vector

        for token in tokens:
            digest = hashlib.sha256(f"{self.version}:{token}".encode("utf-8")).digest()
            idx_primary = digest[0] % self.dimensions
            idx_secondary = digest[1] % self.dimensions
            sign = 1.0 if (digest[2] & 1) == 0 else -1.0
            vector[idx_primary] += sign
            vector[idx_secondary] += sign * 0.5

        norm = math.sqrt(sum(v * v for v in vector))
        if norm == 0.0:
            vector[0] = 1.0
            return vector
        return [round(v / norm, 6) for v in vector]


class KnowledgeEvent(BaseModel):
    event_id: str = Field(min_length=2, max_length=64)
    tenant_id: str = Field(min_length=2, max_length=64)
    source_type: str = Field(min_length=2, max_length=64)
    source_id: str = Field(min_length=2, max_length=64)
    title: str = Field(min_length=1, max_length=160)
    allowed_roles: list[str] = Field(min_length=1)
    content: str


class ChunkRecord(BaseModel):
    event_id: str
    tenant_id: str
    source_type: str
    source_id: str
    allowed_roles: list[str]
    content_hash: str
    chunk_index: int
    content: str
    token_estimate: int
    embedding_version: str
    embedding: list[float]


class FailedEvent(BaseModel):
    event_index: int
    event_id: str
    reason_code: str


class PipelineCheckpoint(BaseModel):
    processed_event_ids: set[str] = Field(default_factory=set)
    seen_content_hashes: set[str] = Field(default_factory=set)


class BatchMetrics(BaseModel):
    total_received: int = 0
    indexed_events: int = 0
    chunks_produced: int = 0
    skipped_duplicates: int = 0
    rejected_empty: int = 0
    rejected_malformed: int = 0
    retry_attempts: int = 0
    partial_failures: int = 0
    elapsed_ms: float = 0.0


class BatchResult(BaseModel):
    chunks: list[ChunkRecord]
    failed: list[FailedEvent]
    metrics: BatchMetrics
    checkpoint: PipelineCheckpoint


def normalize_text(raw: str) -> str:
    cleaned = _CONTROL_CHARS.sub("", raw)
    return _MULTISPACE.sub(" ", cleaned).strip()


def compute_content_hash(normalized_text: str) -> str:
    return hashlib.sha256(normalized_text.encode("utf-8")).hexdigest()


def chunk_text(
    text: str, max_chars: int = 360, overlap_chars: int = 60
) -> list[str]:
    if max_chars <= overlap_chars:
        raise ValueError("max_chars must be greater than overlap_chars.")

    normalized = normalize_text(text)
    if not normalized:
        return []

    chunks: list[str] = []
    cursor = 0
    length = len(normalized)

    while cursor < length:
        end = min(cursor + max_chars, length)
        if end < length:
            space_idx = normalized.rfind(" ", cursor, end)
            if space_idx > cursor + max_chars // 2:
                end = space_idx
        piece = normalized[cursor:end].strip()
        if piece:
            chunks.append(piece)
        if end >= length:
            break
        cursor = max(end - overlap_chars, cursor + 1)

    return chunks


def load_json_events(file_path: Path) -> tuple[list[dict[str, Any]], str | None]:
    """Loads a JSON array file safely, returning a safe error code if malformed."""
    try:
        parsed = json.loads(file_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError, UnicodeDecodeError):
        return [], "MALFORMED_FILE"

    if not isinstance(parsed, list):
        return [], "INVALID_TOP_LEVEL_FORMAT"
    return parsed, None


def _embed_with_retry(
    embedder: Embedder,
    text: str,
    max_retries: int,
    base_backoff_sec: float,
) -> tuple[list[float] | None, int, str | None]:
    retries_used = 0
    for attempt in range(max_retries + 1):
        try:
            return embedder.embed(text), retries_used, None
        except EmbeddingError as exc:
            if not exc.retryable or attempt == max_retries:
                return None, retries_used, exc.code
            retries_used += 1
            if base_backoff_sec > 0:
                time.sleep(min(base_backoff_sec * (2**attempt), 1.0))
        except Exception:
            return None, retries_used, "EMBEDDER_ERROR"
    return None, retries_used, "EMBEDDER_ERROR"


def process_knowledge_batch(
    raw_events: list[dict[str, Any]],
    embedder: Embedder | None = None,
    checkpoint: PipelineCheckpoint | None = None,
    *,
    max_chars: int = 360,
    overlap_chars: int = 60,
    max_retries: int = 2,
    base_backoff_sec: float = 0.01,
) -> BatchResult:
    """Processes events idempotently with deduplication, retries, and checkpoint resume."""
    start = time.perf_counter()
    active_embedder = embedder or DeterministicEmbedder()
    active_checkpoint = (
        checkpoint.model_copy(deep=True) if checkpoint else PipelineCheckpoint()
    )
    metrics = BatchMetrics(total_received=len(raw_events))
    chunks_out: list[ChunkRecord] = []
    failed_out: list[FailedEvent] = []

    for idx, raw in enumerate(raw_events):
        raw_id = (
            raw.get("event_id", "unknown")
            if isinstance(raw, dict) and isinstance(raw.get("event_id"), str)
            else "unknown"
        )

        if not isinstance(raw, dict):
            metrics.rejected_malformed += 1
            failed_out.append(
                FailedEvent(
                    event_index=idx,
                    event_id=raw_id,
                    reason_code="MALFORMED_EVENT",
                )
            )
            continue

        try:
            event = KnowledgeEvent.model_validate(raw)
        except ValidationError:
            metrics.rejected_malformed += 1
            failed_out.append(
                FailedEvent(
                    event_index=idx,
                    event_id=raw_id,
                    reason_code="SCHEMA_VALIDATION_ERROR",
                )
            )
            continue

        if event.event_id in active_checkpoint.processed_event_ids:
            metrics.skipped_duplicates += 1
            continue

        normalized = normalize_text(event.content)
        if not normalized:
            metrics.rejected_empty += 1
            failed_out.append(
                FailedEvent(
                    event_index=idx,
                    event_id=event.event_id,
                    reason_code="EMPTY_CONTENT",
                )
            )
            continue

        content_hash = compute_content_hash(normalized)
        if content_hash in active_checkpoint.seen_content_hashes:
            active_checkpoint.processed_event_ids.add(event.event_id)
            metrics.skipped_duplicates += 1
            continue

        pieces = chunk_text(normalized, max_chars=max_chars, overlap_chars=overlap_chars)
        event_chunks: list[ChunkRecord] = []
        event_failed_code: str | None = None

        for chunk_idx, piece in enumerate(pieces):
            vector, used_retries, error_code = _embed_with_retry(
                active_embedder,
                piece,
                max_retries=max_retries,
                base_backoff_sec=base_backoff_sec,
            )
            metrics.retry_attempts += used_retries
            if vector is None:
                event_failed_code = error_code or "EMBEDDER_ERROR"
                break

            event_chunks.append(
                ChunkRecord(
                    event_id=event.event_id,
                    tenant_id=event.tenant_id,
                    source_type=event.source_type,
                    source_id=event.source_id,
                    allowed_roles=event.allowed_roles,
                    content_hash=content_hash,
                    chunk_index=chunk_idx,
                    content=piece,
                    token_estimate=max(1, math.ceil(len(piece) / 4)),
                    embedding_version=active_embedder.version,
                    embedding=vector,
                )
            )

        if event_failed_code is not None:
            # Leave checkpoint unmarked so subsequent resume retries only this event
            metrics.partial_failures += 1
            failed_out.append(
                FailedEvent(
                    event_index=idx,
                    event_id=event.event_id,
                    reason_code=event_failed_code,
                )
            )
            continue

        chunks_out.extend(event_chunks)
        active_checkpoint.processed_event_ids.add(event.event_id)
        active_checkpoint.seen_content_hashes.add(content_hash)
        metrics.indexed_events += 1
        metrics.chunks_produced += len(event_chunks)

    metrics.elapsed_ms = round((time.perf_counter() - start) * 1000.0, 3)

    return BatchResult(
        chunks=chunks_out,
        failed=failed_out,
        metrics=metrics,
        checkpoint=active_checkpoint,
    )
