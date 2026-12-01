from urllib.parse import urlparse
from app.config import get_settings

def get_configured_payment_link() -> str:
    s = get_settings()
    link = s.payment_link_default.strip()
    if not link:
        raise RuntimeError("payment link not configured; refusing to invent one")
    parsed = urlparse(link)
    if parsed.scheme != "https" or parsed.hostname not in s.payment_hosts:
        raise ValueError("payment host is not allowlisted")
    return link
