import pytest
from fastapi.testclient import TestClient

from app import api


client = TestClient(api.app)


def test_health_is_public_and_minimal():
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "service": "ktus-python-agent"}


def test_analysis_requires_a_bearer_session():
    response = client.post("/v1/companies/analyze", json={"company_name": "Example"})
    assert response.status_code == 401


def test_invalid_supabase_session_is_rejected(monkeypatch):
    class FakeResponse:
        status_code = 401
        def json(self):
            return {"message": "invalid token"}

    class FakeClient:
        async def __aenter__(self):
            return self
        async def __aexit__(self, *args):
            return False
        async def get(self, *args, **kwargs):
            return FakeResponse()

    monkeypatch.setattr(api.httpx, "AsyncClient", lambda **kwargs: FakeClient())
    monkeypatch.setattr(api, "get_settings", lambda: type("S", (), {
        "supabase_url": "https://example.supabase.co",
        "supabase_publishable_key": "public",
    })())
    with pytest.raises(api.HTTPException) as exc:
        import asyncio
        asyncio.run(api.verify_supabase_session("expired-token"))
    assert exc.value.status_code == 401


def test_analysis_fails_closed_without_model_provider(monkeypatch):
    api.app.dependency_overrides[api.current_user_id] = lambda: "user-123"
    monkeypatch.setattr(api, "_configured_cloud_providers", lambda: [])
    try:
        response = client.post(
            "/v1/companies/analyze",
            json={"company_name": "Example LLC"},
        )
        assert response.status_code == 503
        assert response.json()["detail"] == "No cloud model provider is configured"
    finally:
        api.app.dependency_overrides.clear()


def test_analysis_returns_no_external_action_claim(monkeypatch):
    api.app.dependency_overrides[api.current_user_id] = lambda: "user-123"
    monkeypatch.setattr(api, "_configured_cloud_providers", lambda: ["groq"])
    monkeypatch.setattr(api, "run_company_analysis", lambda company, evidence: {
        "execution_status": "offer_drafted",
        "analysis": {"company_name": company["company_name"]},
        "engineering": {"solutions": []},
        "sales_offer": {"requires_human_review": True},
        "errors": [],
    })
    try:
        response = client.post(
            "/v1/companies/analyze",
            json={"company_name": "Example LLC"},
        )
        assert response.status_code == 200
        assert response.json()["external_actions_performed"] is False
        assert response.json()["sales_offer"]["requires_human_review"] is True
    finally:
        api.app.dependency_overrides.clear()
