from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app


def make_client() -> TestClient:
    app = create_app(Settings(app_env="test"))
    return TestClient(app)


def test_health_endpoint_returns_ok_and_request_id() -> None:
    client = make_client()
    response = client.get("/health")

    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "ok"
    assert payload["service"] == "medicore-analytics"
    assert "timestamp" in payload
    assert response.headers.get("X-Request-Id")


def test_ready_endpoint_returns_ready() -> None:
    client = make_client()
    response = client.get("/ready")

    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "ready"
    assert payload["checks"] == {
        "process": "ok",
        "analytics_store": "ok",
        "retriever": "ok",
    }


def test_status_endpoint_propagates_request_id() -> None:
    client = make_client()
    custom_id = "req-analytics-smoke-123"
    response = client.get("/api/v1/status", headers={"X-Request-Id": custom_id})

    assert response.status_code == 200
    payload = response.json()
    assert payload["service"] == "medicore-analytics"
    assert payload["version"] == "1.0.0"
    assert payload["environment"] == "test"
    assert payload["request_id"] == custom_id
    assert response.headers.get("X-Request-Id") == custom_id


def test_unknown_route_returns_404() -> None:
    client = make_client()
    response = client.get("/api/v1/nonexistent")

    assert response.status_code == 404
