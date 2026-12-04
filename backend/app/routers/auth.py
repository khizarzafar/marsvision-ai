"""Registration, OAuth2 login, refresh tokens and "who am I".

POST /auth/register   create an account (role "user")
POST /token           OAuth2 password flow -> short-lived access token (+ refresh cookie)
POST /auth/refresh    swap the refresh cookie for a new access token (and a new cookie)
POST /auth/logout     revoke the refresh token and clear the cookie
GET  /auth/me         the logged-in user
"""
from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Cookie, Depends, Request, Response, status
from fastapi.security import OAuth2PasswordRequestForm
from pymongo.errors import DuplicateKeyError

from ..audit import log_event
from ..core.config import get_settings
from ..core.deps import CurrentUser, Db
from ..core.security import (create_access_token, hash_password, hash_refresh_token,
                             new_refresh_token, utcnow, verify_password)
from ..errors import Conflict, NotAuthenticated
from ..schemas.auth import RegisterRequest, TokenResponse, UserOut

router = APIRouter(tags=["auth"])

REFRESH_COOKIE = "mv_refresh"
LOGIN_FAILED = "Incorrect username or password"  # same message whatever was wrong


@router.post("/auth/register", response_model=UserOut, status_code=status.HTTP_201_CREATED)
async def register(body: RegisterRequest, db: Db):
    """Create an account. The password is hashed with Argon2 before it is saved."""
    if await db.users.find_one({"email": body.email}):
        raise Conflict("An account with this email already exists")
    if await db.users.find_one({"username": body.username}):
        raise Conflict("This username is taken")
    doc = {"email": body.email, "username": body.username,
           "password_hash": hash_password(body.password),  # never the plain password
           "role": "user", "is_active": True, "created_at": utcnow(), "last_login": None}
    try:
        result = await db.users.insert_one(doc)
    except DuplicateKeyError:  # two sign-ups at the same moment: the unique index decides
        raise Conflict("An account with this email or username already exists")
    doc["_id"] = result.inserted_id
    await log_event(db, "user_registered", user_id=str(doc["_id"]), username=doc["username"])
    return UserOut.from_doc(doc)


async def _issue_tokens(db, user: dict, response: Response, request: Request) -> TokenResponse:
    access, lifetime = create_access_token(str(user["_id"]), user["role"], user["username"])
    refresh, refresh_hash, expires = new_refresh_token()
    await db.refresh_tokens.insert_one({
        "token_hash": refresh_hash, "user_id": user["_id"], "expires_at": expires,
        "created_at": utcnow(), "user_agent": request.headers.get("user-agent", "")[:200]})
    s = get_settings()
    response.set_cookie(REFRESH_COOKIE, refresh, httponly=True, secure=s.cookie_secure,
                        samesite="lax", path="/", max_age=s.refresh_token_days * 86400)
    return TokenResponse(access_token=access, expires_in=lifetime, user=UserOut.from_doc(user))


@router.post("/token", response_model=TokenResponse)
async def login(form: Annotated[OAuth2PasswordRequestForm, Depends()], request: Request,
                response: Response, db: Db):
    """OAuth2 password flow. `username` may be the username or the email address.

    Every failure (unknown user, wrong password, disabled account) gives the same generic
    message, so an attacker cannot find out which accounts exist.
    """
    login_name = form.username.strip().lower()
    user = await db.users.find_one({"$or": [{"username": login_name}, {"email": login_name}]})
    password_ok = verify_password(form.password, user["password_hash"] if user else None)
    if not user or not password_ok or not user.get("is_active", True):
        await log_event(db, "login_failed", level="warning", details={"login": login_name[:60]})
        raise NotAuthenticated(LOGIN_FAILED)
    await db.users.update_one({"_id": user["_id"]}, {"$set": {"last_login": utcnow()}})
    await log_event(db, "login", user_id=str(user["_id"]), username=user["username"])
    return await _issue_tokens(db, user, response, request)


@router.post("/auth/refresh", response_model=TokenResponse)
async def refresh(request: Request, response: Response, db: Db,
                  mv_refresh: Annotated[str | None, Cookie()] = None):
    """Rotate the refresh token: the old one is deleted, a new one is issued."""
    if not mv_refresh:
        raise NotAuthenticated("Not authenticated")
    stored = await db.refresh_tokens.find_one_and_delete(
        {"token_hash": hash_refresh_token(mv_refresh)})
    if stored is None or stored["expires_at"] < utcnow():
        response.delete_cookie(REFRESH_COOKIE, path="/")
        raise NotAuthenticated("Your session expired. Log in again.")
    user = await db.users.find_one({"_id": stored["user_id"]})
    if user is None or not user.get("is_active", True):
        raise NotAuthenticated("Your session expired. Log in again.")
    return await _issue_tokens(db, user, response, request)


@router.post("/auth/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(response: Response, db: Db, mv_refresh: Annotated[str | None, Cookie()] = None):
    if mv_refresh:
        await db.refresh_tokens.delete_one({"token_hash": hash_refresh_token(mv_refresh)})
    response.delete_cookie(REFRESH_COOKIE, path="/")
    response.status_code = status.HTTP_204_NO_CONTENT
    return response


@router.get("/auth/me", response_model=UserOut)
async def me(user: CurrentUser):
    return UserOut.from_doc(user)
