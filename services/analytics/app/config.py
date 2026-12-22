from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime configuration for the MediCore analytics and retrieval service."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_env: str = "local"
    analytics_host: str = "0.0.0.0"
    analytics_port: int = 8000
    analytics_log_level: str = "info"
    analytics_cors_origins: str = "http://localhost:3000,http://localhost:4000"

    jwt_access_secret: str = "local-dev-access-secret-change-me"
    allow_legacy_actor_headers: bool = True

    ai_enabled: bool = True
    ai_provider: str = "mock"
    ai_model: str = "medicore-mock-v1"
    ai_fallback_model: str = "extractive-evidence-v1"
    ai_timeout_seconds: float = 5.0
    ai_max_retries: int = 2
    ai_max_concurrency: int = 4

    rate_limit_max_requests: int = 30
    rate_limit_window_seconds: int = 60

    @property
    def cors_origins_list(self) -> list[str]:
        return [
            origin.strip()
            for origin in self.analytics_cors_origins.split(",")
            if origin.strip()
        ]


@lru_cache
def get_settings() -> Settings:
    return Settings()
