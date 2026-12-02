import logging
from langgraph.graph import StateGraph, START, END
from app.agents import research_company, engineer_solution, create_sales_offer
from app.models import AgentState
log = logging.getLogger(__name__)

def researcher(state: AgentState):
    try:
        return {"analysis": research_company(state["company"], state.get("research")), "execution_status": "research_completed"}
    except Exception as exc:
        log.exception("research failed")
        return {"errors": [f"research_failed:{type(exc).__name__}"], "execution_status": "failed"}

def engineer(state: AgentState):
    if state.get("errors"):
        return {}
    try:
        return {"engineering": engineer_solution(state["analysis"]), "execution_status": "engineering_completed"}
    except Exception as exc:
        log.exception("engineering failed")
        return {"errors": [f"engineering_failed:{type(exc).__name__}"], "execution_status": "failed"}

def sales(state: AgentState):
    if state.get("errors"):
        return {}
    try:
        return {"sales_offer": create_sales_offer(state["company"], state["analysis"], state["engineering"]), "execution_status": "offer_drafted"}
    except Exception as exc:
        log.exception("sales failed")
        return {"errors": [f"sales_failed:{type(exc).__name__}"], "execution_status": "failed"}

def build_graph():
    graph = StateGraph(AgentState)
    graph.add_node("researcher", researcher)
    graph.add_node("engineer", engineer)
    graph.add_node("sales", sales)
    graph.add_edge(START, "researcher")
    graph.add_edge("researcher", "engineer")
    graph.add_edge("engineer", "sales")
    graph.add_edge("sales", END)
    return graph.compile()

agent_graph = build_graph()

def run_company_analysis(company: dict, research: dict | None = None):
    return agent_graph.invoke({"company": company, "research": research or {}, "errors": [], "execution_status": "started"})
