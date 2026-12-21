"""Operational clinical analytics computed strictly from validated synthetic datasets."""

from __future__ import annotations

import json
import math
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

from pydantic import BaseModel

from app.pipeline.clinical_processor import (
    validate_appointment_records,
    validate_lab_records,
)

DEFAULT_DATA_DIR = Path(__file__).resolve().parent.parent.parent / "data" / "v1"


class DepartmentUtilization(BaseModel):
    department: str
    total: int
    completed: int
    scheduled: int
    cancelled: int
    waitlisted: int
    utilization_rate: float


class AppointmentUtilizationResponse(BaseModel):
    total_appointments: int
    quarantined_count: int
    utilization_rate: float
    by_department: list[DepartmentUtilization]
    scope_notice: str = (
        "Operational scheduling metrics only; no clinical diagnoses or recommendations."
    )


class DepartmentWaitTime(BaseModel):
    department: str
    sample_size: int
    average_minutes: float
    min_minutes: float
    max_minutes: float
    p95_minutes: float


class WaitTimeResponse(BaseModel):
    sample_size: int
    average_minutes: float | None
    min_minutes: float | None
    max_minutes: float | None
    p95_minutes: float | None
    by_department: list[DepartmentWaitTime]
    scope_notice: str = "Operational wait-time metrics only."


class TestTurnaroundMetric(BaseModel):
    test_name: str
    sample_size: int
    average_minutes: float
    min_minutes: float
    max_minutes: float


class LabTurnaroundResponse(BaseModel):
    sample_size: int
    quarantined_count: int
    average_minutes: float | None
    min_minutes: float | None
    max_minutes: float | None
    by_test: list[TestTurnaroundMetric]
    scope_notice: str = "Operational laboratory turnaround metrics only."


class PopulationReportResponse(BaseModel):
    distinct_patient_refs: int
    departments: dict[str, int]
    appointment_status_counts: dict[str, int]
    lab_status_counts: dict[str, int]
    quarantined_records: int
    scope_notice: str = (
        "Synthetic population summary only; no diagnoses or treatment recommendations."
    )


def _percentile(values: list[float], pct: float) -> float:
    ordered = sorted(values)
    idx = max(0, min(len(ordered) - 1, math.ceil(pct * len(ordered)) - 1))
    return round(ordered[idx], 2)


class AnalyticsService:
    def __init__(
        self,
        raw_labs: list[dict[str, Any]],
        raw_appointments: list[dict[str, Any]],
    ) -> None:
        self._valid_labs, self._quarantined_labs = validate_lab_records(raw_labs)
        self._valid_apts, self._quarantined_apts = validate_appointment_records(
            raw_appointments
        )

    @classmethod
    def from_data_dir(cls, data_dir: Path = DEFAULT_DATA_DIR) -> "AnalyticsService":
        labs = json.loads((data_dir / "labs_sample.json").read_text(encoding="utf-8"))
        apts = json.loads(
            (data_dir / "appointments_sample.json").read_text(encoding="utf-8")
        )
        return cls(labs, apts)

    def appointment_utilization(
        self, department: str | None = None
    ) -> AppointmentUtilizationResponse:
        scoped = (
            [a for a in self._valid_apts if a.department.lower() == department.lower()]
            if department
            else self._valid_apts
        )

        grouped: dict[str, list[str]] = defaultdict(list)
        for apt in scoped:
            grouped[apt.department].append(apt.status)

        by_dept: list[DepartmentUtilization] = []
        for dept_name, statuses in sorted(grouped.items()):
            counts = Counter(statuses)
            total = len(statuses)
            active_used = counts["completed"] + counts["in_progress"] + counts["checked_in"]
            scheduled = counts["scheduled"]
            denominator = max(1, total - counts["cancelled"])
            by_dept.append(
                DepartmentUtilization(
                    department=dept_name,
                    total=total,
                    completed=counts["completed"],
                    scheduled=scheduled,
                    cancelled=counts["cancelled"],
                    waitlisted=counts["waitlisted"],
                    utilization_rate=round((active_used / denominator) * 100.0, 2),
                )
            )

        total_all = len(scoped)
        total_cancelled = sum(1 for a in scoped if a.status == "cancelled")
        total_used = sum(
            1 for a in scoped if a.status in {"completed", "in_progress", "checked_in"}
        )
        overall_rate = (
            round((total_used / max(1, total_all - total_cancelled)) * 100.0, 2)
            if total_all > 0
            else 0.0
        )

        return AppointmentUtilizationResponse(
            total_appointments=total_all,
            quarantined_count=len(self._quarantined_apts),
            utilization_rate=overall_rate,
            by_department=by_dept,
        )

    def wait_times(self, department: str | None = None) -> WaitTimeResponse:
        scoped = (
            [a for a in self._valid_apts if a.department.lower() == department.lower()]
            if department
            else self._valid_apts
        )
        grouped: dict[str, list[float]] = defaultdict(list)
        all_waits: list[float] = []

        for apt in scoped:
            if apt.check_in_at is not None and apt.seen_at is not None:
                minutes = round(
                    (apt.seen_at - apt.check_in_at).total_seconds() / 60.0, 2
                )
                grouped[apt.department].append(minutes)
                all_waits.append(minutes)

        by_dept = [
            DepartmentWaitTime(
                department=dept_name,
                sample_size=len(vals),
                average_minutes=round(sum(vals) / len(vals), 2),
                min_minutes=min(vals),
                max_minutes=max(vals),
                p95_minutes=_percentile(vals, 0.95),
            )
            for dept_name, vals in sorted(grouped.items())
        ]

        return WaitTimeResponse(
            sample_size=len(all_waits),
            average_minutes=(
                round(sum(all_waits) / len(all_waits), 2) if all_waits else None
            ),
            min_minutes=min(all_waits) if all_waits else None,
            max_minutes=max(all_waits) if all_waits else None,
            p95_minutes=_percentile(all_waits, 0.95) if all_waits else None,
            by_department=by_dept,
        )

    def lab_turnaround(self, test_name: str | None = None) -> LabTurnaroundResponse:
        scoped = (
            [l for l in self._valid_labs if l.test_name.lower() == test_name.lower()]
            if test_name
            else self._valid_labs
        )
        grouped: dict[str, list[float]] = defaultdict(list)
        all_minutes: list[float] = []

        for lab in scoped:
            if lab.resulted_at is not None:
                mins = round((lab.resulted_at - lab.ordered_at).total_seconds() / 60.0, 2)
                grouped[lab.test_name.lower()].append(mins)
                all_minutes.append(mins)

        by_test = [
            TestTurnaroundMetric(
                test_name=name,
                sample_size=len(vals),
                average_minutes=round(sum(vals) / len(vals), 2),
                min_minutes=min(vals),
                max_minutes=max(vals),
            )
            for name, vals in sorted(grouped.items())
        ]

        return LabTurnaroundResponse(
            sample_size=len(all_minutes),
            quarantined_count=len(self._quarantined_labs),
            average_minutes=(
                round(sum(all_minutes) / len(all_minutes), 2) if all_minutes else None
            ),
            min_minutes=min(all_minutes) if all_minutes else None,
            max_minutes=max(all_minutes) if all_minutes else None,
            by_test=by_test,
        )

    def population_report(self) -> PopulationReportResponse:
        distinct_patients = {lab.patient_ref for lab in self._valid_labs}
        dept_counts = Counter(apt.department for apt in self._valid_apts)
        apt_statuses = Counter(apt.status for apt in self._valid_apts)
        lab_statuses = Counter(lab.status for lab in self._valid_labs)

        return PopulationReportResponse(
            distinct_patient_refs=len(distinct_patients),
            departments=dict(dept_counts),
            appointment_status_counts=dict(apt_statuses),
            lab_status_counts=dict(lab_statuses),
            quarantined_records=len(self._quarantined_labs)
            + len(self._quarantined_apts),
        )
