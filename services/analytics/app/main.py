"""MediCore FastAPI operational analytics and grounded retrieval service."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time
from datetime import datetime, timezone
from uuid import uuid4

from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from app.config import Settings, get_settings
from app.services.analytics_service import (
    AnalyticsService,
    AppointmentUtilizationResponse,
    LabTurnaroundResponse,
    PopulationReportResponse,
    WaitTimeResponse,
)
from app.services.observability import (
    ServiceMetrics,
    SlidingWindowRateLimiter,
    emit_structured_log,
)
from app.services.retrieval_service import (
    DeterministicMockProvider,
    GenerationProvider,
    GroundedRetrievalService,
    InMemoryKnowledgeRetriever,
    RetrievalQueryRequest,
    RetrievalQueryResponse,
    Retriever,
    detect_prompt_injection,
)

SERVICE_NAME = "medicore-analytics"
SERVICE_VERSION = "1.0.0"
REQUEST_ID_HEADER = "X-Request-Id"

VALID_ROLES = {
    "patient",
    "receptionist",
    "doctor",
    "nurse",
    "lab_technician",
    "billing_officer",
    "admin",
}
ANALYTICS_ALLOWED_ROLES = {
    "receptionist",
    "doctor",
    "nurse",
    "lab_technician",
    "billing_officer",
    "admin",
}
POPULATION_ALLOWED_ROLES = {"doctor", "admin"}


class HealthResponse(BaseModel):
    status: str
    service: str
    timestamp: str


class ReadinessResponse(BaseModel):
    status: str
    service: str
    checks: dict[str, str]
    timestamp: str


class StatusResponse(BaseModel):
    service: str
    version: str
    environment: str
    request_id: str


class MetricsResponse(BaseModel):
    service: str
    metrics: dict[str, int | float]


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _b64url_decode(data: str) -> bytes:
    padding = "=" * ((4 - len(data) % 4) % 4)
    return base64.urlsafe_b64decode(data + padding)


def _verify_hs256_jwt(token: str, secret: str) -> dict | None:
    parts = token.split(".")
    if len(parts) != 3:
        return None
    header, body, provided_sig = parts
    signing_input = f"{header}.{body}".encode("utf-8")
    digest = hmac.new(secret.encode("utf-8"), signing_input, hashlib.sha256).digest()
    expected_sig = base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")
    if not hmac.compare_digest(provided_sig, expected_sig):
        return None
    try:
        payload = json.loads(_b64url_decode(body).decode("utf-8"))
    except (ValueError, json.JSONDecodeError):
        return None
    exp = payload.get("exp")
    if not isinstance(exp, (int, float)) or exp <= time.time():
        return None
    role = str(payload.get("role", "")).strip().lower()
    if role not in VALID_ROLES:
        return None
    return payload


def _build_require_role(settings: Settings):
    legacy_allowed = settings.allow_legacy_actor_headers and settings.app_env not in {
        "staging",
        "production",
    }

    def _require_role(
        authorization: str | None = Header(default=None),
        x_actor_role: str | None = Header(default=None),
    ) -> str:
        if authorization:
            if not authorization.startswith("Bearer "):
                raise HTTPException(
                    status_code=401,
                    detail={"code": "UNAUTHORIZED", "message": "Invalid authorization header."},
                )
            token = authorization[len("Bearer ") :].strip()
            payload = _verify_hs256_jwt(token, settings.jwt_access_secret)
            if not payload:
                raise HTTPException(
                    status_code=401,
                    detail={"code": "UNAUTHORIZED", "message": "Invalid or expired access token."},
                )
            return str(payload["role"]).strip().lower()

        if not legacy_allowed:
            raise HTTPException(
                status_code=401,
                detail={"code": "UNAUTHORIZED", "message": "Bearer access token is required."},
            )

        if not x_actor_role or x_actor_role.strip().lower() not in VALID_ROLES:
            raise HTTPException(
                status_code=401,
                detail={"code": "UNAUTHORIZED", "message": "Valid caller role is required."},
            )
        return x_actor_role.strip().lower()

    return _require_role


def create_app(
    settings: Settings | None = None,
    *,
    analytics_service: AnalyticsService | None = None,
    retriever: Retriever | None = None,
    generation_provider: GenerationProvider | None = None,
) -> FastAPI:
    active_settings = settings or get_settings()
    metrics = ServiceMetrics()
    rate_limiter = SlidingWindowRateLimiter(
        max_requests=active_settings.rate_limit_max_requests,
        window_seconds=active_settings.rate_limit_window_seconds,
    )
    active_analytics = analytics_service or AnalyticsService.from_data_dir()
    active_retriever = retriever or InMemoryKnowledgeRetriever.from_data_dir()
    active_provider = generation_provider or DeterministicMockProvider(
        model_name=active_settings.ai_model
    )
    retrieval_service = GroundedRetrievalService(
        settings=active_settings,
        retriever=active_retriever,
        provider=active_provider,
    )

    app = FastAPI(
        title="MediCore Analytics Service",
        version=SERVICE_VERSION,
        description="Operational reporting and grounded retrieval service for synthetic hospital data.",
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=active_settings.cors_origins_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    require_role = _build_require_role(active_settings)

    def get_analytics() -> AnalyticsService:
        return active_analytics

    def get_retrieval() -> GroundedRetrievalService:
        return retrieval_service

    @app.middleware("http")
    async def attach_request_id_and_metrics(request: Request, call_next) -> Response:
        incoming = request.headers.get(REQUEST_ID_HEADER, "").strip()
        request_id = incoming if 0 < len(incoming) <= 128 else str(uuid4())
        request.state.request_id = request_id
        start = time.perf_counter()
        response: Response = await call_next(request)
        latency_ms = round((time.perf_counter() - start) * 1000.0, 2)
        response.headers[REQUEST_ID_HEADER] = request_id
        metrics.record_request(latency_ms, error=response.status_code >= 500)
        emit_structured_log(
            "http_request",
            request_id=request_id,
            method=request.method,
            path=request.url.path,
            status_code=response.status_code,
            latency_ms=latency_ms,
        )
        return response

    @app.get("/health", response_model=HealthResponse, tags=["system"])
    async def health() -> HealthResponse:
        return HealthResponse(
            status="ok",
            service=SERVICE_NAME,
            timestamp=_utc_now_iso(),
        )

    @app.get("/ready", response_model=ReadinessResponse, tags=["system"])
    async def ready() -> ReadinessResponse:
        return ReadinessResponse(
            status="ready",
            service=SERVICE_NAME,
            checks={
                "process": "ok",
                "analytics_store": "ok",
                "retriever": "ok",
            },
            timestamp=_utc_now_iso(),
        )

    @app.get("/api/v1/status", response_model=StatusResponse, tags=["system"])
    async def status(request: Request) -> StatusResponse:
        return StatusResponse(
            service=SERVICE_NAME,
            version=SERVICE_VERSION,
            environment=active_settings.app_env,
            request_id=request.state.request_id,
        )

    @app.get("/api/v1/metrics", response_model=MetricsResponse, tags=["system"])
    async def get_metrics() -> MetricsResponse:
        return MetricsResponse(service=SERVICE_NAME, metrics=metrics.snapshot())

    @app.get(
        "/api/v1/analytics/appointments/utilization",
        response_model=AppointmentUtilizationResponse,
        tags=["analytics"],
    )
    async def appointment_utilization(
        department: str | None = Query(default=None, max_length=64),
        role: str = Depends(require_role),
        service: AnalyticsService = Depends(get_analytics),
    ) -> AppointmentUtilizationResponse:
        if role not in ANALYTICS_ALLOWED_ROLES:
            raise HTTPException(
                status_code=403,
                detail={"code": "FORBIDDEN", "message": "Role cannot view operational utilization."},
            )
        return service.appointment_utilization(department=department)

    @app.get(
        "/api/v1/analytics/appointments/wait-times",
        response_model=WaitTimeResponse,
        tags=["analytics"],
    )
    async def appointment_wait_times(
        department: str | None = Query(default=None, max_length=64),
        role: str = Depends(require_role),
        service: AnalyticsService = Depends(get_analytics),
    ) -> WaitTimeResponse:
        if role not in ANALYTICS_ALLOWED_ROLES:
            raise HTTPException(
                status_code=403,
                detail={"code": "FORBIDDEN", "message": "Role cannot view wait-time metrics."},
            )
        return service.wait_times(department=department)

    @app.get(
        "/api/v1/analytics/labs/turnaround",
        response_model=LabTurnaroundResponse,
        tags=["analytics"],
    )
    async def lab_turnaround(
        test_name: str | None = Query(default=None, max_length=64),
        role: str = Depends(require_role),
        service: AnalyticsService = Depends(get_analytics),
    ) -> LabTurnaroundResponse:
        if role not in {"doctor", "nurse", "lab_technician", "admin"}:
            raise HTTPException(
                status_code=403,
                detail={"code": "FORBIDDEN", "message": "Role cannot view laboratory metrics."},
            )
        return service.lab_turnaround(test_name=test_name)

    @app.get(
        "/api/v1/analytics/population",
        response_model=PopulationReportResponse,
        tags=["analytics"],
    )
    async def population_report(
        role: str = Depends(require_role),
        service: AnalyticsService = Depends(get_analytics),
    ) -> PopulationReportResponse:
        if role not in POPULATION_ALLOWED_ROLES:
            raise HTTPException(
                status_code=403,
                detail={"code": "FORBIDDEN", "message": "Role cannot view population reports."},
            )
        return service.population_report()

    @app.post(
        "/api/v1/retrieval/query",
        response_model=RetrievalQueryResponse,
        tags=["retrieval"],
    )
    async def retrieval_query(
        body: RetrievalQueryRequest,
        request: Request,
        role: str = Depends(require_role),
        x_actor_id: str | None = Header(default=None),
        service: GroundedRetrievalService = Depends(get_retrieval),
    ) -> RetrievalQueryResponse:
        actor_key = f"{body.tenant_id}:{x_actor_id or role}"
        if not rate_limiter.allow(actor_key):
            metrics.rate_limited_count += 1
            raise HTTPException(
                status_code=429,
                detail={"code": "RATE_LIMITED", "message": "Too many retrieval requests."},
            )

        if detect_prompt_injection(body.query):
            raise HTTPException(
                status_code=400,
                detail={
                    "code": "AI_POLICY_VIOLATION",
                    "message": "Query was blocked by safety policies.",
                },
            )

        result = await service.answer(request=body, caller_role=role)
        metrics.record_retrieval(
            prompt_tokens=result.usage.prompt_tokens,
            completion_tokens=result.usage.completion_tokens,
            fallback_used=result.fallback_used,
        )
        emit_structured_log(
            "retrieval_query",
            request_id=request.state.request_id,
            grounding_status=result.grounding_status,
            model=result.model,
            fallback_used=result.fallback_used,
            latency_ms=result.latency_ms,
            prompt_tokens=result.usage.prompt_tokens,
            completion_tokens=result.usage.completion_tokens,
        )
        return result

    return app


app = create_app()
