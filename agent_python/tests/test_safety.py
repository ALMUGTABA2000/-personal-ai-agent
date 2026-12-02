import pytest
from app.tools.approval import (
    ApprovedAction, build_action_spec, canonical_action_hash, require_approval,
)


def exact_spec(payload=None):
    return {
        "ownerId": "owner-1",
        "runId": "run-1",
        "actionType": "send_email",
        "riskLevel": "high",
        "description": "Send the reviewed message to the selected recipient",
        "payload": payload if payload is not None else {
            "from": "sender@example.com",
            "to": ["a@example.com"],
            "subject": "Offer",
            "text": "approved",
        },
    }


def test_approval_is_bound_to_exact_owner_run_and_payload():
    spec = exact_spec()
    digest = canonical_action_hash(spec)
    assert digest.startswith("sha256:")
    assert require_approval(spec, ApprovedAction("id", digest), lambda approval, expected, owner: owner == "owner-1") == digest
    changed = {**spec, "payload": {**spec["payload"], "text": "changed"}}
    with pytest.raises(PermissionError):
        require_approval(changed, ApprovedAction("id", digest), lambda approval, expected, owner: True)


def test_missing_verifier_fails_closed():
    with pytest.raises(PermissionError):
        require_approval(exact_spec(), None, None)


def test_action_context_must_match_the_actual_operation():
    context = {
        "owner_id": "owner-1",
        "run_id": "run-1",
        "action_type": "send_email",
        "risk_level": "high",
        "description": "Send the reviewed message to the selected recipient",
        "payload": {"to": ["a@example.com"]},
    }
    with pytest.raises(PermissionError):
        build_action_spec(context, "send_email", {"to": ["attacker@example.com"]})


def test_invalid_action_spec_is_rejected():
    with pytest.raises(ValueError):
        canonical_action_hash({"type": "publish"})


def test_private_url_rejected(monkeypatch):
    monkeypatch.setenv("FIRECRAWL_API_KEY", "test")
    from app.config import get_settings
    get_settings.cache_clear()
    from app.tools.company_research import fetch_company_website
    with pytest.raises(ValueError):
        fetch_company_website("http://127.0.0.1/admin")
    get_settings.cache_clear()


def test_payment_link_not_invented(monkeypatch):
    monkeypatch.setenv("PAYMENT_LINK_DEFAULT", "")
    from app.config import get_settings
    get_settings.cache_clear()
    from app.tools.payments import get_configured_payment_link
    with pytest.raises(RuntimeError):
        get_configured_payment_link()
    get_settings.cache_clear()


def test_non_public_ip_is_rejected(monkeypatch):
    monkeypatch.setenv("FIRECRAWL_API_KEY", "test")
    from app.config import get_settings
    get_settings.cache_clear()
    from app.tools.company_research import fetch_company_website
    with pytest.raises(ValueError):
        fetch_company_website("https://10.0.0.8/private")
    get_settings.cache_clear()


def test_daily_report_contains_no_send_claims():
    from scheduler import format_report
    report = format_report({"opportunities": [], "errors": [], "queries": []})
    assert "No customer messages or payments were sent" in report


def test_python_hash_matches_supabase_typescript_contract_fixture():
    spec = {
        "ownerId": "owner-1",
        "runId": "run-1",
        "actionType": "send_email",
        "riskLevel": "high",
        "description": "Send the reviewed message to the selected recipient",
        "payload": {
            "from": "sender@example.com",
            "to": ["a@example.com"],
            "subject": "Offer",
            "text": "approved",
        },
    }
    assert canonical_action_hash(spec) == "sha256:7babffcf2abbdcb0d93a03bd64bc4bda73c58654ca0d023bf68f63e18986ff77"


def test_supabase_verifier_fails_closed_without_user_session():
    from app.tools.approval import SupabaseEdgeApprovalVerifier
    verifier = SupabaseEdgeApprovalVerifier("", "", "")
    spec = exact_spec()
    assert verifier(ApprovedAction("approval-1", canonical_action_hash(spec)), spec, "owner-1") is False


def test_supabase_verifier_checks_authenticated_server_result(monkeypatch):
    import httpx
    from app.tools.approval import SupabaseEdgeApprovalVerifier
    spec = exact_spec()
    digest = canonical_action_hash(spec)
    captured = {}

    class Response:
        status_code = 200
        def json(self):
            return {"allowed": True, "actionHash": digest}

    def fake_post(url, headers, json, timeout):
        captured.update({"url": url, "headers": headers, "json": json, "timeout": timeout})
        return Response()

    monkeypatch.setattr(httpx, "post", fake_post)
    verifier = SupabaseEdgeApprovalVerifier("https://project.supabase.co/", "public-key", "user-access-token")
    assert verifier(ApprovedAction("approval-1", digest), spec, "owner-1") is True
    assert captured["url"] == "https://project.supabase.co/functions/v1/agent-approval-verifier"
    assert captured["json"] == {"approvalId": "approval-1", "action": spec}
    assert captured["headers"]["Authorization"] == "Bearer user-access-token"


def test_verifier_requires_ephemeral_request_token(monkeypatch):
    from app.config import get_settings
    from app.tools.approval import get_default_approval_verifier
    monkeypatch.setenv("SUPABASE_URL", "https://project.supabase.co")
    monkeypatch.setenv("SUPABASE_PUBLISHABLE_KEY", "public-key")
    monkeypatch.delenv("SUPABASE_ACCESS_TOKEN", raising=False)
    get_settings.cache_clear()
    assert get_default_approval_verifier() is None
    verifier = get_default_approval_verifier("short-lived-user-token")
    assert verifier is not None
    assert verifier.access_token == "short-lived-user-token"
    get_settings.cache_clear()


def test_whatsapp_approval_payload_matches_actual_meta_request():
    from app.tools.sales import build_whatsapp_request
    url, body = build_whatsapp_request("123456789012345", "96891234567", "Reviewed message")
    assert url == "https://graph.facebook.com/v20.0/123456789012345/messages"
    assert body == {
        "messaging_product": "whatsapp",
        "to": "96891234567",
        "type": "text",
        "text": {"body": "Reviewed message"},
    }
    approved_payload = {"url": url, "body": body}
    context = {
        "owner_id": "owner-1",
        "run_id": "run-1",
        "action_type": "send_whatsapp",
        "risk_level": "high",
        "description": "Send this exact WhatsApp message to the reviewed recipient",
        "payload": approved_payload,
    }
    spec = build_action_spec(context, "send_whatsapp", approved_payload)
    digest = canonical_action_hash(spec)
    assert require_approval(spec, ApprovedAction("approval-1", digest), lambda *_: True) == digest


def test_whatsapp_rejects_non_numeric_phone_number_id():
    from app.tools.sales import build_whatsapp_request
    with pytest.raises(ValueError):
        build_whatsapp_request("123/../../admin", "96891234567", "Hello")


def test_approval_requester_sends_only_request_scoped_session_and_exact_action(monkeypatch):
    import httpx
    from app.tools.approval import SupabaseEdgeApprovalRequester, canonical_action_hash
    spec = exact_spec()
    captured = {}
    digest = canonical_action_hash(spec)

    class Response:
        status_code = 201
        def json(self):
            return {
                "approvalId": "approval-123",
                "actionHash": digest,
                "status": "pending",
                "expiresAt": "2026-12-03T00:00:00+00:00",
                "reused": False,
            }

    def fake_post(url, headers, json, timeout):
        captured.update({"url": url, "headers": headers, "json": json, "timeout": timeout})
        return Response()

    monkeypatch.setattr(httpx, "post", fake_post)
    requester = SupabaseEdgeApprovalRequester(
        "https://project.supabase.co", "publishable-key", "short-lived-user-token"
    )
    result = requester(spec)
    assert result.approval_id == "approval-123"
    assert result.action_hash == digest
    assert captured["url"] == "https://project.supabase.co/functions/v1/agent-approval-request"
    assert captured["headers"]["Authorization"] == "Bearer short-lived-user-token"
    assert captured["json"]["runId"] == spec["runId"]
    assert "ownerId" not in captured["json"]


def test_approval_requester_rejects_mismatched_hash(monkeypatch):
    import httpx
    from app.tools.approval import SupabaseEdgeApprovalRequester

    class Response:
        status_code = 201
        def json(self):
            return {
                "approvalId": "approval-123",
                "actionHash": "sha256:wrong",
                "status": "pending",
                "expiresAt": "2026-12-03T00:00:00+00:00",
            }

    monkeypatch.setattr(httpx, "post", lambda *args, **kwargs: Response())
    requester = SupabaseEdgeApprovalRequester(
        "https://project.supabase.co", "publishable-key", "short-lived-user-token"
    )
    with pytest.raises(PermissionError):
        requester(exact_spec())
