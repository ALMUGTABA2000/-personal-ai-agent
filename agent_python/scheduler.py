import logging
from urllib.parse import urlparse
import httpx
from dotenv import load_dotenv
load_dotenv()
from app.config import get_settings
from app.graph import run_company_analysis
from app.tools.company_research import search_companies

log = logging.getLogger("ktus.scheduler")

def discover_daily_opportunities() -> dict:
    settings = get_settings()
    queries = [q.strip() for q in settings.daily_company_search_queries.split(";") if q.strip()]
    limit = max(1, min(settings.daily_max_companies, 10))
    seen = set()
    opportunities = []
    errors = []
    for query in queries:
        try:
            results = search_companies(query, limit=limit)
            for item in results:
                url = item.get("url", "")
                host = urlparse(url).hostname or ""
                if not url or url in seen or len(opportunities) >= limit:
                    continue
                seen.add(url)
                company = {"company_name": item.get("title") or host, "website": url, "country": "Oman", "industry": "", "known_problems": [], "additional_context": item.get("description", "")}
                evidence = {"url": url, "title": item.get("title", ""), "description": item.get("description", ""), "markdown": item.get("markdown", "")[:12000], "source": "Firecrawl Search"}
                try:
                    result = run_company_analysis(company, evidence)
                    analysis = result.get("analysis") or {}
                    engineering = result.get("engineering") or {}
                    offer = result.get("sales_offer") or {}
                    opportunities.append({"company": company["company_name"], "website": url, "status": result.get("execution_status", "unknown"), "problems": [p.get("title", "") for p in analysis.get("problems", [])[:3]], "solutions": [s.get("ktus_module", "") for s in engineering.get("solutions", [])[:3]], "offer_subject": offer.get("subject", ""), "offer_price": offer.get("price", ""), "errors": result.get("errors", [])})
                except Exception as exc:
                    errors.append(f"{host}:{type(exc).__name__}")
        except Exception as exc:
            errors.append(f"search:{type(exc).__name__}")
    return {"opportunities": opportunities, "errors": errors, "queries": queries}

def format_report(result: dict) -> str:
    lines = ["KTUS | Daily Business Opportunities", f"Companies analyzed: {len(result['opportunities'])}", ""]
    for i, item in enumerate(result["opportunities"], 1):
        lines.extend([f"{i}. {item['company']}", item["website"], "Status: " + item["status"], "Problems: " + (", ".join(item["problems"]) or "Not confirmed"), "KTUS modules: " + (", ".join(item["solutions"]) or "Needs further qualification"), "Offer draft: " + (item["offer_subject"] or "Not generated"), ""])
    if result["errors"]:
        lines.extend(["Warnings: " + ", ".join(result["errors"][:8]), ""])
    lines.append("No customer messages or payments were sent. Offers are drafts for review.")
    return "\n".join(lines)[:3900]

def send_telegram_report(text: str) -> dict:
    s = get_settings()
    if not s.telegram_bot_token or not s.telegram_chat_id:
        raise RuntimeError("TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID are required")
    url = f"https://api.telegram.org/bot{s.telegram_bot_token}/sendMessage"
    response = httpx.post(url, json={"chat_id": s.telegram_chat_id, "text": text, "disable_web_page_preview": True}, timeout=20)
    response.raise_for_status()
    payload = response.json()
    if not payload.get("ok"):
        raise RuntimeError("Telegram API did not accept the report")
    return {"sent": True, "message_id": payload.get("result", {}).get("message_id")}

def main():
    logging.basicConfig(level=logging.INFO)
    report = format_report(discover_daily_opportunities())
    print(report)
    send_telegram_report(report)

if __name__ == "__main__":
    main()
