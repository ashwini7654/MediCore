from pathlib import Path

from app.pipeline.knowledge_pipeline import (
    EMBEDDING_DIMENSIONS,
    DeterministicEmbedder,
    EmbeddingError,
    load_json_events,
    process_knowledge_batch,
)
from scripts.benchmark_pipeline import run_benchmark

DATA_DIR = Path(__file__).resolve().parent.parent / "data" / "v1"


def test_processes_sample_knowledge_events_with_dedup_and_empty_rejection() -> None:
    events, err = load_json_events(DATA_DIR / "knowledge_sample.json")
    assert err is None

    result = process_knowledge_batch(events, base_backoff_sec=0.0)

    assert result.metrics.total_received == 4
    assert result.metrics.indexed_events == 2
    assert result.metrics.skipped_duplicates == 1
    assert result.metrics.rejected_empty == 1
    assert result.metrics.partial_failures == 0
    assert result.metrics.chunks_produced == 2
    assert len(result.chunks[0].embedding) == EMBEDDING_DIMENSIONS


def test_load_json_events_handles_malformed_file(tmp_path: Path) -> None:
    bad_file = tmp_path / "broken.json"
    bad_file.write_text("{not-valid-json", encoding="utf-8")

    events, err = load_json_events(bad_file)
    assert events == []
    assert err == "MALFORMED_FILE"


def test_retries_throttling_and_resumes_after_partial_failure() -> None:
    class FlakyEmbedder:
        version = "flaky-v1"
        dimensions = EMBEDDING_DIMENSIONS

        def __init__(self) -> None:
            self.inner = DeterministicEmbedder("flaky-v1")
            self.calls: dict[str, int] = {}

        def embed(self, text: str) -> list[float]:
            count = self.calls.get(text, 0) + 1
            self.calls[text] = count
            # Transient throttle on first chunk succeeds on retry
            if "transient" in text and count == 1:
                raise EmbeddingError("RATE_LIMITED", "Throttled", retryable=True)
            # Persistent outage on second event until resume run
            if "outage" in text and count <= 3:
                raise EmbeddingError("UPSTREAM_503", "Unavailable", retryable=True)
            return self.inner.embed(text)

    events = [
        {
            "event_id": "EVT-OK",
            "tenant_id": "tenant-default",
            "source_type": "policy",
            "source_id": "POL-1",
            "title": "Transient Policy",
            "allowed_roles": ["doctor"],
            "content": "Policy text triggering transient throttle on attempt one.",
        },
        {
            "event_id": "EVT-RETRY",
            "tenant_id": "tenant-default",
            "source_type": "policy",
            "source_id": "POL-2",
            "title": "Outage Policy",
            "allowed_roles": ["doctor"],
            "content": "Policy text simulating outage across initial batch retries.",
        },
    ]

    embedder = FlakyEmbedder()

    first_run = process_knowledge_batch(
        events,
        embedder=embedder,
        max_retries=1,
        base_backoff_sec=0.0,
    )
    assert first_run.metrics.indexed_events == 1
    assert first_run.metrics.partial_failures == 1
    assert first_run.metrics.retry_attempts >= 2
    assert first_run.failed[0].event_id == "EVT-RETRY"
    assert "EVT-OK" in first_run.checkpoint.processed_event_ids
    assert "EVT-RETRY" not in first_run.checkpoint.processed_event_ids

    # Resume using checkpoint skips EVT-OK and indexes EVT-RETRY once recovered
    resumed = process_knowledge_batch(
        events,
        embedder=embedder,
        checkpoint=first_run.checkpoint,
        max_retries=2,
        base_backoff_sec=0.0,
    )
    assert resumed.metrics.skipped_duplicates == 1
    assert resumed.metrics.indexed_events == 1
    assert resumed.metrics.partial_failures == 0
    assert resumed.chunks[0].event_id == "EVT-RETRY"


def test_benchmark_runs_and_meets_correctness_checks() -> None:
    metrics = run_benchmark(record_count=50)
    assert metrics["valid_labs"] == 50
    assert metrics["valid_appointments"] == 50
    assert metrics["indexed_events"] == 50
    assert metrics["chunks_produced"] == 50
