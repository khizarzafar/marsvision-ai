"""Application settings, read from environment variables (or the `.env` file).

Secrets such as JWT_SECRET live only in `.env`, which Git ignores; `.env.example` shows
which variables exist. pydantic-settings validates the types when the app starts, so a
missing secret stops the app immediately instead of failing later.
"""
from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[2]  # .../backend


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BACKEND_DIR / ".env", env_file_encoding="utf-8",
                                      extra="ignore")

    # --- database ---
    mongodb_uri: str = "mongodb://127.0.0.1:27017"
    mongodb_db: str = "marsvision"

    # --- security ---
    jwt_secret: str = Field(min_length=32)        # required: no default on purpose
    jwt_algorithm: str = "HS256"
    access_token_minutes: int = Field(default=15, ge=1, le=60)
    refresh_token_days: int = Field(default=7, ge=1, le=30)
    cookie_secure: bool = False                   # True when served over HTTPS
    frontend_origin: str = "http://localhost:3000"  # the only origin CORS allows

    # --- model ---
    model_dir: Path = BACKEND_DIR / "models"
    default_model: str = "segformer_b0_wce_dice"
    # Comma-separated checkpoint names to load; empty = every .pt file in model_dir. A small
    # host (512 MB RAM) sets this to just the default model so it does not run out of memory.
    model_keys: str = ""
    torch_threads: int = 4
    max_upload_mb: int = 10

    # --- data / files ---
    data_dir: Path = BACKEND_DIR / "data"
    artifacts_dir: Path = BACKEND_DIR / "artifacts"
    storage_dir: Path = BACKEND_DIR / "storage"
    logs_dir: Path = BACKEND_DIR / "logs"
    samples_dir: Path = BACKEND_DIR / "samples"

    # Set to False in tests to skip loading the PyTorch models (faster).
    load_models: bool = True


@lru_cache
def get_settings() -> Settings:
    return Settings()
