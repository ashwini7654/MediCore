# MediCore Clinical Data & Knowledge Pipeline

## Dataset Provenance (`v1.0.0`)

All sample files under `services/analytics/data/v1/` are strictly synthetic operational datasets authored for local verification and benchmarking:

- `labs_sample.json` — Synthetic lab records including both valid analytes and intentionally invalid unit / inverted reference-range records.
- `appointments_sample.json` — Synthetic scheduling records covering completed, scheduled, cancelled, and malformed rows.
- `knowledge_sample.json` — Synthetic policy and laboratory workflow guidance documents including a duplicate event and an empty document for pipeline filtering tests.

No real patient records, personal identifiers, or clinical diagnostic labels are stored in this repository.

## Clinical Data Processing (`app/pipeline/clinical_processor.py`)

1. **Typed validation** — Parses raw JSON dictionaries into Pydantic v2 models (`LabRecord`, `AppointmentRecord`).
2. **Unit & reference metadata validation** — Verifies each analyte uses an approved canonical unit (for example, `potassium` in `mmol/L`, `hba1c` in `%`, `glucose` in `mg/dL`, `hemoglobin` in `g/dL`) and confirms `reference_low < reference_high`.
3. **Quarantine-safe handling** — Missing, malformed, or out-of-policy rows are recorded with safe reason codes (`INVALID_UNIT`, `INVALID_REFERENCE_RANGE`, `SCHEMA_VALIDATION_ERROR`, `INVALID_TIMESTAMP_ORDER`) without exposing raw tracebacks or sensitive field values.
4. **Operational reporting** — Aggregates record counts, lab turnaround times (minutes), appointment wait times (minutes), and status breakdowns. Does **not** produce medical diagnoses or treatment recommendations.

## AI Knowledge Pipeline (`app/pipeline/knowledge_pipeline.py`)

1. **Ingestion & validation** — Validates typed `KnowledgeEvent` payloads (tenant, source identifiers, allowed roles, content).
2. **Normalization** — Strips control characters and collapses whitespace while preserving readable text.
3. **Deduplication** — Skips events already recorded by `event_id` checkpoint or matching normalized SHA-256 `content_hash`.
4. **Chunking** — Splits documents into bounded overlapping character chunks (`max_chars`, `overlap_chars`) and rejects empty content safely.
5. **Embedding generation** — Uses a provider-agnostic `Embedder` protocol with a deterministic 64-dimensional normalized vector embedder (`DeterministicEmbedder`) for repeatable offline runs.
6. **Batch resilience & observability** — Handles provider throttling and transient errors via bounded exponential backoff retries, persists processed `event_id` / `content_hash` checkpoints for resumable runs, isolates partial failures without aborting valid items, and emits structured `BatchMetrics`.

## Running the Benchmark

From `services/analytics` with the virtual environment active:

```bash
python -m scripts.benchmark_pipeline
```

## Known Limitations

- The default `DeterministicEmbedder` produces repeatable hashed vectors for offline validation and testing; semantic recall requires swapping in a hosted or local embedding model conforming to the `Embedder` protocol.
- Checkpoints are stored in-memory or as JSON files locally; multi-worker production deployments should persist checkpoint state in PostgreSQL or Redis.
