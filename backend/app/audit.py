"""Write application events (logins, predictions, admin actions) to the `logs` collection.

Request lines are logged by the middleware in main.py; this helper is for meaningful events.
Never pass passwords or tokens in `details`.
"""
from __future__ import annotations

import logging

from pymongo.asynchronous.database import AsyncDatabase

from .core.security import utcnow

log = logging.getLogger("marsvision")


async def log_event(db: AsyncDatabase, event: str, *, level: str = "info",
                    user_id: str | None = None, username: str | None = None,
                    details: dict | None = None) -> None:
    doc = {"ts": utcnow(), "type": "event", "level": level, "event": event,
           "user_id": user_id, "username": username, "details": details or {}}
    try:
        await db.logs.insert_one(doc)
    except Exception:  # logging must never break the request itself
        log.exception("Could not write log event %s", event)
    log.log(logging.WARNING if level == "warning" else logging.INFO, "%s user=%s %s",
            event, username or user_id, details or "")
