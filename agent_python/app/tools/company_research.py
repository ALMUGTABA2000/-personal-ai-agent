from urllib.parse import urlparse
import httpx
from app.config import get_settings

class CompanyResearchError(ValueError):
    pass

def fetch_company_website(url: str) -> dict:
    s = get_settings()
    if not s.firecrawl_api_key:
        raise CompanyResearchError("FIRECRAWL_API_KEY not configured")
    parsed = urlparse(url)
    if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password:
        raise CompanyResearchError("only HTTPS URLs without embedded credentials are allowed")
    host = parsed.hostname.lower()
    if host in {"localhost", "127.0.0.1", "::1"} or host.endswith((".local", ".internal")):
        raise CompanyResearchError("local hosts blocked")
    response = httpx.post(
        "https://api.firecrawl.dev/v1/scrape",
        headers={"Authorization": f"Bearer {s.firecrawl_api_key}"},
        json={"url": url, "formats": ["markdown"], "onlyMainContent": True},
        timeout=35,
    )
    response.raise_for_status()
    data = response.json().get("data") or {}
    return {"url": url, "title": (data.get("metadata") or {}).get("title", ""), "description": (data.get("metadata") or {}).get("description", ""), "markdown": (data.get("markdown") or "")[:30000], "source": "firecrawl"}
