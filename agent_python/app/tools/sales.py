import httpx
from app.config import get_settings
from app.tools.approval import require_approval

class SalesMessenger:
    def __init__(self, verifier=None):
        self.verifier = verifier

    def send_email(self, to: str, subject: str, text: str, approval=None) -> dict:
        s = get_settings()
        if not s.sales_auto_send or not s.resend_api_key:
            raise PermissionError("email sending is disabled or unconfigured")
        action = {"type": "send_email", "from": s.ktus_contact_email, "to": to, "subject": subject, "text": text}
        require_approval(action, approval, self.verifier)
        response = httpx.post("https://api.resend.com/emails", headers={"Authorization": f"Bearer {s.resend_api_key}"}, json={"from": s.ktus_contact_email, "to": [to], "subject": subject, "text": text}, timeout=25)
        response.raise_for_status()
        return {"provider": "resend", "id": response.json().get("id"), "status": "accepted"}

    def send_whatsapp(self, recipient: str, text: str, approval=None) -> dict:
        s = get_settings()
        if not s.sales_auto_send or not s.whatsapp_access_token or not s.whatsapp_phone_number_id:
            raise PermissionError("WhatsApp sending is disabled or unconfigured")
        action = {"type": "send_whatsapp", "phone_number_id": s.whatsapp_phone_number_id, "recipient": recipient, "text": text}
        require_approval(action, approval, self.verifier)
        url = f"https://graph.facebook.com/v20.0/{s.whatsapp_phone_number_id}/messages"
        response = httpx.post(url, headers={"Authorization": f"Bearer {s.whatsapp_access_token}"}, json={"messaging_product": "whatsapp", "to": recipient, "type": "text", "text": {"body": text}}, timeout=25)
        response.raise_for_status()
        return {"provider": "whatsapp_cloud", "response": response.json(), "status": "accepted"}
