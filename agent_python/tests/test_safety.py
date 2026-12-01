import pytest
from app.tools.approval import ApprovedAction, canonical_action_hash, require_approval

def test_approval_is_bound_to_exact_payload():
    action = {"type": "send_email", "to": "a@example.com", "text": "approved"}
    digest = canonical_action_hash(action)
    assert require_approval(action, ApprovedAction("id", digest), lambda approval, expected: True) == digest
    with pytest.raises(PermissionError):
        require_approval({**action, "text": "changed"}, ApprovedAction("id", digest), lambda approval, expected: True)

def test_missing_verifier_fails_closed():
    with pytest.raises(PermissionError):
        require_approval({"type": "publish"}, None, None)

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
