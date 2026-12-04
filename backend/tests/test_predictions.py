"""POST /predict and the full CRUD cycle on the predictions collection (B4, B6)."""
from __future__ import annotations

from .conftest import auth_header, fake_photo, register


def _predict(client, headers, title=None, model_key=None):
    data = {}
    if title:
        data["title"] = title
    if model_key:
        data["model_key"] = model_key
    return client.post("/predict", headers=headers, data=data,
                       files={"file": ("terrain.png", fake_photo(), "image/png")})


def test_predict_returns_mask_percentages_and_confidence(client, user_headers, sync_db):
    r = _predict(client, user_headers, title="First drive")
    assert r.status_code == 201, r.text
    body = r.json()
    out = body["output"]
    assert body["title"] == "First drive"
    assert abs(sum(out["class_percentages"].values()) - 100) < 0.1
    assert 0.25 <= out["confidence"] <= 1
    assert out["hazard"]["hazard_level"] in ("low", "moderate", "high")
    assert out["images"]["mask"].startswith("data:image/png;base64,")
    assert out["images"]["heatmap"].startswith("data:image/png;base64,")
    assert body["images"]["input"].startswith("data:image/jpeg;base64,")
    assert set(body["quality"]) >= {"in_distribution", "warnings", "z_scores"}
    # saved with user, input, output and timestamp
    doc = sync_db.predictions.find_one({"title": "First drive"})
    assert doc["username"] == "alice" and doc["input"]["filename"] == "terrain.png"
    assert doc["output"]["model_key"] and doc["created_at"]


def test_every_model_can_predict(client, user_headers):
    models = client.get("/models", headers=user_headers).json()
    assert len(models["models"]) >= 4
    for m in models["models"]:
        r = _predict(client, user_headers, model_key=m["key"])
        assert r.status_code == 201, (m["key"], r.text)
        assert r.json()["output"]["model_key"] == m["key"]


def test_crud_cycle(client, user_headers):
    created = _predict(client, user_headers, title="Crud test").json()
    pid = created["id"]
    # read one (path parameter)
    r = client.get(f"/predictions/{pid}", headers=user_headers)
    assert r.status_code == 200 and r.json()["title"] == "Crud test"
    # read many (query parameters)
    r = client.get("/predictions", headers=user_headers, params={"q": "crud", "limit": 5})
    assert r.status_code == 200
    page = r.json()
    assert page["total"] >= 1 and page["limit"] == 5
    assert any(item["id"] == pid for item in page["items"])
    assert client.get("/predictions", headers=user_headers, params={"limit": 0}).status_code == 422
    assert client.get("/predictions", headers=user_headers, params={"sort": "bogus"}).status_code == 422
    # update
    r = client.put(f"/predictions/{pid}", headers=user_headers,
                   json={"title": "  Renamed  ", "notes": "Sandy patch on the right"})
    assert r.status_code == 200
    assert r.json()["title"] == "Renamed" and r.json()["notes"] == "Sandy patch on the right"
    assert client.put(f"/predictions/{pid}", headers=user_headers,
                      json={"title": "   "}).status_code == 422
    # delete
    assert client.delete(f"/predictions/{pid}", headers=user_headers).status_code == 204
    assert client.get(f"/predictions/{pid}", headers=user_headers).status_code == 404
    assert client.delete(f"/predictions/{pid}", headers=user_headers).status_code == 404
    assert client.get("/predictions/not-an-id", headers=user_headers).status_code == 422


def test_users_cannot_see_each_others_predictions(client, user_headers):
    pid = _predict(client, user_headers, title="Private").json()["id"]
    register(client, "zoe")
    zoe = auth_header(client, "zoe")
    assert client.get(f"/predictions/{pid}", headers=zoe).status_code == 404
    assert client.put(f"/predictions/{pid}", headers=zoe, json={"title": "x"}).status_code == 404
    assert client.delete(f"/predictions/{pid}", headers=zoe).status_code == 404
    assert all(i["id"] != pid for i in client.get("/predictions", headers=zoe).json()["items"])


def test_compare_runs_every_model(client, user_headers):
    r = client.post("/predict/compare", headers=user_headers,
                    files={"file": ("terrain.png", fake_photo(), "image/png")})
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["kind"] == "compare"
    assert len(body["comparison"]) == len(client.get("/models", headers=user_headers).json()["models"])


def test_admin_sees_all_predictions(client, admin_headers, user_headers):
    _predict(client, user_headers, title="For the admin")
    r = client.get("/admin/predictions", headers=admin_headers, params={"username": "alice"})
    assert r.status_code == 200
    assert r.json()["total"] >= 1 and r.json()["items"][0]["username"] == "alice"
