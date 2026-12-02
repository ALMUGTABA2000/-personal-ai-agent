import json
import logging
import os
from dataclasses import dataclass
from typing import Annotated, Any, Literal

import httpx
from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, ConfigDict, Field
from starlette.concurrency import run_in_threadpool

from app.config import get_settings
from app.graph import run_company_analysis
from app.tools.approval import canonical_action_hash, get_default_approval_requester
from app.tools.company_research import fetch_company_website

log = logging.getLogger("ktus_agent.api")
bearer = HTTPBearer(auto_error=False)

app = FastAPI(
    title="KTUS Personal Agent API",
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
)

allowed_origins = [
    origin.strip()
    for origin in os.getenv("CORS_ALLOWED_ORIGINS", "https://almugtaba2000.github.io").split(",")
    if origin.strip()
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "apikey"],
)


class CompanyAnalysisRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    company_name: str = Field(min_length=1, max_length=200)
    website: str = Field(default="", max_length=2048)
    country: str = Field(default="", max_length=100)
    industry: str = Field(default="", max_length=150)
    known_problems: list[str] = Field(default_factory=list, max_length=20)
    additional_context: str = Field(default="", max_length=5000)


class ApprovalRequestBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    run_id: str = Field(pattern=r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$")
    action_type: Literal["send_email", "send_whatsapp", "github_write"]
    risk_level: Literal["high", "critical"]
    description: str = Field(min_length=1, max_length=1000)
    payload: dict[str, Any]


@dataclass(frozen=True)
class AuthenticatedSession:
    user_id: str
    access_token: str


def _configured_cloud_providers() -> list[str]:
    s = get_settings()
    configured: list[str] = []
    if s.groq_api_key:
        configured.append("groq")
    if s.gemini_api_key:
        configured.append("gemini")
    if s.openrouter_api_key and s.openrouter_model:
        configured.append("openrouter")
    # Localhost Ollama inside a cloud container is not the user's device.
    # A remote Ollama endpoint is not enabled until a secure tunnel is enrolled.
    return configured


async def verify_supabase_session(access_token: str) -> str:
    s = get_settings()
    if not s.supabase_url or not s.supabase_publishable_key:
        raise HTTPException(status_code=503, detail="Authentication service is not configured")
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            response = await client.get(
                s.supabase_url.rstrip("/") + "/auth/v1/user",
                headers={
                    "apikey": s.supabase_publishable_key,
                    "Authorization": "Bearer " + access_token,
                },
            )
    except httpx.HTTPError as exc:
        log.warning("supabase_auth_unavailable error_type=%s", type(exc).__name__)
        raise HTTPException(status_code=503, detail="Authentication service unavailable") from exc
    if response.status_code in (401, 403):
        raise HTTPException(status_code=401, detail="Invalid or expired user session")
    if response.status_code != 200:
        raise HTTPException(status_code=503, detail="Could not verify user session")
    try:
        user = response.json()
        user_id = user.get("id") if isinstance(user, dict) else None
    except ValueError as exc:
        raise HTTPException(status_code=503, detail="Invalid authentication response") from exc
    if not isinstance(user_id, str) or not user_id:
        raise HTTPException(status_code=401, detail="Invalid user session")
    return user_id


async def current_user_session(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
) -> AuthenticatedSession:
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise HTTPException(status_code=401, detail="Bearer user session required")
    user_id = await verify_supabase_session(credentials.credentials)
    return AuthenticatedSession(user_id=user_id, access_token=credentials.credentials)


async def current_user_id(
    session: Annotated[AuthenticatedSession, Depends(current_user_session)],
) -> str:
    return session.user_id


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok", "service": "ktus-python-agent"}


@app.get("/ready")
async def readiness() -> dict[str, Any]:
    s = get_settings()
    ready = bool(
        s.supabase_url
        and s.supabase_publishable_key
        and _configured_cloud_providers()
    )
    if not ready:
        raise HTTPException(status_code=503, detail="Runtime configuration is incomplete")
    return {"ready": True, "service": "ktus-python-agent"}


@app.post("/v1/companies/analyze")
async def analyze_company(
    payload: CompanyAnalysisRequest,
    owner_id: Annotated[str, Depends(current_user_id)],
) -> dict[str, Any]:
    providers = _configured_cloud_providers()
    if not providers:
        raise HTTPException(status_code=503, detail="No cloud model provider is configured")
    if payload.website and not get_settings().firecrawl_api_key:
        raise HTTPException(status_code=503, detail="Website research is not configured")

    company = payload.model_dump()
    try:
        evidence = await run_in_threadpool(fetch_company_website, payload.website) if payload.website else {}
        result = await run_in_threadpool(run_company_analysis, company, evidence)
    except Exception as exc:
        log.exception("company_analysis_failed owner_id=%s error_type=%s", owner_id, type(exc).__name__)
        raise HTTPException(status_code=502, detail="Company analysis failed; no external action was taken") from exc

    return {
        "status": result.get("execution_status", "completed"),
        "analysis": result.get("analysis"),
        "engineering": result.get("engineering"),
        "sales_offer": result.get("sales_offer"),
        "errors": result.get("errors", []),
        "external_actions_performed": False,
    }


@app.post("/v1/approvals/request")
async def request_approval(
    payload: ApprovalRequestBody,
    session: Annotated[AuthenticatedSession, Depends(current_user_session)],
) -> dict[str, Any]:
    if len(json.dumps(payload.payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")) > 16_384:
        raise HTTPException(status_code=413, detail="Approval payload is too large")
    action_spec = {
        "ownerId": session.user_id,
        "runId": payload.run_id,
        "actionType": payload.action_type,
        "riskLevel": payload.risk_level,
        "description": payload.description,
        "payload": payload.payload,
    }
    try:
        action_hash = canonical_action_hash(action_spec)
    except (TypeError, ValueError) as exc:
        raise HTTPException(status_code=400, detail="Invalid exact-action specification") from exc

    requester = get_default_approval_requester(session.access_token)
    if requester is None:
        raise HTTPException(status_code=503, detail="Approval service is not configured")
    try:
        result = await run_in_threadpool(requester, action_spec)
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail="Approval request rejected by Supabase") from exc
    except Exception as exc:
        log.warning("approval_request_failed owner_id=%s error_type=%s", session.user_id, type(exc).__name__)
        raise HTTPException(status_code=502, detail="Could not create approval request") from exc

    if result.action_hash != action_hash:
        raise HTTPException(status_code=502, detail="Approval response hash mismatch")
    return {
        "approval_id": result.approval_id,
        "action_hash": result.action_hash,
        "status": "pending",
        "expires_at": result.expires_at,
        "reused": result.reused,
        "executed": False,
    }


# Serve the existing Arabic PWA from the same Railway origin when bundled in Docker.
# API routes above retain precedence; unknown paths fall through to the static app.
from pathlib import Path
from fastapi.staticfiles import StaticFiles

_web_dir = Path(os.getenv("WEB_DIR", "/app/web"))
if _web_dir.is_dir():
    app.mount("/", StaticFiles(directory=str(_web_dir), html=True), name="web")
else:
    @app.get("/", include_in_schema=False)
    async def service_info() -> dict[str, str]:
        return {
            "service": "ktus-python-agent",
            "status": "ok",
            "ui": "not bundled in this runtime",
            "health": "/health",
            "readiness": "/ready",
        }
