import httpx
from app.config import get_settings
from app.tools.approval import require_approval, build_action_spec, get_default_approval_verifier

class SalesMessenger:
    def __init__(self, verifier=None):
        self.verifier = verifier if verifier is not None else get_default_approval_verifier()

    def send_email(self, to: str, subject: str, text: str, approval=None, approval_context=None) -> dict:
        s = get_settings()
        if not s.sales_auto_send or not s.resend_api_key:
            raise PermissionError("email sending is disabled or unconfigured")
        payload = {"from": s.ktus_contact_email, "to": [to], "subject": subject, "text": text}
        action = build_action_spec(approval_context, "send_email", payload)
        require_approval(action, approval, self.verifier)
        response = httpx.post("https://api.resend.com/emails", headers={"Authorization": f"Bearer {s.resend_api_key}"}, json=payload, timeout=25)
        response.raise_for_status()
        return {"provider": "resend", "id": response.json().get("id"), "status": "accepted"}

    def send_whatsapp(self, recipient: str, text: str, approval=None, approval_context=None) -> dict:
        s = get_settings()
        if not s.sales_auto_send or not s.whatsapp_access_token or not s.whatsapp_phone_number_id:
            raise PermissionError("WhatsApp sending is disabled or unconfigured")
        payload = {"phone_number_id": s.whatsapp_phone_number_id, "recipient": recipient, "text": text}
        action = build_action_spec(approval_context, "send_whatsapp", payload)
        require_approval(action, approval, self.verifier)
        url = f"https://graph.facebook.com/v20.0/{s.whatsapp_phone_number_id}/messages"
        response = httpx.post(url, headers={"Authorization": f"Bearer {s.whatsapp_access_token}"}, json={"messaging_product": "whatsapp", "to": recipient, "type": "text", "text": {"body": text}}, timeout=25)
        response.raise_for_status()
        return {"provider": "whatsapp_cloud", "response": response.json(), "status": "accepted"}
