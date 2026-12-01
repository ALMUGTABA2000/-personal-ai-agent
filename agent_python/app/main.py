import argparse
import json
import logging
from dotenv import load_dotenv
load_dotenv()
from app.graph import run_company_analysis
from app.models import CompanyInput
from app.tools.company_research import fetch_company_website

def main():
    logging.basicConfig(level=logging.INFO)
    parser = argparse.ArgumentParser()
    parser.add_argument("--company", required=True)
    parser.add_argument("--website", default="")
    parser.add_argument("--country", default="")
    parser.add_argument("--industry", default="")
    parser.add_argument("--context", default="")
    args = parser.parse_args()
    company = CompanyInput(company_name=args.company, website=args.website, country=args.country, industry=args.industry, additional_context=args.context)
    evidence = fetch_company_website(company.website) if company.website else {}
    result = run_company_analysis(company.model_dump(), evidence)
    print(json.dumps(result, ensure_ascii=False, indent=2, default=str))
    raise SystemExit(1 if result.get("errors") else 0)

if __name__ == "__main__":
    main()
