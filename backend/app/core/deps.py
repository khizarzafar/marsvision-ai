"""FastAPI dependencies for authentication and role-based access control (RBAC).

A route becomes protected simply by asking for one of these in its parameters, e.g.

    async def predict(user: CurrentUser): ...      # any logged-in user, else 401
    async def list_users(admin: AdminUser): ...     # admins only, else 403

FastAPI runs the dependency before the route ("dependency injection"). If it raises, the
route never runs.
"""
from __future__ import annotations

from typing import Annotated

import jwt
from bson import ObjectId
from bson.errors import InvalidId
from fastapi import Depends, Request
from fastapi.security import OAuth2PasswordBearer
from pymongo.asynchronous.database import AsyncDatabase

from ..db import get_db
from ..errors import Forbidden, NotAuthenticated, Unprocessable
from .security import decode_access_token

# Reads "Authorization: Bearer <token>". tokenUrl tells the /docs page where to log in.
# auto_error=False lets us raise our own 401 in the common JSON error format.
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="token", auto_error=False)

Db = Annotated[AsyncDatabase, Depends(get_db)]


async def get_current_user(request: Request, db: Db,
                           token: Annotated[str | None, Depends(oauth2_scheme)]) -> dict:
    """Decode and verify the JWT, then load the user from MongoDB.

    401 if the token is missing, has a bad signature, is expired, or the user no longer
    exists / is disabled. The role is read from the database (not only from the token), so
    a user demoted by an admin loses admin rights immediately.
    """
    if not token:
        raise NotAuthenticated("Not authenticated")
    try:
        claims = decode_access_token(token)
    except jwt.ExpiredSignatureError:
        raise NotAuthenticated("Your session expired. Log in again.")
    except jwt.PyJWTError:
        raise NotAuthenticated("Invalid token")
    try:
        user = await db.users.find_one({"_id": ObjectId(claims["sub"])})
    except InvalidId:
        raise NotAuthenticated("Invalid token")
    if user is None or not user.get("is_active", True):
        raise NotAuthenticated("Invalid token")
    request.state.user_id = str(user["_id"])  # picked up by the request logger
    return user


CurrentUser = Annotated[dict, Depends(get_current_user)]


def require_role(*roles: str):
    """Dependency factory: allow only users whose role is in `roles`, else 403."""

    async def checker(user: CurrentUser) -> dict:
        if user.get("role") not in roles:
            raise Forbidden("You don't have permission to do this")
        return user

    return checker


AdminUser = Annotated[dict, Depends(require_role("admin"))]


def parse_object_id(value: str, what: str = "id") -> ObjectId:
    """Turn a path parameter into a MongoDB ObjectId (422 if it is not one)."""
    try:
        return ObjectId(value)
    except (InvalidId, TypeError):
        raise Unprocessable(f"Invalid {what}")
