from typing import Any, TypedDict
from pydantic import BaseModel, Field
class CompanyInput(BaseModel):
    company_name: str = Field(min_length=1, max_length=200)
    website: str = ""
    country: str = ""
    industry: str = ""
    known_problems: list[str] = Field(default_factory=list)
    additional_context: str = ""
class AgentState(TypedDict, total=False):
    company: dict[str, Any]
    research: dict[str, Any]
    analysis: dict[str, Any]
    engineering: dict[str, Any]
    sales_offer: dict[str, Any]
    errors: list[str]
    execution_status: str
