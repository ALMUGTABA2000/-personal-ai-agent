import logging
import re
from langchain_core.messages import HumanMessage, SystemMessage
from langchain_openai import ChatOpenAI
from langchain_google_genai import ChatGoogleGenerativeAI
from langchain_ollama import ChatOllama
from app.config import get_settings

log = logging.getLogger(__name__)
TRANSIENT = ("408", "425", "429", "500", "502", "503", "504", "timeout", "timed out", "connection reset", "temporarily unavailable")
PERMANENT = ("401", "403", "402", "unauthorized", "invalid api key", "authentication", "permission denied", "model_not_found")
SENSITIVE = re.compile(r"(?i)(password|passwd|secret|api[_ -]?key|access[_ -]?token|otp|verification code|bank account|credit card|iban|medical record|كلمة المرور|رمز التحقق|الرقم السري|الحساب البنكي)")

def is_sensitive(value: str) -> bool:
    return bool(SENSITIVE.search(value or ""))

def build_provider(name: str):
    s = get_settings()
    if name == "groq" and s.groq_api_key:
        return ChatOpenAI(api_key=s.groq_api_key, base_url="https://api.groq.com/openai/v1", model=s.groq_model, timeout=s.llm_timeout_seconds, max_retries=0)
    if name == "gemini" and s.gemini_api_key:
        return ChatGoogleGenerativeAI(google_api_key=s.gemini_api_key, model=s.gemini_model, timeout=s.llm_timeout_seconds, max_retries=0)
    if name == "openrouter" and s.openrouter_api_key and s.openrouter_model:
        return ChatOpenAI(api_key=s.openrouter_api_key, base_url="https://openrouter.ai/api/v1", model=s.openrouter_model, timeout=s.llm_timeout_seconds, max_retries=0)
    if name == "ollama" and s.ollama_enabled:
        return ChatOllama(base_url=s.ollama_base_url, model=s.ollama_model, temperature=0)
    return None

def generate(system_prompt: str, user_prompt: str, sensitive: bool = False) -> str:
    s = get_settings()
    flagged = sensitive or is_sensitive(system_prompt + "\n" + user_prompt)
    if flagged and not s.allow_cloud_for_sensitive_data:
        local = build_provider("ollama")
        if local is None:
            raise RuntimeError("SENSITIVE_DATA_BLOCKED: configure local Ollama or redact data")
        return str(local.invoke([SystemMessage(content=system_prompt), HumanMessage(content=user_prompt)]).content)
    errors = []
    for name in s.providers:
        model = build_provider(name)
        if model is None:
            continue
        try:
            output = model.invoke([SystemMessage(content=system_prompt), HumanMessage(content=user_prompt)]).content
            if isinstance(output, list):
                output = "\n".join(str(x.get("text", x)) if isinstance(x, dict) else str(x) for x in output)
            if isinstance(output, str) and output.strip():
                return output.strip()
            raise ValueError("empty model response")
        except Exception as exc:
            message = str(exc).lower()
            log.warning("provider=%s error_type=%s", name, type(exc).__name__)
            if any(x in message for x in PERMANENT):
                raise RuntimeError("provider authentication, billing, or permission failure") from exc
            if not any(x in message for x in TRANSIENT):
                raise RuntimeError("non-transient provider failure") from exc
            errors.append(name + ":" + type(exc).__name__)
    raise RuntimeError("all providers unavailable: " + ",".join(errors))
