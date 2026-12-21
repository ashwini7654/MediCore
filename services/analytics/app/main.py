from datetime import datetime, timezone
from uuid import uuid4

from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from app.config import Settings, get_settings

SERVICE_NAME = "medicore-analytics"
SERVICE_VERSION = "1.0.0"
REQUEST_ID_HEADER = "X-Request-Id"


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


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def create_app(settings: Settings | None = None) -> FastAPI:
    active_settings = settings or get_settings()

    app = FastAPI(
        title="MediCore Analytics Service",
        version=SERVICE_VERSION,
        description="Operational reporting and synthetic clinical data processing service.",
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=active_settings.cors_origins_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.middleware("http")
    async def attach_request_id(request: Request, call_next) -> Response:
        incoming = request.headers.get(REQUEST_ID_HEADER, "").strip()
        request_id = incoming if 0 < len(incoming) <= 128 else str(uuid4())
        request.state.request_id = request_id
        response: Response = await call_next(request)
        response.headers[REQUEST_ID_HEADER] = request_id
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
            checks={"process": "ok"},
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

    return app


app = create_app()
