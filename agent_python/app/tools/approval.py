from dataclasses import dataclass
from typing import Any, Protocol
import hashlib
import httpx
import json
import math
from decimal import Decimal


@dataclass(frozen=True)
class ApprovedAction:
    approval_id: str
    action_hash: str


class ApprovalVerifier(Protocol):
    """Trusted verifier endpoint; the server recomputes the digest and checks owner scope."""
    def __call__(self, approval: ApprovedAction, action_spec: dict[str, Any], owner_id: str) -> bool: ...


def _number_json(value: int | float) -> str:
    if isinstance(value, bool):
        raise TypeError("boolean is not a number here")
    if isinstance(value, int):
        if abs(value) > 9_007_199_254_740_991:
            raise ValueError("integer exceeds JavaScript safe integer range")
        return str(value)
    if not math.isfinite(value):
        raise ValueError("non-finite numbers are not valid action values")
    if value == 0:
        return "0"
    raw = repr(value).lower()
    magnitude = abs(value)
    if 1e-6 <= magnitude < 1e21:
        fixed = format(Decimal(raw), "f")
        if "." in fixed:
            fixed = fixed.rstrip("0").rstrip(".")
        return fixed
    if "e" not in raw:
        mantissa, exponent = raw, 0
    else:
        mantissa, exp = raw.split("e", 1)
        exponent = int(exp)
    mantissa = mantissa.rstrip("0").rstrip(".") if "." in mantissa else mantissa
    sign = "+" if exponent >= 0 else ""
    return f"{mantissa}e{sign}{exponent}"


def _canonical_json(value: Any, depth: int = 0, budget: list[int] | None = None) -> str:
    if budget is None:
        budget = [0]
    budget[0] += 1
    if budget[0] > 4096 or depth > 32:
        raise ValueError("action specification exceeds complexity limits")
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (int, float)):
        return _number_json(value)
    if isinstance(value, str):
        return json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    if isinstance(value, list):
        return "[" + ",".join(_canonical_json(item, depth + 1, budget) for item in value) + "]"
    if isinstance(value, dict):
        if not all(isinstance(key, str) for key in value):
            raise ValueError("action object keys must be strings")
        return "{" + ",".join(
            json.dumps(key, ensure_ascii=False) + ":" + _canonical_json(value[key], depth + 1, budget)
            for key in sorted(value)
        ) + "}"
    raise ValueError("unsupported action value")


def canonical_action_hash(action: dict[str, Any]) -> str:
    """Match Supabase action-hash.ts: hash the complete owner/run/action envelope."""
    required = ("ownerId", "runId", "actionType", "riskLevel", "description", "payload")
    if not isinstance(action, dict) or any(key not in action for key in required):
        raise ValueError("complete exact-action context is required")
    if not isinstance(action["ownerId"], str) or not action["ownerId"].strip():
        raise ValueError("ownerId is required")
    if not isinstance(action["runId"], str) or not action["runId"].strip():
        raise ValueError("runId is required")
    if not isinstance(action["actionType"], str) or not 1 <= len(action["actionType"].strip()) <= 100:
        raise ValueError("invalid actionType")
    if action["riskLevel"] not in ("high", "critical"):
        raise ValueError("invalid riskLevel")
    if not isinstance(action["description"], str) or not 1 <= len(action["description"].strip()) <= 1000:
        raise ValueError("invalid description")
    if not isinstance(action["payload"], dict):
        raise ValueError("payload must be an object")
    normalized = {
        "schemaVersion": 1,
        "ownerId": action["ownerId"],
        "runId": action["runId"],
        "actionType": action["actionType"],
        "riskLevel": action["riskLevel"],
        "description": action["description"],
        "payload": action["payload"],
    }
    canonical = _canonical_json(normalized)
    if len(canonical.encode("utf-8")) > 16_384:
        raise ValueError("action specification is too large")
    return "sha256:" + hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def build_action_spec(context: dict[str, Any] | None, action_type: str, payload: dict[str, Any]) -> dict[str, Any]:
    """Bind a real operation to the exact payload that the user reviewed."""
    if not isinstance(context, dict):
        raise PermissionError("external action blocked: exact approval context unavailable")
    owner_id = context.get("owner_id")
    run_id = context.get("run_id")
    risk_level = context.get("risk_level", "high")
    description = context.get("description")
    if context.get("action_type") != action_type or context.get("payload") != payload:
        raise PermissionError("approval does not describe the exact operation being requested")
    spec = {
        "ownerId": owner_id,
        "runId": run_id,
        "actionType": action_type,
        "riskLevel": risk_level,
        "description": description,
        "payload": payload,
    }
    # Validate before the verifier is invoked.
    canonical_action_hash(spec)
    return spec


def require_approval(action_spec: dict[str, Any], approval: ApprovedAction | None, verifier: ApprovalVerifier | None) -> str:
    expected = canonical_action_hash(action_spec)
    owner_id = action_spec["ownerId"]
    if approval is None or verifier is None:
        raise PermissionError("external action blocked: verified owner approval unavailable")
    if approval.action_hash != expected or not verifier(approval, action_spec, owner_id):
        raise PermissionError("approval expired, invalid, or bound to different content")
    return expected


class SupabaseEdgeApprovalVerifier:
    """Calls the authenticated read-only Edge Function; never holds a service-role key."""
    def __init__(self, supabase_url: str, publishable_key: str, access_token: str, timeout: float = 15.0):
        self.supabase_url = supabase_url.rstrip("/")
        self.publishable_key = publishable_key.strip()
        self.access_token = access_token.strip()
        self.timeout = timeout

    def __call__(self, approval: ApprovedAction, action_spec: dict[str, Any], owner_id: str) -> bool:
        if not (self.supabase_url and self.publishable_key and self.access_token):
            return False
        if action_spec.get("ownerId") != owner_id:
            return False
        try:
            response = httpx.post(
                self.supabase_url + "/functions/v1/agent-approval-verifier",
                headers={
                    "Authorization": "Bearer " + self.access_token,
                    "apikey": self.publishable_key,
                    "Content-Type": "application/json",
                },
                json={"approvalId": approval.approval_id, "action": action_spec},
                timeout=self.timeout,
            )
            if response.status_code != 200:
                return False
            result = response.json()
            return result.get("allowed") is True and result.get("actionHash") == canonical_action_hash(action_spec)
        except Exception:
            return False


def get_default_approval_verifier(user_access_token: str | None = None):
    """Build a verifier from the current request's user session, never a static server token."""
    from app.config import get_settings
    settings = get_settings()
    token = (user_access_token or "").strip()
    if not (settings.supabase_url and settings.supabase_publishable_key and token):
        return None
    return SupabaseEdgeApprovalVerifier(settings.supabase_url, settings.supabase_publishable_key, token)


@dataclass(frozen=True)
class RequestedAction:
    approval_id: str
    action_hash: str
    expires_at: str
    reused: bool = False


class SupabaseEdgeApprovalRequester:
    """Create an owner-bound pending approval through the authenticated Edge Function."""
    def __init__(self, supabase_url: str, publishable_key: str, access_token: str, timeout: float = 15.0):
        self.supabase_url = supabase_url.rstrip("/")
        self.publishable_key = publishable_key.strip()
        self.access_token = access_token.strip()
        self.timeout = timeout

    def __call__(self, action_spec: dict[str, Any]) -> RequestedAction:
        if not (self.supabase_url and self.publishable_key and self.access_token):
            raise PermissionError("approval request blocked: authenticated Supabase session unavailable")
        expected_hash = canonical_action_hash(action_spec)
        response = httpx.post(
            self.supabase_url + "/functions/v1/agent-approval-request",
            headers={
                "Authorization": "Bearer " + self.access_token,
                "apikey": self.publishable_key,
                "Content-Type": "application/json",
            },
            json={
                "runId": action_spec["runId"],
                "actionType": action_spec["actionType"],
                "riskLevel": action_spec["riskLevel"],
                "description": action_spec["description"],
                "payload": action_spec["payload"],
            },
            timeout=self.timeout,
        )
        if response.status_code not in (200, 201):
            raise PermissionError("approval request rejected by authenticated server")
        try:
            result = response.json()
        except Exception as exc:
            raise PermissionError("approval request returned an invalid response") from exc
        if (
            not isinstance(result, dict)
            or not isinstance(result.get("approvalId"), str)
            or not result.get("approvalId")
            or result.get("status") != "pending"
            or result.get("actionHash") != expected_hash
            or not isinstance(result.get("expiresAt"), str)
        ):
            raise PermissionError("approval request response did not match the exact action")
        return RequestedAction(
            approval_id=result["approvalId"],
            action_hash=result["actionHash"],
            expires_at=result["expiresAt"],
            reused=result.get("reused") is True,
        )


def get_default_approval_requester(user_access_token: str | None = None):
    """Build a requester from the current request's user session; never use a static token."""
    from app.config import get_settings
    settings = get_settings()
    token = (user_access_token or "").strip()
    if not (settings.supabase_url and settings.supabase_publishable_key and token):
        return None
    return SupabaseEdgeApprovalRequester(settings.supabase_url, settings.supabase_publishable_key, token)
