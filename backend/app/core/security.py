"""Password hashing and JSON Web Tokens.

* Passwords are hashed with Argon2 (winner of the Password Hashing Competition). Every hash
  has its own random salt built in, so two users with the same password get different
  hashes. The plain password is never stored, logged or returned.
* An access token is a signed JWT that lives 15 minutes. It carries the user id (`sub`),
  role and expiry (`exp`). Anyone can read a JWT, but only the server (which knows
  JWT_SECRET) can create a valid signature, so a changed token is rejected.
* A refresh token is a long random string kept in an httpOnly cookie (JavaScript cannot
  read it). Only its SHA-256 hash is stored in MongoDB, so a database leak does not leak
  usable tokens.
"""
from __future__ import annotations

import hashlib
import secrets
import uuid
from datetime import datetime, timedelta, timezone

import jwt
from pwdlib import PasswordHash

from .config import get_settings

password_hasher = PasswordHash.recommended()  # Argon2id with safe default parameters

# A hash of a random password. When someone logs in with an unknown username we still
# verify against this, so the response time does not reveal whether the user exists.
_DUMMY_HASH = password_hasher.hash(secrets.token_urlsafe(16))


def hash_password(plain: str) -> str:
    return password_hasher.hash(plain)


def verify_password(plain: str, hashed: str | None) -> bool:
    if not hashed:
        password_hasher.verify(plain, _DUMMY_HASH)
        return False
    try:
        return password_hasher.verify(plain, hashed)
    except Exception:  # malformed hash
        return False


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def create_access_token(user_id: str, role: str, username: str) -> tuple[str, int]:
    """Return (signed JWT, lifetime in seconds)."""
    s = get_settings()
    now = utcnow()
    lifetime = timedelta(minutes=s.access_token_minutes)
    claims = {
        "sub": user_id,          # who the token belongs to
        "role": role,            # "user" or "admin"
        "username": username,
        "type": "access",
        "iat": now,              # issued at
        "exp": now + lifetime,   # expiry: PyJWT rejects the token after this time
        "jti": uuid.uuid4().hex,  # unique token id
    }
    token = jwt.encode(claims, s.jwt_secret, algorithm=s.jwt_algorithm)
    return token, int(lifetime.total_seconds())


def decode_access_token(token: str) -> dict:
    """Verify signature and expiry. Raises jwt.PyJWTError if anything is wrong."""
    s = get_settings()
    claims = jwt.decode(token, s.jwt_secret, algorithms=[s.jwt_algorithm],
                        options={"require": ["exp", "sub", "iat"]})
    if claims.get("type") != "access":
        raise jwt.InvalidTokenError("Not an access token")
    return claims


def new_refresh_token() -> tuple[str, str, datetime]:
    """Return (token for the cookie, its SHA-256 hash for the database, expiry time)."""
    token = secrets.token_urlsafe(48)
    expires = utcnow() + timedelta(days=get_settings().refresh_token_days)
    return token, hash_refresh_token(token), expires


def hash_refresh_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()
