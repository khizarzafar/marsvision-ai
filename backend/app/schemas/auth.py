"""Request/response models for registration, login and users."""
from __future__ import annotations

import re
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, EmailStr, Field, field_validator, model_validator

USERNAME_RE = re.compile(r"^[a-z0-9_]{3,30}$")
Role = Literal["user", "admin"]


def check_password_strength(password: str) -> str:
    """Password rules (the frontend checks the same rules before sending)."""
    problems = []
    if len(password) < 8:
        problems.append("at least 8 characters")
    if not re.search(r"[a-z]", password):
        problems.append("a lowercase letter")
    if not re.search(r"[A-Z]", password):
        problems.append("an uppercase letter")
    if not re.search(r"\d", password):
        problems.append("a number")
    if not re.search(r"[^A-Za-z0-9]", password):
        problems.append("a symbol")
    if problems:
        raise ValueError("Password needs " + ", ".join(problems))
    return password


class RegisterRequest(BaseModel):
    email: EmailStr
    username: str = Field(min_length=3, max_length=30)
    password: str = Field(min_length=8, max_length=128)

    # Normalise before checking: "  Khizar " and "khizar" are the same username.
    @field_validator("username", mode="before")
    @classmethod
    def normalise_username(cls, v):
        return v.strip().lower() if isinstance(v, str) else v

    @field_validator("email", mode="before")
    @classmethod
    def normalise_email(cls, v):
        return v.strip().lower() if isinstance(v, str) else v

    @field_validator("username")
    @classmethod
    def username_chars(cls, v: str) -> str:
        if not USERNAME_RE.match(v):
            raise ValueError("Use 3–30 lowercase letters, numbers or _")
        return v

    @field_validator("password")
    @classmethod
    def strong_password(cls, v: str) -> str:
        return check_password_strength(v)

    @model_validator(mode="after")
    def password_not_username(self):
        if self.username in self.password.lower():
            raise ValueError("Password must not contain your username")
        return self


class UserOut(BaseModel):
    """What the API returns about a user. Note: no password hash, ever."""

    id: str
    email: EmailStr
    username: str
    role: Role
    is_active: bool = True
    created_at: datetime
    last_login: datetime | None = None
    prediction_count: int | None = None

    @classmethod
    def from_doc(cls, doc: dict, **extra) -> "UserOut":
        return cls(id=str(doc["_id"]), email=doc["email"], username=doc["username"],
                   role=doc["role"], is_active=doc.get("is_active", True),
                   created_at=doc["created_at"], last_login=doc.get("last_login"), **extra)


class TokenResponse(BaseModel):
    """OAuth2 token response (the field names are fixed by the OAuth2 standard)."""

    access_token: str
    token_type: Literal["bearer"] = "bearer"
    expires_in: int  # seconds
    user: UserOut


class UserUpdate(BaseModel):
    """Admin: change a user's role or disable the account (PATCH: all fields optional)."""

    role: Role | None = None
    is_active: bool | None = None
