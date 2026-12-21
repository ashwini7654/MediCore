import json
from pathlib import Path

from app.pipeline.clinical_processor import (
    generate_operational_report,
    validate_appointment_records,
    validate_lab_records,
)

DATA_DIR = Path(__file__).resolve().parent.parent / "data" / "v1"


def test_processes_sample_datasets_and_quarantines_invalid_rows() -> None:
    labs = json.loads((DATA_DIR / "labs_sample.json").read_text(encoding="utf-8"))
    appointments = json.loads(
        (DATA_DIR / "appointments_sample.json").read_text(encoding="utf-8")
    )

    report = generate_operational_report(labs, appointments)

    assert report.valid_lab_count == 3
    assert report.quarantined_lab_count == 2
    assert report.average_lab_turnaround_minutes == 95.0
    assert report.lab_status_counts == {"final": 3}

    assert report.valid_appointment_count == 4
    assert report.quarantined_appointment_count == 1
    assert report.average_wait_time_minutes == 22.5
    assert report.appointment_status_counts["completed"] == 2

    reasons = {q.record_id: q.reason_code for q in report.quarantined}
    assert reasons["LAB-904"] == "INVALID_UNIT"
    assert reasons["LAB-905"] == "INVALID_REFERENCE_RANGE"
    assert reasons["APT-505"] == "SCHEMA_VALIDATION_ERROR"


def test_handles_malformed_and_reversed_timestamp_records_safely() -> None:
    valid_labs, quarantined_labs = validate_lab_records(
        [
            "not-a-dict",  # type: ignore[list-item]
            {
                "order_id": "LAB-BAD-TS",
                "patient_ref": "PAT-1001",
                "test_name": "glucose",
                "value": 90.0,
                "unit": "mg/dL",
                "reference_low": 70.0,
                "reference_high": 99.0,
                "status": "final",
                "ordered_at": "2026-12-10T10:00:00Z",
                "resulted_at": "2026-12-10T09:00:00Z",
            },
        ]
    )

    assert valid_labs == []
    assert [q.reason_code for q in quarantined_labs] == [
        "MALFORMED_RECORD",
        "INVALID_TIMESTAMP_ORDER",
    ]

    valid_apts, quarantined_apts = validate_appointment_records(
        [
            {
                "appointment_id": "APT-BAD-TS",
                "department": "Cardiology",
                "provider_ref": "DOC-3001",
                "status": "completed",
                "scheduled_start": "2026-12-10T09:00:00Z",
                "check_in_at": "2026-12-10T09:15:00Z",
                "seen_at": "2026-12-10T09:05:00Z",
                "duration_minutes": 30,
            }
        ]
    )

    assert valid_apts == []
    assert quarantined_apts[0].reason_code == "INVALID_TIMESTAMP_ORDER"
