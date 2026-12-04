"""MongoDB connection (PyMongo's asynchronous client).

One client is created when the app starts (see the lifespan in main.py) and shared by all
requests; creating a client per request would be slow. Collections used:

    users            accounts (email, username, Argon2 hash, role)
    refresh_tokens   SHA-256 hashes of refresh tokens (auto-deleted when expired)
    predictions      every prediction: user, input, output, timestamp  (the CRUD collection)
    metrics          evaluation results with model version and timestamp
    logs             request and event log (admins can read all of it)
    dataset_records  validated raw image records from pipeline stage 1
    pipeline_runs    before/after summaries of each pipeline stage
    jobs             background jobs (pipeline runs, fine-tuning) and their progress
    model_versions   fine-tuned models created from the admin page
"""
from __future__ import annotations

from pymongo import ASCENDING, DESCENDING, AsyncMongoClient
from pymongo.asynchronous.database import AsyncDatabase

from .core.config import get_settings

_client: AsyncMongoClient | None = None


async def connect() -> AsyncDatabase:
    global _client
    s = get_settings()
    _client = AsyncMongoClient(s.mongodb_uri, serverSelectionTimeoutMS=5000, tz_aware=True)
    db = _client[s.mongodb_db]
    await db.command("ping")  # fail fast if MongoDB is not running
    await create_indexes(db)
    return db


async def close() -> None:
    global _client
    if _client is not None:
        await _client.close()
        _client = None


def get_db() -> AsyncDatabase:
    """The database handle used by routers (FastAPI dependency)."""
    if _client is None:
        raise RuntimeError("Database not connected")
    return _client[get_settings().mongodb_db]


async def create_indexes(db: AsyncDatabase) -> None:
    # unique indexes are what really guarantees "one account per email / username"
    await db.users.create_index("email", unique=True)
    await db.users.create_index("username", unique=True)
    await db.refresh_tokens.create_index("token_hash", unique=True)
    # TTL index: MongoDB deletes the document automatically once expires_at has passed
    await db.refresh_tokens.create_index("expires_at", expireAfterSeconds=0)
    await db.predictions.create_index([("user_id", ASCENDING), ("created_at", DESCENDING)])
    await db.metrics.create_index([("model_key", ASCENDING), ("split", ASCENDING),
                                   ("created_at", DESCENDING)])
    await db.logs.create_index([("ts", DESCENDING)])
    await db.dataset_records.create_index([("dataset_version", ASCENDING), ("stem", ASCENDING)],
                                          unique=True)
    await db.pipeline_runs.create_index([("created_at", DESCENDING)])
    await db.jobs.create_index([("created_at", DESCENDING)])
