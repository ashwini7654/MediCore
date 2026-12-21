"""Clinical lab and appointment dataset validator and operational report generator."""

from __future__ import annotations

from collections import Counter
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field, ValidationError

ALLOWED_LAB_UNITS: dict[str, set[str]] = {
    "potassium": {"mmol/L"},
    "sodium": {"mmol/L"},
    "hba1c": {"%"},
    "glucose": {"mg/dL", "mmol/L"},
    "hemoglobin": {"g/dL"},
    "creatinine": {"mg/dL"},
    "cholesterol_total": {"mg/dL"},
}

AppointmentStatus = Literal[
    "scheduled", "checked_in", "in_progress", "completed", "cancelled", "waitlisted"
]
LabStatus = Literal["ordered", "collected", "processing", "final", "cancelled"]


class LabRecord(BaseModel):
    order_id: str = Field(min_length=2, max_length=64)
    patient_ref: str = Field(min_length=2, max_length=64)
    test_name: str = Field(min_length=2, max_length=64)
    value: float
    unit: str = Field(min_length=1, max_length=32)
    reference_low: float
    reference_high: float
    status: LabStatus
    ordered_at: datetime
    resulted_at: datetime | None = None


class AppointmentRecord(BaseModel):
    appointment_id: str = Field(min_length=2, max_length=64)
    department: str = Field(min_length=2, max_length=64)
    provider_ref: str = Field(min_length=2, max_length=64)
    status: AppointmentStatus
    scheduled_start: datetime
    check_in_at: datetime | None = None
    seen_at: datetime | None = None
    duration_minutes: int = Field(gt=0, le=480)


class QuarantinedRecord(BaseModel):
    dataset: Literal["labs", "appointments"]
    record_index: int
    record_id: str
    reason_code: str


class OperationalReport(BaseModel):
    valid_lab_count: int
    quarantined_lab_count: int
    average_lab_turnaround_minutes: float | None
    lab_status_counts: dict[str, int]
    valid_appointment_count: int
    quarantined_appointment_count: int
    average_wait_time_minutes: float | None
    appointment_status_counts: dict[str, int]
    quarantined: list[QuarantinedRecord]


def _safe_record_id(raw: Any, key: str) -> str:
    if isinstance(raw, dict):
        candidate = raw.get(key)
        if isinstance(candidate, str) and 0 < len(candidate.strip()) <= 64:
            return candidate.strip()
    return "unknown"


def validate_lab_records(
    raw_records: list[dict[str, Any]],
) -> tuple[list[LabRecord], list[QuarantinedRecord]]:
    valid: list[LabRecord] = []
    quarantined: list[QuarantinedRecord] = []

    for idx, raw in enumerate(raw_records):
        rec_id = _safe_record_id(raw, "order_id")
        if not isinstance(raw, dict):
            quarantined.append(
                QuarantinedRecord(
                    dataset="labs",
                    record_index=idx,
                    record_id=rec_id,
                    reason_code="MALFORMED_RECORD",
                )
            )
            continue

        try:
            record = LabRecord.model_validate(raw)
        except ValidationError:
            quarantined.append(
                QuarantinedRecord(
                    dataset="labs",
                    record_index=idx,
                    record_id=rec_id,
                    reason_code="SCHEMA_VALIDATION_ERROR",
                )
            )
            continue

        allowed_units = ALLOWED_LAB_UNITS.get(record.test_name.strip().lower())
        if allowed_units is not None and record.unit not in allowed_units:
            quarantined.append(
                QuarantinedRecord(
                    dataset="labs",
                    record_index=idx,
                    record_id=record.order_id,
                    reason_code="INVALID_UNIT",
                )
            )
            continue

        if record.reference_low >= record.reference_high:
            quarantined.append(
                QuarantinedRecord(
                    dataset="labs",
                    record_index=idx,
                    record_id=record.order_id,
                    reason_code="INVALID_REFERENCE_RANGE",
                )
            )
            continue

        if record.resulted_at is not None and record.resulted_at < record.ordered_at:
            quarantined.append(
                QuarantinedRecord(
                    dataset="labs",
                    record_index=idx,
                    record_id=record.order_id,
                    reason_code="INVALID_TIMESTAMP_ORDER",
                )
            )
            continue

        valid.append(record)

    return valid, quarantined


def validate_appointment_records(
    raw_records: list[dict[str, Any]],
) -> tuple[list[AppointmentRecord], list[QuarantinedRecord]]:
    valid: list[AppointmentRecord] = []
    quarantined: list[QuarantinedRecord] = []

    for idx, raw in enumerate(raw_records):
        rec_id = _safe_record_id(raw, "appointment_id")
        if not isinstance(raw, dict):
            quarantined.append(
                QuarantinedRecord(
                    dataset="appointments",
                    record_index=idx,
                    record_id=rec_id,
                    reason_code="MALFORMED_RECORD",
                )
            )
            continue

        try:
            record = AppointmentRecord.model_validate(raw)
        except ValidationError:
            quarantined.append(
                QuarantinedRecord(
                    dataset="appointments",
                    record_index=idx,
                    record_id=rec_id,
                    reason_code="SCHEMA_VALIDATION_ERROR",
                )
            )
            continue

        if (
            record.check_in_at is not None
            and record.seen_at is not None
            and record.seen_at < record.check_in_at
        ):
            quarantined.append(
                QuarantinedRecord(
                    dataset="appointments",
                    record_index=idx,
                    record_id=record.appointment_id,
                    reason_code="INVALID_TIMESTAMP_ORDER",
                )
            )
            continue

        valid.append(record)

    return valid, quarantined


def generate_operational_report(
    raw_labs: list[dict[str, Any]],
    raw_appointments: list[dict[str, Any]],
) -> OperationalReport:
    """Produces operational metrics without diagnoses or treatment recommendations."""
    valid_labs, quarantined_labs = validate_lab_records(raw_labs)
    valid_apts, quarantined_apts = validate_appointment_records(raw_appointments)

    lab_turnarounds = [
        (lab.resulted_at - lab.ordered_at).total_seconds() / 60.0
        for lab in valid_labs
        if lab.resulted_at is not None
    ]
    wait_times = [
        (apt.seen_at - apt.check_in_at).total_seconds() / 60.0
        for apt in valid_apts
        if apt.check_in_at is not None and apt.seen_at is not None
    ]

    return OperationalReport(
        valid_lab_count=len(valid_labs),
        quarantined_lab_count=len(quarantined_labs),
        average_lab_turnaround_minutes=(
            round(sum(lab_turnarounds) / len(lab_turnarounds), 2)
            if lab_turnarounds
            else None
        ),
        lab_status_counts=dict(Counter(lab.status for lab in valid_labs)),
        valid_appointment_count=len(valid_apts),
        quarantined_appointment_count=len(quarantined_apts),
        average_wait_time_minutes=(
            round(sum(wait_times) / len(wait_times), 2) if wait_times else None
        ),
        appointment_status_counts=dict(Counter(apt.status for apt in valid_apts)),
        quarantined=[*quarantined_labs, *quarantined_apts],
    )
