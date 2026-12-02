import httpx
from app.config import get_settings
from app.tools.approval import require_approval, build_action_spec, get_default_approval_verifier


def build_whatsapp_request(phone_number_id: str, recipient: str, text: str) -> tuple[str, dict]:
    """Return the exact destination and JSON body that will be sent to Meta."""
    phone_number_id = str(phone_number_id).strip()
    if not phone_number_id.isdigit():
        raise ValueError("invalid WhatsApp phone number id")
    url = f"https://graph.facebook.com/v20.0/{phone_number_id}/messages"
    body = {
        "messaging_product": "whatsapp",
        "to": recipient,
        "type": "text",
        "text": {"body": text},
    }
    return url, body


class SalesMessenger:
    def __init__(self, verifier=None):
        self.verifier = verifier

    def send_email(self, to: str, subject: str, text: str, approval=None, approval_context=None, user_access_token: str | None = None) -> dict:
        s = get_settings()
        if not s.sales_auto_send or not s.resend_api_key:
            raise PermissionError("email sending is disabled or unconfigured")
        payload = {"from": s.ktus_contact_email, "to": [to], "subject": subject, "text": text}
        action = build_action_spec(approval_context, "send_email", payload)
        verifier = self.verifier if self.verifier is not None else get_default_approval_verifier(user_access_token)
        require_approval(action, approval, verifier)
        response = httpx.post("https://api.resend.com/emails", headers={"Authorization": f"Bearer {s.resend_api_key}"}, json=payload, timeout=25)
        response.raise_for_status()
        return {"provider": "resend", "id": response.json().get("id"), "status": "accepted"}

    def send_whatsapp(self, recipient: str, text: str, approval=None, approval_context=None, user_access_token: str | None = None) -> dict:
        s = get_settings()
        if not s.sales_auto_send or not s.whatsapp_access_token or not s.whatsapp_phone_number_id:
            raise PermissionError("WhatsApp sending is disabled or unconfigured")
        url, request_body = build_whatsapp_request(s.whatsapp_phone_number_id, recipient, text)
        # Approval binds both the exact destination URL and the exact wire body.
        payload = {"url": url, "body": request_body}
        action = build_action_spec(approval_context, "send_whatsapp", payload)
        verifier = self.verifier if self.verifier is not None else get_default_approval_verifier(user_access_token)
        require_approval(action, approval, verifier)
        response = httpx.post(url, headers={"Authorization": f"Bearer {s.whatsapp_access_token}"}, json=request_body, timeout=25)
        response.raise_for_status()
        return {"provider": "whatsapp_cloud", "response": response.json(), "status": "accepted"}
