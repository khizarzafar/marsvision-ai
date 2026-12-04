"""Shared test setup.

The tests use a separate database (marsvision_test) that is emptied at the start, so they
never touch real data. MongoDB must be running locally.
"""
from __future__ import annotations

import io
import os
import sys
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))
os.environ["MONGODB_DB"] = "marsvision_test"
os.environ.setdefault("JWT_SECRET", "test-secret-" + "x" * 40)

from fastapi.testclient import TestClient  # noqa: E402
from pymongo import MongoClient  # noqa: E402

from app.core.config import get_settings  # noqa: E402

PASSWORD = "Rover#2026ok"


@pytest.fixture(scope="session")
def sync_db():
    s = get_settings()
    client = MongoClient(s.mongodb_uri, tz_aware=True)
    client.drop_database(s.mongodb_db)
    yield client[s.mongodb_db]
    client.drop_database(s.mongodb_db)


@pytest.fixture(scope="session")
def client(sync_db, tmp_path_factory):
    s = get_settings()
    s.storage_dir = tmp_path_factory.mktemp("storage")  # prediction files go to a temp folder
    from app.main import app
    with TestClient(app) as c:  # "with" runs the lifespan: DB connect + model loading
        yield c


def register(client, username: str, email: str | None = None, password: str = PASSWORD):
    return client.post("/auth/register", json={"username": username,
                                               "email": email or f"{username}@example.com",
                                               "password": password})


def login(client, username: str, password: str = PASSWORD):
    return client.post("/token", data={"username": username, "password": password})


def auth_header(client, username: str) -> dict:
    r = login(client, username)
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(scope="session")
def user_headers(client):
    register(client, "alice")
    return auth_header(client, "alice")


@pytest.fixture(scope="session")
def admin_headers(client, sync_db):
    register(client, "root_admin")
    sync_db.users.update_one({"username": "root_admin"}, {"$set": {"role": "admin"}})
    return auth_header(client, "root_admin")


def fake_photo(size: int = 300, fmt: str = "PNG") -> bytes:
    """A synthetic grayscale 'terrain' photo: smooth gradient + noise."""
    rng = np.random.default_rng(0)
    y = np.linspace(60, 200, size)[:, None]
    img = np.clip(y + rng.normal(0, 25, (size, size)), 0, 255).astype(np.uint8)
    buf = io.BytesIO()
    Image.fromarray(img).save(buf, fmt)
    return buf.getvalue()
