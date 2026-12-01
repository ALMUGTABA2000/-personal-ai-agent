from dataclasses import dataclass
from typing import Protocol
import hashlib
import json

@dataclass(frozen=True)
class ApprovedAction:
    approval_id: str
    action_hash: str

class ApprovalVerifier(Protocol):
    def __call__(self, approval: ApprovedAction, expected_hash: str) -> bool: ...

def canonical_action_hash(action: dict) -> str:
    raw = json.dumps(action, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode()
    return hashlib.sha256(raw).hexdigest()

def require_approval(action: dict, approval: ApprovedAction | None, verifier: ApprovalVerifier | None) -> str:
    expected = canonical_action_hash(action)
    if approval is None or verifier is None:
        raise PermissionError("external action blocked: verified owner approval unavailable")
    if approval.action_hash != expected or not verifier(approval, expected):
        raise PermissionError("approval expired, invalid, or bound to different content")
    return expected
