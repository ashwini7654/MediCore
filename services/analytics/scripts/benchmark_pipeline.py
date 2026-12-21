"""Small correctness and performance benchmark for the data pipelines."""

from __future__ import annotations

import json
import time

from app.pipeline.clinical_processor import generate_operational_report
from app.pipeline.knowledge_pipeline import (
    DeterministicEmbedder,
    process_knowledge_batch,
)


def run_benchmark(record_count: int = 200) -> dict[str, float | int]:
    labs = [
        {
            "order_id": f"LAB-{i}",
            "patient_ref": f"PAT-{i % 50}",
            "test_name": "potassium",
            "value": 4.2,
            "unit": "mmol/L",
            "reference_low": 3.5,
            "reference_high": 5.1,
            "status": "final",
            "ordered_at": "2026-12-08T10:00:00Z",
            "resulted_at": "2026-12-08T11:00:00Z",
        }
        for i in range(record_count)
    ]
    appointments = [
        {
            "appointment_id": f"APT-{i}",
            "department": "Cardiology",
            "provider_ref": "DOC-3001",
            "status": "completed",
            "scheduled_start": "2026-12-08T09:00:00Z",
            "check_in_at": "2026-12-08T08:55:00Z",
            "seen_at": "2026-12-08T09:10:00Z",
            "duration_minutes": 30,
        }
        for i in range(record_count)
    ]
    events = [
        {
            "event_id": f"EVT-{i}",
            "tenant_id": "tenant-default",
            "source_type": "policy",
            "source_id": f"POL-{i}",
            "title": f"Workflow Standard {i}",
            "allowed_roles": ["doctor", "nurse", "admin"],
            "content": (
                f"Operational workflow note {i} confirming barcode labeling, "
                "consent verification, and UTC timestamp logging."
            ),
        }
        for i in range(record_count)
    ]

    t0 = time.perf_counter()
    report = generate_operational_report(labs, appointments)
    clinical_ms = (time.perf_counter() - t0) * 1000.0

    batch = process_knowledge_batch(
        events,
        embedder=DeterministicEmbedder(),
        base_backoff_sec=0.0,
    )

    return {
        "record_count": record_count,
        "valid_labs": report.valid_lab_count,
        "valid_appointments": report.valid_appointment_count,
        "indexed_events": batch.metrics.indexed_events,
        "chunks_produced": batch.metrics.chunks_produced,
        "clinical_elapsed_ms": round(clinical_ms, 2),
        "knowledge_elapsed_ms": round(batch.metrics.elapsed_ms, 2),
    }


if __name__ == "__main__":
    print(json.dumps(run_benchmark(), indent=2))
