from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict

class Settings(BaseSettings):
    app_env: str = "development"
    log_level: str = "INFO"
    llm_provider_order: str = "groq,gemini,openrouter,ollama"
    llm_timeout_seconds: int = 45
    groq_api_key: str = ""
    groq_model: str = "openai/gpt-oss-120b"
    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"
    openrouter_api_key: str = ""
    openrouter_model: str = ""
    ollama_enabled: bool = False
    ollama_base_url: str = "http://127.0.0.1:11434"
    ollama_model: str = "llama3.2"
    firecrawl_api_key: str = ""
    github_token: str = ""
    github_repository: str = ""
    github_base_branch: str = "main"
    resend_api_key: str = ""
    whatsapp_access_token: str = ""
    whatsapp_phone_number_id: str = ""
    telegram_bot_token: str = ""
    telegram_chat_id: str = ""
    daily_company_search_queries: str = "Oman companies hiring operations manager;Oman retail company inventory management;Oman car rental company fleet management"
    daily_max_companies: int = 5
    payment_link_default: str = ""
    payment_link_allowed_hosts: str = "buy.stripe.com,checkout.lemonsqueezy.com"
    ktus_company_name: str = "KTUS Business Management Technology"
    ktus_currency: str = "OMR"
    ktus_starting_price: float = 5.0
    ktus_contact_email: str = "ktus.business@gmail.com"
    sales_auto_send: bool = False
    allow_cloud_for_sensitive_data: bool = False
    supabase_url: str = ""
    supabase_publishable_key: str = ""
    supabase_access_token: str = ""
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")
    @property
    def providers(self):
        return [x.strip().lower() for x in self.llm_provider_order.split(",") if x.strip()]
    @property
    def payment_hosts(self):
        return {x.strip().lower() for x in self.payment_link_allowed_hosts.split(",") if x.strip()}

@lru_cache
def get_settings():
    return Settings()
