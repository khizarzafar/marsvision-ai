"""Route protection (401), role-based access (403), CORS and error format."""
from __future__ import annotations

import pytest

from .conftest import fake_photo


@pytest.mark.parametrize("method,path", [
    ("post", "/predict"), ("post", "/predict/sample"), ("post", "/predict/compare"),
    ("get", "/metrics"), ("get", "/metrics/summary"), ("get", "/predictions"),
    ("get", "/predictions/000000000000000000000000"), ("get", "/models"),
    ("get", "/admin/users"), ("get", "/admin/logs"),
])
def test_ai_and_metrics_routes_need_login(client, method, path):
    r = getattr(client, method)(path)
    assert r.status_code == 401
    assert r.json()["error"]["code"] == "not_authenticated"


@pytest.mark.parametrize("method,path,body", [
    ("get", "/admin/users", None), ("get", "/admin/logs", None),
    ("get", "/admin/predictions", None), ("post", "/admin/models/reload", None),
    ("put", "/admin/models/active", {"key": "segformer_b0"}),
    ("post", "/admin/models/finetune", {"base_key": "segformer_b0"}),
    ("post", "/admin/pipeline/run", {"stages": ["clean"]}),
])
def test_admin_routes_forbidden_for_users(client, user_headers, method, path, body):
    kwargs = {"headers": user_headers}
    if body is not None:
        kwargs["json"] = body
    r = getattr(client, method)(path, **kwargs)
    assert r.status_code == 403
    assert r.json()["error"]["code"] == "forbidden"


def test_admin_can_manage_users_and_read_logs(client, admin_headers, user_headers):
    users = client.get("/admin/users", headers=admin_headers)
    assert users.status_code == 200
    alice = next(u for u in users.json()["items"] if u["username"] == "alice")
    assert "password_hash" not in alice
    logs = client.get("/admin/logs?type=event&limit=5", headers=admin_headers)
    assert logs.status_code == 200 and logs.json()["items"]
    assert all("password" not in str(item).lower() for item in logs.json()["items"])
    # promote, then demote again
    r = client.patch(f"/admin/users/{alice['id']}", json={"role": "admin"}, headers=admin_headers)
    assert r.status_code == 200 and r.json()["role"] == "admin"
    r = client.patch(f"/admin/users/{alice['id']}", json={"role": "user"}, headers=admin_headers)
    assert r.json()["role"] == "user"
    me = client.get("/auth/me", headers=admin_headers).json()
    assert client.patch(f"/admin/users/{me['id']}", json={"role": "user"},
                        headers=admin_headers).status_code == 403
    assert client.delete(f"/admin/users/{me['id']}", headers=admin_headers).status_code == 403
    assert client.patch("/admin/users/not-an-id", json={"role": "user"},
                        headers=admin_headers).status_code == 422
    assert client.patch("/admin/users/000000000000000000000000", json={"role": "user"},
                        headers=admin_headers).status_code == 404


def test_demoted_admin_loses_access_immediately(client, sync_db):
    from .conftest import auth_header, register
    register(client, "temp_admin")
    sync_db.users.update_one({"username": "temp_admin"}, {"$set": {"role": "admin"}})
    headers = auth_header(client, "temp_admin")
    assert client.get("/admin/users", headers=headers).status_code == 200
    sync_db.users.update_one({"username": "temp_admin"}, {"$set": {"role": "user"}})
    # same token (still says role=admin), but the role is checked in the database
    assert client.get("/admin/users", headers=headers).status_code == 403


def test_cors_allows_only_frontend_origin(client):
    ok = client.options("/auth/me", headers={"Origin": "http://localhost:3000",
                                             "Access-Control-Request-Method": "GET"})
    assert ok.headers.get("access-control-allow-origin") == "http://localhost:3000"
    bad = client.options("/auth/me", headers={"Origin": "https://evil.example",
                                              "Access-Control-Request-Method": "GET"})
    assert "access-control-allow-origin" not in bad.headers


def test_upload_validation(client, user_headers):
    r = client.post("/predict", headers=user_headers,
                    files={"file": ("notes.txt", b"hello", "text/plain")})
    assert r.status_code == 415
    r = client.post("/predict", headers=user_headers,
                    files={"file": ("fake.png", b"not really a png", "image/png")})
    assert r.status_code == 415
    r = client.post("/predict", headers=user_headers,
                    files={"file": ("tiny.png", fake_photo(20), "image/png")})
    assert r.status_code == 422
    r = client.post("/predict", headers=user_headers, data={"model_key": "no_such_model"},
                    files={"file": ("a.png", fake_photo(), "image/png")})
    assert r.status_code == 422


def test_validation_errors_use_common_format(client):
    r = client.post("/auth/register", json={"username": "x"})
    assert r.status_code == 422
    err = r.json()["error"]
    assert err["code"] == "invalid_input" and err["details"]
