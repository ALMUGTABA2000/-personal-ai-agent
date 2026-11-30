-- Remove privileges that bypass row-level security or are not needed by signed-in app users.
-- TRUNCATE is not governed by RLS; REFERENCES and TRIGGER are also unnecessary
-- for the browser client. Preserve the existing CRUD grants used by the app.
REVOKE TRUNCATE, REFERENCES, TRIGGER
ON TABLE
  public.agent_skill_usage,
  public.agent_skills,
  public.invoice_records,
  public.prospect_opportunities,
  public.service_offers
FROM authenticated;
