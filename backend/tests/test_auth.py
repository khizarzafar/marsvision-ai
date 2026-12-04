"""Registration, password hashing, OAuth2 login, JWT checks, refresh tokens (Tier C)."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

import jwt

from app.core.config import get_settings

from .conftest import PASSWORD, login, register


def test_register_returns_user_without_password(client, sync_db):
    r = register(client, "bob")
    assert r.status_code == 201
    body = r.json()
    assert body["username"] == "bob" and body["role"] == "user"
    assert "password" not in str(body).lower()          # never returned
    stored = sync_db.users.find_one({"username": "bob"})
    assert stored["password_hash"].startswith("$argon2")  # salted Argon2 hash
    assert PASSWORD not in str(stored)                    # plain text never stored


def test_same_password_gives_different_hashes(client, sync_db):
    register(client, "carol")
    register(client, "dave")
    a = sync_db.users.find_one({"username": "carol"})["password_hash"]
    b = sync_db.users.find_one({"username": "dave"})["password_hash"]
    assert a != b  # the random salt differs


def test_register_rejects_duplicates_and_bad_input(client):
    register(client, "erin")
    assert register(client, "erin", email="other@example.com").status_code == 409
    assert register(client, "erin2", email="erin@example.com").status_code == 409
    assert register(client, "Erin ", email="x@example.com").status_code == 409  # normalised
    weak = register(client, "frank", password="password")
    assert weak.status_code == 422
    assert "uppercase" in weak.json()["error"]["message"]
    bad_email = client.post("/auth/register", json={"username": "gina", "email": "not-an-email",
                                                     "password": PASSWORD})
    assert bad_email.status_code == 422
    assert register(client, "a b!").status_code == 422
    assert register(client, "hank", password="Hank#hank1").status_code == 422  # contains username


def test_login_with_username_or_email(client):
    register(client, "ivy")
    for name in ("ivy", "IVY", "ivy@example.com"):
        r = login(client, name)
        assert r.status_code == 200
        body = r.json()
        assert body["token_type"] == "bearer"
        assert body["expires_in"] == get_settings().access_token_minutes * 60


def test_failed_login_message_is_generic(client):
    register(client, "jack")
    wrong_pw = login(client, "jack", "Wrong#pass1")
    no_user = login(client, "nobody_here", "Wrong#pass1")
    assert wrong_pw.status_code == no_user.status_code == 401
    assert wrong_pw.json() == no_user.json()  # can't tell which part was wrong
    assert wrong_pw.headers["www-authenticate"] == "Bearer"


def test_token_contains_id_role_and_short_expiry(client):
    register(client, "kate")
    token = login(client, "kate").json()["access_token"]
    claims = jwt.decode(token, options={"verify_signature": False})
    assert {"sub", "role", "exp", "iat"} <= claims.keys()
    assert claims["role"] == "user"
    assert 14 * 60 <= claims["exp"] - claims["iat"] <= 30 * 60


def test_protected_route_rejects_missing_bad_and_expired_tokens(client, sync_db):
    assert client.get("/auth/me").status_code == 401
    assert client.get("/auth/me", headers={"Authorization": "Bearer abc.def.ghi"}).status_code == 401
    register(client, "liam")
    token = login(client, "liam").json()["access_token"]
    tampered = token[:-4] + ("AAAA" if not token.endswith("AAAA") else "BBBB")
    assert client.get("/auth/me", headers={"Authorization": f"Bearer {tampered}"}).status_code == 401
    user = sync_db.users.find_one({"username": "liam"})
    past = datetime.now(timezone.utc) - timedelta(minutes=1)
    s = get_settings()
    expired = jwt.encode({"sub": str(user["_id"]), "role": "user", "type": "access",
                          "iat": past - timedelta(minutes=15), "exp": past}, s.jwt_secret,
                         algorithm=s.jwt_algorithm)
    r = client.get("/auth/me", headers={"Authorization": f"Bearer {expired}"})
    assert r.status_code == 401 and "expired" in r.json()["error"]["message"]
    other_secret = jwt.encode({"sub": str(user["_id"]), "role": "admin", "type": "access",
                               "iat": datetime.now(timezone.utc),
                               "exp": datetime.now(timezone.utc) + timedelta(minutes=5)},
                              "a-different-secret-that-is-long-enough-123", algorithm="HS256")
    assert client.get("/auth/me", headers={"Authorization": f"Bearer {other_secret}"}).status_code == 401
    ok = client.get("/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert ok.status_code == 200 and ok.json()["username"] == "liam"


def test_refresh_token_rotation_and_logout(client):
    register(client, "mia")
    r = login(client, "mia")
    old_cookie = r.cookies.get("mv_refresh") or client.cookies.get("mv_refresh")
    assert old_cookie
    refreshed = client.post("/auth/refresh")
    assert refreshed.status_code == 200 and refreshed.json()["user"]["username"] == "mia"
    # the old refresh token was used up (rotation): sending it again fails
    new_cookie = client.cookies.get("mv_refresh")
    assert new_cookie and new_cookie != old_cookie
    client.cookies.clear()
    client.cookies.set("mv_refresh", old_cookie)
    assert client.post("/auth/refresh").status_code == 401
    client.cookies.clear()
    login(client, "mia")
    assert client.post("/auth/logout").status_code == 204
    assert client.post("/auth/refresh").status_code == 401


def test_disabled_user_cannot_log_in(client, sync_db):
    register(client, "noah")
    sync_db.users.update_one({"username": "noah"}, {"$set": {"is_active": False}})
    assert login(client, "noah").status_code == 401
